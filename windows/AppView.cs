using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Flimmer
{
    internal sealed class AppInfo
    {
        internal string Id, Url, Nav, Player, Native, Go = "", Fill = "";
        internal bool Music, Hint;

        internal static AppInfo From(Dictionary<string, object> d)
        {
            var i = new AppInfo { Id = d.Str("id"), Url = d.Str("url"), Nav = d.Str("nav"), Player = d.Str("player"), Native = d.Str("native"), Music = d.Bool("music"), Hint = d.Bool("hint") };
            var ok = i.Id != "" && Uri.TryCreate(i.Url, UriKind.Absolute, out var u) && (u.Scheme == "https" || u.Scheme == "http");
            // Suchergebnisse: nur auf der Seite des Dienstes selbst
            var go = d.Str("go");
            if (ok && go != "" && Uri.TryCreate(go, UriKind.Absolute, out var g) && g.Scheme == "https" && AppView.SameSite(g.Host, new Uri(i.Url).Host)) { i.Go = go; i.Fill = d.Str("fill"); }
            return ok ? i : null;
        }
    }

    /// <summary>Eine geöffnete App: Netflix, Spotify und so weiter.</summary>
    internal sealed class AppView : WebPane
    {
        // YouTube liefert die Fernseh-Ansicht nur an Geräte, die sich wie ein Fernseher melden.
        // Aufbau der Kennung wie bei Cobalt, dem Browser der TV-Apps.
        private const string TvAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Cobalt/27.lts.3.1040976-gold (unlike Gecko) " +
            "v8/13.8.258.54-jit gles Starboard/18, Flimmer_DESKTOP_x8664_2026/1.0 (Flimmer, Windows) at.wenzi.flimmer/1.0";
        private const string TvAgentData = "{\"brands\":[{\"brand\":\"Flimmer\",\"version\":\"27\"}],\"fullVersionList\":[{\"brand\":\"Flimmer\",\"version\":\"27.lts.3\"}]," +
            "\"fullVersion\":\"27.lts.3\",\"platform\":\"Starboard\",\"platformVersion\":\"\",\"architecture\":\"x86\",\"model\":\"\",\"mobile\":false,\"bitness\":\"64\",\"wow64\":false}";

        internal readonly AppInfo Info;
        internal bool Playing { get; private set; }
        internal string Title { get; private set; } = "";
        internal string Artist { get; private set; } = "";
        internal string Art { get; private set; } = "";
        /// <summary>Stelle im Lied oder Video, rechnet seit der letzten Meldung der Seite weiter.</summary>
        internal double Position => position + (Playing ? (DateTime.UtcNow - positionAt).TotalSeconds : 0);
        private double position;
        private DateTime positionAt = DateTime.UtcNow;
        internal int Duration { get; private set; }
        internal bool Seek { get; private set; }
        internal int HttpStatus { get; private set; }
        internal string NavError { get; private set; } = "";
        private DateTime lastCommand = DateTime.MinValue;
        private bool inBackground;
        internal bool Editing { get; private set; }
        internal bool IsTv => Info.Nav == "tv";
        internal PopupPane Popup { get; private set; }

        internal Action Changed;
        internal Action<string> Failed;
        internal Action AudioStarted;
        internal Action MusicStarted;
        private readonly List<CoreWebView2Frame> frames = new List<CoreWebView2Frame>();
        internal Action<Dictionary<string, object>> Command;
        /// <summary>Songtext und Warteschlange, gehen unverändert an die Oberfläche.</summary>
        internal Action<Dictionary<string, object>> Relay;

        private TaskCompletionSource<bool> ready = new TaskCompletionSource<bool>();
        internal Task Ready => ready.Task;
        private Control host;
        private string navScript;

        internal AppView(AppInfo info) { Info = info; }

        internal async Task StartAsync(Control parent)
        {
            host = parent;
            await CreateAsync(parent);
            if (Disposed) return;

            await Core.AddScriptToExecuteOnDocumentCreatedAsync(Resources.Text("inject/media.js").Replace("/*PLAYER*/", PlayerPath));
            await Core.AddScriptToExecuteOnDocumentCreatedAsync(Resources.Text("inject/leave.js"));
            if (Info.Id == "spotify") await Core.AddScriptToExecuteOnDocumentCreatedAsync(Resources.Text("inject/spotify.js"));
            if (IsTv)
            {
                Core.Settings.UserAgent = TvAgent;
                await Core.CallDevToolsProtocolMethodAsync("Emulation.setUserAgentOverride",
                    "{\"userAgent\":" + Json.Write(TvAgent) + ",\"userAgentMetadata\":" + TvAgentData + "}");
                await Core.AddScriptToExecuteOnDocumentCreatedAsync(Resources.Text("inject/tv.js"));
                Core.Settings.IsZoomControlEnabled = false;
            }
            else await ApplyArrowsAsync();

            Core.WebMessageReceived += (s, e) =>
            {
                Dictionary<string, object> m;
                try { m = Json.Read(e.WebMessageAsJson); } catch (ArgumentException) { return; }
                if (m != null) Receive(m);
            };
            Core.IsDocumentPlayingAudioChanged += (s, e) =>
            {
                if (Core.IsDocumentPlayingAudio) AudioStarted?.Invoke();
                Changed?.Invoke();
            };
            Core.DOMContentLoaded += async (s, e) => { await Task.Delay(500); ready.TrySetResult(true); };
            Core.NavigationCompleted += (s, e) => Completed(e);
            Core.NewWindowRequested += NewWindow;
            Core.WindowCloseRequested += (s, e) => Command?.Invoke(new Dictionary<string, object> { ["t"] = "goHome" });
            Core.PermissionRequested += (s, e) =>
            {
                // Keine Browser-Rückfragen: Wiedergabe ist erlaubt, alles andere braucht eine Fernseh-App nicht.
                var fine = e.PermissionKind == CoreWebView2PermissionKind.Autoplay || e.PermissionKind == CoreWebView2PermissionKind.UnknownPermission;
                e.State = fine ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
                e.Handled = true;
            };
            Core.DownloadStarting += (s, e) => { e.Cancel = true; e.Handled = true; };
            Core.LaunchingExternalUriScheme += (s, e) => e.Cancel = true;
            Core.ProcessFailed += (s, e) =>
            {
                Log.Write(Info.Id + ": " + e.ProcessFailedKind + " " + e.Reason);
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) Failed?.Invoke("ist abgestürzt. Öffne es einfach nochmal.");
            };
            Core.FrameCreated += (s, e) =>
            {
                frames.Add(e.Frame);
                e.Frame.Destroyed += (x, y) => frames.Remove((CoreWebView2Frame)x);
            };
            Core.Navigate(Info.Go != "" ? Info.Go : Info.Url);
        }

        /// <summary>Führt ein Skript mit Rückgabewert aus. Zählt als Klick, sonst erlaubt der Browser kein Vollbild.</summary>
        private async Task<bool> AskAsync(string script)
        {
            if (Core == null || Disposed) return false;
            try
            {
                var r = Json.Read(await Core.CallDevToolsProtocolMethodAsync("Runtime.evaluate", Json.Write(new Dictionary<string, object>
                {
                    ["expression"] = script, ["userGesture"] = true, ["awaitPromise"] = true, ["returnByValue"] = true,
                })));
                return r.Obj("result").Bool("value");
            }
            catch (Exception) when (Disposed) { return false; }   // App wurde inzwischen geschlossen
        }

        internal Task<bool> FillAsync(string text) => AskAsync("window.__flimmer?window.__flimmer.fill(" + Json.Write(text) + "):false");
        internal Task<bool> CanMiniAsync() => AskAsync("!!(window.__flimmer&&window.__flimmer.canMini())");
        internal Task<bool> MiniAsync(bool on) => AskAsync("window.__flimmer?window.__flimmer.mini(" + (on ? "true" : "false") + "):false");

        /// <summary>Öffnet eine andere Seite der laufenden App, bei Spotify ohne die Musik zu unterbrechen.</summary>
        internal async Task GoAsync(string url)
        {
            if (Info.Id == "spotify" && Core.Source.StartsWith("https://open.spotify.com/", StringComparison.Ordinal)
                && await AskAsync("window.__flimmer?window.__flimmer.route(" + Json.Write(new Uri(url).PathAndQuery) + "):false")) return;
            ready = new TaskCompletionSource<bool>();
            Core.Navigate(url);
            await Task.WhenAny(ready.Task, Task.Delay(7000));
        }

        private string PlayerPath => Info.Player.Replace("\\", "").Replace("'", "");

        internal async Task ApplyArrowsAsync()
        {
            if (IsTv || Core == null || Disposed) return;
            if (navScript != null) Core.RemoveScriptToExecuteOnDocumentCreated(navScript);
            navScript = null;
            await Core.ExecuteScriptAsync("window.__flimmerNavOff=" + (Settings.Arrows ? "false" : "true"));
            if (!Settings.Arrows) return;
            navScript = await Core.AddScriptToExecuteOnDocumentCreatedAsync(Resources.Text("inject/nav.js").Replace("/*PLAYER*/", PlayerPath));
        }

        private void Receive(Dictionary<string, object> m)
        {
            switch (m.Str("t"))
            {
                case "media":
                    if (Info.Music && Playing && !m.Bool("playing") && (DateTime.UtcNow - lastCommand).TotalSeconds > 5 && inBackground)
                        Log.Write(Info.Id + " hat pausiert, ohne dass Flimmer es wollte. Sichtbar: " + Controller.IsVisible);
                    var started = Info.Music && !Playing && m.Bool("playing");
                    Playing = m.Bool("playing");
                    position = Math.Max(0, m.Num("pos", 0));
                    positionAt = DateTime.UtcNow;
                    Duration = (int)Math.Max(0, Math.Min(360000, m.Num("dur", 0)));
                    Seek = m.Bool("seek");
                    Title = Cut(m.Str("title"), 200);
                    Artist = Cut(m.Str("artist"), 200);
                    Art = m.Str("art").StartsWith("https://", StringComparison.Ordinal) ? Cut(m.Str("art"), 1000) : "";
                    Changed?.Invoke();
                    if (started) MusicStarted?.Invoke();
                    break;
                case "editing": Editing = m.Bool("on"); break;
                case "log": Log.Write(Info.Id + ": " + Cut(m.Str("text"), 300)); break;
                case "lyrics":
                case "queue": m["id"] = Info.Id; Relay?.Invoke(m); break;
                case "back":
                case "goHome":
                case "closeMe":
                case "menu":
                case "miniOpen":
                case "miniClose":
                case "miniLost":
                case "sound":
                case "pad": Command?.Invoke(m); break;
            }
        }

        private static string Cut(string s, int n) => s.Length > n ? s.Substring(0, n) : s;

        private void Completed(CoreWebView2NavigationCompletedEventArgs e)
        {
            HttpStatus = e.HttpStatusCode;
            if (!e.IsSuccess) NavError = e.WebErrorStatus.ToString();
            if (e.IsSuccess || e.HttpStatusCode >= 400) { ready.TrySetResult(true); return; }
            Log.Write(Info.Id + ": " + e.WebErrorStatus);
            string text;
            switch (e.WebErrorStatus)
            {
                case CoreWebView2WebErrorStatus.HostNameNotResolved:
                case CoreWebView2WebErrorStatus.Disconnected:
                case CoreWebView2WebErrorStatus.CannotConnect:
                case CoreWebView2WebErrorStatus.ServerUnreachable:
                    text = "ist gerade nicht erreichbar. Prüf deine Internetverbindung."; break;
                case CoreWebView2WebErrorStatus.Timeout:
                    text = "antwortet nicht. Probier es gleich nochmal."; break;
                case CoreWebView2WebErrorStatus.CertificateCommonNameIsIncorrect:
                case CoreWebView2WebErrorStatus.CertificateExpired:
                case CoreWebView2WebErrorStatus.CertificateIsInvalid:
                case CoreWebView2WebErrorStatus.CertificateRevoked:
                    text = "hat kein gültiges Sicherheitszertifikat und wurde nicht geöffnet."; break;
                default: return;   // abgebrochene Weiterleitungen und Ähnliches
            }
            if (!ready.Task.IsCompleted) Failed?.Invoke(text);
        }

        private async void NewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            var deferral = e.GetDeferral();
            try
            {
                e.Handled = true;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var target) || (target.Scheme != "https" && target.Scheme != "http" && target.Scheme != "about")) return;
                if (e.WindowFeatures.HasSize || e.WindowFeatures.HasPosition || target.Scheme == "about")
                {
                    // Anmeldefenster (Google, Apple, Facebook ...) erscheinen als Karte über der App.
                    ClosePopup();
                    var p = new PopupPane();
                    Popup = p;
                    await p.OpenAsync(host, () => { if (Popup == p) ClosePopup(); }, OnKey);
                    if (p.Disposed) return;
                    e.NewWindow = p.Core;
                }
                else if (SameSite(target.Host, new Uri(Core.Source).Host)) Core.Navigate(e.Uri);
                else if (e.IsUserInitiated) Process.Start(e.Uri);
            }
            catch (Exception x) { Log.Write(x); }
            finally { deferral.Complete(); }
        }

        internal void ClosePopup()
        {
            var p = Popup;
            Popup = null;
            if (p == null) return;
            p.Dispose();
            if (Panel.Visible) Focus();
        }

        internal static bool SameSite(string a, string b)
        {
            string Tail(string h) => string.Join(".", h.Split('.').Reverse().Take(2).Reverse());
            return string.Equals(Tail(a), Tail(b), StringComparison.OrdinalIgnoreCase);
        }

        internal void Media(string cmd)
        {
            if (Core == null || Disposed) return;
            if (Array.IndexOf(new[] { "play", "pause", "nexttrack", "previoustrack", "seekbackward", "seekforward" }, cmd) < 0) return;
            lastCommand = DateTime.UtcNow;
            Core.ExecuteScriptAsync("window.__flimmer&&window.__flimmer.cmd('" + cmd + "')");
        }

        /// <summary>Songtext holen, solange das große Cover offen ist.</summary>
        internal void Lyrics(bool on)
        {
            if (Core != null && !Disposed) Core.ExecuteScriptAsync("window.__flimmerSpotify&&window.__flimmerSpotify.lyrics(" + (on ? "true" : "false") + ")");
        }

        /// <summary>Zeigt kurz, mit welchen Tasten man die App wieder verlässt.</summary>
        internal void ShowHint()
        {
            if (Core != null && !Disposed) Core.ExecuteScriptAsync("window.__flimmerLeave&&window.__flimmerLeave.hint()");
        }

        internal void Enter()
        {
            if (!IsTv && Math.Abs(Controller.ZoomFactor - Settings.Zoom) > 0.001) Controller.ZoomFactor = Settings.Zoom;
            Core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
            inBackground = false;
            Visible = true;
            Panel.BringToFront();
            Popup?.Panel.BringToFront();
        }

        internal async void Leave()
        {
            if (Core == null || Disposed) return;
            // Musik-Apps bleiben für die Seite sichtbar (unter dem Startbildschirm). Gilt sie als
            // versteckt, bremst der Browser sie aus und die Wiedergabe kann einfach stehen bleiben.
            Visible = Info.Music;
            inBackground = true;
            try
            {
                if (!Info.Music)
                {
                    await Core.ExecuteScriptAsync("window.__flimmer&&window.__flimmer.leave()");
                    // Manche Mediatheken stecken ihren Player in einen Rahmen, der anhalten muss
                    foreach (var f in frames.ToArray())
                        if (f.IsDestroyed() == 0) await f.ExecuteScriptAsync("document.querySelectorAll('video,audio').forEach(m=>m.pause())");
                }
                if (Disposed) return;
                if (!Info.Music) Core.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
            }
            catch (Exception e) { Log.Write(e); }
        }

        public override void Dispose() { ClosePopup(); base.Dispose(); }
    }

    /// <summary>Anmeldefenster als Karte über der App. Zeigt die Adresse, damit man sieht, wo man sein Passwort eingibt.</summary>
    internal sealed class PopupPane : WebPane
    {
        private readonly Label address = new Label { ForeColor = Color.FromArgb(240, 243, 238), AutoEllipsis = true, TextAlign = ContentAlignment.MiddleLeft };
        private readonly Label hint = new Label { ForeColor = Color.FromArgb(147, 155, 149), Text = "Esc schließt", TextAlign = ContentAlignment.MiddleRight };
        private readonly Panel frame = new Panel { BackColor = Color.FromArgb(27, 31, 29) };

        internal async Task OpenAsync(Control parent, Action close, Func<uint, bool, bool, bool> forward)
        {
            var k = parent.DeviceDpi / 96f;
            var head = (int)(44 * k);
            var w = Math.Min((int)(560 * k), parent.ClientSize.Width * 9 / 10);
            var h = Math.Min((int)(780 * k), parent.ClientSize.Height * 9 / 10);
            frame.SetBounds((parent.ClientSize.Width - w) / 2, (parent.ClientSize.Height - h) / 2, w, h);
            address.Font = hint.Font = new Font("Segoe UI", 10f);
            address.SetBounds((int)(16 * k), 0, w * 2 / 3, head);
            hint.SetBounds(w - (int)(136 * k), 0, (int)(120 * k), head);
            frame.Controls.Add(address);
            frame.Controls.Add(hint);
            parent.Controls.Add(frame);
            OnKey = (key, ctrl, alt) =>
            {
                if (key != Keys.Escape) return forward != null && forward(key, ctrl, alt);
                parent.BeginInvoke(close);
                return true;
            };
            Panel.Margin = Padding.Empty;
            await CreateAsync(frame);
            if (Disposed) return;
            Panel.SetBounds(0, head, w, h - head);
            void Show() { try { address.Text = new Uri(Core.Source).Host; } catch (UriFormatException) { } }
            Core.SourceChanged += (s, e) => Show();
            Core.WindowCloseRequested += (s, e) => parent.BeginInvoke(close);
            Core.LaunchingExternalUriScheme += (s, e) => e.Cancel = true;
            Core.NewWindowRequested += (s, e) => { e.Handled = true; if (e.Uri.StartsWith("https://", StringComparison.Ordinal)) Core.Navigate(e.Uri); };
            frame.BringToFront();
            Panel.BringToFront();
            Focus();
        }

        public override void Dispose() { base.Dispose(); frame.Dispose(); }
    }
}
