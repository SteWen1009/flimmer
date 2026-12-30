import Cocoa

/// Holt zu jeder App das offizielle Icon direkt vom Dienst, so wie ein Browser es für
/// Lesezeichen tut, und legt es lokal ab. Ein selbst gewähltes Logo hat immer Vorrang.
enum Icons {
    private static let dir = Paths.data.appendingPathComponent("Icons")
    private static var busy = Set<String>()
    private static let http: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 20
        c.httpMaximumConnectionsPerHost = 4
        c.httpAdditionalHeaders = [
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
            "Accept-Language": "de-AT,de;q=0.9,en;q=0.7",
        ]
        return URLSession(configuration: c)
    }()

    private static func safe(_ id: String) -> String { id.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") } }
    private static func webFile(_ id: String) -> URL { dir.appendingPathComponent(safe(id) + ".web") }
    private static func ownFile(_ id: String) -> URL { dir.appendingPathComponent(safe(id) + ".own") }
    private static func has(_ u: URL) -> Bool { FileManager.default.fileExists(atPath: u.path) }
    private static func pick(_ id: String) -> URL? { safe(id) == "" ? nil : has(ownFile(id)) ? ownFile(id) : has(webFile(id)) ? webFile(id) : nil }
    private static func date(_ u: URL) -> Date { (try? FileManager.default.attributesOfItem(atPath: u.path)[.modificationDate] as? Date) ?? .distantPast }

    static func isOwn(_ id: String) -> Bool { has(ownFile(id)) }
    static func stamp(_ id: String) -> Int { pick(id).map { Int(date($0).timeIntervalSince1970) } ?? 0 }
    static func read(_ id: String) -> Data? { pick(id).flatMap { try? Data(contentsOf: $0) } }

    static func setOwn(_ id: String, _ file: URL) {
        guard let d = try? Data(contentsOf: file), d.count <= 8 * 1024 * 1024, mime(d) != nil else { return Log.write("Kein lesbares Bild: \(file.path)") }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try? d.write(to: ownFile(id))
    }
    static func reset(_ id: String) { try? FileManager.default.removeItem(at: ownFile(id)) }

    /// Oberfläche nennt Apps samt Adresse; was schon da ist, wird sofort gemeldet.
    @MainActor static func request(_ m: Obj, _ done: @escaping (String) -> Void) {
        for x in m["apps"] as? [Obj] ?? [] {
            let id = safe(x.str("id"))
            if id == "" { continue }
            if pick(id) != nil { done(id) }
            if Date().timeIntervalSince(date(webFile(id))) < 30 * 86400 || busy.contains(id) { continue }
            guard let u = URL(string: x.str("url")) else { continue }
            busy.insert(id)
            Task { @MainActor in
                let ok = await load(id, u)
                busy.remove(id)
                if ok { done(id) }
            }
        }
    }

    private struct Candidate { let url: URL, size: Int; var manifest = false }

    private static func get(_ u: URL) async -> (Data, URL)? {
        guard let (d, r) = try? await http.data(from: u), let h = r as? HTTPURLResponse else { return nil }
        return h.statusCode < 400 || u.path.count < 2 ? (d, h.url ?? u) : nil
    }

    private static func load(_ id: String, _ u: URL) async -> Bool {
        var found: [Candidate] = []
        if let (d, at) = await get(u) {
            let html = String(decoding: d, as: UTF8.self)
            for tag in matches(#"<link\b[^>]*>"#, html).map({ $0[0] }) { add(&found, at, attr(tag, "rel"), attr(tag, "href"), attr(tag, "sizes")) }
        }
        if let a = URL(string: "/apple-touch-icon.png", relativeTo: u) { found.append(Candidate(url: a.absoluteURL, size: 170)) }
        if let f = URL(string: "/favicon.ico", relativeTo: u) { found.append(Candidate(url: f.absoluteURL, size: 16)) }
        return await fetch(id, found)
    }

    /// Zweiter Weg: Ist die App offen, nennt die Seite selbst ihre Icons.
    @MainActor static func fromPage(_ v: AppView, _ done: @escaping (String) -> Void) {
        let id = v.info.id
        if let size = (try? FileManager.default.attributesOfItem(atPath: webFile(id).path))?[.size] as? Int, size > 1500 { return }
        Task { @MainActor in
            let list = await v.ask("[...document.querySelectorAll('link[rel~=icon],link[rel^=apple-touch],link[rel=manifest]')].slice(0,40).map(l=>({rel:l.rel,href:l.href,sizes:String(l.sizes||'')}))") as? [Obj] ?? []
            guard !v.closed, let page = v.web.url else { return }
            var found: [Candidate] = []
            for x in list { add(&found, page, x.str("rel"), x.str("href"), x.str("sizes")) }
            if await fetch(id, found) { done(id) }
        }
    }

    private static func matches(_ pattern: String, _ s: String) -> [[String]] {
        guard let r = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else { return [] }
        let ns = s as NSString
        return r.matches(in: s, range: NSRange(location: 0, length: ns.length)).map { m in
            (0..<m.numberOfRanges).map { m.range(at: $0).location == NSNotFound ? "" : ns.substring(with: m.range(at: $0)) }
        }
    }
    private static func attr(_ tag: String, _ name: String) -> String {
        guard let m = matches("\\b\(name)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", tag).first else { return "" }
        return m.dropFirst().joined().replacingOccurrences(of: "&amp;", with: "&")
    }
    private static func sizeOf(_ s: String, _ fallback: Int) -> Int { matches(#"(\d{1,5})x\d+"#, s).compactMap { Int($0[1]) }.max() ?? fallback }

    private static func add(_ list: inout [Candidate], _ page: URL, _ rel: String, _ href: String, _ sizes: String) {
        let rel = rel.lowercased()
        guard href != "", let u = URL(string: href, relativeTo: page)?.absoluteURL, u.scheme == "https" || u.scheme == "http" else { return }
        if rel.contains("mask-icon") || rel.contains("fluid") { return }
        if rel == "manifest" { list.append(Candidate(url: u, size: 1000, manifest: true)) }
        else if rel.hasPrefix("apple-touch") { list.append(Candidate(url: u, size: sizeOf(sizes, 180))) }
        else if rel.split(separator: " ").contains("icon") { list.append(Candidate(url: u, size: u.path.hasSuffix(".svg") ? 400 : sizeOf(sizes, 32))) }
    }

    private static func fetch(_ id: String, _ start: [Candidate]) async -> Bool {
        var found = start
        for c in start.filter({ $0.manifest }).prefix(2) {
            guard let (d, _) = await get(c.url), let j = readJson(d) else { continue }
            for i in j["icons"] as? [Obj] ?? [] {
                let purpose = i.str("purpose")
                guard purpose != "monochrome", let u = URL(string: i.str("src"), relativeTo: c.url)?.absoluteURL else { continue }
                let size = sizeOf(i.str("sizes"), i.str("sizes") == "any" ? 400 : 48)
                // Maskable-Icons haben viel Rand, darum nur zweite Wahl
                found.append(Candidate(url: u, size: purpose.contains("maskable") && !purpose.contains("any") ? size / 3 : size))
            }
        }
        // Am besten passt etwas um 512 Pixel: scharf, aber kein Riesenbild.
        let best = found.filter { !$0.manifest }.sorted { (min($0.size, 512), -$0.size) > (min($1.size, 512), -$1.size) }
        for c in best.prefix(8) {
            guard let (d, _) = await get(c.url), d.count >= 100, d.count <= 1500 * 1024, mime(d) != nil else { continue }
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            do { try d.write(to: webFile(id)); return true } catch { return false }
        }
        return false
    }

    static func mime(_ d: Data) -> String? {
        let b = [UInt8](d.prefix(12))
        if b.count < 12 { return nil }
        if b.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return "image/png" }
        if b.starts(with: [0xFF, 0xD8]) { return "image/jpeg" }
        if b.starts(with: Array("GIF".utf8)) { return "image/gif" }
        if b.starts(with: Array("RI".utf8)), b[8] == 0x57, b[9] == 0x45 { return "image/webp" }
        if b.starts(with: [0, 0, 1, 0]) { return "image/x-icon" }
        let head = String(decoding: d.prefix(1024), as: UTF8.self).lowercased()
        return head.contains("<svg") && !head.contains("<html") ? "image/svg+xml" : nil
    }
}
