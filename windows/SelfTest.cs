using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Flimmer
{
    /// <summary>
    /// Probelauf auf echtem Windows (Flimmer.exe --selftest ORDNER): bedient die App,
    /// öffnet jeden Dienst und legt Bilder und ein Protokoll ab. Läuft bei jedem Push auf GitHub.
    /// </summary>
    internal static class SelfTest
    {
        private static MainForm form;
        private static string dir;
        private static readonly List<object> Checks = new List<object>();
        private static bool failed;

        internal static async void Run(MainForm f, string outDir)
        {
            form = f; dir = outDir;
            Directory.CreateDirectory(dir);
            try { await Steps(); }
            catch (Exception e) { Check("Ablauf", false, e.ToString()); }
            File.WriteAllText(Path.Combine(dir, "ergebnis.json"), Json.Write(Checks));
            if (File.Exists(Log.FilePath)) File.Copy(Log.FilePath, Path.Combine(dir, "flimmer.log"), true);
            Environment.ExitCode = failed ? 1 : 0;
            form.Close();
        }

        private static void Check(string name, bool ok, object info = null, bool must = true)
        {
            if (!ok && must) failed = true;
            Checks.Add(new { name, ok, must, info });
        }

        private static async Task<string> Eval(WebPane p, string js)
        {
            var args = new Dictionary<string, object> { ["expression"] = js, ["awaitPromise"] = true, ["returnByValue"] = true, ["userGesture"] = true };
            var r = Json.Read(await p.Core.CallDevToolsProtocolMethodAsync("Runtime.evaluate", Json.Write(args)));
            var v = r.Obj("result");
            return v != null && v.TryGetValue("value", out var x) ? Convert.ToString(x) : Json.Write(r);
        }

        private static async Task Shot(WebPane p, string name)
        {
            using (var s = File.Create(Path.Combine(dir, name + ".png")))
                await p.Core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, s);
        }

        /// <summary>Echtes Bildschirmfoto: zeigt, was wirklich über- und untereinander liegt.</summary>
        private static void Screenshot(string name)
        {
            try
            {
                var b = form.Bounds;
                using (var bmp = new Bitmap(b.Width, b.Height))
                using (var g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(b.Location, Point.Empty, b.Size);
                    bmp.Save(Path.Combine(dir, name + ".png"), ImageFormat.Png);
                }
            }
            catch (Exception e) { Check("Bildschirmfoto " + name, false, e.Message, false); }
        }

        private static async Task Until(Func<bool> done, int ms)
        {
            for (var t = 0; t < ms && !done(); t += 100) await Task.Delay(100);
        }

        /// <summary>Video läuft beim Verlassen klein weiter: erst mit eigenem Testvideo, dann mit einem echten Stream.</summary>
        private static async Task MiniPlayer(Dictionary<string, object>[] apps)
        {
            const string film = "(async()=>{document.body.innerHTML='';const c=document.createElement('canvas');c.width=1280;c.height=720;const g=c.getContext('2d');" +
                "setInterval(()=>{g.fillStyle='hsl('+Date.now()/30%360+' 70% 45%)';g.fillRect(0,0,1280,720);g.fillStyle='#fff';g.font='90px sans-serif';g.fillText('Testvideo '+(Date.now()/1000%100).toFixed(1),300,390)},40);" +
                "const v=document.createElement('video');v.style.cssText='width:90vw;height:80vh';v.srcObject=c.captureStream(25);document.body.append(v);await v.play();return v.readyState})()";
            var info = new AppInfo { Id = "archive", Url = "https://example.com/", Nav = "web", Player = "" };
            form.Open(info);
            await Until(() => form.Current != null, 15000);
            var v = form.Current;
            await Eval(v, film);
            await Task.Delay(1500);
            SendKeys.SendWait("{F2}");
            await Until(() => form.Mini == v, 5000);
            await Task.Delay(1500);
            Check("Mini-Player nach F2", form.Mini == v && form.Current == null && v.Panel.Width < form.ClientSize.Width / 2, v.Panel.Bounds.ToString());
            var t1 = await Eval(v, "document.querySelector('video').paused+' '+document.visibilityState+' '+(document.fullscreenElement||{}).tagName");
            Check("Video läuft im Mini-Player", t1 == "False visible VIDEO" || t1 == "false visible VIDEO", t1);
            Screenshot("20-mini-start-schirm");
            SendKeys.SendWait(" ");
            await Task.Delay(1000);
            t1 = await Eval(v, "String(document.querySelector('video').paused)");
            Check("Leertaste pausiert das Video", t1 == "true" && form.Current == null, t1);
            SendKeys.SendWait(" ");
            await Task.Delay(800);

            // Nächste Folge: Die Seite ersetzt ihr Videoelement
            await Eval(v, "(async()=>{const a=document.querySelector('video'),b=document.createElement('video');b.style.cssText=a.style.cssText;b.srcObject=a.srcObject;a.replaceWith(b);await b.play();return 1})()");
            await Task.Delay(2500);
            t1 = await Eval(v, "(document.fullscreenElement||{}).tagName+' '+document.querySelector('video').paused");
            Check("Mini-Player übersteht die nächste Folge", form.Mini == v && t1 == "VIDEO false", t1);
            Check("Startbildschirm hat wieder den Fokus", form.Current == null && (await Eval(form.Shell, "String(document.hasFocus())")) == "true");

            // Über Spotify bleibt es in der Ecke
            var sp = apps.First(x => x.Str("id") == "spotify");
            form.Open(new AppInfo { Id = "spotify", Url = sp.Str("url"), Nav = "web", Player = "", Music = true });
            await Until(() => form.Current != null, 15000);
            await Task.Delay(4000);
            Check("Mini-Player über Spotify", form.Mini == v && form.Current.Info.Id == "spotify");
            Screenshot("21-mini-spotify-schirm");

            // Spotify-Suche ohne Neuladen
            await Eval(form.Current, "window.__marke=1;1");
            await form.Current.GoAsync("https://open.spotify.com/search/linkin%20park");
            await Task.Delay(3500);
            var soft = await Eval(form.Current, "String(window.__marke)+' '+location.pathname+' '+/linkin/i.test(document.querySelector('main').textContent)");
            Check("Spotify-Suche ohne Unterbrechung", soft == "1 /search/linkin%20park true", soft, false);
            await Shot(form.Current, "22-spotify-suche");
            form.Home();
            await Task.Delay(1000);
            Check("Mini-Player bleibt am Startbildschirm", form.Mini == v);

            // Mausklick aufs kleine Video
            var r = v.Panel.RectangleToScreen(v.Panel.ClientRectangle);
            Native.Click(r.X + r.Width / 2, r.Y + r.Height / 2);
            await Task.Delay(1500);
            var t2 = await Eval(v, "String(document.fullscreenElement)+' '+document.querySelector('video').paused");
            Check("Klick macht wieder groß", form.Current == v && form.Mini == null && v.Panel.Width == form.ClientSize.Width && t2 == "null false", t2);
            Screenshot("23-wieder-gross-schirm");
            form.Home();
            await Until(() => form.Mini == v, 5000);
            form.CloseApp("archive");
            await Task.Delay(400);
            Check("Schließen beendet den Mini-Player", form.Mini == null);

            // Strg + Tab: halten zeigt die Auswahl, loslassen wechselt, kurz antippen geht zurück
            form.Open(new AppInfo { Id = "archive", Url = "https://example.com/", Nav = "web", Player = "" });
            await Until(() => form.Current != null && form.Current.Info.Id == "archive", 15000);
            await Task.Delay(800);
            Native.Hold(0x11, true); Native.Hold(9, true); Native.Hold(9, false);
            await Task.Delay(700);
            Check("Strg + Tab zeigt die offenen Apps", form.SwitchShown && form.Current.Info.Id == "archive");
            Screenshot("25-wechseln-schirm");
            Native.Hold(9, true); Native.Hold(9, false);
            await Task.Delay(300);
            Screenshot("26-wechseln-schirm");
            Native.Hold(0x11, false);
            await Task.Delay(900);
            Check("Loslassen wechselt zur gewählten App", !form.SwitchShown && form.Current?.Info.Id == "spotify", form.Current?.Info.Id ?? "Startseite");
            Native.Hold(0x11, true); Native.Hold(9, true); Native.Hold(9, false); Native.Hold(0x11, false);
            await Task.Delay(900);
            Check("Kurz antippen wechselt zur vorigen App", !form.SwitchShown && form.Current?.Info.Id == "archive", form.Current?.Info.Id ?? "Startseite");
            form.CloseApp("archive");
            form.CloseApp("spotify");

            // Echter Stream
            var tw = apps.First(x => x.Str("id") == "twitch");
            form.Open(new AppInfo { Id = "twitch", Url = tw.Str("url"), Go = "https://www.twitch.tv/directory/all", Nav = "web", Player = "" });
            await Until(() => form.Current != null, 15000);
            await Task.Delay(6000);
            var channel = await Eval(form.Current, "(document.querySelector('a[data-a-target=preview-card-image-link]')||{}).href||''");
            if (channel.StartsWith("https://www.twitch.tv/"))
            {
                var stream = form.Current;
                await stream.GoAsync(channel);
                await Task.Delay(12000);
                await Eval(stream, "document.querySelectorAll('video').forEach(v=>{v.muted=false;v.play()});1");
                await Task.Delay(1500);
                form.Home();
                await Until(() => form.Mini != null, 5000);
                await Task.Delay(2500);
                Check("Twitch im Mini-Player", form.Mini == stream, channel + " " + stream.Title, false);
                Screenshot("24-mini-twitch-schirm");
            }
            else Check("Twitch im Mini-Player", false, "kein Stream gefunden: " + channel, false);
            form.CloseApp("twitch");
            form.Home();
        }

        /// <summary>Führt jede Suchadresse wirklich zu Treffern?</summary>
        private static async Task Searches(Dictionary<string, object>[] apps, params string[] only)
        {
            foreach (var a in apps.Where(x => x.Str("search") != "" && (only.Contains(x.Str("id")) || only.Contains("alle"))))
            {
                var id = a.Str("id");
                var word = new[] { "music", "audio" }.Contains(a.Str("cat")) ? "queen" : new[] { "tv" }.Contains(a.Str("cat")) ? "wien" : "star";
                var url = a.Str("webUrl") != "" ? a.Str("webUrl") : a.Str("url");
                form.Open(new AppInfo { Id = id, Url = url, Go = a.Str("search").Replace("{q}", word), Fill = a.Str("search").Contains("{q}") ? "" : word, Nav = "web", Player = a.Str("player"), Music = a.Bool("music") });
                await Until(() => form.Current != null && form.Current.Info.Id == id, 14000);
                var v = form.Current;
                if (v == null) { Check("Suche " + id, false, "nicht geöffnet", false); form.CloseApp(id); continue; }
                await Task.Delay(5000);
                var found = await Eval(v, "(()=>{const t=document.body.innerText,m=t.toLowerCase().split('" + word + "').length-1;return m+' Treffer, '+[...document.querySelectorAll('input')].some(i=>i.value.toLowerCase()==='" + word + "')+', '+document.title.slice(0,60)+' | '+t.replace(/\\s+/g,' ').slice(0,160)})()");
                Check("Suche " + id, true, v.HttpStatus + " " + v.Core.Source + " | " + found, false);
                await Shot(v, "suche-" + id);
                form.CloseApp(id);
                await Task.Delay(200);
            }
        }

        private static async Task Steps()
        {
            Check("WebView2", true, Browser.Env.BrowserVersionString);
            var catalog = Json.Read("{\"a\":" + await Eval(form.Shell, "import('./catalog.js').then(m=>JSON.stringify(m.CATALOG))") + "}");
            var apps = ((object[])catalog["a"]).Cast<Dictionary<string, object>>().ToArray();
            Check("App-Katalog", apps.Length > 20, apps.Length);

            if (Environment.GetEnvironmentVariable("FLIMMER_TEIL") is string part && part != "")
            {
                await Task.Delay(3000);
                if (part == "mini") await MiniPlayer(apps); else await Searches(apps, part.Split(','));
                return;
            }
            await Task.Delay(1500);
            await Until(() => Icons.Stamp("netflix") > 0 && Icons.Stamp("spotify") > 0 && Icons.Stamp("twitch") > 0, 25000);
            await Task.Delay(1500);
            await Shot(form.Shell, "01-start");
            Screenshot("01-start-schirm");

            // Tastatur: nach rechts, dann mit Enter öffnen
            form.Shell.PressKey("ArrowRight");
            await Task.Delay(900);
            await Shot(form.Shell, "02-rechts");
            form.Shell.PressKey("Enter");
            await Until(() => form.Current != null, 15000);
            Check("Enter öffnet Spotify", form.Current?.Info.Id == "spotify", form.Current?.Info.Id);
            await Task.Delay(6000);
            Screenshot("03-spotify-schirm");

            form.ToggleBar();
            await Task.Delay(900);
            Check("Schnellmenü offen", form.BarOpen);
            Screenshot("04-schnellmenue-schirm");
            await Shot(form.Bar, "04-schnellmenue");
            form.Home();
            await Task.Delay(900);
            Check("Zurück am Startbildschirm", form.Current == null && form.Apps.ContainsKey("spotify"));
            Screenshot("05-zurueck-schirm");

            // Echte Tasten über Windows: F2 lässt die App offen, F4 macht sie zu
            form.Shell.PressKey("Enter");
            await Until(() => form.Current != null, 15000);
            await Task.Delay(800);
            Screenshot("05b-hinweis-schirm");
            form.Activate();
            Native.SetForegroundWindow(form.Handle);
            await Task.Delay(400);
            SendKeys.SendWait("{F2}");
            await Task.Delay(1000);
            Check("F2 geht zur Startseite, App bleibt offen", form.Current == null && form.Apps.ContainsKey("spotify"));
            form.Shell.PressKey("Enter");
            await Until(() => form.Current != null, 15000);
            await Task.Delay(800);
            SendKeys.SendWait("{F1}");
            await Task.Delay(800);
            Check("F1 öffnet das Schnellmenü", form.BarOpen);
            SendKeys.SendWait("{F4}");
            await Task.Delay(1000);
            Check("F4 schließt die App", form.Current == null && !form.Apps.ContainsKey("spotify"));

            // Eigenständige Windows-App (Apple TV gibt es auf dem Testrechner nicht, der Editor tut es auch)
            Check("Suche nach Store-Apps", ExternalApp.Find("AppleInc.AppleTVWin_") == null && ExternalApp.Find("Microsoft.") != null, ExternalApp.Find("Microsoft."), false);
            var editor = new AppInfo { Id = "appletv", Url = "https://tv.apple.com/", Nav = "web", Player = "", Native = "x" };
            form.OpenExternal(editor, () => System.Diagnostics.Process.Start("notepad.exe").Id);
            await Until(() => form.External != null && form.External.InFront, 20000);
            await Task.Delay(900);
            Check("Windows-App liegt vorne", form.External != null && form.External.InFront);
            Screenshot("05c-windows-app-schirm");
            SendKeys.SendWait("{F2}");
            await Task.Delay(1000);
            Check("F2 holt Flimmer zurück, App bleibt offen", form.External != null && !form.External.InFront && Form.ActiveForm == form);
            Screenshot("05d-zurueck-schirm");
            form.OpenExternal(editor);
            await Task.Delay(1000);
            Check("Nochmal öffnen holt sie nach vorne", form.External != null && form.External.InFront);
            SendKeys.SendWait("{F4}");
            await Until(() => form.External == null, 5000);
            await Task.Delay(500);
            Check("F4 schließt die Windows-App", form.External == null && Form.ActiveForm == form);

            // Alle Apps ansehen, damit auch deren Icons geladen werden
            await Eval(form.Shell, "document.querySelector('#row .tube:last-child').click()");
            await Task.Delay(45000);
            await Shot(form.Shell, "06-alle-apps");
            await Eval(form.Shell, "document.querySelector('#apps .scroll').scrollTop=innerHeight*1.1");
            await Task.Delay(700);
            await Shot(form.Shell, "07-alle-apps");
            await Eval(form.Shell, "document.querySelector('#apps .scroll').scrollTop=innerHeight*2.2");
            await Task.Delay(700);
            await Shot(form.Shell, "08-alle-apps");
            Check("Icons", apps.All(a => Icons.Stamp(a.Str("id")) > 0), string.Join(", ", apps.Where(a => Icons.Stamp(a.Str("id")) == 0).Select(a => a.Str("id"))), false);
            form.Home();

            await MiniPlayer(apps);
            await Searches(apps, "netflix", "youtube", "spotify", "joyn", "paramount");

            // Nur die wichtigsten, sonst dauert der Lauf ewig. Alle: Umgebungsvariable FLIMMER_ALLE setzen.
            var main = new[] { "netflix", "spotify", "youtube", "twitch", "disney", "prime", "orfon", "joyn", "pluto" };
            foreach (var a in apps.Where(x => main.Contains(x.Str("id")) || Environment.GetEnvironmentVariable("FLIMMER_ALLE") != null))
            {
                var id = a.Str("id");
                var info = new AppInfo { Id = id, Url = a.Str("url"), Nav = a.Str("nav") == "" ? "web" : a.Str("nav"), Player = a.Str("player"), Music = a.Bool("music") };
                form.Open(info);
                await Until(() => form.Current != null && form.Current.Info.Id == id, 14000);
                var v = form.Current;
                if (v == null) { Check(id, false, "nicht geöffnet", false); form.CloseApp(id); continue; }
                await Task.Delay(id == "youtube" ? 9000 : 4000);
                var url = v.Core.Source;
                await Shot(v, "app-" + id);
                var deep = new[] { "netflix", "spotify", "twitch", "disney", "prime", "hbomax", "orfon", "joyn", "pluto", "mubi" }.Contains(id);
                if (!deep) { }
                else if (!v.IsTv)
                {
                    v.PressKey("ArrowDown"); await Task.Delay(500);
                    v.PressKey("ArrowRight"); await Task.Delay(500);
                    v.PressKey("ArrowDown"); await Task.Delay(900);
                    await Shot(v, "app-" + id + "-pfeile");
                }
                else { v.PressKey("ArrowRight"); await Task.Delay(700); v.PressKey("ArrowDown"); await Task.Delay(900); await Shot(v, "app-" + id + "-pfeile"); }
                var state = await Eval(v, "JSON.stringify({title:document.title,flimmer:!!window.__flimmer,nav:!!window.__flimmerNav,focus:(document.activeElement&&document.activeElement.tagName)+' '+String(document.activeElement&&(document.activeElement.getAttribute('aria-label')||document.activeElement.textContent)||'').trim().slice(0,60),ua:navigator.userAgent.slice(0,90)})");
                var links = Icons.Stamp(id) > 0 ? "" : await Eval(v, "[...document.querySelectorAll('link[rel*=icon],link[rel=manifest]')].map(l=>l.rel+' '+l.sizes+' '+l.href).join(' | ')");
                Check(id, true, new { url, state, icon = Icons.Stamp(id) > 0, http = v.HttpStatus, error = v.NavError, links }, false);
                if (id == "netflix" || id == "spotify")
                {
                    const string eme = "Promise.all(['com.widevine.alpha','com.microsoft.playready','com.microsoft.playready.recommendation'].map(k=>navigator.requestMediaKeySystemAccess(k,[{initDataTypes:['cenc'],audioCapabilities:[{contentType:'audio/mp4;codecs=\"mp4a.40.2\"'}],videoCapabilities:[{contentType:'video/mp4;codecs=\"avc1.640028\"'}]}]).then(()=>k+' ja',e=>k+' nein'))).then(r=>r.join(', '))";
                    var drm = await Eval(v, eme);
                    Check("Kopierschutz " + id, drm.Contains("widevine.alpha ja"), drm, false);
                }
                form.CloseApp(id);
                await Task.Delay(300);
            }

            // Musik im Hintergrund: Die Seite muss sichtbar gelten und ungebremst weiterlaufen
            AppInfo Info(string id, string nav, string url = null)
            {
                var a = apps.First(x => x.Str("id") == id);
                return new AppInfo { Id = id, Url = url ?? a.Str("url"), Nav = nav, Player = a.Str("player"), Music = a.Bool("music") };
            }
            form.Open(Info("spotify", "web"));
            await Until(() => form.Current != null, 15000);
            var music = form.Current;
            await Eval(music, "window.__takt=0;setInterval(()=>window.__takt++,100);window.__weg=0;document.addEventListener('visibilitychange',()=>window.__weg++);1");
            form.Home();
            await Task.Delay(45000);
            var beat = await Eval(music, "document.visibilityState+' '+window.__takt+' '+window.__weg");
            var bits = beat.Split(' ');
            Check("Spotify läuft im Hintergrund ungebremst", bits[0] == "visible" && int.Parse(bits[1]) > 380 && bits[2] == "0", beat);
            Screenshot("80-start-mit-spotify-schirm");
            form.CloseApp("spotify");

            // Verschiedene Fensterformen
            var full = form.Bounds;
            foreach (var size in new[] { new Size(480, 760), new Size(720, 1280), new Size(1280, 1400), new Size(1600, 900) })
            {
                var name = size.Width + "x" + size.Height;
                form.Bounds = new Rectangle(0, 0, size.Width, size.Height);
                await Task.Delay(700);
                await Shot(form.Shell, "81-start-" + name);
                form.Open(Info("youtube", "web", "https://www.youtube.com/"));
                await Until(() => form.Current != null, 15000);
                await Task.Delay(4000);
                form.ToggleBar();
                await Task.Delay(900);
                await Shot(form.Current, "82-youtube-seite-" + name);
                if (size.Width == 1600)
                {
                    form.ToggleBar();
                    form.Current.Core.Navigate("https://www.youtube.com/results?search_query=blender+open+movie");
                    await Task.Delay(6000);
                    foreach (var k in new[] { "ArrowDown", "ArrowDown", "ArrowRight" }) { form.Current.PressKey(k); await Task.Delay(600); }
                    await Shot(form.Current, "85-youtube-pfeile");
                    form.ToggleBar();
                    await Task.Delay(600);
                }
                await Shot(form.Bar, "83-menue-" + name);
                form.CloseApp("youtube");
                form.Open(Info("youtube", "tv"));
                await Until(() => form.Current != null, 15000);
                await Task.Delay(7000);
                await Task.Delay(500);
                await Shot(form.Current, "84-youtube-tv-" + name);
                form.CloseApp("youtube");
            }
            form.Bounds = full;

            var update = await Updater.CheckAsync();
            Check("Update-Abfrage", update.State != "", update.State + " " + update.Version, false);
        }
    }
}
