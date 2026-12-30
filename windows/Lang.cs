using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Microsoft.Win32;

namespace Flimmer
{
    /// <summary>Texts of the program itself. They come from the same files as the interface (app/ui/lang).</summary>
    internal static class Lang
    {
        private static readonly string[] Known = { "en", "de", "fr", "es", "ru" };
        private static readonly Dictionary<string, Dictionary<string, object>> Texts = new Dictionary<string, Dictionary<string, object>>();

        /// <summary>What Windows prefers, best first: the display language, then the user's language list.</summary>
        internal static readonly string[] System = Find();

        private static string[] Find()
        {
            var list = new List<string> { CultureInfo.CurrentUICulture.Name };
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(@"Control Panel\International\User Profile"))
                    if (k?.GetValue("Languages") is string[] more) list.AddRange(more);
            }
            catch (Exception e) { Log.Write(e); }
            return list.Where(x => !string.IsNullOrEmpty(x)).Distinct().ToArray();
        }

        /// <summary>The chosen language, otherwise the first one of the system that Flimmer speaks, otherwise English.</summary>
        internal static string Current
        {
            get
            {
                var chosen = Settings.State.Obj("settings").Str("lang");
                return Known.Contains(chosen) ? chosen : System.Select(x => x.Split('-')[0].ToLowerInvariant()).FirstOrDefault(Known.Contains) ?? "en";
            }
        }

        private static Dictionary<string, object> Load(string id)
        {
            if (Texts.TryGetValue(id, out var t)) return t;
            var s = Resources.Text("ui/lang/" + id + ".js");
            return Texts[id] = Json.Read(s.Substring(s.IndexOf('{')).TrimEnd().TrimEnd(';'));
        }

        /// <summary>Text for a key, with name and value pairs for the {placeholders}.</summary>
        internal static string Say(string key, params string[] values)
        {
            var text = Load(Current).Str(key);
            if (text == "") text = Load("en").Str(key);
            for (var i = 0; i + 1 < values.Length; i += 2) text = text.Replace("{" + values[i] + "}", values[i + 1]);
            return text == "" ? key : text;
        }

        /// <summary>Labels for the bar inside the apps: home, close, quick menu.</summary>
        internal static string Bar => Json.Write(new[] { Say("home"), Say("close"), Say("quickMenu") });
    }
}
