import Cocoa

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    private var stage: Stage?

    func applicationDidFinishLaunching(_ n: Notification) {
        let args = CommandLine.arguments
        func after(_ name: String) -> String? { args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil } }
        let test = after("--selftest")
        if let pid = after("--warte").flatMap({ Int32($0) }) {
            // Nach Update oder Installation erst weitermachen, wenn der alte Prozess weg ist
            for _ in 0..<150 where kill(pid, 0) == 0 { usleep(100_000) }
        }
        Installer.justUpdated = args.contains("--aktualisiert")
        NSApp.appearance = NSAppearance(named: .darkAqua)
        Settings.load()
        if args.contains("--updatetest") { updateTest(); return }
        if test == nil, !args.contains("--ohne-installation"), Installer.offer() { return }
        Updater.cleanUp()
        let s = Stage(testDir: test)
        stage = s
        menu(s)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }

    /// Für den Test auf GitHub: Update suchen und einspielen, ohne zu klicken.
    private func updateTest() {
        Task {
            let r = await Updater.check()
            Log.write("Updatetest: \(r.state) \(r.version)")
            if r.state == "new" {
                do { try await Updater.install { _ in } } catch { Log.write("Updatetest: \(error)") }
            }
            NSApp.terminate(nil)
        }
    }

    private func menu(_ s: Stage) {
        let bar = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let top = NSMenuItem(), m = NSMenu(title: title)
            items.forEach(m.addItem)
            top.submenu = m
            bar.addItem(top)
        }
        func item(_ title: String, _ action: Selector?, _ key: String, _ mods: NSEvent.ModifierFlags = .command, to target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            i.target = target
            return i
        }
        add("Flimmer", [
            item("Über Flimmer", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
            .separator(),
            item("Flimmer ausblenden", #selector(NSApplication.hide(_:)), "h"),
            item("Andere ausblenden", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item("Flimmer beenden", #selector(NSApplication.terminate(_:)), "q"),
        ])
        // Ohne dieses Menü gingen Kopieren und Einfügen in den Anmeldefeldern nicht
        add("Bearbeiten", [
            item("Widerrufen", Selector(("undo:")), "z"), item("Wiederholen", Selector(("redo:")), "z", [.command, .shift]), .separator(),
            item("Ausschneiden", #selector(NSText.cut(_:)), "x"), item("Kopieren", #selector(NSText.copy(_:)), "c"),
            item("Einfügen", #selector(NSText.paste(_:)), "v"), item("Alles auswählen", #selector(NSText.selectAll(_:)), "a"),
        ])
        add("Gehe zu", [
            item("Startseite", #selector(Stage.menuHome), "s", to: s), item("App schließen", #selector(Stage.menuClose), "w", to: s),
            item("Schnellmenü", #selector(Stage.menuBar), "k", to: s), item("Neu laden", #selector(Stage.menuReload), "r", to: s),
            .separator(), item("Nächste offene App", #selector(Stage.menuNext), "\t", .control, to: s),
        ])
        add("Fenster", [
            item("Im Dock ablegen", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Vollbild", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        NSApp.mainMenu = bar
    }
}
