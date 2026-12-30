import Cocoa
import WebKit

struct AppInfo {
    var id = "", url = URL(string: "about:blank")!, nav = "web", player = "", native = "", fill = ""
    var go: URL?
    var music = false, hint = false

    init?(_ d: Obj) {
        guard d.str("id") != "", let u = URL(string: d.str("url")), u.scheme == "https" || u.scheme == "http", u.host != nil else { return nil }
        id = d.str("id"); url = u; nav = d.str("nav"); player = d.str("player"); native = d.str("native")
        music = d.bool("music"); hint = d.bool("hint")
        // Search results: only on the service's own site
        if let g = URL(string: d.str("go")), g.scheme == "https", AppInfo.sameSite(g.host, u.host) { go = g; fill = d.str("fill") }
    }

    static func sameSite(_ a: String?, _ b: String?) -> Bool {
        func tail(_ h: String?) -> String { (h ?? "").lowercased().split(separator: ".").suffix(2).joined(separator: ".") }
        return tail(a) != "" && tail(a) == tail(b)
    }
}

/// An open app: Netflix, Spotify and so on.
@MainActor final class AppView: WebPane {
    // YouTube serves the TV view only to devices that identify as a TV.
    private static let tvAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Cobalt/27.lts.3.1040976-gold (unlike Gecko) v8/13.8.258.54-jit gles Starboard/18, Flimmer_DESKTOP_x8664_2026/1.0 (Flimmer, Mac) at.wenzi.flimmer/1.0"

    let info: AppInfo
    private(set) var playing = false, title = "", artist = "", art = "", duration = 0, seek = false, editing = false
    private(set) var httpStatus = 0, navError = ""
    private var position = 0.0, positionAt = Date()
    private var inBackground = false, lastCommand = Date.distantPast
    private(set) var ready = false
    private(set) var popup: PopupPane?
    private weak var host: NSView?

    var changed: () -> Void = {}
    var failed: (String) -> Void = { _ in }
    var audioStarted: () -> Void = {}
    var musicStarted: () -> Void = {}
    var command: (Obj) -> Void = { _ in }
    var relay: (Obj) -> Void = { _ in }

    init(_ i: AppInfo) { info = i }

    var isTv: Bool { info.nav == "tv" }
    /// Position in the song or video, keeps counting since the page's last report.
    var now: Double { position + (playing ? Date().timeIntervalSince(positionAt) : 0) }

    func start(in root: NSView) {
        host = root
        let c = WebPane.configuration()
        create(in: root, c)
        scripts()
        if isTv { web.customUserAgent = AppView.tvAgent }
        web.pageZoom = isTv ? 1 : Settings.zoom
        web.load(URLRequest(url: info.go ?? info.url))
    }

