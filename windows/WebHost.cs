using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Flimmer
{
    /// <summary>Gemeinsame Browser-Umgebung. Alle Apps teilen sich ein Profil, Anmeldungen bleiben also erhalten.</summary>
    internal static class Browser
    {
        internal static CoreWebView2Environment Env { get; private set; }

        internal static async Task StartAsync()
        {
            // Der kleine native Lader muss als Datei vorliegen.
            var dir = Path.Combine(Program.DataDir, "bin");
            Directory.CreateDirectory(dir);
            var dll = Path.Combine(dir, "WebView2Loader.dll");
            var data = Resources.Bytes("lib/WebView2Loader.dll");
            if (!File.Exists(dll) || new FileInfo(dll).Length != data.Length) File.WriteAllBytes(dll, data);
            CoreWebView2Environment.SetLoaderDllFolderPath(dir);

            var options = new CoreWebView2EnvironmentOptions
            {
                // Videos dürfen ohne Mausklick starten: Mit Tastatur und Controller gibt es keinen.
                // Musik darf im Hintergrund nicht gedrosselt oder schlafen gelegt werden.
                AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling " +
                    "--disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion",
                Language = CultureInfo.CurrentUICulture.Name,
                ScrollBarStyle = CoreWebView2ScrollbarStyle.FluentOverlay,
            };
            Env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.DataDir, "Browser"), options);
        }
    }

    /// <summary>Ein Browserfeld ohne jede Browser-Oberfläche in einem eigenen Panel.</summary>
    internal class WebPane : IDisposable
    {
        internal readonly Panel Panel = new Panel { BackColor = Color.Black, Margin = Padding.Empty };
        internal CoreWebView2Controller Controller { get; private set; }
        internal CoreWebView2 Core => Controller?.CoreWebView2;
        internal bool Disposed { get; private set; }

        /// <summary>Taste, Strg, Alt. Liefert true, wenn Flimmer sie behandelt.</summary>
        internal Func<uint, bool, bool, bool> OnKey;

        internal async Task CreateAsync(Control parent)
        {
            Panel.Size = parent.ClientSize;
            parent.Controls.Add(Panel);
            Panel.SendToBack();
            Controller = await Browser.Env.CreateCoreWebView2ControllerAsync(Panel.Handle);
            if (Disposed) { Controller.Close(); return; }
            Controller.DefaultBackgroundColor = Color.Black;
            Controller.Bounds = Panel.ClientRectangle;
            Panel.Resize += (s, e) => { if (!Disposed && Controller != null) Controller.Bounds = Panel.ClientRectangle; };
            Controller.AcceleratorKeyPressed += (s, e) =>
            {
                var down = e.KeyEventKind == CoreWebView2KeyEventKind.KeyDown || e.KeyEventKind == CoreWebView2KeyEventKind.SystemKeyDown;
                if (!down) return;
                var ctrl = (Control.ModifierKeys & System.Windows.Forms.Keys.Control) != 0;
                var alt = (Control.ModifierKeys & System.Windows.Forms.Keys.Alt) != 0;
                if (e.PhysicalKeyStatus.WasKeyDown != 0)
                {
                    // Wiederholungen einer gehaltenen Taste nicht erneut auslösen
                    if (e.VirtualKey == Keys.F1 || e.VirtualKey == Keys.F2 || e.VirtualKey == Keys.F4 || e.VirtualKey == Keys.F5 || e.VirtualKey == Keys.F11 || (e.VirtualKey == Keys.Tab && ctrl)) e.Handled = true;
                    return;
                }
                if (OnKey != null && OnKey(e.VirtualKey, ctrl, alt)) e.Handled = true;
            };

            var s1 = Core.Settings;
            s1.AreBrowserAcceleratorKeysEnabled = false;
            s1.IsStatusBarEnabled = false;
            s1.IsSwipeNavigationEnabled = false;
            s1.IsGeneralAutofillEnabled = false;
            s1.IsPasswordAutosaveEnabled = false;
            s1.IsBuiltInErrorPageEnabled = false;
            s1.AreDevToolsEnabled = false;
            s1.IsPinchZoomEnabled = false;
            Core.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Dark;
        }

        internal bool Visible { set { if (Controller != null && Controller.IsVisible != value) Controller.IsVisible = value; } }

        internal void Focus()
        {
            if (Controller == null || Disposed) return;
            Panel.Focus();
            Controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }

        internal void Send(object message)
        {
            if (Core != null && !Disposed) Core.PostWebMessageAsJson(Json.Write(message));
        }

        /// <summary>Schickt eine echte Taste an die Seite (für den Controller).</summary>
        internal async void PressKey(string key)
        {
            if (Core == null || Disposed || !KeyCodes.TryGetValue(key, out var code)) return;
            try
            {
                foreach (var type in new[] { "rawKeyDown", "char", "keyUp" })
                {
                    if (type == "char" && key != "Enter") continue;
                    var args = new Dictionary<string, object>
                    {
                        ["type"] = type, ["key"] = key, ["code"] = key,
                        ["windowsVirtualKeyCode"] = code, ["nativeVirtualKeyCode"] = code,
                    };
                    if (type == "char") args["text"] = "\r";
                    await Core.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent", Json.Write(args));
                }
            }
            catch (Exception e) { Log.Write(e); }
        }

        private static readonly Dictionary<string, int> KeyCodes = new Dictionary<string, int>
        {
            ["Enter"] = 13, ["Escape"] = 27, ["ArrowLeft"] = 37, ["ArrowUp"] = 38, ["ArrowRight"] = 39, ["ArrowDown"] = 40,
        };

        public virtual void Dispose()
        {
            if (Disposed) return;
            Disposed = true;
            Controller?.Close();
            Panel.Dispose();
        }
    }

    /// <summary>Startbildschirm und Schnellmenü: liefert die eingebetteten Seiten aus.</summary>
    internal sealed class ShellPane : WebPane
    {
        private const string Origin = "https://flimmer.example/";
        internal Action<Dictionary<string, object>> OnMessage;

        internal async Task CreateAsync(Control parent, string page)
        {
            await CreateAsync(parent);
            Core.Settings.AreDefaultContextMenusEnabled = false;
            Core.Settings.IsZoomControlEnabled = false;
            Core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All);
            Core.WebResourceRequested += Serve;
            // Diese Felder zeigen nur die eigenen Seiten, nie etwas aus dem Netz.
            Core.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(Origin, StringComparison.Ordinal)) e.Cancel = true; };
            Core.NewWindowRequested += (s, e) => e.Handled = true;
            Core.WebMessageReceived += (s, e) =>
            {
                if (!e.Source.StartsWith(Origin, StringComparison.Ordinal)) return;
                var m = Json.Read(e.WebMessageAsJson);
                if (m != null) OnMessage?.Invoke(m);
            };
            Core.Navigate(Origin + page);
        }

        private void Serve(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            var path = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
            if (path.StartsWith("icon/", StringComparison.Ordinal))
            {
                var data = Icons.Read(path.Substring(5));
                e.Response = data == null
                    ? Browser.Env.CreateWebResourceResponse(null, 404, "Not Found", "")
                    : Browser.Env.CreateWebResourceResponse(new MemoryStream(data), 200, "OK", "Content-Type: " + Icons.Mime(data));
                return;
            }
            var stream = Resources.Open("ui/" + path);
            if (stream == null)
            {
                e.Response = Browser.Env.CreateWebResourceResponse(null, 404, "Not Found", "");
                return;
            }
            var type = path.EndsWith(".html") ? "text/html; charset=utf-8" : path.EndsWith(".css") ? "text/css; charset=utf-8"
                : path.EndsWith(".js") ? "text/javascript; charset=utf-8" : "font/woff2";
            const string csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:";
            e.Response = Browser.Env.CreateWebResourceResponse(stream, 200, "OK",
                "Content-Type: " + type + "\r\nContent-Security-Policy: " + csp + "\r\nCache-Control: no-store");
        }
    }
}
