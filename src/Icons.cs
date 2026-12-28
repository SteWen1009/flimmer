using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace Flimmer
{
    /// <summary>
    /// Holt zu jeder App das offizielle Icon direkt vom Dienst, so wie ein Browser es für
    /// Lesezeichen tut, und legt es lokal ab. Ein selbst gewähltes Logo hat immer Vorrang.
    /// </summary>
    internal static class Icons
    {
        private const int MaxBytes = 1500 * 1024;
        private static readonly string Dir = Path.Combine(Program.DataDir, "Icons");
        private static readonly HttpClient Http = NewClient();
        private static readonly SemaphoreSlim Slots = new SemaphoreSlim(5);
        private static readonly HashSet<string> Busy = new HashSet<string>();

        internal static HttpClient NewClient()
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            ServicePointManager.DefaultConnectionLimit = 16;
            var c = new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate })
            { Timeout = TimeSpan.FromSeconds(20) };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0");
            c.DefaultRequestHeaders.TryAddWithoutValidation("Accept-Language", "de-AT,de;q=0.9,en;q=0.7");
            return c;
        }

        private static string Safe(string id) => Regex.Replace(id ?? "", "[^a-zA-Z0-9_-]", "");
        private static string Web(string id) => Path.Combine(Dir, Safe(id) + ".web");
        private static string Own(string id) => Path.Combine(Dir, Safe(id) + ".own");
        private static string Pick(string id) => File.Exists(Own(id)) ? Own(id) : File.Exists(Web(id)) ? Web(id) : null;

        internal static bool IsOwn(string id) => File.Exists(Own(id));
        internal static long Stamp(string id) { var f = Pick(id); return f == null ? 0 : File.GetLastWriteTimeUtc(f).Ticks / 10000000; }
        internal static byte[] Read(string id) { var f = Safe(id) == "" ? null : Pick(id); return f == null ? null : File.ReadAllBytes(f); }

        internal static void SetOwn(string id, string file)
        {
            var data = File.ReadAllBytes(file);
            if (data.Length > 8 * 1024 * 1024 || Mime(data) == null) throw new InvalidDataException("Kein lesbares Bild: " + file);
            Directory.CreateDirectory(Dir);
            File.WriteAllBytes(Own(id), data);
        }

        internal static void Reset(string id) { if (IsOwn(id)) File.Delete(Own(id)); }

        /// <summary>Oberfläche nennt Apps samt Adresse; was schon da ist, wird sofort gemeldet.</summary>
        internal static void Request(Dictionary<string, object> m, Action<string> done)
        {
            if (!m.TryGetValue("apps", out var o) || !(o is IEnumerable list)) return;
            foreach (var x in list)
            {
                if (!(x is Dictionary<string, object> d)) continue;
                var id = Safe(d.Str("id"));
                if (id == "") continue;
                if (Pick(id) != null) done(id);
                var fresh = File.Exists(Web(id)) && DateTime.UtcNow - File.GetLastWriteTimeUtc(Web(id)) < TimeSpan.FromDays(30);
                if (!fresh) Load(id, d.Str("url"), done);
            }
        }

        private static async void Load(string id, string url, Action<string> done)
        {
            lock (Busy) if (!Busy.Add(id)) return;
            await Slots.WaitAsync().ConfigureAwait(false);
            try
            {
                if (!Uri.TryCreate(url, UriKind.Absolute, out var u)) return;
                var found = new List<Candidate>();
                try
                {
                    using (var r = await Http.GetAsync(u, HttpCompletionOption.ResponseContentRead).ConfigureAwait(false))
                    {
                        var at = r.RequestMessage.RequestUri;
                        var html = await r.Content.ReadAsStringAsync().ConfigureAwait(false);
                        foreach (Match m in Regex.Matches(html, "<link\\b[^>]*>", RegexOptions.IgnoreCase))
                            Add(found, at, Attr(m.Value, "rel"), Attr(m.Value, "href"), Attr(m.Value, "sizes"));
                    }
                }
                catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is InvalidOperationException) { }
                found.Add(new Candidate(new Uri(u, "/apple-touch-icon.png"), 170));
                found.Add(new Candidate(new Uri(u, "/favicon.ico"), 16));
                if (await Fetch(id, found).ConfigureAwait(false)) done(id);
            }
            catch (Exception e) { Log.Write("Icon " + id + ": " + e.Message); }
            finally { Slots.Release(); lock (Busy) Busy.Remove(id); }
        }

        /// <summary>Zweiter Weg: Ist die App offen, nennt die Seite selbst ihre Icons.</summary>
        internal static async void FromPage(string id, CoreWebView2 core, Action<string> done)
        {
            if (File.Exists(Web(id)) && new FileInfo(Web(id)).Length > 1500) return;
            try
            {
                var json = await core.ExecuteScriptAsync(
                    "({links:[...document.querySelectorAll('link[rel~=icon],link[rel^=apple-touch],link[rel=manifest]')].slice(0,40).map(l=>({rel:l.rel,href:l.href,sizes:String(l.sizes||'')}))})");
                var d = Json.Read(json);
                var found = new List<Candidate>();
                if (d != null && d.TryGetValue("links", out var o) && o is IEnumerable list)
                    foreach (var x in list.OfType<Dictionary<string, object>>())
                        Add(found, new Uri(core.Source), x.Str("rel"), x.Str("href"), x.Str("sizes"));
                if (await Fetch(id, found)) done(id);
            }
            catch (Exception e) { Log.Write("Icon " + id + ": " + e.Message); }
        }

        private sealed class Candidate
        {
            internal readonly Uri Url; internal readonly int Size; internal readonly bool Manifest;
            internal Candidate(Uri url, int size, bool manifest = false) { Url = url; Size = size; Manifest = manifest; }
        }

        private static string Attr(string tag, string name)
        {
            var m = Regex.Match(tag, "\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", RegexOptions.IgnoreCase);
            return m.Success ? WebUtility.HtmlDecode(m.Groups[1].Value + m.Groups[2].Value + m.Groups[3].Value) : "";
        }

        private static int SizeOf(string sizes, int fallback)
        {
            var best = 0;
            foreach (Match m in Regex.Matches(sizes ?? "", "(\\d+)x\\d+", RegexOptions.IgnoreCase)) best = Math.Max(best, int.Parse(m.Groups[1].Value.Length > 5 ? "0" : m.Groups[1].Value));
            return best > 0 ? best : fallback;
        }

        private static void Add(List<Candidate> list, Uri page, string rel, string href, string sizes)
        {
            rel = (rel ?? "").ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(href) || !Uri.TryCreate(page, href, out var u) || (u.Scheme != "https" && u.Scheme != "http")) return;
            if (rel.Contains("mask-icon") || rel.Contains("fluid")) return;
            if (rel == "manifest") list.Add(new Candidate(u, 1000, true));
            else if (rel.StartsWith("apple-touch")) list.Add(new Candidate(u, SizeOf(sizes, 180)));
            else if (rel.Split(' ').Contains("icon")) list.Add(new Candidate(u, u.AbsolutePath.EndsWith(".svg") ? 400 : SizeOf(sizes, 32)));
        }

        private static async Task<bool> Fetch(string id, List<Candidate> found)
        {
            foreach (var c in found.Where(c => c.Manifest).Take(2).ToArray())
            {
                try
                {
                    var j = Json.Read(await Http.GetStringAsync(c.Url).ConfigureAwait(false));
                    if (j != null && j.TryGetValue("icons", out var o) && o is IEnumerable icons)
                        foreach (var i in icons.OfType<Dictionary<string, object>>())
                        {
                            var purpose = i.Str("purpose");
                            if (purpose == "monochrome" || !Uri.TryCreate(c.Url, i.Str("src"), out var src)) continue;
                            var size = SizeOf(i.Str("sizes"), i.Str("sizes") == "any" ? 400 : 48);
                            // Maskable-Icons haben viel Rand, darum nur zweite Wahl
                            found.Add(new Candidate(src, purpose.Contains("maskable") && !purpose.Contains("any") ? size / 3 : size));
                        }
                }
                catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is ArgumentException || e is InvalidOperationException) { }
            }
            // Am besten passt etwas um 512 Pixel: scharf, aber kein Riesenbild.
            foreach (var c in found.Where(c => !c.Manifest).OrderByDescending(c => Math.Min(c.Size, 512)).ThenBy(c => c.Size).Take(8))
            {
                try
                {
                    var data = await Http.GetByteArrayAsync(c.Url).ConfigureAwait(false);
                    if (data.Length < 100 || data.Length > MaxBytes || Mime(data) == null) continue;
                    Directory.CreateDirectory(Dir);
                    File.WriteAllBytes(Web(id), data);
                    return true;
                }
                catch (Exception e) when (e is HttpRequestException || e is TaskCanceledException || e is IOException || e is InvalidOperationException) { }
            }
            return false;
        }

        internal static string Mime(byte[] b)
        {
            if (b.Length < 12) return null;
            if (b[0] == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
            if (b[0] == 0xFF && b[1] == 0xD8) return "image/jpeg";
            if (b[0] == 'G' && b[1] == 'I' && b[2] == 'F') return "image/gif";
            if (b[0] == 'R' && b[1] == 'I' && b[8] == 'W' && b[9] == 'E') return "image/webp";
            if (b[0] == 0 && b[1] == 0 && b[2] == 1 && b[3] == 0) return "image/x-icon";
            var head = Encoding.UTF8.GetString(b, 0, Math.Min(b.Length, 1024));
            return head.IndexOf("<svg", StringComparison.OrdinalIgnoreCase) >= 0 && head.IndexOf("<html", StringComparison.OrdinalIgnoreCase) < 0 ? "image/svg+xml" : null;
        }
    }
}
