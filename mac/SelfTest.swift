import Cocoa
import WebKit

/// Probelauf auf einem echten Mac (Flimmer --selftest ORDNER): bedient die App, öffnet Dienste
/// und legt Bilder und ein Protokoll ab. Läuft bei jedem Push auf GitHub.
@MainActor enum SelfTest {
    private static var checks: [Obj] = []
    private static var failed = false
    private static var dir = ""

    static func run(_ s: Stage, _ out: String) {
        dir = out
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
        Task {
            await steps(s)
            try? Data(toJson(checks).utf8).write(to: URL(fileURLWithPath: out + "/ergebnis.json"))
            try? FileManager.default.copyItem(atPath: Log.file.path, toPath: out + "/flimmer.log")
            exit(failed ? 1 : 0)
        }
    }

    private static func check(_ name: String, _ ok: Bool, _ info: Any? = nil, must: Bool = true) {
        if !ok, must { failed = true }
        let text = info.map { "\($0)" } ?? ""
        checks.append(["name": name, "ok": ok, "must": must, "info": text])
        print(ok ? "ok" : "XX", name, "|", text)
        try? Data(toJson(checks).utf8).write(to: URL(fileURLWithPath: dir + "/ergebnis.json"))
    }

    private static func shot(_ p: WebPane, _ name: String) async {
        guard let web = p.web, let image = try? await web.takeSnapshot(configuration: nil),
              let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { return check("Bild " + name, false, nil, must: false) }
        try? png.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
    }

    private static func screen(_ name: String) { _ = try? runTool("/usr/sbin/screencapture", "-x", "\(dir)/\(name)-schirm.png") }

