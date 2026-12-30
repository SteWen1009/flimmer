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
    /// <summary>Das Fenster: Startbildschirm, offene Apps und Schnellmenü übereinander.</summary>
    internal sealed class MainForm : Form
    {
        private readonly ShellPane shell = new ShellPane();
        private readonly ShellPane bar = new ShellPane();
        private readonly Dictionary<string, AppView> apps = new Dictionary<string, AppView>();
        private readonly string testDir;
        private ExternalApp external;
        private AppView current;
        private AppView mini;            // Video, das klein weiterläuft
        private RectangleF miniSlot;     // Platz dafür am Startbildschirm, in Seitenpixeln
        private string opening;
        private bool leaving, barOpen, barReady, fullscreen, videoFullscreen;
        private Rectangle windowBounds;
        private Timer updateTimer;
        private int barHeight;
        private bool started;

        internal MainForm(string testDir)
        {
            this.testDir = testDir;
            Text = Program.AppName;
            BackColor = Color.Black;
            KeyPreview = true;
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            MinimumSize = new Size(380, 420);
            Settings.Load();

            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            var w = Math.Min(area.Width * 3 / 4, area.Height * 3 / 4 * 16 / 9);
            windowBounds = new Rectangle(area.X + (area.Width - w) / 2, area.Y + (area.Height - w * 9 / 16) / 2, w, w * 9 / 16);
            // Letzte Fenstergröße und -position wiederherstellen, wenn der Bildschirm noch da ist
            var saved = Settings.LoadWindow();
            if (saved.Width >= MinimumSize.Width && Screen.AllScreens.Any(s => Rectangle.Intersect(s.WorkingArea, saved).Width > 200)) windowBounds = saved;
            Bounds = windowBounds;
            SetFullscreen(Settings.Fullscreen);
        }

        internal ShellPane Shell => shell;
        internal ShellPane Bar => bar;
        internal AppView Current => current;
        internal IReadOnlyDictionary<string, AppView> Apps => apps;
        internal bool BarOpen => barOpen;
        internal AppView Mini => mini;

        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Native.DarkTitle(Handle); }

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            try
            {
                await Browser.StartAsync();
                shell.OnKey = ShellKey;
                shell.OnMessage = ShellMessage;
                await shell.CreateAsync(this, "index.html");
                shell.Panel.BringToFront();
                Arrange();
                shell.Focus();
                shell.Core.ProcessFailed += (s, x) =>
                {
                    Log.Write("Oberfläche: " + x.ProcessFailedKind);
                    if (x.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Restart();
                    else if (x.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) shell.Core.Reload();
                };
            }
            catch (WebView2RuntimeNotFoundException)
            {
                var r = MessageBox.Show(this,
                    "Flimmer braucht die „WebView2 Runtime“ von Microsoft, und die fehlt auf diesem PC.\n\nDie Downloadseite jetzt öffnen? Danach Flimmer einfach nochmal starten.",
                    Program.AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Information);
                if (r == DialogResult.Yes) Process.Start("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
                Close();
            }
            catch (Exception x)
            {
                Log.Write(x);
                if (testDir != null) { Environment.ExitCode = 2; Close(); return; }
                MessageBox.Show(this, "Flimmer konnte nicht starten:\n" + x.Message + "\n\nMehr dazu steht in\n" + Log.FilePath, Program.AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        // Nachrichten der Oberfläche ---------------------------------------------------

        private void ShellMessage(Dictionary<string, object> m)
        {
            switch (m.Str("t"))
            {
                case "ready": Init(); break;
                case "save": Save(m.Obj("state")); break;
                case "open": var info = AppInfo.From(m.Obj("app") ?? new Dictionary<string, object>()); if (info != null) { if (info.Native != "") OpenExternal(info); else Open(info); } break;
                case "cancelOpen": opening = null; PlaceMini(); break;
                case "openMini": if (mini != null) Show(mini); break;
                case "slot":
                    miniSlot = new RectangleF((float)m.Num("x", 0), (float)m.Num("y", 0), (float)m.Num("w", 0), (float)m.Num("h", 0));
                    PlaceMini();
                    break;
                case "media": if (apps.TryGetValue(m.Str("id"), out var a)) a.Media(m.Str("cmd")); break;
                case "lyrics": if (apps.TryGetValue(m.Str("id"), out var l)) l.Lyrics(m.Bool("on")); break;
                case "closeApp": CloseApp(m.Str("id")); break;
                case "quit": Close(); break;
                case "nextScreen": NextScreen(); break;
                case "autostart": Settings.Autostart = m.Bool("on"); break;
                case "shortcut": Try(Installer.DesktopShortcut); break;
                case "clearData": ClearData(); break;
                case "icons": Icons.Request(m, SendIcon); break;
                case "pickLogo": PickLogo(m.Str("id")); break;
                case "resetLogo": Icons.Reset(m.Str("id")); SendIcon(m.Str("id")); break;
                case "checkUpdate": CheckUpdate(true); break;
                case "installUpdate": InstallUpdate(); break;
            }
        }

        private async void Init()
        {
            shell.Send(new
            {
                t = "init",
                state = Settings.State,
                env = new
                {
                    version = Updater.Version, screens = Screen.AllScreens.Length, autostart = Settings.Autostart,
                    installed = Installer.IsInstalled, updated = Installer.JustUpdated && !started, intro = testDir == null && !started,
                },
            });
            started = true;
            Broadcast();
            try
            {
                if (bar.Controller == null)
                {
                    // Schnellmenü vorab laden, damit F1 sofort reagiert.
                    bar.OnKey = BarKey;
                    bar.OnMessage = BarMessage;
                    await bar.CreateAsync(this, "bar.html");
                    bar.Panel.Visible = false;
                    Arrange();
                }
            }
            catch (Exception e) { Log.Write(e); }
            if (testDir != null) { SelfTest.Run(this, testDir); return; }
            CheckUpdate(false);
            if (updateTimer != null) return;
            updateTimer = new Timer { Interval = 20 * 60 * 1000 };
            updateTimer.Tick += (s, e) => CheckUpdate(false);
            updateTimer.Start();
        }

        private void Save(Dictionary<string, object> state)
        {
            if (state == null) return;
            var arrows = Settings.Arrows;
            Settings.Save(state);
            if (arrows != Settings.Arrows) foreach (var v in apps.Values) Run(v.ApplyArrowsAsync());
        }

        private static async void Run(Task t) { try { await t; } catch (Exception e) { Log.Write(e); } }
        private static void Try(Action a) { try { a(); } catch (Exception e) { Log.Write(e); } }

        private void Broadcast()
        {
            var list = apps.Values.Select(v => new { id = v.Info.Id, playing = v.Playing, title = v.Title, artist = v.Artist, art = v.Art, pos = v.Position, dur = v.Duration, seek = v.Seek }).ToList();
            if (external != null) list.Add(new { id = external.Id, playing = false, title = "", artist = "", art = "", pos = 0.0, dur = 0, seek = false });
            shell.Send(new { t = "running", apps = list, mini = mini?.Info.Id });
            if (barOpen) SendBar(false);
        }

        private void SendBar(bool open)
        {
            bar.Send(new
            {
                t = "bar", open = open || barOpen, state = Settings.State, current = current?.Info.Id,
                apps = apps.Values.Select(v => new { id = v.Info.Id, playing = v.Playing, title = v.Title, artist = v.Artist, art = v.Art, icon = Icons.Stamp(v.Info.Id), own = Icons.IsOwn(v.Info.Id) }).ToArray(),
            });
        }

        // Apps öffnen und verlassen ------------------------------------------------------

        internal async void Open(AppInfo info)
        {
            opening = info.Id;
            var watch = Stopwatch.StartNew();
            mini?.Panel.SendToBack();      // sonst läge es über der Öffnen-Animation
            try
            {
                if (apps.TryGetValue(info.Id, out var view) && view.Info.Url != info.Url) { CloseApp(info.Id); view = null; }
                if (view == null)
                {
                    view = new AppView(info);
                    apps[info.Id] = view;
                    var v = view;
                    v.OnKey = (k, ctrl, alt) => AppKey(v, k, ctrl, alt);
                    v.Changed = Broadcast;
                    v.Command = m => AppCommand(v, m);
                    v.Relay = m => shell.Send(m);
                    v.Failed = text => { var home = current == v || opening == v.Info.Id; CloseApp(v.Info.Id, false); if (home) Home(v.Info.Id, text); };
                    v.MusicStarted = () => { if (mini != null && Settings.PauseMusic) StopMini(); };
                    v.AudioStarted = () => { if ((current == v || mini == v) && !v.Info.Music && Settings.PauseMusic) PauseMusic(); };
                    await v.StartAsync(this);
                    if (v.Disposed) return;
                    v.Core.ContainsFullScreenElementChanged += (s, e) => { if (current == v && !leaving) VideoFullscreen(v.Core.ContainsFullScreenElement); };
                    Broadcast();
                    await Task.WhenAny(v.Ready, Task.Delay(9000));
                }
                else if (info.Go != "") await view.GoAsync(info.Go);
                // Der wachsenden Kachel Zeit geben, sonst reißt die Animation ab.
                var rest = 460 - (int)watch.ElapsedMilliseconds;
                if (rest > 0) await Task.Delay(rest);
                if (opening != info.Id || view.Disposed) return;
                Show(view);
                if (info.Fill != "") Run(view.FillAsync(info.Fill));
                if (info.Hint) view.ShowHint();
            }
            catch (Exception e)
            {
                Log.Write(e);
                CloseApp(info.Id, false);
                Home(info.Id, "ließ sich nicht öffnen.");
            }
        }

        internal ExternalApp External => external;

        /// <summary>Startet eine eigenständige Windows-App und legt sie über Flimmer.</summary>
        internal async void OpenExternal(AppInfo info, Func<int> launch = null)
        {
            opening = info.Id;
            try
            {
                if (external != null && external.Id == info.Id) { opening = null; shell.Send(new { t = "home", id = info.Id, silent = true }); external.Show(); return; }
                CloseApp(info.Id, false);
                if (launch == null)
                {
                    var found = ExternalApp.Find(info.Native);
                    if (found == null)
                    {
                        Home(info.Id, "ist noch nicht installiert. Hol dir die Gratis-App im Microsoft Store und öffne die Kachel dann nochmal.");
                        Process.Start("ms-windows-store://search/?query=Apple%20TV");
                        return;
                    }
                    launch = () => ExternalApp.Launch(found);
                }
                var app = await ExternalApp.AttachAsync(info.Id, launch(), this, fullscreen);
                external?.Dispose();
                external = app;
                app.Ended = () => { if (external != app) return; external = null; Broadcast(); ToFront(); };
                opening = null;
                StopMini();
                if (Settings.PauseMusic) PauseMusic();
                shell.Send(new { t = "home", id = info.Id, silent = true });
                Broadcast();
            }
            catch (Exception e)
            {
                Log.Write(e);
                Home(info.Id, "ließ sich nicht starten. Probier es nochmal.");
            }
        }

        private void ToFront()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            Native.SetForegroundWindow(Handle);
        }

        private void Show(AppView view)
        {
            opening = null;
            if (current != null && current != view) current.Leave();
            current = view;
            Touch(view.Info.Id);
            if (mini == view)
            {
                mini = null;
                view.Panel.Region = null;
                Arrange();
                Run(Grow(view));
                Broadcast();
            }
            else
            {
                if (!view.Info.Music) StopMini();
                VideoFullscreen(view.Core.ContainsFullScreenElement);
            }
            view.Enter();
            HideBar();
            PlaceMini();
            shell.Visible = false;
            shell.Send(new { t = "shown", id = view.Info.Id });
            view.Focus();
            if (!view.Info.Music && Settings.PauseMusic && view.Core.IsDocumentPlayingAudio) PauseMusic();
            Icons.FromPage(view.Info.Id, view.Core, SendIcon);
        }

        // Mini-Player -----------------------------------------------------------------------

        private async Task Grow(AppView view)
        {
            await view.MiniAsync(false);
            // War das Video vorher im Vollbild, ist es das jetzt wieder
            if (current == view && !view.Disposed) VideoFullscreen(view.Core.ContainsFullScreenElement);
        }

        /// <summary>
        /// Läuft ein Video, wird es zuerst freigestellt und spielt dann klein weiter. Die Reihenfolge ist
        /// wichtig: WebView2 erlaubt Vollbild nur der App, die gerade vorne ist.
        /// </summary>
        private async void LeaveWithVideo(AppView v, string id)
        {
            if (leaving) return;
            leaving = true;
            var small = false;
            try
            {
                var ask = Free(v);
                small = await Task.WhenAny(ask, Task.Delay(1200)) == ask && await ask;
            }
            catch (Exception e) { Log.Write(e); }
            finally { leaving = false; }
            if (current != v || v.Disposed) return;
            if (small)
            {
                if (mini != null && mini != v) StopMini();
                mini = v;
            }
            GoHome(id, null);
            if (small) { Broadcast(); PlaceMini(); }
        }

        private static async Task<bool> Free(AppView v) => await v.CanMiniAsync() && await v.MiniAsync(true);

        private void StopMini()
        {
            var v = mini;
            if (v == null) return;
            mini = null;
            v.Panel.Region = null;
            v.Panel.SendToBack();
            Arrange();
            Run(v.MiniAsync(false));
            v.Leave();
            Broadcast();
        }

        private void PlaceMini()
        {
            if (mini == null) return;
            var k = (float)(shell.Controller?.RasterizationScale ?? 1);
            Rectangle r;
            if (current == null)
            {
                if (opening != null || miniSlot.Width < 20) { mini.Panel.SendToBack(); return; }
                r = Rectangle.Round(new RectangleF(miniSlot.X * k, miniSlot.Y * k, miniSlot.Width * k, miniSlot.Height * k));
            }
            else
            {
                // Über Spotify und Co.: unten rechts, aber nicht auf deren Bedienleiste
                var w = (int)Math.Min(ClientSize.Width * 0.46f, Math.Max(260 * k, Math.Min(440 * k, ClientSize.Width * 0.2f)));
                var below = barOpen ? bar.Panel.Height + (int)(16 * k) : (int)(112 * k);
                r = new Rectangle(ClientSize.Width - w - (int)(24 * k), ClientSize.Height - w * 9 / 16 - below, w, w * 9 / 16);
            }
            if (mini.Panel.Bounds != r || mini.Panel.Region == null)
            {
                mini.Panel.Bounds = r;
                mini.Panel.Region = Rounded(r.Size, (int)(20 * k));
            }
            mini.Panel.BringToFront();
            if (barOpen || switchShown) bar.Panel.BringToFront();
        }

        private static Region Rounded(Size s, int d)
        {
            using (var path = new System.Drawing.Drawing2D.GraphicsPath())
            {
                path.AddArc(0, 0, d, d, 180, 90);
                path.AddArc(s.Width - d, 0, d, d, 270, 90);
                path.AddArc(s.Width - d, s.Height - d, d, d, 0, 90);
                path.AddArc(0, s.Height - d, d, d, 90, 90);
                path.CloseFigure();
                return new Region(path);
            }
        }

        internal void Home(string id = null, string error = null, bool keepVideo = true)
        {
            if (keepVideo && error == null && current != null && !current.Info.Music && Settings.Mini) LeaveWithVideo(current, id);
            else GoHome(id, error);
        }

        private void GoHome(string id, string error)
        {
            var from = current;
            id = id ?? from?.Info.Id;
            opening = null;
            HideBar();
            shell.Visible = true;
            shell.Panel.BringToFront();
            current = null;
            Touch("");
            if (from != null && from != mini) from.Leave();
            VideoFullscreen(false);
            shell.Send(new { t = "home", id, message = error });
            shell.Focus();
            PlaceMini();
        }

        internal void CloseApp(string id, bool goHome = true)
        {
            if (external != null && external.Id == id) { external.Close(); return; }
            if (!apps.TryGetValue(id, out var v)) return;
            var wasCurrent = current == v;
            if (mini == v) mini = null;
            if (wasCurrent && goHome) Home(id, null, false);
            if (current == v) current = null;
            apps.Remove(id);
            recent.Remove(id);
            v.Dispose();
            Broadcast();
        }

        private void CloseCurrent() { if (current != null) CloseApp(current.Info.Id); }

        private void PauseMusic() { foreach (var v in apps.Values) if (v.Info.Music && v.Playing) v.Media("pause"); }

        private async void ClearData()
        {
            try
            {
                foreach (var id in apps.Keys.ToArray()) CloseApp(id);
                await shell.Core.Profile.ClearBrowsingDataAsync();
                Home(null, "Alle Anmeldungen sind gelöscht.");
            }
            catch (Exception e) { Log.Write(e); }
        }

        private void AppCommand(AppView v, Dictionary<string, object> m)
        {
            if (m.Str("t") == "sound") { if (current == v) shell.Send(new { t = "sound", name = m.Str("name") }); return; }
            if (mini == v)
            {
                switch (m.Str("t"))
                {
                    case "miniOpen": Show(v); break;
                    case "miniClose": StopMini(); if (current != null) current.Focus(); else shell.Focus(); break;
                    case "miniLost": Run(Again(v)); break;
                }
                return;
            }
            if (current != v) return;
            switch (m.Str("t"))
            {
                case "goHome": Home(); break;
                case "closeMe": CloseApp(v.Info.Id); break;
                case "menu": ToggleBar(); break;
                case "back": Back(v); break;
                case "pad":
                    var key = m.Str("key");
                    if (key == "Home") Home();
                    else if (key == "Menu") ToggleBar();
                    else if (key == "Back") Back(v);
                    else v.PressKey(key);
                    break;
            }
        }

        /// <summary>Hat die Seite das Video ausgetauscht (nächste Folge), den Mini-Player neu einschalten.</summary>
        private async Task Again(AppView v)
        {
            for (var i = 0; i < 8; i++)
            {
                await Task.Delay(700);
                if (mini != v || v.Disposed) return;
                v.Focus();      // ohne Fokus lehnt WebView2 das Vollbild ab
                var again = await v.MiniAsync(true);
                if (current != null) current.Focus(); else shell.Focus();
                if (again) return;
            }
            if (mini == v) StopMini();
        }

        /// <summary>Zurück heißt: Vollbild verlassen, sonst eine Seite zurück, sonst zum Startbildschirm.</summary>
        private void Back(AppView v)
        {
            if (v.Popup != null) v.ClosePopup();
            else if (v.IsTv || v.Core.ContainsFullScreenElement) v.PressKey("Escape");
            else if (v.Core.CanGoBack) { v.Core.GoBack(); shell.Send(new { t = "sound", name = "back" }); }
            else Home();
        }

        // Schnellmenü ----------------------------------------------------------------------

        internal void ToggleBar()
        {
            if (barOpen) { HideBar(); current?.Focus(); return; }
            if (current == null || !barReady || choices != null) return;
            SendBar(true);
            barOpen = true;
            Arrange();
            bar.Panel.Visible = true;
            bar.Visible = true;
            bar.Panel.BringToFront();
            PlaceMini();
            bar.Focus();
        }

        private void HideBar()
        {
            if (!barOpen) return;
            barOpen = false;
            bar.Panel.Visible = false;
            SendBar(false);
            PlaceMini();
        }

        private void BarMessage(Dictionary<string, object> m)
        {
            switch (m.Str("t"))
            {
                case "barReady": barReady = true; break;
                case "barHeight": if (choices == null) { barHeight = (int)m.Num("px", 0); Arrange(); } break;
                case "switchTo": if (choices != null) { choice = Math.Max(0, Array.IndexOf(choices, m.Str("id"))); CommitSwitch(); } break;
                case "goHome": Home(); break;
                case "closeBar": HideBar(); current?.Focus(); break;
                case "reload": HideBar(); current?.Core.Reload(); current?.Focus(); break;
                case "switch": if (apps.TryGetValue(m.Str("id"), out var v)) Show(v); break;
                default: ShellMessage(m); break;
            }
        }

        // Schnell wechseln (Strg + Tab) -----------------------------------------------------------

        private readonly List<string> recent = new List<string> { "" };    // zuletzt gesehen zuerst, "" ist der Startbildschirm
        private readonly Timer switchTimer = new Timer { Interval = 30 };
        private string[] choices;
        private int choice;
        private bool switchShown;
        private DateTime switchAt;

        internal bool SwitchShown => switchShown;

        private void Touch(string id) { recent.Remove(id); recent.Insert(0, id); }

        /// <summary>Erster Druck öffnet die Auswahl, jeder weitere geht eins weiter. Loslassen von Strg wechselt.</summary>
        private void Step(bool back)
        {
            if (choices == null)
            {
                if (opening != null || leaving) return;
                var list = recent.Where(id => id == "" || apps.ContainsKey(id)).Take(7).ToArray();
                if (list.Length < 2) { shell.Send(new { t = "sound", name = "edge" }); return; }
                HideBar();
                choices = list;
                choice = 0;
                switchAt = DateTime.UtcNow;
                switchTimer.Tick -= SwitchTick;
                switchTimer.Tick += SwitchTick;
                switchTimer.Start();
            }
            choice = (choice + (back ? choices.Length - 1 : 1)) % choices.Length;
            bar.Send(new { t = "switchIndex", index = choice });
            shell.Send(new { t = "sound", name = "move" });
        }

        private void SwitchTick(object sender, EventArgs e)
        {
            if (choices == null) { switchTimer.Stop(); return; }
            if (!Native.CtrlDown) { CommitSwitch(); return; }
            // Ein kurzer Tipp wechselt sofort, die Auswahl erscheint erst beim Halten
            if (switchShown || !barReady || (DateTime.UtcNow - switchAt).TotalMilliseconds < 130) return;
            switchShown = true;
            bar.Send(new
            {
                t = "switch", index = choice, state = Settings.State,
                apps = choices.Select(id => apps.TryGetValue(id, out var v)
                    ? new { id, playing = v.Playing, title = v.Title, artist = v.Artist, icon = Icons.Stamp(id), own = Icons.IsOwn(id) }
                    : new { id = "", playing = false, title = "", artist = "", icon = 0L, own = false }).ToArray(),
            });
            Arrange();
            bar.Panel.Visible = true;
            bar.Visible = true;
            bar.Panel.BringToFront();
        }

        private void EndSwitch()
        {
            if (choices == null) return;
            choices = null;
            switchTimer.Stop();
            if (!switchShown) return;
            switchShown = false;
            bar.Panel.Visible = false;
            bar.Send(new { t = "switchEnd" });
            Arrange();
        }

        private void CommitSwitch()
        {
            var id = choices[choice];
            EndSwitch();
            if (id == "") { if (current != null) Home(); }
            else if (apps.TryGetValue(id, out var v) && v != current) Show(v);
        }

        protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); EndSwitch(); }

        // Tasten ------------------------------------------------------------------------------

        private bool Common(uint key, bool ctrl, bool alt)
        {
            if (key == Keys.Tab && ctrl && !alt) { var back = (ModifierKeys & System.Windows.Forms.Keys.Shift) != 0; Later(() => Step(back)); return true; }
            if (key == Keys.F11) { Later(() => SetFullscreen(!fullscreen)); return true; }
            if (key == Keys.F4 && alt) { Later(Close); return true; }
            return false;
        }

        private bool ShellKey(uint key, bool ctrl, bool alt) => Common(key, ctrl, alt);

        private bool BarKey(uint key, bool ctrl, bool alt)
        {
            if (key == Keys.F1) { Later(ToggleBar); return true; }
            if (key == Keys.Home || key == Keys.F2) { Later(() => Home()); return true; }
            if (key == Keys.F4 && !alt) { Later(CloseCurrent); return true; }
            return Common(key, ctrl, alt);
        }

        private bool AppKey(AppView v, uint key, bool ctrl, bool alt)
        {
            if (key == Keys.F1) { Later(ToggleBar); return true; }
            if (key == Keys.F2 || (key == Keys.Home && !ctrl && !alt && !v.Editing)) { Later(() => Home()); return true; }
            if (key == Keys.F4 && !alt) { Later(CloseCurrent); return true; }
            if (key == Keys.F5) { Later(() => v.Core.Reload()); return true; }
            if (key == Keys.BrowserBack) { Later(() => Back(v)); return true; }
            return Common(key, ctrl, alt);
        }

        private void Later(Action a) { if (IsHandleCreated && !IsDisposed) BeginInvoke(a); }

        // Fenster --------------------------------------------------------------------------------

        private void SetFullscreen(bool on)
        {
            if (on == fullscreen && IsHandleCreated) return;
            var screen = Screen.FromRectangle(Bounds);
            if (on)
            {
                if (!fullscreen) windowBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen.Bounds;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = windowBounds;
            }
            fullscreen = on;
            Arrange();
        }

        /// <summary>Geht ein Video im Fenstermodus auf Vollbild, füllt es den ganzen Bildschirm und danach wieder das Fenster.</summary>
        private void VideoFullscreen(bool on)
        {
            if (on && !fullscreen) { videoFullscreen = true; SetFullscreen(true); }
            else if (!on && videoFullscreen) { videoFullscreen = false; SetFullscreen(false); }
        }

        private void NextScreen()
        {
            var all = Screen.AllScreens;
            var now = Array.FindIndex(all, s => s.DeviceName == Screen.FromControl(this).DeviceName);
            var next = all[(now + 1) % all.Length];
            windowBounds = new Rectangle(next.WorkingArea.X + (next.WorkingArea.Width - windowBounds.Width) / 2,
                next.WorkingArea.Y + (next.WorkingArea.Height - windowBounds.Height) / 2, windowBounds.Width, windowBounds.Height);
            Bounds = fullscreen ? next.Bounds : windowBounds;
            Arrange();
            shell.Focus();
        }

        private void Arrange()
        {
            var size = ClientSize;
            if (size.Width < 1 || size.Height < 1) return;
            foreach (var p in new WebPane[] { shell }.Concat(apps.Values)) if (p != mini) p.Panel.Bounds = new Rectangle(Point.Empty, size);
            if (switchShown)
            {
                var k = bar.Controller?.RasterizationScale ?? 1;
                var card = new Size((int)Math.Min(size.Width * 0.94, (56 + choices.Length * 184) * k), (int)Math.Min(size.Height * 0.8, 206 * k));
                bar.Panel.Bounds = new Rectangle((size.Width - card.Width) / 2, (size.Height - card.Height) / 2, card.Width, card.Height);
                bar.Panel.Region = Rounded(card, (int)(44 * k));
                if (mini != null && current != null) PlaceMini();
                return;
            }
            bar.Panel.Region = null;
            // Das Schnellmenü meldet, wie hoch es bei dieser Fensterbreite sein muss.
            var scale = bar.Controller?.RasterizationScale ?? 1;
            var h = Math.Min(size.Height * 2 / 3, Math.Max(barHeight == 0 ? size.Width / 10 : 0, (int)Math.Ceiling(barHeight * scale)));
            bar.Panel.Bounds = new Rectangle(0, size.Height - h, size.Width, h);
            if (mini != null && current != null) PlaceMini();
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (WindowState != FormWindowState.Minimized) Arrange();
        }

        protected override void OnMove(EventArgs e)
        {
            base.OnMove(e);
            foreach (var p in new WebPane[] { shell, bar }.Concat(apps.Values)) p.Controller?.NotifyParentWindowPositionChanged();
        }

        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            Later(() =>
            {
                if (barOpen) bar.Focus();
                else if (current?.Popup != null) current.Popup.Focus();
                else if (current != null) current.Focus();
                else shell.Focus();
            });
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == (int)Native.ShowMessage) ToFront();
            if (m.Msg == 0x0312 && external != null)
            {
                if ((int)m.WParam == ExternalApp.HotClose) external.Close();
                if ((int)m.WParam == ExternalApp.HotBack || (int)m.WParam == ExternalApp.HotClose) ToFront();
            }
            base.WndProc(ref m);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (testDir == null) Settings.SaveWindow(fullscreen ? windowBounds : WindowState == FormWindowState.Normal ? Bounds : RestoreBounds);
            foreach (var v in apps.Values.ToArray()) v.Dispose();
            apps.Clear();
            external?.Dispose();
            bar.Dispose();
            shell.Dispose();
        }

        private void Restart()
        {
            Process.Start(Application.ExecutablePath, "--warte " + Process.GetCurrentProcess().Id);
            Close();
        }

        // Icons und Updates ---------------------------------------------------------------------------

        private void SendIcon(string id) => Later(() => shell.Send(new { t = "icon", id, v = Icons.Stamp(id), own = Icons.IsOwn(id) }));

        private void PickLogo(string id)
        {
            using (var d = new OpenFileDialog { Title = "Logo auswählen", Filter = "Bilder|*.png;*.svg;*.webp;*.jpg;*.jpeg;*.ico" })
            {
                if (d.ShowDialog(this) == DialogResult.OK) Try(() => { Icons.SetOwn(id, d.FileName); SendIcon(id); });
            }
            shell.Focus();
        }

        private async void CheckUpdate(bool asked)
        {
            var r = await Updater.CheckAsync();
            if (IsDisposed) return;
            shell.Send(new { t = "update", version = r.Version, notes = r.Notes, state = r.State, asked });
        }

        private async void InstallUpdate()
        {
            try
            {
                await Updater.InstallAsync(p => Later(() => shell.Send(new { t = "updateProgress", percent = p })));
                Close();
            }
            catch (Exception e)
            {
                Log.Write(e);
                shell.Send(new { t = "updateProgress", percent = -1 });
            }
        }
    }
}
