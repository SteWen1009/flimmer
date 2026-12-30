// Läuft in jeder App-Seite. Meldet Flimmer, was gerade spielt, und nimmt
// Befehle wie Pause oder Nächster Titel entgegen.
(() => {
  if (window.top !== window || window.__flimmer) return;
  const post = (m) => { try { window.chrome.webview.postMessage(m); } catch { /* ohne Flimmer */ } };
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

  let last = '';
  function report() {
    const d = ms && ms.metadata;
    const art = d && d.artwork && d.artwork.length ? d.artwork[Math.min(1, d.artwork.length - 1)].src : '';
    const m = {
      t: 'media', playing: isPlaying(),
      title: String((d && d.title) || '').slice(0, 200),
      artist: String((d && d.artist) || '').slice(0, 200),
      art: /^https:/.test(art) ? art.slice(0, 1000) : '',
    };
    const s = JSON.stringify(m);
    if (s !== last) { last = s; post(m); }
  }
  setInterval(report, 1000);

  const cmd = (c) => {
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

  Object.defineProperty(window, '__flimmer', { value: { cmd, leave, report, handlers }, enumerable: false });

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
