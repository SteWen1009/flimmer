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
        s.languageChanged = { [weak self, weak s] in if let self, let s { self.menu(s) } }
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
            item(Lang.say("mac.about"), #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
            .separator(),
            item(Lang.say("mac.hide"), #selector(NSApplication.hide(_:)), "h"),
            item(Lang.say("mac.hideOthers"), #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item(Lang.say("mac.quit"), #selector(NSApplication.terminate(_:)), "q"),
        ])
        // Without this menu copy and paste would not work in the sign-in fields
        add(Lang.say("mac.edit"), [
            item(Lang.say("mac.undo"), Selector(("undo:")), "z"), item(Lang.say("mac.redo"), Selector(("redo:")), "z", [.command, .shift]), .separator(),
            item(Lang.say("mac.cut"), #selector(NSText.cut(_:)), "x"), item(Lang.say("mac.copy"), #selector(NSText.copy(_:)), "c"),
            item(Lang.say("mac.paste"), #selector(NSText.paste(_:)), "v"), item(Lang.say("mac.selectAll"), #selector(NSText.selectAll(_:)), "a"),
        ])
        add(Lang.say("mac.go"), [
            item(Lang.say("home"), #selector(Stage.menuHome), "s", to: s), item(Lang.say("opt.close"), #selector(Stage.menuClose), "w", to: s),
            item(Lang.say("quickMenu"), #selector(Stage.menuBar), "k", to: s), item(Lang.say("reload"), #selector(Stage.menuReload), "r", to: s),
            .separator(), item(Lang.say("mac.nextApp"), #selector(Stage.menuNext), "\t", .control, to: s),
        ])
        add(Lang.say("set.window"), [
            item(Lang.say("mac.minimize"), #selector(NSWindow.performMiniaturize(_:)), "m"),
            item(Lang.say("mac.fullscreen"), #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        NSApp.mainMenu = bar
    }
}
