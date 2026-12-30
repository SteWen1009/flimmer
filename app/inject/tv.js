// Adjustments for YouTube's TV view.
// The idea comes from VacuumTube (MIT, github.com/shy1132/VacuumTube).
(() => {
  if (window.top !== window || window.__flimmerTv) return;
  window.__flimmerTv = true;
  const post = (m) => { try { (window.webkit && window.webkit.messageHandlers ? window.webkit.messageHandlers.flimmer : window.chrome.webview).postMessage(m); } catch { /* without Flimmer */ } };

  // TVs reject nonsense values (e.g. 9999 frames per second), Chromium accepts
  // everything. YouTube then thinks the device is weak and delivers only 720p.
  if (window.MediaSource) {
    const native = MediaSource.isTypeSupported.bind(MediaSource);
    const hdr = () => matchMedia('(dynamic-range: high)').matches;
    const limit = {
      width: (v) => v > 0 && v <= 7680, height: (v) => v > 0 && v <= 4320,
      framerate: (v) => v > 0 && v <= 120, bitrate: (v) => v > 0 && v <= 2e8, channels: (v) => v > 0 && v <= 8,
    };
    MediaSource.isTypeSupported = (type) => {
      const [mime, ...params] = String(type).split(';').map((s) => s.trim());
      const keep = [mime];
      for (const p of params) {
        const i = p.indexOf('=');
        const k = p.slice(0, i).trim().toLowerCase();
        const v = p.slice(i + 1).trim().replace(/^"|"$/g, '');
        if (limit[k]) { if (!limit[k](Number(v))) return false; }
        else if (k === 'eotf') { if (v !== 'bt709' && !(/^(smpte2084|arib-std-b67)$/.test(v) && hdr())) return false; }
        else if (k === 'cryptoblockformat') { if (v !== 'subsample') return false; }
        else if (k === 'decode-to-texture') { if (v !== 'true' && v !== 'false') return false; }
        else keep.push(p);
      }
      return native(keep.join('; '));
    };
  }

  // The TV interface's exit dialog leads back to the home screen.
  window.close = () => post({ t: 'goHome' });

  const tap = (keyCode) => {
    for (const type of ['keydown', 'keyup']) {
      const e = new Event(type, { bubbles: true });
      e.keyCode = keyCode;
      document.dispatchEvent(e);
    }
  };
  // Backspace and right click go back (YouTube handles Esc itself).
  addEventListener('keydown', (e) => {
    const n = document.activeElement;
    if (e.key === 'Backspace' && !(n && (n.tagName === 'INPUT' || n.isContentEditable))) { e.preventDefault(); e.stopImmediatePropagation(); tap(27); }
  }, true);
  addEventListener('contextmenu', (e) => { e.preventDefault(); tap(27); }, true);

  let timer = 0;
  addEventListener('mousemove', () => {
    document.documentElement.style.cursor = 'default';
    clearTimeout(timer);
    timer = setTimeout(() => { document.documentElement.style.cursor = 'none'; }, 3000);
  }, true);
})();
