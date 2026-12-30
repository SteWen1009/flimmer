// Pfeiltasten für Webseiten, die selbst keine Fernseh-Bedienung haben.
// Merkt die Seite sich eine Taste selbst (preventDefault), mischt sich
// Flimmer nicht ein. Im Videoplayer gehören die Pfeile immer dem Player.
(() => {
  if (window.top !== window || window.__flimmerNav) return;
  window.__flimmerNav = true;
  const PLAYER = '/*PLAYER*/';
  const post = (m) => { try { (window.webkit && window.webkit.messageHandlers ? window.webkit.messageHandlers.flimmer : window.chrome.webview).postMessage(m); } catch { /* ohne Flimmer */ } };

  const SELECTOR = [
    'a[href]', 'button', 'input:not([type=hidden])', 'select', 'textarea', 'summary',
    '[role=button]', '[role=link]', '[role=tab]', '[role=menuitem]', '[role=option]', '[role=radio]',
    '[role=checkbox]', '[role=switch]', '[role=row][aria-rowindex]', '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  let current = null;
  let ring = null;
  let shown = false;

  const isEditable = (n) => !!n && (n.isContentEditable || n.tagName === 'TEXTAREA' ||
    (n.tagName === 'INPUT' && !/^(button|checkbox|radio|submit|reset|color|file|image)$/i.test(n.type)));

  function inPlayer() {
    const fs = document.fullscreenElement;
    if (fs && (fs.tagName === 'VIDEO' || fs.querySelector('video'))) return true;
    return !!PLAYER && location.pathname.includes(PLAYER);
  }

  function visible(n) {
    if (n.disabled || n.getAttribute('aria-disabled') === 'true') return null;
    const r = n.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    if (r.bottom < -innerHeight || r.top > innerHeight * 2 || r.right < -innerWidth * 0.5 || r.left > innerWidth * 1.5) return null;
    if (n.checkVisibility && !n.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
    if (n.closest('[aria-hidden="true"], [inert]')) return null;
    return r;
  }

  // Bildschirmfüllende Ebene ganz oben, z. B. ein Dialog mit abgedunkeltem Hintergrund
  function topLayer() {
    for (const d of document.querySelectorAll('dialog[open], [aria-modal="true"]')) if (visible(d)) return d;
    let n = document.elementFromPoint(innerWidth * 0.04, innerHeight * 0.5);
    for (; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (getComputedStyle(n).position !== 'fixed') continue;
      const r = n.getBoundingClientRect();
      if (r.width > innerWidth * 0.95 && r.height > innerHeight * 0.95) return n;
    }
    return null;
  }

  // Nur wegen tabindex dabei: oft bloß Hüllen, Überschriften oder ganze Dialoge.
  const PLAIN = 'a[href],button,input,select,textarea,summary,[role]:not([role=dialog]):not([role=region]):not([role=group]):not([role=presentation]):not([role=list]):not([role=main])';
  function worthwhile(n) {
    if (n.matches(PLAIN)) return true;
    return getComputedStyle(n).cursor === 'pointer' && n.querySelectorAll(SELECTOR).length <= 3;
  }

  // Liegt etwas anderes darüber (Dialog, Menü)? Dann ist es nicht erreichbar.
  function reachable(n, r, top) {
    const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2;
    const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
    if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return !top || top.contains(n);
    const hit = document.elementFromPoint(x, y);
    return !hit || hit === n || n.contains(hit) || hit.contains(n) || !!(hit.closest && hit.closest(SELECTOR) === n) || sameCard(n, hit);
  }
  // Karten legen oft ein durchsichtiges Bild über ihren Link.
  const sameCard = (n, hit) => { const p = n.parentElement; return !!p && p !== document.body && p.contains(hit) && p.getBoundingClientRect().width < innerWidth * 0.6; };

  function candidates() {
    const list = [], top = topLayer();
    for (const n of document.querySelectorAll(SELECTOR)) {
      const r = visible(n);
      if (!r || !worthwhile(n) || !reachable(n, r, top)) continue;
      // Verschachtelte Doppelgänger: Link in fast gleich großer Hülle nur einmal
      const p = list.length && list[list.length - 1];
      if (p && p.n.contains(n) && Math.abs(p.r.width - r.width) < 12 && Math.abs(p.r.height - r.height) < 12) {
        if (p.n !== current) list.pop(); else continue;
      }
      list.push({ n, r });
    }
    return list;
  }

  function nearest(a, list, dir) {
    const h = dir === 'ArrowLeft' || dir === 'ArrowRight';
    let best = null, score = Infinity;
    for (const { n, r: b } of list) {
      if (n === current || (current && (n.contains(current) || current.contains(n)))) continue;
      const ahead = dir === 'ArrowLeft' ? a.left - b.right : dir === 'ArrowRight' ? b.left - a.right
        : dir === 'ArrowUp' ? a.top - b.bottom : b.top - a.bottom;
      if (ahead < -Math.min(12, (h ? b.width : b.height) / 2)) continue;
      const overlap = h ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left);
      if (h && overlap <= 0) continue;
      const side = overlap > 0 ? 0 : -overlap;
      const center = h ? Math.abs((a.top + a.bottom - b.top - b.bottom) / 2) : Math.abs((a.left + a.right - b.left - b.right) / 2);
      const s = Math.max(0, ahead) + side * 2 + center * (h ? 0.4 : 0.15);
      if (s < score) { score = s; best = n; }
    }
    return best;
  }

  // Einstieg: am Hauptinhalt beginnen, nicht im Kopf der Seite.
  function first(list) {
    const onScreen = list.filter(({ r }) => r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth);
    const main = document.querySelector('main, [role=main]');
    const pool = onScreen.filter(({ n }) => main && main.contains(n));
    const pickFrom = pool.length ? pool : onScreen.filter(({ r }) => r.top > innerHeight * 0.18).length
      ? onScreen.filter(({ r }) => r.top > innerHeight * 0.18) : onScreen;
    let best = null, score = Infinity;
    for (const { n, r } of pickFrom) {
      const s = r.top * 1.5 + r.left - Math.min(r.width * r.height, 60000) / 200;
      if (s < score) { score = s; best = n; }
    }
    return best;
  }

  function makeRing() {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    const st = host.style;
    st.setProperty('all', 'initial');
    st.setProperty('position', 'fixed');
    st.setProperty('z-index', '2147483647');
    st.setProperty('pointer-events', 'none');
    st.setProperty('box-shadow', '0 0 0 3px #f0f3ee, 0 0 0 6px rgba(0,0,0,.65), 0 0 28px 6px rgba(240,243,238,.28)');
    st.setProperty('border-radius', '10px');
    st.setProperty('transition', 'opacity .12s linear');
    st.setProperty('opacity', '0');
    (document.body || document.documentElement).appendChild(host);
    return host;
  }

  function track() {
    if (!shown) return;
    if (!current || !current.isConnected) { hide(); return; }
    const r = current.getBoundingClientRect();
    if (!ring || !ring.isConnected) ring = makeRing();
    const st = ring.style, pad = 5;
    st.setProperty('left', `${r.left - pad}px`);
    st.setProperty('top', `${r.top - pad}px`);
    st.setProperty('width', `${r.width + pad * 2}px`);
    st.setProperty('height', `${r.height + pad * 2}px`);
    st.setProperty('opacity', inPlayer() ? '0' : '1');
    requestAnimationFrame(track);
  }
  function hide() { shown = false; if (ring) ring.style.setProperty('opacity', '0'); }

  function focus(n) {
    current = n;
    n.focus({ preventScroll: true });
    if (document.activeElement !== n && !n.contains(document.activeElement)) {
      if (!n.hasAttribute('tabindex')) n.setAttribute('tabindex', '-1');
      n.focus({ preventScroll: true });
    }
    const r = n.getBoundingClientRect();
    const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (r.top < innerHeight * 0.14 || r.bottom > innerHeight * 0.84) n.scrollIntoView({ block: 'center', inline: 'nearest', behavior: smooth });
    else if (r.left < 20 || r.right > innerWidth - 20) n.scrollIntoView({ block: 'nearest', inline: 'center', behavior: smooth });
    if (!shown) { shown = true; track(); }
    post({ t: 'sound', name: 'move', arg: Math.max(0, Math.min(1, r.left / innerWidth)) });
  }

  function scroller(n) {
    while (n && n !== document.documentElement) {
      const o = getComputedStyle(n).overflowY;
      if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 4) return n;
      n = n.parentElement;
    }
    return document.scrollingElement;
  }

  let lastMove = 0;
  function move(dir, repeat) {
    const now = performance.now();
    if (repeat && now - lastMove < 95) return;
    lastMove = now;
    const active = document.activeElement;
    // Hat die Seite oder die Tab-Taste den Fokus bewegt, geht es von dort weiter.
    const moved = active && active !== document.body && active !== current && visible(active) && !(current && current.contains(active));
    if (moved) current = active;
    else if (current && (!current.isConnected || !visible(current))) current = null;
    const list = candidates();
    if (!current) { const f = first(list); if (f) focus(f); else post({ t: 'sound', name: 'edge' }); return; }
    const next = nearest(current.getBoundingClientRect(), list, dir);
    if (next) return focus(next);
    if (dir === 'ArrowUp' || dir === 'ArrowDown') {
      const s = scroller(current), before = s.scrollTop;
      if (s === document.scrollingElement && topLayer()) return post({ t: 'sound', name: 'edge' });
      s.scrollBy({ top: innerHeight * (dir === 'ArrowDown' ? 0.6 : -0.6), behavior: 'auto' });
      if (s.scrollTop !== before) return;
    }
    post({ t: 'sound', name: 'edge' });
  }

  // Wartet auf die Seite: hat sie die Taste selbst behandelt, passiert hier nichts.
  addEventListener('keydown', (e) => {
    if (window.__flimmerNavOff || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const active = document.activeElement;
    const editing = isEditable(active);
    if (e.key === 'Backspace' && !editing) { e.preventDefault(); post({ t: 'back' }); return; }
    if (inPlayer()) return;
    if (e.key.startsWith('Arrow')) {
      if (editing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
      if (active && (active.tagName === 'SELECT' || /^(slider|spinbutton|listbox)$/.test(active.getAttribute('role') || '') || active.type === 'range')) {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || active.tagName === 'SELECT') return;
      }
      e.preventDefault();
      move(e.key, e.repeat);
      return;
    }
    if (e.key === 'Enter' && !editing && shown && current && current.isConnected && !e.repeat) {
      post({ t: 'sound', name: 'on' });
      if (current.getAttribute('role') === 'row') {
        const b = current.querySelector('button');
        if (b) { e.preventDefault(); b.click(); }
      } else if (!/^(A|BUTTON|SUMMARY|INPUT|SELECT)$/.test(current.tagName) && active === current) {
        e.preventDefault();
        current.click();
      }
    }
  });
  addEventListener('mousemove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 3) hide(); }, { passive: true });
  addEventListener('mousedown', () => { hide(); current = null; }, { passive: true });
})();
