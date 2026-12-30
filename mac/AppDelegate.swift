import Cocoa

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    private var stage: Stage?

    func applicationDidFinishLaunching(_ n: Notification) {
        let args = CommandLine.arguments
        func after(_ name: String) -> String? { args.firstIndex(of: name).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil } }
        let test = after("--selftest")
        if let pid = after("--warte").flatMap({ Int32($0) }) {
            // After an update or installation, wait until the old process is gone
            for _ in 0..<150 where kill(pid, 0) == 0 { usleep(100_000) }
        }
        Installer.justUpdated = args.contains("--aktualisiert")
        NSApp.appearance = NSAppearance(named: .darkAqua)
        Settings.load()
        if test == nil, !args.contains("--ohne-installation"), Installer.offer() { return }
        Updater.cleanUp()
        let s = Stage(testDir: test)
        stage = s
        menu(s)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { true }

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
        // Without this menu copy and paste would not work in the sign-in fields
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
