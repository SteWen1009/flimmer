// Schnellmenü: liegt am unteren Rand über der laufenden App (F1).

import { CATALOG } from './catalog.js';
import { send, onMessage } from './host.js';
import { play, configureSound } from './sound.js';
import { startPad } from './pad.js';
import { ARROWS, nearest } from './focus.js';
import { loadLogo, putLogo } from './logo.js';

const bar = document.getElementById('bar');
let items = [];
let index = 0;
let data = { apps: [], own: [], current: null };
let isOpen = false;

const find = (id) => CATALOG.find((a) => a.id === id) || data.own.find((a) => a.id === id);

function button(cls, content, run) {
  const n = document.createElement('button');
  n.className = cls;
  n.tabIndex = -1;
  n.append(content);
  n.addEventListener('click', () => { pick(items.indexOf(n), true); run(); });
  items.push(n);
  return n;
}

function pick(i, quiet) {
  if (i < 0 || i >= items.length) return play('edge');
  index = i;
  items.forEach((n, j) => n.classList.toggle(n.classList.contains('tube') ? 'lit' : 'f', j === i));
  items[i].focus({ preventScroll: true });
  if (!quiet) play('move', i / items.length);
}

function withKey(text, key) {
  const f = document.createDocumentFragment(), k = document.createElement('kbd');
  k.textContent = key;
  f.append(text, k);
  return f;
}

function icon(d) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  return t.content;
}

function build() {
  const keep = items[index] && items[index].dataset.key;
  items = [];
  const parts = [button('act', withKey('Startseite', 'F2'), () => { play('back'); send({ t: 'goHome' }); })];
  items[0].dataset.key = 'home';

  for (const run of data.apps) {
    const app = find(run.id);
    if (!app) continue;
    const label = document.createElement('span');
    label.className = 'n';
    label.textContent = app.name;
    const n = button('tube runs' + (run.id === data.current ? ' now' : ''), label, () => {
      play(run.id === data.current ? 'back' : 'open');
      send(run.id === data.current ? { t: 'closeBar' } : { t: 'switch', id: run.id });
    });
    n.style.setProperty('--c1', app.light);
    n.style.setProperty('--c2', app.deep);
    n.style.setProperty('--ink', app.ink || '#fff');
    n.dataset.key = run.id;
    if (run.icon) loadLogo(run.id, run.icon, run.own).then((l) => putLogo(n, l)).catch(() => {});
    parts.push(n);
  }

  parts.push(button('act', 'Neu laden', () => { play('on'); send({ t: 'reload' }); }));
  items[items.length - 1].dataset.key = 'reload';
  const cur = find(data.current);
  if (cur) {
    parts.push(button('act', withKey(`${cur.name} schließen`, 'F4'), () => { play('off'); send({ t: 'closeApp', id: cur.id }); }));
    items[items.length - 1].dataset.key = 'close';
  }

  if (cur) {
    const box = document.createElement('div'), level = document.createElement('span');
    box.className = 'laut';
    level.textContent = `Ton ${data.volume} %`;
    const step = (text, label, up) => {
      const n = button('act', text, () => { play('move', up ? 1 : 0); send({ t: 'volume', id: cur.id, up }); });
      n.setAttribute('aria-label', label);
      n.dataset.key = up ? 'lauter' : 'leiser';
      return n;
    };
    box.append(step('−', 'Leiser', false), level, step('+', 'Lauter', true));
    parts.push(box);
  }

  const gap = document.createElement('div');
  gap.className = 'gap';
  parts.push(gap);

  const music = data.apps.filter((r) => r.title && find(r.id) && find(r.id).music);
  const now = music.find((r) => r.playing) || music[0];
  if (now) {
    const box = document.createElement('div');
    box.className = 'player';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const b = document.createElement('b'), s = document.createElement('span');
    b.textContent = now.title;
    s.textContent = now.artist || find(now.id).name;
    meta.append(b, s);
    const ctl = document.createElement('div');
    ctl.className = 'ctl';
    const cmd = (c) => { play(c === 'pause' ? 'off' : 'on'); send({ t: 'media', id: now.id, cmd: c }); };
    const defs = [
      ['previoustrack', 'Voriger Titel', 'M6 5h2.4v14H6zM19 5.4v13.2L9.4 12z'],
      now.playing
        ? ['pause', 'Pause', 'M6.5 5h3.8v14H6.5zM13.7 5h3.8v14h-3.8z']
        : ['play', 'Wiedergabe', 'M7 4.6v14.8L19.4 12z'],
      ['nexttrack', 'Nächster Titel', 'M15.6 5H18v14h-2.4zM5 5.4 14.6 12 5 18.6z'],
    ];
    defs.forEach(([c, label, d], i) => {
      const n = button('', icon(d), () => cmd(c));
      n.setAttribute('aria-label', label);
      n.dataset.key = `media${i}`;
      ctl.append(n);
    });
    box.append(meta, ctl);
    parts.push(box);
  }
  bar.replaceChildren(...parts);
  const again = items.findIndex((n) => n.dataset.key === keep);
  pick(again >= 0 && isOpen ? again : 0, true);
  measure();
}

// Schmale Fenster brauchen mehrere Zeilen: Höhe an das Programm melden.
let height = 0;
function measure() {
  const h = Math.ceil(bar.offsetHeight);
  if (h && h !== height) { height = h; send({ t: 'barHeight', px: h }); }
}
addEventListener('resize', measure);

function close() { play('back'); send({ t: 'closeBar' }); }

function key(k) {
  if (k === 'ArrowRight') return pick(index + 1);
  if (k === 'ArrowLeft') return pick(index - 1);
  if (k === '+' || k === '-') { const n = items.find((x) => x.dataset.key === (k === '+' ? 'lauter' : 'leiser')); return n && n.click(); }
  if (k === 'ArrowUp' || k === 'ArrowDown') {
    const next = nearest(items[index], items, ARROWS[k]);
    if (next) return pick(items.indexOf(next));
  }
  if (k === 'Enter' || k === ' ') return items[index].click();
  if (k === 'Escape' || k === 'Back' || k === 'Backspace' || k === 'Menu' || k === 'ArrowUp') return close();
  if (k === 'ArrowDown') return play('edge');
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey) return;
  if (e.key === 'Tab') { e.preventDefault(); return key(e.shiftKey ? 'ArrowLeft' : 'ArrowRight'); }
  if (e.repeat && !e.key.startsWith('Arrow')) return;
  e.preventDefault();
  key(e.key);
}, true);
addEventListener('contextmenu', (e) => e.preventDefault());
startPad((k) => key(k === 'Home' ? 'Escape' : k));

onMessage((m) => {
  if (m.t !== 'bar') return;
  data = { apps: m.apps || [], own: (m.state && m.state.own) || [], current: m.current, volume: m.volume ?? 100 };
  if (m.state && m.state.settings) configureSound(m.state.settings.sound !== false, m.state.settings.volume ?? 60);
  const opening = m.open && !isOpen;
  if (opening) { index = 0; items = []; }
  build();
  isOpen = !!m.open;
  if (opening) {
    bar.style.animation = 'none';
    void bar.offsetWidth;
    bar.style.animation = '';
    play('sheet');
  }
});

send({ t: 'barReady' });