    private static func press(_ s: Stage, _ code: UInt16, _ text: String = "", _ mods: NSEvent.ModifierFlags = [], type: NSEvent.EventType = .keyDown) {
        if let e = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: mods, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: s.window.windowNumber, context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: code) { NSApp.postEvent(e, atStart: false) }
    }
    private static func releaseControl(_ s: Stage) {
        if let c = CGEvent(keyboardEventSource: nil, virtualKey: 59, keyDown: false) { c.type = .flagsChanged; c.flags = []; if let e = NSEvent(cgEvent: c) { NSApp.postEvent(e, atStart: false) } }
    }

    private static func info(_ id: String, _ url: String, player: String = "", music: Bool = false, go: String = "") -> AppInfo {
        AppInfo(["id": id, "url": url, "nav": "web", "player": player, "music": music, "go": go])!
    }

    private static func steps(_ s: Stage) async {
        check("macOS", true, ProcessInfo.processInfo.operatingSystemVersionString)
        await pause(4)
        let tiles = await s.shell.ask("document.querySelectorAll('#row .tube').length") as? Int ?? 0
        check("Startbildschirm", tiles > 5, tiles)
        check("Schriften", await s.shell.yes("document.fonts.ready.then(()=>[...document.fonts].filter(f=>f.status==='loaded').length>1)"))
        check("Töne", true, await s.shell.ask("(()=>{const a=new AudioContext();return new Promise(r=>setTimeout(()=>r(a.state),400))})()"), must: false)
        await until(20) { Icons.stamp("netflix") > 0 && Icons.stamp("spotify") > 0 }
        check("Logos", Icons.stamp("netflix") > 0 && Icons.stamp("spotify") > 0)
        await pause(1)
        await shot(s.shell, "01-start"); screen("01-start")

        // Tastatur: Pfeil und Enter gehen an die Oberfläche
        press(s, 124, "\u{F703}", [.function, .numericPad])
        await pause(0.8)
        press(s, 36, "\r")
        await until(15) { s.current != nil }
        check("Enter öffnet Spotify", s.current?.info.id == "spotify", s.current?.info.id)
        await pause(6)
        screen("02-spotify")
        if let v = s.current {
            check("Skripte in der Seite", await v.yes("!!(window.__flimmer&&window.__flimmerLeave&&window.__flimmerNav)"), await v.ask("navigator.userAgent"))
            let eme = "Promise.all(['com.apple.fps.1_0','com.apple.fps','com.widevine.alpha'].map(k=>navigator.requestMediaKeySystemAccess(k,[{initDataTypes:['skd','sinf','cenc'],audioCapabilities:[{contentType:'audio/mp4;codecs=\"mp4a.40.2\"'}],videoCapabilities:[{contentType:'video/mp4;codecs=\"avc1.640028\"'}]}]).then(()=>k+' ja',e=>k+' nein'))).then(r=>r.join(', '))"
            check("Kopierschutz", true, await v.ask(eme), must: false)
        }
        s.toggleBar()
        await pause(1)
        check("Schnellmenü", s.barOpen)
        screen("03-schnellmenue"); await shot(s.bar, "03-schnellmenue")
        press(s, 1, "s", .command)
        await until(4) { s.current == nil }
        await pause(0.5)
        check("Befehl S geht zur Startseite, App bleibt offen", s.current == nil && s.apps["spotify"] != nil)
        if let v = s.apps["spotify"] { check("Spotify gilt im Hintergrund als sichtbar", await v.ask("document.visibilityState") as? String == "visible") }

        // Video klein weiterlaufen lassen
        let film = "(async()=>{document.body.innerHTML='<div style=\"transform:translateX(10px);overflow:hidden;contain:paint\"><p>Text daneben</p><div id=h style=\"position:relative;opacity:.99\"></div></div>';const c=document.createElement('canvas');c.width=1280;c.height=720;const g=c.getContext('2d');"
            + "setInterval(()=>{g.fillStyle='hsl('+Date.now()/30%360+' 70% 45%)';g.fillRect(0,0,1280,720);g.fillStyle='#fff';g.font='90px sans-serif';g.fillText('Testvideo '+(Date.now()/1000%100).toFixed(1),300,390)},40);"
            + "const v=document.createElement('video');v.style.cssText='width:90vw;height:70vh';v.srcObject=c.captureStream(25);h.append(v);await v.play();return v.readyState})()"
        s.open(info("archive", "https://example.com/"))
        await until(15) { s.current?.info.id == "archive" }
        guard let v = s.current else { return check("Testseite", false) }
        check("Testvideo", true, await v.ask(film), must: false)
        await pause(1.5)
        let wide = await v.ask("innerWidth") as? Int ?? 0
        press(s, 120)
        await until(5) { s.mini === v && s.current == nil }
        await pause(1.2)
        check("Mini-Player nach F2", s.mini === v && s.current == nil && v.box.frame.width < s.root.bounds.width / 2, v.box.frame)
        let state = await v.ask("(()=>{const r=document.querySelector('video').getBoundingClientRect();return [document.querySelector('video').paused,document.visibilityState,innerWidth,Math.round(r.width),Math.round(r.height),innerHeight,getComputedStyle(document.querySelector('p')).visibility].join(' ')})()") as? String ?? ""
        let bits = state.split(separator: " ")
        check("Video füllt den Mini-Player und läuft", bits.count == 7 && bits[0] == "false" && bits[1] == "visible" && abs((Int(bits[2]) ?? 0) - (Int(bits[3]) ?? 99)) < 3 && abs((Int(bits[4]) ?? 0) - (Int(bits[5]) ?? 99)) < 3 && bits[6] == "hidden", "\(state), vorher \(wide)")
        screen("04-mini")
        press(s, 49, " ")
        await pause(1)
        check("Leertaste pausiert das Video", await v.yes("document.querySelector('video').paused") && s.current == nil)
        press(s, 49, " ")
        await pause(0.8)
        _ = await v.ask("(async()=>{const a=document.querySelector('video'),b=document.createElement('video');b.style.cssText=a.style.cssText;b.srcObject=a.srcObject;a.replaceWith(b);await b.play();return 1})()")
        await pause(2.5)
        check("Mini-Player übersteht die nächste Folge", await v.yes("document.querySelector('video').hasAttribute('data-flimmer-film')") && s.mini === v)
        if let sp = s.apps["spotify"] {
            s.show(sp)
            await pause(1.5)
            check("Mini-Player über Spotify", s.mini === v && s.current === sp)
            screen("05-mini-spotify")
        }
        s.show(v)
        await pause(1)
        let still = await v.yes("document.querySelector('video').hasAttribute('data-flimmer-film')")
        check("Wieder groß", s.mini == nil && v.box.frame.width == s.root.bounds.width && !still, await v.ask("innerWidth"))
        _ = await v.ask("document.querySelector('video').pause()")

        // Vollbild der Seite und wieder zurück
        _ = await v.ask("document.querySelector('video').requestFullscreen().then(()=>1,e=>String(e))")
        await pause(3)
        let full = v.isFull
        screen("06-vollbild")
        let begin = Date()
        press(s, 120)
        await until(8) { s.current == nil }
        let took = Date().timeIntervalSince(begin)
        await pause(1.5)
        screen("06-nach-vollbild")
        check("Aus dem Vollbild zur Startseite", full && s.current == nil && !v.isFull, "Vollbild war \(full), jetzt Zustand \(v.web.fullscreenState.rawValue), Startseite \(s.current == nil), \(took) s, \(await v.ask("String(document.fullscreenElement)") ?? "")", must: false)

        // Schnell wechseln
        press(s, 48, "\t", .control)
        await pause(0.7)
        check("ctrl + Tab zeigt die offenen Apps", s.switching == 1 && !s.bar.box.isHidden, s.switching)
        screen("07-wechseln"); await shot(s.bar, "07-wechseln")
        releaseControl(s)
        await until(3) { s.current != nil }
        check("Loslassen wechselt zur letzten App", s.current === v, s.current?.info.id)
        s.closeApp("archive")
        s.closeApp("spotify")
        await pause(0.5)
        check("Schließen räumt auf", s.apps.isEmpty && s.current == nil)

        // Großes Cover mit erfundenem Songtext: Aussehen und Mitlaufen in WebKit
        s.shell.send(["t": "running", "mini": NSNull(), "apps": [["id": "spotify", "playing": true, "title": "Bis der Regen geht", "artist": "Nordlicht", "art": "", "pos": 9.0, "dur": 200, "seek": true] as Obj]])
        await pause(0.4)
        _ = await s.shell.ask("document.querySelector('#player .art').click()")
        s.shell.send(["t": "queue", "id": "spotify", "title": "Bis der Regen geht", "items": [["title": "Glasfaser", "artist": "Nordlicht", "art": ""], ["title": "Kleine Nacht", "artist": "Marlene Vogt", "art": ""]]])
        s.shell.send(["t": "lyrics", "id": "spotify", "title": "Bis der Regen geht", "synced": true, "by": "Beispieldienst", "lines": ["Der letzte Zug fährt ohne mich", "und in der Küche brennt noch Licht", "Ich zähl die Fenster gegenüber", "und keins davon erinnert sich", "Morgen ist nur ein Wort für später"].enumerated().map { [$0.offset * 4500, $0.element] as [Any] }])
        await pause(1.6)
        let words = await s.shell.ask("(()=>{const l=document.querySelector('#lyrics'),c=document.querySelector('#now .cover').getBoundingClientRect(),r=l.getBoundingClientRect();return [document.querySelector('#lyrics p.on')?.textContent,r.left>c.right,r.height>100,document.querySelector('#next button b').textContent,document.documentElement.scrollWidth<=innerWidth].join('|')})()") as? String ?? ""
        check("Songtext neben dem Cover", words == "Ich zähl die Fenster gegenüber|true|true|Glasfaser|true", words)
        await shot(s.shell, "08-songtext")
        press(s, 53, "\u{1b}")
        await pause(0.6)
        s.shell.send(["t": "init", "state": Settings.state ?? NSNull(), "env": ["version": Updater.version, "screens": 1, "intro": true] as Obj])
        await pause(1.3)
        screen("09-startanimation")
        await pause(2.2)
        check("Startanimation endet", await s.shell.yes("document.querySelector('#intro').hidden"))

        for (id, url, player) in [("netflix", "https://www.netflix.com/browse", "/watch/"), ("youtube", "https://www.youtube.com/", ""), ("twitch", "https://www.twitch.tv/", ""), ("disney", "https://www.disneyplus.com/", "/play/")] {
            s.open(info(id, url, player: player))
            await until(14) { s.current?.info.id == id }
            guard let a = s.current else { check(id, false, "nicht geöffnet", must: false); s.closeApp(id); continue }
            await pause(5)
            check(id, true, "\(a.httpStatus) \(a.navError) \(a.web.url?.absoluteString ?? "") \(await a.ask("document.title") ?? "")", must: false)
            await shot(a, "app-" + id)
            s.closeApp(id)
        }
        let u = await Updater.check()
        check("Update-Abfrage", u.state != "", "\(u.state) \(u.version)", must: false)
    }
}
