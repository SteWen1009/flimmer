using System;
using System.Collections;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Flimmer
{
    /// <summary>
    /// Updates über GitHub Releases: neueste Version nachsehen, Flimmer.exe laden, Prüfsumme
    /// vergleichen, laufende Datei umbenennen, neue an ihren Platz, neu starten.
    /// </summary>
    internal static class Updater
    {
        internal const string Repo = "SteWen1009/flimmer";
        private const string Asset = "Flimmer.exe";
        private static readonly HttpClient Http = Icons.NewClient();
        private static Release latest;

        internal static string Version => typeof(Updater).Assembly.GetName().Version.ToString(3);

        internal sealed class Release { internal string Version = "", Notes = "", State = "", Url = "", Hash = ""; internal long Size; }

        internal static async Task<Release> CheckAsync()
        {
            try
            {
                using (var q = new HttpRequestMessage(HttpMethod.Get, "https://api.github.com/repos/" + Repo + "/releases/latest"))
                {
                    q.Headers.TryAddWithoutValidation("Accept", "application/vnd.github+json");
                    using (var r = await Http.SendAsync(q))
                    {
                        if ((int)r.StatusCode == 404) return new Release { State = "none" };
                        if (!r.IsSuccessStatusCode) return new Release { State = "offline" };
                        var d = Json.Read(await r.Content.ReadAsStringAsync());
                        var tag = d.Str("tag_name").TrimStart('v');
                        if (!System.Version.TryParse(tag, out var v)) return new Release { State = "none" };
                        var file = d.TryGetValue("assets", out var o) && o is IEnumerable a
                            ? a.OfType<System.Collections.Generic.Dictionary<string, object>>().FirstOrDefault(x => x.Str("name") == Asset) : null;
                        if (file == null || v <= System.Version.Parse(Version)) return new Release { State = "current", Version = tag };
                        var hash = file.Str("digest");
                        latest = new Release
                        {
                            State = "new", Version = tag, Notes = d.Str("body"), Url = file.Str("browser_download_url"),
                            Size = (long)file.Num("size", 0), Hash = hash.StartsWith("sha256:") ? hash.Substring(7) : "",
                        };
                        return latest;
                    }
                }
            }
            catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is ArgumentException || e is InvalidOperationException)
            {
                return new Release { State = "offline" };
            }
        }

        internal static async Task InstallAsync(Action<int> progress)
        {
            var r = latest ?? throw new InvalidOperationException("Kein Update bekannt.");
            // Nur Dateien aus dem eigenen Repo, und nur mit passender Prüfsumme.
            if (!r.Url.StartsWith("https://github.com/" + Repo + "/releases/download/", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Unerwartete Download-Adresse.");
            if (r.Hash.Length != 64) throw new InvalidOperationException("Das Release hat keine Prüfsumme.");

            var exe = Application.ExecutablePath;
            var fresh = exe + ".neu";
            using (var q = await Http.GetAsync(r.Url, HttpCompletionOption.ResponseHeadersRead))
            {
                q.EnsureSuccessStatusCode();
                using (var from = await q.Content.ReadAsStreamAsync())
                using (var to = File.Create(fresh))
                {
                    var buffer = new byte[81920];
                    long done = 0;
                    int n, shown = -1;
                    while ((n = await from.ReadAsync(buffer, 0, buffer.Length)) > 0)
                    {
                        await to.WriteAsync(buffer, 0, n);
                        done += n;
                        var p = r.Size > 0 ? (int)Math.Min(100, done * 100 / r.Size) : 0;
                        if (p != shown) { shown = p; progress(p); }
                    }
                }
            }
            string hash;
            using (var sha = SHA256.Create())
            using (var f = File.OpenRead(fresh)) hash = BitConverter.ToString(sha.ComputeHash(f)).Replace("-", "");
            if (!hash.Equals(r.Hash, StringComparison.OrdinalIgnoreCase)) { File.Delete(fresh); throw new InvalidDataException("Die Prüfsumme des Updates stimmt nicht."); }

            Swap(exe, fresh);
            Process.Start(exe, "--warte " + Process.GetCurrentProcess().Id + " --aktualisiert");
        }

        /// <summary>Eine laufende EXE lässt sich nicht überschreiben, aber umbenennen.</summary>
        internal static void Swap(string exe, string fresh)
        {
            var old = exe + ".alt";
            if (File.Exists(old)) File.Delete(old);
            File.Move(exe, old);
            try { File.Move(fresh, exe); }
            catch { File.Move(old, exe); throw; }
        }

        internal static void CleanUp()
        {
            foreach (var f in new[] { Application.ExecutablePath + ".alt", Application.ExecutablePath + ".neu" })
                try { if (File.Exists(f)) File.Delete(f); } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { }
        }
    }
}
