import Cocoa
import CryptoKit

struct Fail: Error, CustomStringConvertible { let description: String; init(_ d: String) { description = d } }

@discardableResult func runTool(_ tool: String, _ args: String...) throws -> String {
    let p = Process(), out = Pipe()
    p.executableURL = URL(fileURLWithPath: tool)
    p.arguments = args
    p.standardOutput = out
    p.standardError = out
    try p.run()
    let text = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    p.waitUntilExit()
    if p.terminationStatus != 0 { throw Fail("\(tool) \(args.first ?? ""): \(text.prefix(300))") }
    return text
}

/// Updates über GitHub Releases: neueste Version nachsehen, Flimmer.dmg laden, Prüfsumme
/// vergleichen, Programm austauschen, neu starten.
enum Updater {
    static let repo = "SteWen1009/flimmer"
    static let asset = "Flimmer.dmg"
    static var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0" }

    struct Release { var state = "", version = "", notes = "", url = "", hash = "", size = 0.0 }
    private static var latest: Release?

    static func newer(_ a: String, than b: String) -> Bool { a.compare(b, options: .numeric) == .orderedDescending }

    static func check() async -> Release {
        var q = URLRequest(url: URL(string: "https://api.github.com/repos/\(repo)/releases/latest")!, cachePolicy: .reloadIgnoringLocalCacheData)
        q.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        // Nur für den Test auf GitHub: Dort teilen sich viele Rechner eine Adresse und damit das Kontingent
        if let t = ProcessInfo.processInfo.environment["FLIMMER_TESTTOKEN"], t != "" { q.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        guard let (data, r) = try? await URLSession.shared.data(for: q), let h = r as? HTTPURLResponse else { return Release(state: "offline") }
        if h.statusCode == 404 { return Release(state: "none") }
        guard h.statusCode == 200, let d = readJson(data) else { Log.write("Update-Abfrage: Status \(h.statusCode)"); return Release(state: "offline") }
        let tag = d.str("tag_name").replacingOccurrences(of: "v", with: "")
        guard tag.range(of: #"^\d+(\.\d+)+$"#, options: .regularExpression) != nil else { return Release(state: "none") }
        guard newer(tag, than: version), let file = (d["assets"] as? [Obj])?.first(where: { $0.str("name") == asset }) else { return Release(state: "current", version: tag) }
        let hash = file.str("digest")
        let found = Release(state: "new", version: tag, notes: d.str("body"), url: file.str("browser_download_url"),
                            hash: hash.hasPrefix("sha256:") ? String(hash.dropFirst(7)) : "", size: file.num("size"))
        latest = found
        return found
    }

    @MainActor static func install(_ progress: @escaping (Int) -> Void) async throws {
        guard let r = latest else { throw Fail("Kein Update bekannt.") }
        // Nur Dateien aus dem eigenen Repo, und nur mit passender Prüfsumme.
        guard r.url.lowercased().hasPrefix("https://github.com/\(repo)/releases/download/".lowercased()), let url = URL(string: r.url) else { throw Fail("Unerwartete Download-Adresse.") }
        guard r.hash.count == 64 else { throw Fail("Das Release hat keine Prüfsumme.") }

        let here = Bundle.main.bundleURL
        let parent = here.deletingLastPathComponent()
        guard FileManager.default.isWritableFile(atPath: parent.path) else { throw Fail("\(parent.path) ist nicht beschreibbar.") }

        let work = FileManager.default.temporaryDirectory.appendingPathComponent("flimmer-update-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: work) }
        let dmg = work.appendingPathComponent(asset)

        let (bytes, answer) = try await URLSession.shared.bytes(from: url)
        guard (answer as? HTTPURLResponse)?.statusCode == 200 else { throw Fail("Download abgelehnt.") }
        var data = Data(), shown = -1
        data.reserveCapacity(Int(r.size))
        for try await b in bytes {
            data.append(b)
            if data.count % 32768 == 0 {
                let p = r.size > 0 ? min(100, Int(Double(data.count) * 100 / r.size)) : 0
                if p != shown { shown = p; progress(p) }
            }
        }
        progress(100)
        guard SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == r.hash.lowercased() else { throw Fail("Die Prüfsumme des Updates stimmt nicht.") }
        try data.write(to: dmg)

        let disk = work.appendingPathComponent("disk")
        try FileManager.default.createDirectory(at: disk, withIntermediateDirectories: true)
        try runTool("/usr/bin/hdiutil", "attach", dmg.path, "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", disk.path)
        defer { _ = try? runTool("/usr/bin/hdiutil", "detach", disk.path, "-force") }
        let fresh = parent.appendingPathComponent(".Flimmer-neu.app")
        try? FileManager.default.removeItem(at: fresh)
        try runTool("/usr/bin/ditto", disk.appendingPathComponent("Flimmer.app").path, fresh.path)
        try runTool("/usr/bin/codesign", "--verify", "--deep", fresh.path)
        guard Bundle(url: fresh)?.bundleIdentifier == Bundle.main.bundleIdentifier else { throw Fail("Falsches Programm im Update.") }

        let old = parent.appendingPathComponent(".Flimmer-alt.app")
        try? FileManager.default.removeItem(at: old)
        try FileManager.default.moveItem(at: here, to: old)
        do { try FileManager.default.moveItem(at: fresh, to: here) }
        catch { try? FileManager.default.moveItem(at: old, to: here); throw error }
        try restart(here, "--aktualisiert")
    }

    static func restart(_ app: URL, _ more: String...) throws {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        p.arguments = ["-n", app.path, "--args", "--warte", "\(ProcessInfo.processInfo.processIdentifier)"] + more
        try p.run()
    }

    static func cleanUp() {
        let parent = Bundle.main.bundleURL.deletingLastPathComponent()
        for n in [".Flimmer-alt.app", ".Flimmer-neu.app"] { try? FileManager.default.removeItem(at: parent.appendingPathComponent(n)) }
    }
}

/// Startet jemand Flimmer direkt aus dem Download, bietet es an, in den Programme-Ordner zu ziehen.
/// Nur von dort kann es sich später selbst aktualisieren.
enum Installer {
    static var justUpdated = false
    static var isInstalled: Bool {
        let p = Bundle.main.bundlePath
        return p.hasPrefix("/Applications/") || p.hasPrefix(NSHomeDirectory() + "/Applications/")
    }

    /// Liefert true, wenn dieser Prozess sich beenden soll.
    @MainActor static func offer() -> Bool {
        if isInstalled { return false }
        let a = NSAlert()
        a.messageText = "Flimmer in den Programme-Ordner legen?"
        a.informativeText = "Danach findest du es im Launchpad, und Updates gehen direkt in der App."
        a.addButton(withTitle: "In Programme legen")
        a.addButton(withTitle: "Nur starten")
        NSApp.activate(ignoringOtherApps: true)
        if a.runModal() != .alertFirstButtonReturn { return false }
        do {
            let fm = FileManager.default
            var dir = URL(fileURLWithPath: "/Applications")
            if !fm.isWritableFile(atPath: dir.path) {
                dir = URL(fileURLWithPath: NSHomeDirectory() + "/Applications")
                try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            }
            let to = dir.appendingPathComponent("Flimmer.app")
            if fm.fileExists(atPath: to.path) { try fm.trashItem(at: to, resultingItemURL: nil) }
            try runTool("/usr/bin/ditto", "--noqtn", Bundle.main.bundlePath, to.path)
            try Updater.restart(to)
            NSApp.terminate(nil)
            return true
        } catch {
            Log.write("Installation: \(error)")
            let e = NSAlert()
            e.messageText = "Das hat nicht geklappt"
            e.informativeText = "Zieh Flimmer im Finder von Hand in den Ordner Programme und öffne es dort."
            e.runModal()
            return false
        }
    }
}
