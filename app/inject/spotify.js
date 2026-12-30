// Läuft nur bei Spotify. Der Webplayer erfährt selbst, welcher Songtext zum Lied gehört und was als
// Nächstes kommt. Flimmer liest das mit und zeigt es neben dem großen Cover. Es verändert dabei nichts:
// Antworten werden nur kopiert, und den Songtext holt der Webplayer über seinen eigenen Knopf.
(() => {
  if (window.top !== window || window.__flimmerSpotify || location.hostname !== 'open.spotify.com') return;
  const post = (m) => { try { (window.webkit && window.webkit.messageHandlers ? window.webkit.messageHandlers.flimmer : window.chrome.webview).postMessage(m); } catch { /* ohne Flimmer */ } };
  const said = new Set();
  const log = (text) => { if (!said.has(text)) { said.add(text); post({ t: 'log', text }); } };
  const TRACK = /track[:/]([A-Za-z0-9]{22})/;
  const idOf = (s) => { const m = TRACK.exec(decodeURIComponent(String(s || ''))); return m ? m[1] : ''; };

  const songs = new Map();       // id -> { title, artist, art }
  const texts = new Map();       // id -> { synced, by, lines } oder null, wenn es keinen gibt
  let machine = [], cluster = [];  // Reihenfolge ab dem laufenden Lied, aus zwei Quellen
  let newest = null;

  // Mitlesen --------------------------------------------------------------------------

  const WATCH = /\/color-lyrics\/|\/track-playback\/|\/connect-state\//;
  const LYRICS = /\/color-lyrics\//;

  const nativeFetch = window.fetch;
  window.fetch = function (...args) {
    const answer = nativeFetch.apply(this, args);
    try {
      const url = String((args[0] && args[0].url) || args[0] || '');
      if (WATCH.test(url)) answer.then((r) => {
        if (r.ok) r.clone().text().then((t) => read(url, t)).catch(() => {});
        else if (LYRICS.test(url) && r.status === 404) keep(idOf(url), null);
      }, () => {});
    } catch { /* darf Spotify nie stören */ }
    return answer;
  };

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (WATCH.test(String(url))) this.addEventListener('load', () => {
      try {
        if (this.status === 404 && LYRICS.test(String(url))) return keep(idOf(url), null);
        read(String(url), this.responseType === 'json' ? JSON.stringify(this.response) : this.responseText);
      } catch { /* andere Antwortform */ }
    });
    return open.call(this, method, url, ...rest);
  };

  if (window.WebSocket) {
    window.WebSocket = class WebSocket extends window.WebSocket {
      constructor(...a) {
        super(...a);
        this.addEventListener('message', (e) => { if (typeof e.data === 'string') read('', e.data); });
      }
    };
  }

  function read(url, text) {
    if (LYRICS.test(url)) return readLyrics(idOf(url), text);
    if (!/"state_machine"|"player_state"/.test(text)) return undefined;
    let data;
    try { data = JSON.parse(text); } catch { return undefined; }
    dig(data, 0);
    return tick();
  }

  function dig(o, depth) {
    if (!o || typeof o !== 'object' || depth > 5) return;
    if (Array.isArray(o)) { for (const x of o.slice(0, 20)) dig(x, depth + 1); return; }
    if (o.state_machine && Array.isArray(o.state_machine.states)) readMachine(o.state_machine, o.state_ref || o.updated_state_ref);
    if (o.player_state && Array.isArray(o.player_state.next_tracks)) readCluster(o.player_state);
    for (const k of ['payloads', 'cluster', 'payload']) dig(o[k], depth + 1);
  }

  const picture = (u) => {
    const s = String(u || '');
    const id = /^spotify:image:([a-z0-9]+)$/i.exec(s);
    return id ? `https://i.scdn.co/image/${id[1]}` : /^https:/.test(s) ? s : '';
  };
  function remember(id, song) {
    if (!id) return;
    const old = songs.get(id) || {};
    songs.set(id, { title: song.title || old.title || '', artist: song.artist || old.artist || '', art: song.art || old.art || '' });
    if (songs.size > 400) songs.delete(songs.keys().next().value);
  }

  // Ablaufplan des Players: Lieder und wie es von einem zum nächsten geht
  function readMachine(m, ref) {
    const tracks = m.tracks || [], states = m.states;
    const uri = (i) => { const t = states[i] && tracks[states[i].track]; return t && t.metadata ? idOf(t.metadata.uri) : ''; };
    for (const t of tracks) {
      const d = t && t.metadata;
      if (!d) continue;
      const images = [...(d.images || [])].sort((a, b) => (b.width || 0) - (a.width || 0));
      remember(idOf(d.uri), { title: d.name, artist: (d.authors || []).map((a) => a.name).filter(Boolean).join(', '), art: picture(images[0] && images[0].url) });
    }
    let i = ref && ref.state_index >= 0 ? ref.state_index : 0;
    const seq = [], seen = new Set();
    while (states[i] && !seen.has(i) && seq.length < 12) {
      seen.add(i);
      const id = uri(i);
      if (id && seq[seq.length - 1] !== id) seq.push(id);
      const go = states[i].transitions || {}, next = go.skip_next || go.advance || go.show_next;
      if (!next || !(next.state_index >= 0)) break;
      i = next.state_index;
    }
    if (seq.length) machine = seq;
  }

  function readCluster(p) {
    const list = [p.track, ...p.next_tracks].filter((t) => t && idOf(t.uri) && !(t.metadata && t.metadata.hidden === 'true'));
    for (const t of list) {
      const d = t.metadata || {};
      remember(idOf(t.uri), { title: d.title, artist: d.artist_name, art: picture(d.image_large_url || d.image_url || d.image_xlarge_url || d.image_small_url) });
    }
    cluster = list.slice(0, 14).map((t) => idOf(t.uri));
  }

  // Was läuft gerade? ---------------------------------------------------------------------

  const title = () => { const d = navigator.mediaSession && navigator.mediaSession.metadata; return String((d && d.title) || ''); };
  function currentId() {
    for (const a of document.querySelectorAll('[data-testid="now-playing-widget"] a[href], a[data-testid="context-item-link"]')) {
      const id = idOf(a.getAttribute('href'));
      if (id) return id;
    }
    const t = title();
    for (const id of [...machine, ...cluster]) if (t && (songs.get(id) || {}).title === t) return id;
    return '';
  }

  // Warteschlange -----------------------------------------------------------------------

  const after = (seq, id) => { const i = seq.indexOf(id); return i >= 0 ? seq.slice(i + 1) : []; };
  function queue(id) {
    const a = after(machine, id), b = after(cluster, id);
    if (!a.length) return b;
    const last = b.indexOf(a[a.length - 1]);
    return last >= 0 ? [...a, ...b.slice(last + 1)] : a;
  }

  // Fehlt der Name, nennt ihn Spotifys öffentliche Vorschau (dieselbe, die Chats für Links nutzen)
  const looking = new Set();
  async function lookUp(ids) {
    for (const id of ids) {
      if ((songs.get(id) || {}).title || looking.has(id)) continue;
      looking.add(id);
      try {
        const r = await nativeFetch.call(window, `https://open.spotify.com/oembed?url=spotify:track:${id}`);
        if (r.ok) { const d = await r.json(), s = songs.get(id) || {}; remember(id, { title: s.title || d.title, art: s.art || picture(d.thumbnail_url) }); }
      } catch { /* dann eben ohne */ }
    }
  }

  let queueSent = '';
  function sendQueue() {
    const id = currentId(), now = title();
    const ids = id ? queue(id).slice(0, 6) : [];
    lookUp(ids);
    const items = [];
    for (const x of ids) { const s = songs.get(x); if (!s || !s.title) break; items.push(s); }
    const m = { t: 'queue', title: now, items }, s = JSON.stringify(m);
    if (now && s !== queueSent) { queueSent = s; post(m); }
  }

  // Songtext ----------------------------------------------------------------------------

  function readLyrics(id, text) {
    try {
      const l = JSON.parse(text).lyrics;
      const lines = (l.lines || []).map((x) => [Math.max(0, Number(x.startTimeMs) || 0), String(x.words || '').trim()]);
      keep(id, lines.length ? { synced: l.syncType === 'LINE_SYNCED' || l.syncType === 'SYLLABLE_SYNCED', by: String(l.providerDisplayName || l.provider || ''), lines } : null);
    } catch { log('Songtext: unbekannte Antwort'); }
  }
  function keep(id, text) {
    if (id) texts.set(id, text);
    newest = { id, text, at: performance.now() };
    tick();
  }

  let wanted = false, openedByUs = false, shownFor = null, since = 0, lastTitle = '';
  const button = () => document.querySelector('[data-testid="lyrics-button"]');
  const isOpen = () => location.pathname.startsWith('/lyrics') || !!document.querySelector('[data-testid="lyrics-line"], [data-testid="fullscreen-lyric"]');

  function send(id, text) {
    shownFor = `${id}|${title()}`;
    post({ t: 'lyrics', title: title(), synced: !!(text && text.synced), by: text ? text.by : '', lines: text ? text.lines.slice(0, 500) : [] });
  }

  function sendLyrics() {
    const now = title(), id = currentId(), t = performance.now();
    if (now !== lastTitle) { lastTitle = now; since = t; }
    if (!wanted || !now || shownFor === `${id}|${now}`) return;
    if (id && texts.has(id)) return send(id, texts.get(id));
    // Kennt die Seite die Kennung nicht, gilt der Text, der rund um den Liedwechsel kam
    if (!id && newest && newest.text && newest.at > since - 5000) return send(id, newest.text);
    if (!isOpen()) {
      const b = button();
      if (b && !b.disabled) { if (t - since > 300 && !openedByUs) { openedByUs = true; b.click(); } }
      else if (t - since > 3000) { if (!b) log('Songtext: Knopf nicht gefunden'); return send(id, null); }
    }
    if (t - since > 4000) {
      const lines = [...document.querySelectorAll('[data-testid="lyrics-line"], [data-testid="fullscreen-lyric"]')].map((n) => [0, n.textContent.trim()]);
      if (lines.length) return send(id, { synced: false, by: '', lines });
    }
    if (t - since > 9000) { if (isOpen() || !button()) log('Songtext: nichts gekommen'); return send(id, null); }
    return undefined;
  }

  function lyrics(on) {
    if (on === wanted) return;
    wanted = on;
    shownFor = null;
    since = performance.now();
    // Aufgeräumt verlassen: Hat Flimmer die Ansicht geöffnet, geht es zurück zur vorigen Seite
    if (!on && openedByUs) { const b = button(); if (b && isOpen()) b.click(); }
    openedByUs = false;
    tick();
  }

  function tick() { try { sendQueue(); sendLyrics(); } catch (e) { log(`Spotify: ${e && e.message}`); } }
  setInterval(tick, 500);

  Object.defineProperty(window, '__flimmerSpotify', { value: { lyrics }, enumerable: false });
})();
