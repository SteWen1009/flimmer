import Cocoa
import WebKit

/// Test run on a real Mac (Flimmer --selftest FOLDER): operates the app, opens services
/// and stores pictures and a log. Runs on GitHub with every push.
@MainActor enum SelfTest {
    private static var checks: [Obj] = []
    private static var failed = false
    private static var dir = ""

    static func run(_ s: Stage, _ out: String) {
        dir = out
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
        Task {
            await steps(s)
            try? Data(toJson(checks).utf8).write(to: URL(fileURLWithPath: out + "/results.json"))
            try? FileManager.default.copyItem(atPath: Log.file.path, toPath: out + "/flimmer.log")
            exit(failed ? 1 : 0)
        }
    }

    private static func check(_ name: String, _ ok: Bool, _ info: Any? = nil, must: Bool = true) {
        if !ok, must { failed = true }
        let text = info.map { "\($0)" } ?? ""
        checks.append(["name": name, "ok": ok, "must": must, "info": text])
        print(ok ? "ok" : "XX", name, "|", text)
        try? Data(toJson(checks).utf8).write(to: URL(fileURLWithPath: dir + "/results.json"))
    }

    private static func shot(_ p: WebPane, _ name: String) async {
        guard let web = p.web, let image = try? await web.takeSnapshot(configuration: nil),
              let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { return check("Picture " + name, false, nil, must: false) }
        try? png.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
    }

    private static func screen(_ name: String) { _ = try? runTool("/usr/sbin/screencapture", "-x", "\(dir)/\(name)-screen.png") }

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
        check("Home screen", tiles > 5, tiles)
        check("Texts", Lang.say("settings") != "settings" && Lang.say("mac.move") != "mac.move", "\(Lang.current): \(Lang.say("settings")) | \(Lang.system.joined(separator: ", "))")
        check("Fonts", await s.shell.yes("document.fonts.ready.then(()=>[...document.fonts].filter(f=>f.status==='loaded').length>1)"))
        check("Sounds", true, await s.shell.ask("(()=>{const a=new AudioContext();return new Promise(r=>setTimeout(()=>r(a.state),400))})()"), must: false)
        await until(20) { Icons.stamp("netflix") > 0 && Icons.stamp("spotify") > 0 }
        check("Logos", Icons.stamp("netflix") > 0 && Icons.stamp("spotify") > 0)
        await pause(1)
        await shot(s.shell, "01-start"); screen("01-start")

        // Keyboard: arrow and Enter go to the interface
        press(s, 124, "\u{F703}", [.function, .numericPad])
        await pause(0.8)
        press(s, 36, "\r")
        await until(15) { s.current != nil }
        check("Enter opens Spotify", s.current?.info.id == "spotify", s.current?.info.id)
        await pause(6)
        screen("02-spotify")
        if let v = s.current {
            check("Scripts in the page", await v.yes("!!(window.__flimmer&&window.__flimmerLeave&&window.__flimmerNav)"), await v.ask("navigator.userAgent"))
            let eme = "Promise.all(['com.apple.fps.1_0','com.apple.fps','com.widevine.alpha'].map(k=>navigator.requestMediaKeySystemAccess(k,[{initDataTypes:['skd','sinf','cenc'],audioCapabilities:[{contentType:'audio/mp4;codecs=\"mp4a.40.2\"'}],videoCapabilities:[{contentType:'video/mp4;codecs=\"avc1.640028\"'}]}]).then(()=>k+' yes',e=>k+' no'))).then(r=>r.join(', '))"
            check("Copy protection", true, await v.ask(eme), must: false)
        }
        s.toggleBar()
        await pause(1)
        check("Quick menu", s.barOpen)
        screen("03-quick-menu"); await shot(s.bar, "03-quick-menu")
        press(s, 1, "s", .command)
        await until(4) { s.current == nil }
        await pause(0.5)
        check("Command S goes home, app stays open", s.current == nil && s.apps["spotify"] != nil)
        if let v = s.apps["spotify"] { check("Spotify counts as visible in the background", await v.ask("document.visibilityState") as? String == "visible") }

