// Der Weg zurück: Fährt die Maus an den oberen Rand, erscheinen „Startseite“ und
// „Schließen“. Bei den ersten Malen blendet sich dort kurz ein, welche Tasten das tun.
(() => {
  if (window.top !== window || window.__flimmerLeave) return;
  const post = (m) => { try { window.chrome.webview.postMessage(m); } catch { /* ohne Flimmer */ } };
  let host = null, box = null, loud = null, level = null, hideTimer = 0, edgeTimer = 0;

  const CSS = `
    :host { all: initial; position: fixed; inset: 0 0 auto 0; margin: 0; padding: 0; border: 0; width: 100%; height: 0; background: none; overflow: visible; z-index: 2147483647; }
    div { position: absolute; top: 0; left: 50%; display: flex; align-items: center; flex-wrap: wrap; justify-content: center; width: max-content; max-width: 94vw; box-sizing: border-box; gap: 6px; padding: 8px; border-radius: 0 0 18px 18px;
      background: #0d100e; box-shadow: 0 10px 40px rgba(0,0,0,.6); font: 500 16px/1.2 'Segoe UI', sans-serif; color: #f0f3ee;
      transform: translate(-50%, -110%); opacity: 0; transition: transform .2s cubic-bezier(.2,.8,.2,1), opacity .15s linear; pointer-events: none; white-space: nowrap; }
    div.on { transform: translate(-50%, 0); opacity: 1; pointer-events: auto; }
    button { all: unset; cursor: pointer; padding: 11px 18px; border-radius: 11px; }
    button:hover { background: #f0f3ee; color: #000; }
    span { min-width: 5.2em; text-align: center; color: #939b95; }
    .laut { display: none; position: static; padding: 0; background: none; box-shadow: none; transform: none; opacity: 1; pointer-events: auto; gap: 2px; border-left: 1px solid #2f3632; border-radius: 0; padding-left: 6px; }
    .laut.da { display: flex; }
    .laut button { padding: 11px 15px; }
    kbd { font: inherit; color: #939b95; margin-left: 9px; }
    button:hover kbd { color: #3a403c; }`;

  function build() {
    host = document.createElement('flimmer-leiste');
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    box = document.createElement('div');
    for (const [text, key, t] of [['Startseite', 'F2', 'goHome'], ['Schließen', 'F4', 'closeMe'], ['Schnellmenü', 'F1', 'menu']]) {
      const b = document.createElement('button');
      const k = document.createElement('kbd');
      b.tabIndex = -1;
      k.textContent = key;
      b.append(text, k);
      b.addEventListener('click', (e) => { e.stopPropagation(); hide(); post({ t }); });
      box.append(b);
    }
    loud = document.createElement('div');
    loud.className = 'laut';
    level = document.createElement('span');
    const step = (text, label, by) => {
      const b = document.createElement('button');
      b.tabIndex = -1; b.textContent = text; b.title = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); if (window.__flimmer) window.__flimmer.changeVolume(by); });
      return b;
    };
    loud.append(step('−', 'Leiser (Taste -)', -0.05), level, step('+', 'Lauter (Taste +)', 0.05));
    box.append(loud);
    box.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); if (window.__flimmer) window.__flimmer.changeVolume(e.deltaY < 0 ? 0.05 : -0.05); }, { passive: false });
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick']) box.addEventListener(t, (e) => e.stopPropagation());
    root.append(box);
    // Als Popover liegt die Leiste auch über Videos im Vollbild.
    host.popover = 'manual';
  }

  function show(ms) {
    if (!host) build();
    if (!host.isConnected) (document.body || document.documentElement).append(host);
    try { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); } catch { /* geht auch ohne */ }
    paintVolume();
    void box.offsetWidth;
    box.classList.add('on');
    clearTimeout(hideTimer);
    if (ms) hideTimer = setTimeout(hide, ms);
  }
  const isTv = () => location.hostname === 'www.youtube.com' && location.pathname.startsWith('/tv');
  function paintVolume() {
    loud.classList.toggle('da', isTv() && !!window.__flimmer);
    if (window.__flimmer) level.textContent = `Ton ${window.__flimmer.getVolume()} %`;
  }
  function volume() {
    const open = box && box.classList.contains('on');
    if (!open) show(1600); else paintVolume();
  }
  function hide() {
    clearTimeout(hideTimer);
    if (!box || !box.classList.contains('on')) return;
    box.classList.remove('on');
    hideTimer = setTimeout(() => { try { host.hidePopover(); } catch { /* war nicht offen */ } }, 220);
  }

  addEventListener('mousemove', (e) => {
    const on = box && box.classList.contains('on');
    if (e.clientY <= 4) {
      if (!on && !edgeTimer) edgeTimer = setTimeout(() => { edgeTimer = 0; show(); }, 120);
    } else {
      clearTimeout(edgeTimer); edgeTimer = 0;
      if (on && e.clientY > 110) hide();
    }
  }, true);

  Object.defineProperty(window, '__flimmerLeave', { value: { hint: () => show(5000), volume }, enumerable: false });
})();
