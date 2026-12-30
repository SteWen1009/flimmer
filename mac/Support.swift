import Cocoa
import ServiceManagement

typealias Obj = [String: Any]

extension Dictionary where Key == String, Value == Any {
    func str(_ k: String) -> String { self[k] as? String ?? "" }
    func bool(_ k: String, _ fallback: Bool = false) -> Bool { (self[k] as? NSNumber)?.boolValue ?? fallback }
    func num(_ k: String, _ fallback: Double = 0) -> Double { (self[k] as? NSNumber)?.doubleValue ?? fallback }
    func obj(_ k: String) -> Obj? { self[k] as? Obj }
}

func toJson(_ o: Any) -> String {
    guard let d = try? JSONSerialization.data(withJSONObject: o, options: [.fragmentsAllowed]) else { return "null" }
    return String(decoding: d, as: UTF8.self)
}

func readJson(_ d: Data) -> Obj? { (try? JSONSerialization.jsonObject(with: d)) as? Obj }

func pause(_ seconds: Double) async { try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000)) }

/// Wartet, bis etwas eintritt, höchstens so lange wie angegeben.
@MainActor func until(_ seconds: Double, _ done: () -> Bool) async {
    let end = Date().addingTimeInterval(seconds)
    while !done() && Date() < end { await pause(0.05) }
}

enum Paths {
    static let data = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Flimmer", isDirectory: true)
    static let resources = Bundle.main.resourceURL!

    static func text(_ name: String) -> String {
        (try? String(contentsOf: resources.appendingPathComponent(name), encoding: .utf8)) ?? ""
    }
}

/// Kleine Logdatei neben den Einstellungen, damit Fehler auffindbar sind.
enum Log {
    static let file = Paths.data.appendingPathComponent("flimmer.log")
    private static let clock: DateFormatter = { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd HH:mm:ss"; return f }()

    static func write(_ text: String) {
        try? FileManager.default.createDirectory(at: Paths.data, withIntermediateDirectories: true)
        if let size = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int, size > 512 * 1024 {
            try? FileManager.default.removeItem(at: file)
        }
        let line = Data("\(clock.string(from: Date())) \(text)\n".utf8)
        if let h = try? FileHandle(forWritingTo: file) { h.seekToEndOfFile(); h.write(line); try? h.close() }
        else { try? line.write(to: file) }
    }
}

/// Die Oberfläche besitzt die Einstellungen, das Programm speichert sie nur.
enum Settings {
    private static let file = Paths.data.appendingPathComponent("einstellungen.json")
    private(set) static var state: Obj?

    static func load() { state = (try? Data(contentsOf: file)).flatMap(readJson) }

    static func save(_ s: Obj) {
        state = s
        try? FileManager.default.createDirectory(at: Paths.data, withIntermediateDirectories: true)
        do { try Data(toJson(s).utf8).write(to: file, options: .atomic) } catch { Log.write("Einstellungen: \(error)") }
    }

    private static var s: Obj { state?.obj("settings") ?? [:] }
    static var arrows: Bool { s.bool("arrows", true) }
    static var mini: Bool { s.bool("mini", true) }
    static var pauseMusic: Bool { s.bool("pauseMusic", true) }
    static var fullscreen: Bool { s.bool("fullscreen", true) }
    static var zoom: Double { max(50, min(200, s.num("zoom", 100))) / 100 }

    static var autostart: Bool {
        get { SMAppService.mainApp.status == .enabled }
        set {
            do { if newValue { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() } }
            catch { Log.write("Autostart: \(error)") }
        }
    }
}