        // Keep a video playing in the mini player
        let film = "(async()=>{document.body.innerHTML='<div style=\"transform:translateX(10px);overflow:hidden;contain:paint\"><p>Text beside it</p><div id=h style=\"position:relative;opacity:.99\"></div></div>';const c=document.createElement('canvas');c.width=1280;c.height=720;const g=c.getContext('2d');"
            + "setInterval(()=>{g.fillStyle='hsl('+Date.now()/30%360+' 70% 45%)';g.fillRect(0,0,1280,720);g.fillStyle='#fff';g.font='90px sans-serif';g.fillText('Test video '+(Date.now()/1000%100).toFixed(1),300,390)},40);"
            + "const v=document.createElement('video');v.style.cssText='width:90vw;height:70vh';v.srcObject=c.captureStream(25);h.append(v);await v.play();return v.readyState})()"
        s.open(info("archive", "https://example.com/"))
        await until(15) { s.current?.info.id == "archive" }
        guard let v = s.current else { return check("Test page", false) }
        check("Test video", true, await v.ask(film), must: false)
        await pause(1.5)
        let wide = await v.ask("innerWidth") as? Int ?? 0
        press(s, 120)
        await until(5) { s.mini === v && s.current == nil }
        await pause(1.2)
        check("Mini player after F2", s.mini === v && s.current == nil && v.box.frame.width < s.root.bounds.width / 2, v.box.frame)
        let state = await v.ask("(()=>{const r=document.querySelector('video').getBoundingClientRect();return [document.querySelector('video').paused,document.visibilityState,innerWidth,Math.round(r.width),Math.round(r.height),innerHeight,getComputedStyle(document.querySelector('p')).visibility].join(' ')})()") as? String ?? ""
        let bits = state.split(separator: " ")
        check("Video fills the mini player and plays", bits.count == 7 && bits[0] == "false" && bits[1] == "visible" && abs((Int(bits[2]) ?? 0) - (Int(bits[3]) ?? 99)) < 3 && abs((Int(bits[4]) ?? 0) - (Int(bits[5]) ?? 99)) < 3 && bits[6] == "hidden", "\(state), before \(wide)")
        screen("04-mini")
        press(s, 49, " ")
        await pause(1)
        check("Space pauses the video", await v.yes("document.querySelector('video').paused") && s.current == nil)
        press(s, 49, " ")
        await pause(0.8)
        _ = await v.ask("(async()=>{const a=document.querySelector('video'),b=document.createElement('video');b.style.cssText=a.style.cssText;b.srcObject=a.srcObject;a.replaceWith(b);await b.play();return 1})()")
        await pause(2.5)
        check("Mini player survives the next episode", await v.yes("document.querySelector('video').hasAttribute('data-flimmer-film')") && s.mini === v)
        if let sp = s.apps["spotify"] {
            s.show(sp)
            await pause(1.5)
            check("Mini player above Spotify", s.mini === v && s.current === sp)
            screen("05-mini-spotify")
        }
        s.show(v)
        await pause(1)
        let still = await v.yes("document.querySelector('video').hasAttribute('data-flimmer-film')")
        check("Big again", s.mini == nil && v.box.frame.width == s.root.bounds.width && !still, await v.ask("innerWidth"))
        _ = await v.ask("document.querySelector('video').pause()")

        // Page fullscreen and back again
        _ = await v.ask("document.querySelector('video').requestFullscreen().then(()=>1,e=>String(e))")
        await pause(3)
        let full = v.isFull
        screen("06-fullscreen")
        let begin = Date()
        press(s, 120)
        await until(8) { s.current == nil }
        let took = Date().timeIntervalSince(begin)
        await pause(1.5)
        screen("06-after-fullscreen")
        check("From fullscreen to the home screen", full && s.current == nil && !v.isFull, "Fullscreen was \(full), now state \(v.web.fullscreenState.rawValue), home \(s.current == nil), \(took) s, \(await v.ask("String(document.fullscreenElement)") ?? "")", must: false)

