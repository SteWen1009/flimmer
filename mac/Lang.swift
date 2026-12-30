import Foundation

/// Texts of the program itself. They come from the same files as the interface (app/ui/lang).
enum Lang {
    private static let known = ["en", "de", "fr", "es", "ru"]
    private static var texts: [String: Obj] = [:]

    /// What the Mac prefers, best first.
    static var system: [String] { Locale.preferredLanguages }

    /// The chosen language, otherwise the first one of the system that Flimmer speaks, otherwise English.
    static var current: String {
        let chosen = Settings.state?.obj("settings")?.str("lang") ?? ""
        if known.contains(chosen) { return chosen }
        return system.map { $0.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map { $0.lowercased() } ?? "" }.first { known.contains($0) } ?? "en"
    }

    private static func load(_ id: String) -> Obj {
        if let t = texts[id] { return t }
        let s = Paths.text("ui/lang/\(id).js")
        guard let a = s.firstIndex(of: "{"), let b = s.lastIndex(of: "}") else { return [:] }
        let t = readJson(Data(s[a...b].utf8)) ?? [:]
        texts[id] = t
        return t
    }

    static func say(_ key: String) -> String {
        for id in [current, "en"] { if let t = load(id)[key] as? String { return t } }
        return key
    }

    /// Labels for the bar inside the apps: home, close, quick menu.
    static var bar: String { toJson([say("home"), say("close"), say("quickMenu")]) }
}
