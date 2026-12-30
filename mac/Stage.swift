import Cocoa
import WebKit

/// The window: home screen, open apps and quick menu on top of each other.
@MainActor final class Stage: NSObject, NSWindowDelegate {
    let window: NSWindow
    let root = RootView()
    let shell = ShellPane(), bar = ShellPane()
    private(set) var apps: [String: AppView] = [:]
    private var order: [String] = []          // order of opening
    private var recent: [String] = [""]       // last seen first, "" is the home screen
    private(set) var current: AppView?
    private(set) var mini: AppView?           // video that keeps playing in the corner
    private var miniSlot = CGRect.zero
    private var opening: String?
    private var leaving = false, barReady = false, barHeight: CGFloat = 0, front = 0, started = false
    private(set) var barOpen = false
    private let testDir: String?
    private var timer: Timer?
    var languageChanged: () -> Void = {}

    final class RootView: NSView {
        var resized: () -> Void = {}
        override var isFlipped: Bool { true }
        override func keyDown(with event: NSEvent) {}      // otherwise the Mac beeps at every key a page doesn't need
        override func setFrameSize(_ s: NSSize) { super.setFrameSize(s); resized() }
    }

    init(testDir: String?) {
        self.testDir = testDir
        let area = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let w = min(area.width * 0.75, area.height * 0.75 * 16 / 9)
        window = NSWindow(contentRect: NSRect(x: area.midX - w / 2, y: area.midY - w * 9 / 32, width: w, height: w * 9 / 16),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init()
        window.title = "Flimmer"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = .black
        window.appearance = NSAppearance(named: .darkAqua)
        window.minSize = NSSize(width: 380, height: 420)
        window.collectionBehavior = [.fullScreenPrimary]
        window.isReleasedWhenClosed = false
        window.delegate = self
        root.wantsLayer = true
        root.layer?.backgroundColor = NSColor.black.cgColor
        window.contentView = root
        if testDir == nil { window.setFrameAutosaveName("Flimmer") }
        root.resized = { [weak self] in self?.arrange() }
        shell.onMessage = { [weak self] in self?.shellMessage($0) }
        bar.onMessage = { [weak self] in self?.barMessage($0) }
        shell.create(in: root, page: "index.html")
        bar.create(in: root, page: "bar.html")
        bar.box.isHidden = true
        toFront(shell)
        arrange()
        window.makeKeyAndOrderFront(nil)
        if Settings.fullscreen && testDir == nil { window.toggleFullScreen(nil) }
        shell.focus()
        NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged]) { [weak self] e in
            MainActor.assumeIsolated { self?.handle(e) == true } ? nil : e
        }
    }

    // Layers -------------------------------------------------------------------------------

    private func sort() {
        root.sortSubviews({ a, b, _ in
            let x = (a as? PaneView)?.z ?? 0, y = (b as? PaneView)?.z ?? 0
            return x < y ? .orderedAscending : x > y ? .orderedDescending : .orderedSame
        }, context: nil)
    }
    private func toFront(_ p: WebPane) { front += 1; p.box.z = front; sort() }
    private func toBack(_ p: WebPane) { front += 1; p.box.z = -front; sort() }

    private func arrange() {
        let size = root.bounds.size
        guard size.width > 1, size.height > 1 else { return }
        shell.box.frame = root.bounds
        for v in apps.values where v !== mini {
            // Background music sits next to the window: visible to the page, but without the mouse
            v.box.frame = v === current || opening == v.info.id || v.box.isHidden ? root.bounds : root.bounds.offsetBy(dx: -size.width - 100, dy: 0)
        }
        placeBar()
        placeMini()
    }

    private func placeBar() {
        let size = root.bounds.size
        if switching != nil {
            let w = min(size.width * 0.94, CGFloat(56 + switchItems.count * 184)), h: CGFloat = min(size.height * 0.8, 206)
            bar.box.layer?.cornerRadius = 22
            bar.box.frame = NSRect(x: (size.width - w) / 2, y: (size.height - h) / 2, width: w, height: h)
        } else {
            bar.box.layer?.cornerRadius = 0
            let h = min(size.height * 2 / 3, barHeight == 0 ? size.width / 10 : barHeight)
            bar.box.frame = NSRect(x: 0, y: size.height - h, width: size.width, height: h)
        }
    }

    // Messages from the interface ---------------------------------------------------

    private func shellMessage(_ m: Obj) {
        switch m.str("t") {
        case "ready": ready()
        case "save": if let s = m.obj("state") { save(s) }
        case "open": if let i = m.obj("app").flatMap(AppInfo.init) { if i.native != "" { openExternal(i) } else { open(i) } }
        case "cancelOpen": opening = nil; arrange()
        case "openMini": if let mini { show(mini) }
        case "slot": miniSlot = CGRect(x: m.num("x"), y: m.num("y"), width: m.num("w"), height: m.num("h")); placeMini()
        case "media": apps[m.str("id")]?.media(m.str("cmd"))
        case "seek": apps[m.str("id")]?.seek(m.num("pos"))
        case "lyrics": apps[m.str("id")]?.run("window.__flimmerSpotify&&window.__flimmerSpotify.lyrics(\(m.bool("on")))")
        case "closeApp": closeApp(m.str("id"))
        case "quit": window.close()
        case "nextScreen": nextScreen()
        case "autostart": Settings.autostart = m.bool("on")
        case "clearData": clearData()
        case "icons": Icons.request(m) { [weak self] in self?.sendIcon($0) }
        case "pickLogo": pickLogo(m.str("id"))
        case "resetLogo": Icons.reset(m.str("id")); sendIcon(m.str("id"))
        case "checkUpdate": Task { await checkUpdate(true) }
        case "installUpdate": Task { await installUpdate() }
        default: break
        }
    }

    private func ready() {
        shell.send(["t": "init", "state": Settings.state ?? NSNull(), "env": [
            "version": Updater.version, "langs": Lang.system, "screens": NSScreen.screens.count, "autostart": Settings.autostart,
            "installed": Installer.isInstalled, "updated": Installer.justUpdated && !started, "intro": testDir == nil && !started,
        ] as Obj])
        broadcast()
        if started { return }
        started = true
        if let testDir { SelfTest.run(self, testDir); return }
        Task { await checkUpdate(false) }
        timer = Timer.scheduledTimer(withTimeInterval: 20 * 60, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.checkUpdate(false) }
        }
    }

    private func save(_ s: Obj) {
        let arrows = Settings.arrows, lang = Lang.current
        Settings.save(s)
        if lang != Lang.current { apps.values.forEach { $0.applyLanguage() }; languageChanged() }
        if arrows != Settings.arrows { apps.values.forEach { $0.applyArrows() } }
    }

    private func broadcast() {
        let list = order.compactMap { apps[$0] }.map { v -> Obj in
            ["id": v.info.id, "playing": v.playing, "title": v.title, "artist": v.artist, "art": v.art, "pos": v.now, "dur": v.duration, "seek": v.seek]
        }
        shell.send(["t": "running", "apps": list, "mini": mini?.info.id ?? NSNull()])
        if barOpen { sendBar(false) }
    }

    private func sendBar(_ open: Bool) {
        bar.send(["t": "bar", "langs": Lang.system, "open": open || barOpen, "state": Settings.state ?? NSNull(), "current": current?.info.id ?? NSNull(),
                  "apps": order.compactMap { apps[$0] }.map(tile)])
    }

    private func tile(_ v: AppView) -> Obj {
        ["id": v.info.id, "playing": v.playing, "title": v.title, "artist": v.artist, "art": v.art, "icon": Icons.stamp(v.info.id), "own": Icons.isOwn(v.info.id)]
    }

    // Opening and leaving apps ------------------------------------------------------

    func open(_ info: AppInfo) {
        opening = info.id
        let begin = Date()
        if let mini { toBack(mini) }
        Task {
            var view = apps[info.id]
            if let v = view, v.info.url != info.url { closeApp(info.id); view = nil }
            if view == nil {
                let v = AppView(info)
                view = v
                apps[info.id] = v
                order.append(info.id)
                v.changed = { [weak self] in self?.broadcast() }
                v.command = { [weak self, weak v] m in if let self, let v { self.appCommand(v, m) } }
                v.relay = { [weak self] m in var x = m; x["id"] = info.id; self?.shell.send(x) }
                v.failed = { [weak self, weak v] text in
                    guard let self, let v else { return }
                    let home = self.current === v || self.opening == info.id
                    self.closeApp(info.id, home: false)
                    if home { self.goHome(info.id, text) }
                }
                v.musicStarted = { [weak self] in if self?.mini != nil, Settings.pauseMusic { self?.stopMini() } }
                v.audioStarted = { [weak self, weak v] in
                    guard let self, let v, self.current === v || self.mini === v, Settings.pauseMusic else { return }
                    self.pauseMusic()
                }
                v.start(in: root)
                toBack(v)
                broadcast()
                await until(9) { v.ready || v.closed }
            } else if let go = info.go { await view!.go(go) }
            // Give the growing tile time, otherwise the animation breaks off.
            await pause(max(0, 0.46 - Date().timeIntervalSince(begin)))
            guard opening == info.id, let v = view, !v.closed else { return }
            show(v)
            if info.hint { v.hint() }
            if info.fill != "" { await v.fill(info.fill) }
        }
    }

    /// Apple TV: purchased films exist only in Apple's app, which every Mac already has.
    private func openExternal(_ info: AppInfo) {
        guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.TV") else { return goHome(info.id, "error.start") }
        stopMini()
        if Settings.pauseMusic { pauseMusic() }
        shell.send(["t": "home", "id": info.id, "silent": true])
        NSWorkspace.shared.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration()) { _, e in if let e { Log.write("Apple TV: \(e)") } }
    }

    private func touch(_ id: String) { recent.removeAll { $0 == id }; recent.insert(id, at: 0) }

    func show(_ view: AppView) {
        opening = nil
        if let current, current !== view { current.leave() }
        current = view
        touch(view.info.id)
        if mini === view {
            mini = nil
            view.box.layer?.cornerRadius = 0
            Task { await view.mini(false) }
            broadcast()
        } else if !view.info.music { stopMini() }
        view.enter()
        toFront(view)
        hideBar()
        arrange()
        shell.send(["t": "shown", "id": view.info.id])
        view.focus()
        if !view.info.music, Settings.pauseMusic, view.playing { pauseMusic() }
        Icons.fromPage(view) { [weak self] in self?.sendIcon($0) }
    }

    // Mini player -----------------------------------------------------------------------

    private func stopMini() {
        guard let v = mini else { return }
        mini = nil
        v.box.layer?.cornerRadius = 0
        toBack(v)
        Task { await v.mini(false) }
        v.leave()
        arrange()
        broadcast()
    }

    private func placeMini() {
        guard let v = mini else { return }
        let size = root.bounds.size
        var r = miniSlot
        if current == nil {
            if opening != nil || r.width < 20 { toBack(v); return }
        } else {
            // Above Spotify and others: bottom right, but not on top of their control bar
            let w = min(size.width * 0.46, max(260, min(440, size.width * 0.2)))
            r = CGRect(x: size.width - w - 24, y: size.height - w * 9 / 16 - (barOpen ? bar.box.frame.height + 16 : 112), width: w, height: w * 9 / 16)
        }
        // With a smaller zoom the page doesn't notice the small pane and keeps its layout.
        v.web.pageZoom = max(0.05, r.width / max(size.width, 1))
        v.box.frame = r
        v.box.layer?.cornerRadius = 10
        toFront(v)
        if barOpen || switching != nil { toFront(bar) }
    }

    func home(_ id: String? = nil, keepVideo: Bool = true) {
        guard let v = current else { return goHome(id, nil) }
        if leaving { return }
        leaving = true
        Task {
            await v.leaveFullscreen()
            var small = false
            if keepVideo, !v.info.music, Settings.mini, await v.canMini() { small = await v.mini(true) }
            leaving = false
            guard current === v, !v.closed else { return }
            if small { if mini !== v { stopMini() }; mini = v }
            goHome(id, nil)
            if small { broadcast() }
        }
    }

    private func goHome(_ id: String?, _ error: String?) {
        let from = current
        opening = nil
        hideBar()
        toFront(shell)
        current = nil
        touch("")
        if let from, from !== mini { from.leave() }
        shell.send(["t": "home", "id": id ?? from?.info.id ?? NSNull(), "message": error ?? NSNull()])
        shell.focus()
        arrange()
    }

    func closeApp(_ id: String, home: Bool = true) {
        guard let v = apps[id] else { return }
        let was = current === v
        if mini === v { mini = nil }
        if was { v.run("document.fullscreenElement&&document.exitFullscreen()") }
        if was, home { goHome(id, nil) }
        if current === v { current = nil }
        apps[id] = nil
        order.removeAll { $0 == id }
        recent.removeAll { $0 == id }
        v.close()
        broadcast()
    }

    private func pauseMusic() { for v in apps.values where v.info.music && v.playing { v.media("pause") } }

    private func clearData() {
        order.forEach { closeApp($0) }
        WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) { [weak self] in
            self?.goHome(nil, "signedOut")
        }
    }

    private func appCommand(_ v: AppView, _ m: Obj) {
        let t = m.str("t")
        if t == "sound" { if current === v { shell.send(["t": "sound", "name": m.str("name")]) }; return }
        if mini === v {
            if t == "miniOpen" { show(v) }
            if t == "miniClose" { stopMini(); if let current { current.focus() } else { shell.focus() } }
            if t == "miniLost" { again(v) }
            return
        }
        guard current === v else { return }
        switch t {
        case "goHome": home()
        case "closeMe": closeApp(v.info.id)
        case "menu": toggleBar()
        case "back": back(v)
        case "pad":
            let k = m.str("key")
            if k == "Home" { home() } else if k == "Menu" { toggleBar() } else if k == "Back" { back(v) } else { v.key(k) }
        default: break
        }
    }

    /// If the page swapped the video (next episode), turn the mini player on again.
    private func again(_ v: AppView) {
        Task {
            for _ in 0..<8 {
                await pause(0.7)
                if mini !== v || v.closed { return }
                if await v.mini(true) { return }
            }
            if mini === v { stopMini() }
        }
    }

    /// Back means: leave fullscreen, otherwise one page back, otherwise to the home screen.
    private func back(_ v: AppView) {
        if v.popup != nil { v.closePopup() }
        else if v.isFull { Task { await v.leaveFullscreen() } }
        else if v.isTv { v.key("Escape") }
        else if v.web.canGoBack { v.web.goBack(); shell.send(["t": "sound", "name": "back"]) }
        else { home() }
    }

    // Quick menu ----------------------------------------------------------------------

    func toggleBar() {
        if barOpen { hideBar(); current?.focus(); return }
        guard current != nil, barReady, switching == nil else { return }
        sendBar(true)
        barOpen = true
        placeBar()
        bar.box.isHidden = false
        toFront(bar)
        placeMini()
        bar.focus()
    }

    private func hideBar() {
        guard barOpen else { return }
        barOpen = false
        bar.box.isHidden = true
        sendBar(false)
        placeMini()
    }

    private func barMessage(_ m: Obj) {
        switch m.str("t") {
        case "barReady": barReady = true
        case "barHeight": if switching == nil { barHeight = CGFloat(m.num("px")); placeBar() }
        case "goHome": home()
        case "closeBar": hideBar(); current?.focus()
        case "reload": hideBar(); current?.web.reload(); current?.focus()
        case "switch": if let v = apps[m.str("id")] { show(v) }
        case "switchTo": if let i = switchItems.firstIndex(of: m.str("id")) { switching = i; commitSwitch() }
        default: shellMessage(m)
        }
    }

    // Quick switch (ctrl + Tab) -------------------------------------------------------

    private(set) var switching: Int?
    private var switchItems: [String] = []

    /// The first press opens the selection, each further one moves on. Releasing ctrl switches.
    func step(_ back: Bool) {
        if switching == nil {
            if opening != nil || leaving { return }
            switchItems = Array(recent.filter { $0 == "" || apps[$0] != nil }.prefix(7))
            if switchItems.count < 2 { shell.send(["t": "sound", "name": "edge"]); return }
            hideBar()
            switching = 0
            // A short tap switches at once, the selection appears only while holding
            Task {
                await pause(0.13)
                guard let i = switching, barReady else { return }
                bar.send(["t": "switch", "langs": Lang.system, "index": i, "state": Settings.state ?? NSNull(), "apps": switchItems.map { id -> Obj in apps[id].map(tile) ?? ["id": ""] }])
                placeBar()
                bar.box.isHidden = false
                toFront(bar)
            }
        }
        let n = switchItems.count
        switching = ((switching ?? 0) + (back ? n - 1 : 1)) % n
        bar.send(["t": "switchIndex", "index": switching!])
        shell.send(["t": "sound", "name": "move"])
    }

    private func endSwitch() {
        switching = nil
        bar.box.isHidden = true
        bar.send(["t": "switchEnd"])
        placeBar()
        placeMini()
    }

    private func commitSwitch() {
        guard let i = switching else { return }
        let id = switchItems[i]
        endSwitch()
        if id == "" { if current != nil { home() } }
        else if let v = apps[id], v !== current {
            if let c = current, c.isFull { Task { await c.leaveFullscreen(); if !v.closed { show(v) } } } else { show(v) }
        }
    }

    // Keys ------------------------------------------------------------------------------

    private func handle(_ e: NSEvent) -> Bool {
        if NSApp.modalWindow != nil { return false }
        let mods = e.modifierFlags.intersection([.command, .control, .option, .shift])
        if e.type == .flagsChanged {
            if switching != nil, !mods.contains(.control) { commitSwitch() }
            return false
        }
        if e.keyCode == 48, mods.contains(.control), !mods.contains(.command) { step(mods.contains(.shift)); return true }
        if switching != nil {
            if e.keyCode == 53 { endSwitch() }
            if e.keyCode == 123 { step(true) }
            if e.keyCode == 124 { step(false) }
            return true
        }
        if e.keyCode == 53, let v = current, v.popup != nil { v.closePopup(); return true }
        let plain = mods.isEmpty
        switch e.keyCode {
        case 122 where plain: return once(e) { self.toggleBar() }
        case 120 where plain: return once(e) { self.home() }
        case 118 where plain: return closeCurrent(e)
        case 96 where plain && current != nil: return once(e) { self.current?.web.reload() }
        case 103 where plain: return once(e) { self.window.toggleFullScreen(nil) }
        case 115 where plain: if let v = current, !v.editing { home(); return true }; return false
        default: break
        }
        guard mods == .command, var c = e.charactersIgnoringModifiers?.lowercased() else { return false }
        // Layouts without Latin letters (Russian): go by the position of the key
        if !(c.first?.isASCII ?? true) { c = [40: "k", 1: "s", 13: "w", 15: "r", 31: "o"][Int(e.keyCode)] ?? c }
        switch c {
        case "k": return once(e) { self.toggleBar() }
        case "s": return once(e) { self.home() }
        case "w": return closeCurrent(e, true)
        case "r": return once(e) { self.current?.web.reload() }
        case "o" where current == nil: return once(e) { self.shell.send(["t": "pad", "key": "Options"]) }
        default: return false
        }
    }

    private func once(_ e: NSEvent, _ run: @escaping () -> Void) -> Bool { if !e.isARepeat { DispatchQueue.main.async(execute: run) }; return true }

    private func closeCurrent(_ e: NSEvent, _ always: Bool = false) -> Bool {
        if let v = current { return once(e) { self.closeApp(v.info.id) } }
        return always ? once(e) { self.shell.send(["t": "pad", "key": "F4"]) } : false     // the home screen handles F4 itself
    }

    // Menu bar
    @objc func menuHome() { home() }
    @objc func menuClose() { if let current { closeApp(current.info.id) } }
    @objc func menuBar() { toggleBar() }
    @objc func menuReload() { current?.web.reload() }
    @objc func menuNext() { step(false); commitSwitch() }

    // Window --------------------------------------------------------------------------------

    func windowWillClose(_ n: Notification) {
        timer?.invalidate()
        order.forEach { apps[$0]?.close() }
        shell.close(); bar.close()
    }
    func windowDidBecomeKey(_ n: Notification) {
        if barOpen { bar.focus() } else if let p = current?.popup { p.focus() } else if let current { current.focus() } else { shell.focus() }
    }
    func windowDidResignKey(_ n: Notification) { if switching != nil { endSwitch() } }

    private func nextScreen() {
        let all = NSScreen.screens
        guard all.count > 1, let now = window.screen, let i = all.firstIndex(of: now) else { return }
        let to = all[(i + 1) % all.count].visibleFrame
        let full = window.styleMask.contains(.fullScreen)
        Task {
            if full { window.toggleFullScreen(nil); await until(3) { !self.window.styleMask.contains(.fullScreen) }; await pause(0.6) }
            let s = NSSize(width: min(window.frame.width, to.width), height: min(window.frame.height, to.height))
            window.setFrame(NSRect(x: to.midX - s.width / 2, y: to.midY - s.height / 2, width: s.width, height: s.height), display: true)
            if full { window.toggleFullScreen(nil) }
            shell.focus()
        }
    }

    // Icons and updates ---------------------------------------------------------------------------

    private func sendIcon(_ id: String) { shell.send(["t": "icon", "id": id, "v": Icons.stamp(id), "own": Icons.isOwn(id)]) }

    private func pickLogo(_ id: String) {
        let d = NSOpenPanel()
        d.message = Lang.say("sys.pickLogo")
        d.allowedContentTypes = [.png, .svg, .webP, .jpeg, .ico]
        if d.runModal() == .OK, let f = d.url { Icons.setOwn(id, f); sendIcon(id) }
        shell.focus()
    }

    private func checkUpdate(_ asked: Bool) async {
        let r = await Updater.check()
        shell.send(["t": "update", "version": r.version, "notes": r.notes, "state": r.state, "asked": asked])
    }

    private func installUpdate() async {
        do {
            try await Updater.install { [weak self] p in self?.shell.send(["t": "updateProgress", "percent": p]) }
            NSApp.terminate(nil)
        } catch {
            Log.write("Update: \(error)")
            shell.send(["t": "updateProgress", "percent": -1])
        }
    }
}
