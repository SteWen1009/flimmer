using System;
using System.Collections.Generic;
using System.IO;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace Flimmer
{
    /// <summary>JSON-Helfer: liest und schreibt Wörterbücher.</summary>
    internal static class Json
    {
        private static JavaScriptSerializer New() => new JavaScriptSerializer { MaxJsonLength = 4 * 1024 * 1024 };
        internal static string Write(object o) => New().Serialize(o);
        internal static Dictionary<string, object> Read(string s) => New().DeserializeObject(s) as Dictionary<string, object>;

        internal static string Str(this IDictionary<string, object> d, string key) =>
            d != null && d.TryGetValue(key, out var v) ? v as string ?? "" : "";
        internal static bool Bool(this IDictionary<string, object> d, string key, bool fallback = false) =>
            d != null && d.TryGetValue(key, out var v) && v is bool b ? b : fallback;
        internal static double Num(this IDictionary<string, object> d, string key, double fallback) =>
            d != null && d.TryGetValue(key, out var v) && v is IConvertible && !(v is string) && !(v is bool) ? Convert.ToDouble(v) : fallback;
        internal static Dictionary<string, object> Obj(this IDictionary<string, object> d, string key) =>
            d != null && d.TryGetValue(key, out var v) ? v as Dictionary<string, object> : null;
    }

    /// <summary>Die Oberfläche besitzt die Einstellungen, das Programm speichert sie nur.</summary>
    internal static class Settings
    {
        private static readonly string FilePath = Path.Combine(Program.DataDir, "einstellungen.json");
        internal static Dictionary<string, object> State { get; private set; }

        internal static void Load()
        {
            try { if (File.Exists(FilePath)) State = Json.Read(File.ReadAllText(FilePath)); }
            catch (Exception e) when (e is IOException || e is ArgumentException || e is InvalidOperationException) { Log.Write(e); }
        }

        internal static void Save(Dictionary<string, object> state)
        {
            State = state;
            try
            {
                Directory.CreateDirectory(Program.DataDir);
                var tmp = FilePath + ".neu";
                File.WriteAllText(tmp, Json.Write(state));
                if (File.Exists(FilePath)) File.Replace(tmp, FilePath, null); else File.Move(tmp, FilePath);
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { Log.Write(e); }
        }

        private static Dictionary<string, object> S => State.Obj("settings");
        internal static bool Arrows => S.Bool("arrows", true);
        internal static bool Mini => S.Bool("mini", true);
        internal static bool PauseMusic => S.Bool("pauseMusic", true);
        internal static bool Fullscreen => S.Bool("fullscreen", true);
        internal static double Zoom => Math.Max(50, Math.Min(200, S.Num("zoom", 100))) / 100.0;

        // Fenster ---------------------------------------------------------------

        private static readonly string WindowPath = Path.Combine(Program.DataDir, "fenster.txt");

        internal static System.Drawing.Rectangle LoadWindow()
        {
            try
            {
                var p = Array.ConvertAll(File.ReadAllText(WindowPath).Split(','), int.Parse);
                return new System.Drawing.Rectangle(p[0], p[1], p[2], p[3]);
            }
            catch (Exception e) when (e is IOException || e is FormatException || e is OverflowException || e is IndexOutOfRangeException || e is UnauthorizedAccessException) { return System.Drawing.Rectangle.Empty; }
        }

        internal static void SaveWindow(System.Drawing.Rectangle r)
        {
            try { Directory.CreateDirectory(Program.DataDir); File.WriteAllText(WindowPath, r.X + "," + r.Y + "," + r.Width + "," + r.Height); }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { Log.Write(e); }
        }

        // Autostart ------------------------------------------------------------

        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        internal static bool Autostart
        {
            get { using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) return k?.GetValue(Program.AppName) != null; }
            set
            {
                using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (value) k.SetValue(Program.AppName, "\"" + System.Windows.Forms.Application.ExecutablePath + "\"");
                    else k.DeleteValue(Program.AppName, false);
                }
            }
        }
    }
}