    private func scripts() {
        let c = web.configuration.userContentController
        c.removeAllUserScripts()
        let player = info.player.replacingOccurrences(of: "\\", with: "").replacingOccurrences(of: "'", with: "")
        func add(_ s: String) { c.addUserScript(WKUserScript(source: s, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        add("addEventListener('DOMContentLoaded',()=>webkit.messageHandlers.flimmer.postMessage({t:'dom'}))")
        add(Paths.text("inject/media.js").replacingOccurrences(of: "/*PLAYER*/", with: player))
        add(Paths.text("inject/leave.js").replacingOccurrences(of: "/*WORDS*/['Home', 'Close', 'Quick menu']/*END*/", with: Lang.bar))
        if info.id == "spotify" { add(Paths.text("inject/spotify.js")) }
        if isTv { add(Paths.text("inject/tv.js")) }
        else if Settings.arrows { add(Paths.text("inject/nav.js").replacingOccurrences(of: "/*PLAYER*/", with: player)) }
    }

    func applyArrows() {
        if isTv || closed { return }
        run("window.__flimmerNavOff=\(Settings.arrows ? "false" : "true")")
        scripts()
    }

    func fill(_ text: String) async { _ = await ask("window.__flimmer?window.__flimmer.fill(\(toJson(text))):false", timeout: 14) }
    func canMini() async -> Bool { await yes("!!(window.__flimmer&&window.__flimmer.canMini())", timeout: 1.2) }
    @discardableResult func mini(_ on: Bool) async -> Bool { await yes("window.__flimmer?window.__flimmer.mini(\(on)):false", timeout: 1.2) }

    /// Opens another page of the running app, on Spotify without interrupting the music.
    func go(_ url: URL) async {
        if info.id == "spotify", web.url?.host == "open.spotify.com" {
            let path = url.absoluteString.replacingOccurrences(of: "https://open.spotify.com", with: "")
            if await yes("window.__flimmer?window.__flimmer.route(\(toJson(path))):false") { return }
        }
        ready = false
        web.load(URLRequest(url: url))
        await until(7) { self.ready || self.closed }
    }

    private func cut(_ s: String, _ n: Int) -> String { String(s.prefix(n)) }

    override func receive(_ m: Obj) {
        switch m.str("t") {
        case "dom": DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.ready = true }
        case "media":
            let was = playing
            playing = m.bool("playing")
            if info.music, was, !playing, inBackground, Date().timeIntervalSince(lastCommand) > 5 { Log.write("\(info.id) paused although Flimmer did not ask for it.") }
            position = max(0, m.num("pos")); positionAt = Date()
            duration = Int(max(0, min(360000, m.num("dur"))))
            seek = m.bool("seek")
            title = cut(m.str("title"), 200); artist = cut(m.str("artist"), 200)
            art = m.str("art").hasPrefix("https://") ? cut(m.str("art"), 1000) : ""
            changed()
            if !was, playing { if info.music { musicStarted() } else { audioStarted() } }
        case "editing": editing = m.bool("on")
        case "log": Log.write("\(info.id): \(cut(m.str("text"), 300))")
        case "lyrics", "queue": relay(m)
        case "back", "goHome", "closeMe", "menu", "miniOpen", "miniClose", "miniLost", "sound", "pad": command(m)
        default: break
        }
    }

    func media(_ cmd: String) {
        guard ["play", "pause", "nexttrack", "previoustrack", "seekbackward", "seekforward"].contains(cmd) else { return }
        lastCommand = Date()
        run("window.__flimmer&&window.__flimmer.cmd('\(cmd)')")
    }

    func seek(_ to: Double) {
        lastCommand = Date()
        run("window.__flimmer&&window.__flimmer.seek(\(max(0, to)))")
    }

    /// New labels for the bar at the top edge after the language changed.
    func applyLanguage() {
        run("window.__flimmerLeave&&window.__flimmerLeave.words(\(Lang.bar))")
        scripts()
    }

    /// Shows briefly which keys leave the app.
    func hint() { run("window.__flimmerLeave&&window.__flimmerLeave.hint()") }

    func enter() {
        web.pageZoom = isTv ? 1 : Settings.zoom
        inBackground = false
        box.isHidden = false
    }

    func leave() {
        if closed { return }
        inBackground = true
        // Music apps stay visible to the page (next to the window), otherwise the browser throttles them.
        box.isHidden = !info.music
        if !info.music {
            run("window.__flimmer&&window.__flimmer.leave()")
            web.pauseAllMediaPlayback(completionHandler: nil)      // players inside frames, too
        }
    }

    // Page fullscreen. WebKit puts it into its own window, so it has to go before leaving.
    var isFull: Bool { web != nil && web.fullscreenState != .notInFullscreen }
    func leaveFullscreen() async {
        guard isFull else { return }
        run("document.fullscreenElement&&document.exitFullscreen()")
        await until(2.5) { !self.isFull }
        if isFull {
            web?.closeAllMediaPresentations(completionHandler: nil)
            await until(2.5) { !self.isFull }
        }
        if isFull { Log.write("\(info.id): could not leave fullscreen, state \(web?.fullscreenState.rawValue ?? -1)") }
    }

    func key(_ name: String) {
        // From the controller: passed to the page as a key press
        let codes: [String: (UInt16, String)] = ["Enter": (36, "\r"), "Escape": (53, "\u{1b}"), "ArrowLeft": (123, "\u{F702}"), "ArrowRight": (124, "\u{F703}"), "ArrowDown": (125, "\u{F701}"), "ArrowUp": (126, "\u{F700}")]
        guard let (code, text) = codes[name], let w = web?.window else { return }
        for type in [NSEvent.EventType.keyDown, .keyUp] {
            if let e = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: name.hasPrefix("Arrow") ? [.function, .numericPad] : [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code) {
                if type == .keyDown { web.keyDown(with: e) } else { web.keyUp(with: e) }
            }
        }
    }

    func closePopup() { popup?.close(); popup = nil; if !box.isHidden { focus() } }
    override func close() { popup?.close(); popup = nil; super.close() }

    // Navigation ---------------------------------------------------------------------------

    override func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame, let h = navigationResponse.response as? HTTPURLResponse { httpStatus = h.statusCode }
        super.webView(webView, decidePolicyFor: navigationResponse, decisionHandler: decisionHandler)
    }
    override func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { ready = true }
    override func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { problem(error as NSError) }
    override func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { problem(error as NSError) }
    override func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Log.write("\(info.id): page crashed")
        failed("error.crashed")
    }