        // Quick switch
        press(s, 48, "\t", .control)
        await pause(0.7)
        check("ctrl + Tab shows the open apps", s.switching == 1 && !s.bar.box.isHidden, s.switching)
        screen("07-switch"); await shot(s.bar, "07-switch")
        releaseControl(s)
        await until(3) { s.current != nil }
        check("Releasing switches to the last app", s.current === v, s.current?.info.id)
        s.closeApp("archive")
        s.closeApp("spotify")
        await pause(0.5)
        check("Closing cleans up", s.apps.isEmpty && s.current == nil)

        // Big cover with made-up lyrics: look and timing in WebKit
        s.shell.send(["t": "running", "mini": NSNull(), "apps": [["id": "spotify", "playing": true, "title": "Bis der Regen geht", "artist": "Nordlicht", "art": "", "pos": 9.0, "dur": 200, "seek": true] as Obj]])
        await pause(0.4)
        _ = await s.shell.ask("document.querySelector('#player .art').click()")
        s.shell.send(["t": "queue", "id": "spotify", "title": "Bis der Regen geht", "items": [["title": "Glasfaser", "artist": "Nordlicht", "art": ""], ["title": "Kleine Nacht", "artist": "Marlene Vogt", "art": ""]]])
        s.shell.send(["t": "lyrics", "id": "spotify", "title": "Bis der Regen geht", "synced": true, "by": "Beispieldienst", "lines": ["Der letzte Zug fährt ohne mich", "und in der Küche brennt noch Licht", "Ich zähl die Fenster gegenüber", "und keins davon erinnert sich", "Morgen ist nur ein Wort für später"].enumerated().map { [$0.offset * 4500, $0.element] as [Any] }])
        await pause(1.6)
        let words = await s.shell.ask("(()=>{const l=document.querySelector('#lyrics'),c=document.querySelector('#now .cover').getBoundingClientRect(),r=l.getBoundingClientRect();return [document.querySelector('#lyrics p.on')?.textContent,r.left>c.right,r.height>100,document.querySelector('#next button b').textContent,document.documentElement.scrollWidth<=innerWidth].join('|')})()") as? String ?? ""
        check("Lyrics next to the cover", words == "Ich zähl die Fenster gegenüber|true|true|Glasfaser|true", words)
        await shot(s.shell, "08-lyrics")
        press(s, 53, "\u{1b}")
        await pause(0.6)
        s.shell.send(["t": "init", "state": Settings.state ?? NSNull(), "env": ["version": Updater.version, "screens": 1, "intro": true] as Obj])
        await pause(1.3)
        screen("09-startup")
        await pause(2.2)
        check("Startup animation ends", await s.shell.yes("document.querySelector('#intro').hidden"))

        for (id, url, player) in [("netflix", "https://www.netflix.com/browse", "/watch/"), ("youtube", "https://www.youtube.com/", ""), ("twitch", "https://www.twitch.tv/", ""), ("disney", "https://www.disneyplus.com/", "/play/")] {
            s.open(info(id, url, player: player))
            await until(14) { s.current?.info.id == id }
            guard let a = s.current else { check(id, false, "not opened", must: false); s.closeApp(id); continue }
            await pause(5)
            check(id, true, "\(a.httpStatus) \(a.navError) \(a.web.url?.absoluteString ?? "") \(await a.ask("document.title") ?? "")", must: false)
            await shot(a, "app-" + id)
            s.closeApp(id)
        }
        let u = await Updater.check()
        check("Update check", u.state != "", "\(u.state) \(u.version)", must: false)
    }
}
