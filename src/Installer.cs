using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Flimmer
{
    /// <summary>
    /// Flimmer installiert sich selbst: nur für diesen Benutzer, ohne Administratorrechte.
    /// Der Ordner ist beschreibbar, deshalb kann der Updater die Datei später allein tauschen.
    /// </summary>
    internal static class Installer
    {
        private static readonly string Dir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Program.AppName);
        private static readonly string Exe = Path.Combine(Dir, "Flimmer.exe");
        private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Flimmer";

        private static string StartMenu => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Flimmer.lnk");
        private static string Desktop => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Flimmer.lnk");

        internal static bool JustUpdated { get; set; }
        internal static string InstalledExe => Exe;
        internal static bool IsInstalled => string.Equals(Path.GetFullPath(Application.ExecutablePath), Path.GetFullPath(Exe), StringComparison.OrdinalIgnoreCase);

        /// <summary>Fragt beim ersten Start. Liefert true, wenn dieser Prozess sich beenden soll.</summary>
        internal static bool Offer()
        {
            var again = File.Exists(Exe);
            var r = MessageBox.Show(
                (again ? "Flimmer ist auf diesem PC schon installiert. Mit dieser Version " + Updater.Version + " ersetzen?"
                       : "Flimmer auf diesem PC installieren?") +
                "\n\nJa: Flimmer kommt ins Startmenü und auf den Desktop. Updates gehen danach direkt in der App.\nNein: Flimmer jetzt nur starten, ohne etwas zu installieren.",
                "Flimmer", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (r == DialogResult.Cancel) return true;
            if (r == DialogResult.No) return false;
            try { Install(); }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            {
                Log.Write(e);
                MessageBox.Show("Die Installation hat nicht geklappt. Falls Flimmer noch läuft, beende es und probier es nochmal.\n\n" + e.Message, "Flimmer", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return true;
            }
            Process.Start(Exe, "--warte " + Process.GetCurrentProcess().Id);
            return true;
        }

        internal static void Install()
        {
            Directory.CreateDirectory(Dir);
            var fresh = Exe + ".neu";
            File.Copy(Application.ExecutablePath, fresh, true);
            if (File.Exists(Exe)) Updater.Swap(Exe, fresh); else File.Move(fresh, Exe);
            Shortcut(StartMenu);
            Shortcut(Desktop);
            Register();
        }

        internal static void Register()
        {
            using (var k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                k.SetValue("DisplayName", "Flimmer");
                k.SetValue("DisplayVersion", Updater.Version);
                k.SetValue("DisplayIcon", Exe);
                k.SetValue("Publisher", "Wenzi");
                k.SetValue("InstallLocation", Dir);
                k.SetValue("UninstallString", "\"" + Exe + "\" --deinstallieren");
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        internal static void DesktopShortcut() => Shortcut(Desktop);

        private static void Shortcut(string file)
        {
            var target = IsInstalled || File.Exists(Exe) ? Exe : Application.ExecutablePath;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(file);
            link.TargetPath = target;
            link.WorkingDirectory = Path.GetDirectoryName(target);
            link.Description = "Alle Streaming-Apps an einem Ort";
            link.Save();
        }

        internal static void Uninstall(bool ask)
        {
            if (ask && MessageBox.Show("Flimmer entfernen? Einstellungen und Anmeldungen in Flimmer werden mitgelöscht.",
                    "Flimmer", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            Settings.Autostart = false;
            foreach (var f in new[] { StartMenu, Desktop }) if (File.Exists(f)) File.Delete(f);
            Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
            // Die eigene EXE kann sich nicht selbst löschen, das erledigt cmd kurz nach dem Ende.
            // Beide Ordner sind feste Pfade unter AppData\Local.
            var info = new ProcessStartInfo("cmd.exe",
                "/c ping -n 4 127.0.0.1 >nul & rmdir /s /q \"" + Dir + "\" & rmdir /s /q \"" + Program.DataDir + "\"")
            { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() };
            Process.Start(info);
        }
    }
}
