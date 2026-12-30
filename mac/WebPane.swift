import Cocoa
import WebKit

/// Ein Feld im Fenster. `z` bestimmt, was über wem liegt.
final class PaneView: NSView {
    var z = 0
    override var isFlipped: Bool { true }
}

/// Ein Browserfeld ohne jede Browser-Oberfläche.
@MainActor class WebPane: NSObject, WKNavigationDelegate, WKUIDelegate {
    let box = PaneView()
    private(set) var web: WKWebView!
    private(set) var closed = false

    /// Websites sehen Flimmer als Safari, sonst sperren manche Dienste die Wiedergabe.
    static let agent: String = {
        let safari = Bundle(url: URL(fileURLWithPath: "/Applications/Safari.app"))?.infoDictionary?["CFBundleShortVersionString"] as? String
        return "Version/\(safari ?? "18.5") Safari/605.1.15"
    }()

    static func configuration() -> WKWebViewConfiguration {
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .default()               // Anmeldungen bleiben erhalten
        c.mediaTypesRequiringUserActionForPlayback = []
        c.applicationNameForUserAgent = agent
        c.preferences.isElementFullscreenEnabled = true
        c.preferences.javaScriptCanOpenWindowsAutomatically = true
        if #available(macOS 14.0, *) { c.preferences.inactiveSchedulingPolicy = .none }   // Musik darf im Hintergrund nicht einschlafen
        return c
    }

    func create(in root: NSView, _ c: WKWebViewConfiguration) {
        c.userContentController.add(Messages(self), name: "flimmer")
        attach(WKWebView(frame: root.bounds, configuration: c), in: root, frame: root.bounds)
    }

    func attach(_ w: WKWebView, in root: NSView, frame: NSRect) {
        web = w
        box.frame = frame
        box.wantsLayer = true
        box.layer?.backgroundColor = NSColor.black.cgColor
        box.layer?.masksToBounds = true
        w.frame = box.bounds
        w.autoresizingMask = [.width, .height]
        w.navigationDelegate = self
        w.uiDelegate = self
        w.allowsBackForwardNavigationGestures = false
        w.allowsMagnification = false
        w.underPageBackgroundColor = .black
        w.setValue(false, forKey: "drawsBackground")
        box.addSubview(w)
        root.addSubview(box)
    }

    func receive(_ m: Obj) {}

    func focus() { if !closed, let web { web.window?.makeFirstResponder(web) } }

    func run(_ js: String) { if !closed { web?.evaluateJavaScript(js, completionHandler: nil) } }

    /// Führt ein Skript mit Rückgabewert aus, auch wenn es ein Versprechen liefert.
    func ask(_ js: String, timeout: Double = 5) async -> Any? {
        guard !closed, let web else { return nil }
        return await withCheckedContinuation { (done: CheckedContinuation<Any?, Never>) in
            var open = true
            let finish: (Any?) -> Void = { v in if open { open = false; done.resume(returning: v) } }
            web.callAsyncJavaScript("return await (\(js))", arguments: [:], in: nil, in: .page) { r in
                switch r {
                case .success(let v): finish(v)
                case .failure(let e): finish(nil); Log.write("Skript: \(e.localizedDescription) \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? "")")
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { finish(nil) }
        }
    }

    func yes(_ js: String, timeout: Double = 5) async -> Bool { (await ask(js, timeout: timeout) as? NSNumber)?.boolValue ?? false }

    func close() {
        if closed { return }
        closed = true
        web?.pauseAllMediaPlayback(completionHandler: nil)
        web?.stopLoading()
        web?.configuration.userContentController.removeAllScriptMessageHandlers()
        web?.navigationDelegate = nil
        web?.uiDelegate = nil
        web?.removeFromSuperview()
        box.removeFromSuperview()
        web = nil
    }

    // Navigation. Steht hier vollständig, weil Swift freiwillige Methoden sonst nur in dieser Klasse findet.
    static func isWeb(_ u: URL?) -> Bool { ["https", "http", "about", "blob", "data"].contains(u?.scheme?.lowercased() ?? "") }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(WebPane.isWeb(navigationAction.request.url) && !navigationAction.shouldPerformDownload ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {}
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {}
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {}
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {}
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }
    func webViewDidClose(_ webView: WKWebView) {}

    // Meldungsfenster der Seiten
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = frame.request.url?.host ?? "Flimmer"; a.informativeText = message; a.runModal(); completionHandler()
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = frame.request.url?.host ?? "Flimmer"; a.informativeText = message
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Abbrechen")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    // Kamera und Mikrofon braucht eine Fernseh-App nicht
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) { decisionHandler(.deny) }

    /// Der Browser hält seinen Empfänger fest, darum steht nur ein kleiner Vermittler dazwischen.
    private final class Messages: NSObject, WKScriptMessageHandler {
        weak var pane: WebPane?
        init(_ p: WebPane) { pane = p }
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let pane, message.webView === pane.web, message.frameInfo.isMainFrame, let m = message.body as? Obj else { return }
            pane.receive(m)
        }
    }
}

/// Startbildschirm und Schnellmenü: zeigen nur die mitgelieferten Seiten, nie etwas aus dem Netz.
@MainActor final class ShellPane: WebPane, WKURLSchemeHandler {
    var onMessage: ((Obj) -> Void)?

    func create(in root: NSView, page: String) {
        let c = WebPane.configuration()
        c.setURLSchemeHandler(self, forURLScheme: "flimmer")
        create(in: root, c)
        web.load(URLRequest(url: URL(string: "flimmer://app/\(page)")!))
    }

    override func receive(_ m: Obj) { onMessage?(m) }
    func send(_ m: Obj) { run("window.__recv&&window.__recv(\(toJson(m)))") }

    override func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.scheme == "flimmer" ? .allow : .cancel)
    }
    override func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { Log.write("Oberfläche neu geladen"); webView.reload() }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let path = String(url.path.drop(while: { $0 == "/" }))
        var data: Data?, type = "application/octet-stream"
        if path.hasPrefix("icon/") {
            data = Icons.read(String(path.dropFirst(5)))
            type = data.flatMap(Icons.mime) ?? type
        } else if !path.contains("..") {
            data = try? Data(contentsOf: Paths.resources.appendingPathComponent("ui/" + path))
            type = ["html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8", "js": "text/javascript; charset=utf-8", "woff2": "font/woff2"][(path as NSString).pathExtension] ?? type
        }
        let head = [
            "Content-Type": type, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*",
            "Content-Security-Policy": "default-src 'self' flimmer:; style-src 'self' flimmer: 'unsafe-inline'; img-src 'self' flimmer: https: data:",
        ]
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: head)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
