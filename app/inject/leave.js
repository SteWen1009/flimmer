// The way back: when the mouse touches the top edge, "Home" and "Close" appear.
// The first few times it also shows briefly which keys do the same.
(() => {
  if (window.top !== window || window.__flimmerLeave) return;
  const MAC = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.flimmer);
  const post = (m) => { try { (MAC ? window.webkit.messageHandlers.flimmer : window.chrome.webview).postMessage(m); } catch { /* without Flimmer */ } };
  let WORDS = /*WORDS*/['Home', 'Close', 'Quick menu']/*END*/;
  let host = null, box = null, hideTimer = 0, edgeTimer = 0;

  const CSS = `
    :host { all: initial; position: fixed; inset: 0 0 auto 0; margin: 0; padding: 0; border: 0; width: 100%; height: 0; background: none; overflow: visible; z-index: 2147483647; }
    div { position: absolute; top: 0; left: 50%; display: flex; align-items: center; flex-wrap: wrap; justify-content: center; width: max-content; max-width: 94vw; box-sizing: border-box; gap: 6px; padding: 8px; border-radius: 0 0 18px 18px;
      background: #0d100e; box-shadow: 0 10px 40px rgba(0,0,0,.6); font: 500 16px/1.2 'Segoe UI', system-ui, sans-serif; color: #f0f3ee;
      transform: translate(-50%, -110%); opacity: 0; transition: transform .2s cubic-bezier(.2,.8,.2,1), opacity .15s linear; pointer-events: none; white-space: nowrap; }
    div.on { transform: translate(-50%, 0); opacity: 1; pointer-events: auto; }
    button { all: unset; cursor: pointer; padding: 11px 18px; border-radius: 11px; }
    button:hover { background: #f0f3ee; color: #000; }
    kbd { font: inherit; color: #939b95; margin-left: 9px; }
    button:hover kbd { color: #3a403c; }`;

  function build() {
    host = document.createElement('flimmer-leiste');
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    box = document.createElement('div');
    for (const [text, key, t] of [[WORDS[0], MAC ? '⌘ S' : 'F2', 'goHome'], [WORDS[1], MAC ? '⌘ W' : 'F4', 'closeMe'], [WORDS[2], MAC ? '⌘ K' : 'F1', 'menu']]) {
      const b = document.createElement('button');
      const k = document.createElement('kbd');
      b.tabIndex = -1;
      k.textContent = key;
      b.append(text, k);
      b.addEventListener('click', (e) => { e.stopPropagation(); hide(); post({ t }); });
      box.append(b);
    }
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick']) box.addEventListener(t, (e) => e.stopPropagation());
    root.append(box);
    // As a popover the bar also sits above fullscreen videos.
    host.popover = 'manual';
  }

  function show(ms) {
    if (!host) build();
    // In fullscreen only things inside the fullscreen element can be clicked
    const fs = document.fullscreenElement;
    const home = fs && !/^(VIDEO|IFRAME)$/.test(fs.tagName) ? fs : document.body || document.documentElement;
    if (host.parentNode !== home) home.append(host);
    try { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); } catch { /* works without it, too */ }
    void box.offsetWidth;
    box.classList.add('on');
    clearTimeout(hideTimer);
    if (ms) hideTimer = setTimeout(hide, ms);
  }
  function hide() {
    clearTimeout(hideTimer);
    if (!box || !box.classList.contains('on')) return;
    box.classList.remove('on');
    hideTimer = setTimeout(() => { try { host.hidePopover(); } catch { /* was not open */ } }, 220);
  }

  addEventListener('mousemove', (e) => {
    if (window.__flimmer && window.__flimmer.inMini && window.__flimmer.inMini()) return;
    const on = box && box.classList.contains('on');
    if (e.clientY <= 4) {
      if (!on && !edgeTimer) edgeTimer = setTimeout(() => { edgeTimer = 0; show(); }, 120);
    } else {
      clearTimeout(edgeTimer); edgeTimer = 0;
      if (on && e.clientY > 110) hide();
    }
  }, true);

  Object.defineProperty(window, '__flimmerLeave', { value: { hint: () => show(5000), words: (w) => { WORDS = w; if (host) { host.remove(); host = box = null; } } }, enumerable: false });
})();
