// Läuft in jeder App-Seite. Meldet Flimmer, was gerade spielt, und nimmt
// Befehle wie Pause oder Nächster Titel entgegen.
(() => {
  if (window.top !== window || window.__flimmer) return;
  const MAC = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.flimmer);
  const post = (m) => { try { (MAC ? window.webkit.messageHandlers.flimmer : window.chrome.webview).postMessage(m); } catch { /* ohne Flimmer */ } };
  const PLAYER = '/*PLAYER*/';
  const handlers = Object.create(null);
  const elements = new Set();

  const ms = navigator.mediaSession;
  if (ms && ms.setActionHandler) {
    const original = ms.setActionHandler.bind(ms);
    ms.setActionHandler = (action, fn) => {
      if (fn) handlers[action] = fn; else delete handlers[action];
      return original(action, fn);
    };
  }
  // Wo im Lied wir sind, sagen viele Musikseiten nur dem Browser.
  let position = null;
  if (ms && ms.setPositionState) {
    const original = ms.setPositionState.bind(ms);
    ms.setPositionState = (s) => {
      position = s && s.duration > 0 && isFinite(s.duration) ? { d: s.duration, p: s.position || 0, r: s.playbackRate || 1, at: performance.now() } : null;
      return s === undefined ? original() : original(s);
    };
  }

  // Auch Player erfassen, die nie im Dokument auftauchen (z. B. Spotify).
  const proto = HTMLMediaElement.prototype;
  const nativePlay = proto.play;
  proto.play = function (...args) {
    if (!elements.has(this)) {
      elements.add(this);
      for (const e of ['playing', 'pause', 'ended']) this.addEventListener(e, () => setTimeout(report, 60));
    }
    return nativePlay.apply(this, args);
  };

  const media = () => new Set([...elements, ...document.querySelectorAll('video, audio')]);
  const isPlaying = () => {
    if (ms && ms.playbackState && ms.playbackState !== 'none') return ms.playbackState === 'playing';
    for (const m of media()) if (!m.paused && !m.ended && !m.muted && m.readyState > 2) return true;
    return false;
  };

  // Das große Video der Seite, nicht irgendeine Vorschau
  function bigVideo() {
    let best = null, size = innerWidth * innerHeight * 0.12;
    for (const v of media()) {
      if (v.tagName !== 'VIDEO' || !v.isConnected || v.readyState < 2) continue;
      const r = v.getBoundingClientRect();
      const s = r.width * r.height * (v.paused ? 0.5 : 1);
      if (s > size) { size = s; best = v; }
    }
    return best;
  }

  function progress(playing) {
    const now = performance.now();
    if (position) {
      if (playing) position.p = Math.min(position.d, position.p + (now - position.at) / 1000 * position.r);
      position.at = now;
      return { pos: position.p, dur: position.d };
    }
    const m = miniVideo || bigVideo() || [...media()].find((x) => !x.paused) || [...media()].find((x) => x.currentTime > 0);
    return m && m.duration > 0 && isFinite(m.duration) ? { pos: m.currentTime, dur: m.duration } : { pos: 0, dur: 0 };
  }

  // Netflix bricht ab, wenn man sein Video direkt verschiebt
  const canSeek = (dur) => dur > 0 && !/(^|\.)netflix\.com$/.test(location.hostname);

  let last = '', lastAt = 0, lastPos = 0, lastPlaying = false;
  function report() {
    const d = ms && ms.metadata;
    const width = (a) => parseInt(String(a.sizes || '').split('x')[0], 10) || 0;
    const art = d && d.artwork && d.artwork.length ? [...d.artwork].sort((a, b) => width(b) - width(a))[0].src : '';
    const playing = isPlaying();
    const { pos, dur } = progress(playing);
    const m = {
      t: 'media', playing,
      title: String((d && d.title) || '').slice(0, 200),
      artist: String((d && d.artist) || '').slice(0, 200),
      art: /^https:/.test(art) ? art.slice(0, 1000) : '',
      seek: canSeek(dur), dur: Math.round(dur),
    };
    // Die Position läuft in der Oberfläche von selbst weiter, gemeldet wird nur ein Sprung.
    const s = JSON.stringify(m), now = performance.now();
    const expected = lastPos + (lastPlaying ? (now - lastAt) / 1000 : 0);
    if (s === last && Math.abs(pos - expected) < 0.4) return;
    last = s; lastAt = now; lastPos = pos; lastPlaying = playing;
    post({ ...m, pos: Math.round(pos * 10) / 10 });
  }
  setInterval(report, 1000);

  const cmd = (c) => {
    if (c === 'seekbackward' || c === 'seekforward') {
      const by = c === 'seekforward' ? 10 : -10, v = miniVideo || bigVideo();
      if (v && isFinite(v.duration) && canSeek(v.duration)) v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + by));
      else if (handlers[c]) handlers[c]({ action: c, seekOffset: 10 });
      setTimeout(report, 150);
      return true;
    }
    if (handlers[c]) { handlers[c]({ action: c }); setTimeout(report, 250); return true; }
    if (location.hostname === 'open.spotify.com') {
      const id = { play: 'playpause', pause: 'playpause', nexttrack: 'skip-forward', previoustrack: 'skip-back' }[c];
      const b = id && document.querySelector(`[data-testid="control-button-${id}"]`);
      if (b) { b.click(); setTimeout(report, 250); return true; }
    }
    if (c === 'pause') { let n = 0; for (const m of media()) if (!m.paused) { m.pause(); n++; } setTimeout(report, 250); return n > 0; }
    if (c === 'play') { for (const m of media()) if (m.paused && m.currentTime > 0) { m.play(); return true; } }
    return false;
  };

  // Beim Verlassen einer Video-App: alles anhalten, was läuft.
  const leave = () => { for (const m of media()) if (!m.paused) m.pause(); report(); };

  // Mini-Player: Nur das Video füllt das (dann sehr kleine) Fenster, die Seite dahinter bleibt, wie sie ist.
  let miniVideo = null, pushed = false, cover = null;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('video::-webkit-media-controls { display: none !important; } video { cursor: pointer !important; }');

  const canMini = () => {
    const v = bigVideo();
    if (!v || v.paused || v.ended) return false;
    if (PLAYER) return (location.pathname + location.hash).includes(PLAYER);
    return !v.muted && v.duration >= 240;      // keine Trailer und Vorschauen; Livestreams sind unendlich lang
  };

  // Chromium lässt im Vollbild nur das Video selbst anklicken. Das × ist darum bloß gemalt,
  // und die Klicks werden am Fenster abgefangen, bevor die Seite sie sieht.
  let cross = null;
  function buildCover() {
    cover = document.createElement('flimmer-mini');
    const root = cover.attachShadow({ mode: 'closed' });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      :host { all: initial; position: fixed; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; background: none; pointer-events: none; }
      i { position: absolute; top: 8px; right: 8px; width: min(34px, 26vh); height: min(34px, 26vh); border-radius: 50%; background: #000b; color: #f0f3ee;
        font: 400 min(20px, 15vh)/min(34px, 26vh) 'Segoe UI', system-ui, sans-serif; text-align: center; opacity: 0; transition: opacity .15s linear; }
      i.da { opacity: 1; }
      i.an { background: #f0f3ee; color: #000; }`);
    root.adoptedStyleSheets = [css];
    cross = document.createElement('i');
    cross.textContent = '×';
    root.append(cross);
    cover.popover = 'manual';
  }
  const onCross = (e) => { const z = 14 + Math.min(34, innerHeight * 0.26); return e.clientX > innerWidth - z && e.clientY < z; };
  for (const t of ['click', 'auxclick', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'mousemove', 'pointermove', 'contextmenu', 'wheel']) {
    addEventListener(t, (e) => {
      if (!miniVideo) return;
      e.stopImmediatePropagation();
      if (t !== 'wheel') e.preventDefault();
      if (t === 'mousemove' && cross) { cross.classList.add('da'); cross.classList.toggle('an', onCross(e)); }
      if (t === 'click') post({ t: onCross(e) ? 'miniClose' : 'miniOpen' });
    }, { capture: true, passive: t === 'wheel' });
  }
  document.addEventListener('mouseleave', () => { if (cross) cross.classList.remove('da', 'an'); });

  // Mac: Vollbild bekommt dort ein eigenes Fenster. Darum füllt das Video per CSS die Seite aus:
  // Alles über ihm wird durchlässig, alles daneben unsichtbar.
  const alone = new CSSStyleSheet();
  alone.replaceSync(`
    [data-flimmer-weg] { position: static !important; transform: none !important; translate: none !important; scale: none !important; rotate: none !important; filter: none !important; backdrop-filter: none !important;
      perspective: none !important; contain: none !important; container-type: normal !important; content-visibility: visible !important; clip-path: none !important; mask: none !important; overflow: visible !important;
      opacity: 1 !important; will-change: auto !important; z-index: auto !important; animation: none !important; transition: none !important; visibility: visible !important; }
    [data-flimmer-weg] > :not([data-flimmer-weg]):not([data-flimmer-film]):not(flimmer-mini) { visibility: hidden !important; }
    [data-flimmer-film] { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; min-width: 0 !important; min-height: 0 !important; max-width: none !important; max-height: none !important;
      margin: 0 !important; padding: 0 !important; transform: none !important; object-fit: contain !important; z-index: 2147483646 !important; background: #000 !important; visibility: visible !important; opacity: 1 !important; }
    html[data-flimmer-weg], html[data-flimmer-weg] body { background: #000 !important; overflow: hidden !important; }`);
  let freed = [], guard = 0;
  function free(v) {
    let n = v;
    v.setAttribute('data-flimmer-film', '');
    freed = [v];
    while (n) {
      const root = n.getRootNode();
      if (root.adoptedStyleSheets && !root.adoptedStyleSheets.includes(alone)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, alone];
      const up = n.assignedSlot || n.parentElement || (root instanceof ShadowRoot ? root.host : null);
      if (up) { up.setAttribute('data-flimmer-weg', ''); freed.push(up); }
      n = up;
    }
    clearInterval(guard);
    guard = setInterval(() => { if (miniVideo && !miniVideo.isConnected) { bind(); post({ t: 'miniLost' }); } }, 400);
  }
  function bind() {
    clearInterval(guard);
    for (const n of freed) { n.removeAttribute('data-flimmer-weg'); n.removeAttribute('data-flimmer-film'); }
    freed = [];
  }

  async function mini(on) {
    if (on) {
      const v = miniVideo && miniVideo.isConnected ? miniVideo : bigVideo();
      if (!v) return false;
      const already = document.fullscreenElement === v;
      if (MAC) { bind(); free(v); }
      else try { if (!already) await v.requestFullscreen(); } catch { return false; }
      miniVideo = v; pushed = !already && !MAC;
      const root = v.getRootNode();
      if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      if (!cover) buildCover();
      (document.body || document.documentElement).append(cover);
      try { cover.showPopover(); } catch { /* geht auch ohne */ }
      return true;
    }
    if (!miniVideo) return false;
    const root = miniVideo.getRootNode();
    if (root.adoptedStyleSheets) root.adoptedStyleSheets = root.adoptedStyleSheets.filter((x) => x !== sheet);
    miniVideo = null;
    if (MAC) bind();
    if (cover) { cover.remove(); cross.classList.remove('da', 'an'); }
    if (pushed && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    return true;
  }
  document.addEventListener('fullscreenchange', () => {
    // Nächste Folge, neues Videoelement: Flimmer schaltet den Mini-Player neu ein
    if (miniVideo && !MAC && !document.fullscreenElement) post({ t: 'miniLost' });
  });

  // Seitenwechsel ohne Neuladen, damit bei Spotify die Musik weiterläuft
  const route = async (path) => {
    const main = document.querySelector('main') || document.body, before = main.textContent.length;
    history.pushState({}, '', path);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    for (let i = 0; i < 15; i++) {
      await new Promise((ok) => setTimeout(ok, 100));
      if (location.pathname !== path) return false;
      if ((document.querySelector('main') || document.body).textContent.length !== before) return true;
    }
    return false;
  };

  // Suchfeld der Seite ausfüllen, für Dienste ohne Suchbegriff in der Adresse
  const fill = async (text) => {
    for (let i = 0; i < 60; i++) {
      const f = [...document.querySelectorAll('input')].find((n) => /^(search|text|)$/.test(n.getAttribute('type') || '') && n.getBoundingClientRect().width > 60 &&
        (n.type === 'search' || /such|search/i.test([n.name, n.id, n.placeholder, n.className, n.getAttribute('aria-label'), n.getAttribute('data-testid'), n.getAttribute('role')].join(' '))));
      if (f) {
        f.focus();
        // Über den Browser schreiben, nicht über die Seite, sonst merken React und Co. nichts davon
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, text);
        f.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
        f.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      await new Promise((ok) => setTimeout(ok, 200));
    }
    return false;
  };

  Object.defineProperty(window, '__flimmer', { value: { cmd, leave, report, handlers, canMini, mini, route, fill, inMini: () => !!miniVideo }, enumerable: false });

  // Textfelder: dort gehören Pos1 und Rücktaste dem Schreiben.
  const editable = (n) => {
    while (n && n.shadowRoot && n.shadowRoot.activeElement) n = n.shadowRoot.activeElement;
    return !!n && (n.isContentEditable || n.tagName === 'TEXTAREA' ||
      (n.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|color|file|image)$/i.test(n.type)));
  };
  let wasEditing = false;
  const editing = () => {
    const e = editable(document.activeElement) || (document.activeElement && document.activeElement.tagName === 'IFRAME');
    if (e !== wasEditing) { wasEditing = e; post({ t: 'editing', on: e }); }
  };
  addEventListener('focusin', editing, true);
  addEventListener('focusout', () => setTimeout(editing, 0), true);

  // Controller
  const map = { 0: 'Enter', 1: 'Back', 8: 'Home', 9: 'Menu', 16: 'Home', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
  const held = new Map();
  let armed = false;
  if (navigator.getGamepads) {
    setInterval(() => {
      const now = new Set();
      if (document.hasFocus()) {
        for (const p of navigator.getGamepads()) {
          if (!p || !p.connected || p.mapping !== 'standard') continue;
          for (const i in map) if (p.buttons[i] && p.buttons[i].pressed) now.add(map[i]);
          const [x = 0, y = 0] = p.axes;
          if (Math.abs(x) > 0.6 && Math.abs(x) > Math.abs(y)) now.add(x < 0 ? 'ArrowLeft' : 'ArrowRight');
          else if (Math.abs(y) > 0.6) now.add(y < 0 ? 'ArrowUp' : 'ArrowDown');
        }
      }
      if (!armed) { if (!now.size) armed = true; return; }
      const t = performance.now();
      for (const k of now) {
        const h = held.get(k);
        if (h === undefined) { held.set(k, t + 420); post({ t: 'pad', key: k }); }
        else if (k.startsWith('Arrow') && t >= h) { held.set(k, t + 120); post({ t: 'pad', key: k }); }
      }
      for (const k of [...held.keys()]) if (!now.has(k)) held.delete(k);
    }, 16);
    const rearm = () => { armed = false; held.clear(); };
    addEventListener('focus', rearm);
    document.addEventListener('visibilitychange', rearm);
  }
})();
