using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

namespace Flimmer
{
    internal static class Program
    {
        internal const string AppName = "Flimmer";
        internal static readonly string DataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), AppName);

        [STAThread]
        private static int Main(string[] args)
        {
            // Die WebView2-Bibliothek steckt in der EXE, damit es bei einer Datei bleibt.
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                var name = new AssemblyName(e.Name).Name;
                if (name != "Microsoft.Web.WebView2.Core") return null;
                return Assembly.Load(Resources.Bytes("lib/Microsoft.Web.WebView2.Core.dll"));
            };
            return Run(args);
        }

        /// <summary>Nach Update oder Neustart erst weitermachen, wenn der alte Prozess weg ist.</summary>
        private static void WaitFor(int pid)
        {
            try { using (var p = System.Diagnostics.Process.GetProcessById(pid)) p.WaitForExit(15000); }
            catch (ArgumentException) { }
        }

        private static int Run(string[] args)
        {
            string test = null;
            var plain = false;
            for (var i = 0; i < args.Length; i++)
            {
                var next = i + 1 < args.Length ? args[i + 1] : null;
                if (args[i] == "--selftest") test = next;
                if (args[i] == "--ohne-installation") plain = true;
                if (args[i] == "--aktualisiert") Installer.JustUpdated = true;
                if (args[i] == "--warte" && int.TryParse(next, out var pid)) WaitFor(pid);
                if (args[i] == "--installieren") { Installer.Install(); return 0; }
                if (args[i] == "--deinstallieren") { Application.EnableVisualStyles(); Installer.Uninstall(next != "--still"); return 0; }
            }
            using (var one = new Mutex(true, "Flimmer.Einzelinstanz", out var first))
            {
                if (!first && test == null)
                {
                    Native.PostMessage(Native.HWND_BROADCAST, Native.ShowMessage, IntPtr.Zero, IntPtr.Zero);
                    return 0;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if (Installer.IsInstalled) { Updater.CleanUp(); if (Installer.JustUpdated) Installer.Register(); }
                else if (test == null && !plain && Installer.Offer()) return 0;
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                Application.ThreadException += (s, e) => Log.Write(e.Exception);
                AppDomain.CurrentDomain.UnhandledException += (s, e) => Log.Write(e.ExceptionObject as Exception);

                using (var form = new MainForm(test)) Application.Run(form);
                return Environment.ExitCode;
            }
        }
    }

    /// <summary>Kleine Logdatei neben den Einstellungen, damit Fehler auffindbar sind.</summary>
    internal static class Log
    {
        private static readonly object Gate = new object();
        internal static string FilePath => Path.Combine(Program.DataDir, "flimmer.log");

        internal static void Write(Exception e) { if (e != null) Write(e.ToString()); }

        internal static void Write(string text)
        {
            try
            {
                lock (Gate)
                {
                    Directory.CreateDirectory(Program.DataDir);
                    var f = new FileInfo(FilePath);
                    if (f.Exists && f.Length > 512 * 1024) f.Delete();
                    File.AppendAllText(FilePath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {text}{Environment.NewLine}");
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    /// <summary>Zugriff auf die in die EXE eingebetteten Dateien (Oberfläche, Skripte, Bibliotheken).</summary>
    internal static class Resources
    {
        private static readonly Assembly Me = typeof(Resources).Assembly;

        internal static Stream Open(string name) => Me.GetManifestResourceStream(name);

        internal static byte[] Bytes(string name)
        {
            using (var s = Open(name))
            {
                if (s == null) throw new FileNotFoundException(name);
                using (var m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
            }
        }

        internal static string Text(string name)
        {
            using (var r = new StreamReader(new MemoryStream(Bytes(name)))) return r.ReadToEnd();
        }
    }
}
