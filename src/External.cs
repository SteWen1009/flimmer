using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Flimmer
{
    /// <summary>
    /// Eine eigenständige Windows-App, die Flimmer startet statt einbettet. Gebraucht für Apple TV:
    /// Gekaufte und geliehene Filme gibt es nur in Apples App, nicht auf der Webseite.
    /// Solange sie vorne ist, gehören F2 und F4 Flimmer (zurück bzw. schließen).
    /// </summary>
    internal sealed class ExternalApp : IDisposable
    {
        internal readonly string Id;
        internal Action Ended;
        private readonly Process process;
        private readonly IntPtr owner;
        private readonly Timer watch = new Timer { Interval = 200 };
        private bool keys;
        internal const int HotBack = 0x0F12, HotClose = 0x0F14;

        private ExternalApp(string id, Process p, IntPtr owner) { Id = id; process = p; this.owner = owner; }

        internal IntPtr Window { get { process.Refresh(); return process.HasExited ? IntPtr.Zero : process.MainWindowHandle; } }

        /// <summary>Sucht eine installierte Store-App anhand des Anfangs ihrer Kennung.</summary>
        internal static string Find(string prefix)
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
            foreach (dynamic item in shell.NameSpace("shell:AppsFolder").Items())
            {
                string path = item.Path;
                if (path != null && path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return path;
            }
            return null;
        }

        internal static int Launch(string appId)
        {
            var manager = (IApplicationActivationManager)new ApplicationActivationManager();
            Marshal.ThrowExceptionForHR(manager.ActivateApplication(appId, null, 0, out var pid));
            return (int)pid;
        }

        /// <summary>Wartet auf das Fenster und legt es genau dorthin, wo Flimmer ist.</summary>
        internal static async Task<ExternalApp> AttachAsync(string id, int pid, Form form, bool fullscreen)
        {
            var app = new ExternalApp(id, Process.GetProcessById(pid), form.Handle);
            for (var i = 0; i < 150 && app.Window == IntPtr.Zero; i++)
            {
                if (app.process.HasExited) throw new InvalidOperationException("Die App hat sich gleich wieder beendet.");
                await Task.Delay(100);
            }
            var w = app.Window;
            if (w == IntPtr.Zero) throw new TimeoutException("Die App zeigt kein Fenster.");
            Place(w, fullscreen ? Screen.FromControl(form).WorkingArea : form.Bounds, fullscreen);
            app.watch.Tick += (s, e) => app.Watch();
            app.watch.Start();
            return app;
        }

        private static void Place(IntPtr w, Rectangle r, bool maximize)
        {
            ShowWindow(w, 9);
            SetWindowPos(w, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, 0x0044);
            if (maximize) ShowWindow(w, 3);
            Native.SetForegroundWindow(w);
        }

        internal bool InFront
        {
            get
            {
                GetWindowThreadProcessId(GetForegroundWindow(), out var pid);
                return !process.HasExited && pid == process.Id;
            }
        }

        private void Watch()
        {
            if (process.HasExited || Window == IntPtr.Zero) { Dispose(); Ended?.Invoke(); return; }
            var front = InFront;
            if (front && !keys) { keys = true; RegisterHotKey(owner, HotBack, 0x4000, Keys.F2); RegisterHotKey(owner, HotClose, 0x4000, Keys.F4); }
            else if (!front && keys) ReleaseKeys();
        }

        private void ReleaseKeys()
        {
            if (!keys) return;
            keys = false;
            UnregisterHotKey(owner, HotBack);
            UnregisterHotKey(owner, HotClose);
        }

        internal void Show()
        {
            var w = Window;
            if (w == IntPtr.Zero) return;
            if (IsIconic(w)) ShowWindow(w, 9);
            Native.SetForegroundWindow(w);
        }

        internal void Close() { var w = Window; if (w != IntPtr.Zero) Native.PostMessage(w, 0x0010, IntPtr.Zero, IntPtr.Zero); }

        public void Dispose() { watch.Stop(); watch.Dispose(); ReleaseKeys(); }

        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr w, out int pid);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr w, int cmd);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr w);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr w, int id, uint mods, uint key);
        [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr w, int id);

        [ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IApplicationActivationManager
        {
            [PreserveSig]
            int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out uint pid);
        }

        [ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")]
        private class ApplicationActivationManager { }
    }
}