    private func problem(_ e: NSError) {
        guard e.domain == NSURLErrorDomain, e.code != NSURLErrorCancelled else { return }
        navError = "\(e.code)"
        Log.write("\(info.id): \(e.code) \(e.localizedDescription)")
        if ready { return }
        switch e.code {
        case NSURLErrorCannotFindHost, NSURLErrorNotConnectedToInternet, NSURLErrorCannotConnectToHost, NSURLErrorNetworkConnectionLost, NSURLErrorDNSLookupFailed:
            failed("error.unreachable")
        case NSURLErrorTimedOut: failed("error.timeout")
        case NSURLErrorServerCertificateHasBadDate, NSURLErrorServerCertificateUntrusted, NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid, NSURLErrorSecureConnectionFailed:
            failed("error.certificate")
        default: break
        }
    }

    // New windows: sign-ins (Google, Apple, Facebook ...) appear as a card above the app
    override func webView(_ webView: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        let url = a.request.url
        let blank = url == nil || url!.absoluteString == "" || url!.scheme == "about"
        if f.width != nil || f.height != nil || f.x != nil || blank, let host {
            popup?.close()
            c.userContentController = WKUserContentController()
            let p = PopupPane()
            popup = p
            p.open(c, in: host, agent: web.customUserAgent) { [weak self, weak p] in if let self, self.popup === p { self.closePopup() } }
            return p.web
        }
        guard let url, url.scheme == "https" || url.scheme == "http" else { return nil }
        if AppInfo.sameSite(url.host, web.url?.host) { web.load(a.request) }
        else if a.navigationType == .linkActivated { NSWorkspace.shared.open(url) }
        return nil
    }
    override func webViewDidClose(_ webView: WKWebView) { command(["t": "goHome"]) }
}

/// Sign-in window as a card above the app. Shows the address so you can see where you enter your password.
@MainActor final class PopupPane: WebPane {
    private let card = PaneView()
    private let address = NSTextField(labelWithString: "")
    private var watch: NSKeyValueObservation?
    private var done: () -> Void = {}

    func open(_ c: WKWebViewConfiguration, in root: NSView, agent: String?, done: @escaping () -> Void) {
        self.done = done
        let head: CGFloat = 44, w = min(560, root.bounds.width * 0.9), h = min(780, root.bounds.height * 0.9)
        card.z = 900_000
        card.frame = NSRect(x: (root.bounds.width - w) / 2, y: (root.bounds.height - h) / 2, width: w, height: h)
        card.autoresizingMask = [.minXMargin, .maxXMargin, .minYMargin, .maxYMargin]
        card.wantsLayer = true
        card.layer?.backgroundColor = NSColor(red: 27 / 255, green: 31 / 255, blue: 29 / 255, alpha: 1).cgColor
        card.layer?.cornerRadius = 12
        card.layer?.masksToBounds = true
        let hint = NSTextField(labelWithString: Lang.say("sys.escCloses"))
        for (l, color) in [(address, NSColor(white: 0.95, alpha: 1)), (hint, NSColor(white: 0.6, alpha: 1))] {
            l.font = .systemFont(ofSize: 13); l.textColor = color; l.lineBreakMode = .byTruncatingTail
            card.addSubview(l)
        }
        address.frame = NSRect(x: 16, y: 13, width: w * 0.65, height: 18)
        hint.alignment = .right
        hint.frame = NSRect(x: w - 136, y: 13, width: 120, height: 18)
        root.addSubview(card)
        let v = WKWebView(frame: .zero, configuration: c)
        v.customUserAgent = agent
        attach(v, in: card, frame: NSRect(x: 0, y: head, width: w, height: h - head))
        watch = v.observe(\.url, options: [.initial, .new]) { [weak self] v, _ in
            MainActor.assumeIsolated { self?.address.stringValue = v.url?.host ?? "" }
        }
        focus()
    }

    override func webViewDidClose(_ webView: WKWebView) { done() }
    override func webView(_ webView: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if a.request.url?.scheme == "https" { web.load(a.request) }
        return nil
    }
    override func close() { watch = nil; super.close(); card.removeFromSuperview() }
}
