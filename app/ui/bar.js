// Quick menu: sits at the bottom edge above the running app (F1).

import { CATALOG } from './catalog.js';
import { send, onMessage, keyName } from './host.js';
import { play, configureSound } from './sound.js';
import { setLang, say } from './say.js';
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
  if (!quiet) play('move');
}

function withKey(text, key) {
  const f = document.createDocumentFragment(), k = document.createElement('kbd');
  k.textContent = keyName(key);
  f.append(text, k);
  return f;
}

function icon(d) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  return t.content;
}

function tile(run, app, cls) {
  const n = document.createElement('button'), label = document.createElement('span');
  n.className = `tube ${cls}`;
  n.tabIndex = -1;
  label.className = 'n';
  label.textContent = app.name;
  n.append(label);
  n.style.setProperty('--c1', app.light);
  n.style.setProperty('--c2', app.deep);
  n.style.setProperty('--ink', app.ink || '#fff');
  if (run.icon) loadLogo(run.id, run.icon, run.own).then((l) => putLogo(n, l)).catch(() => {});
  return n;
}

function build() {
  const keep = items[index] && items[index].dataset.key;
  items = [];
  const parts = [button('act', withKey(say('home'), 'F2'), () => { play('back'); send({ t: 'goHome' }); })];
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

  parts.push(button('act', say('reload'), () => { play('on'); send({ t: 'reload' }); }));
  items[items.length - 1].dataset.key = 'reload';
  const cur = find(data.current);
  if (cur) {
    parts.push(button('act', withKey(say('closeApp', { app: cur.name }), 'F4'), () => { play('off'); send({ t: 'closeApp', id: cur.id }); }));
    items[items.length - 1].dataset.key = 'close';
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
      ['previoustrack', say('previousTrack'), 'M6 5h2.4v14H6zM19 5.4v13.2L9.4 12z'],
      now.playing
        ? ['pause', say('pause'), 'M6.5 5h3.8v14H6.5zM13.7 5h3.8v14h-3.8z']
        : ['play', say('play'), 'M7 4.6v14.8L19.4 12z'],
      ['nexttrack', say('nextTrack'), 'M15.6 5H18v14h-2.4zM5 5.4 14.6 12 5 18.6z'],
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

// Narrow windows need several rows: report the height to the host program.
let height = 0;
function measure() {
  if (document.body.classList.contains('switching')) return;
  const h = Math.ceil(bar.offsetHeight);
  if (h && h !== height) { height = h; send({ t: 'barHeight', px: h }); }
}
addEventListener('resize', measure);

function close() { play('back'); send({ t: 'closeBar' }); }

function key(k) {
  if (k === 'ArrowRight') return pick(index + 1);
  if (k === 'ArrowLeft') return pick(index - 1);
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

// Quick switch (Ctrl + Tab): shows the open apps, controlled by the host program.
const sw = document.getElementById('switch');
const HOME = { get name() { return say('home'); }, light: '#aab4ae', deep: '#3a423e', ink: '#070908' };
let choices = [];
let chosen = 0;

function mark() {
  const c = choices[chosen];
  if (!c) return;
  choices.forEach((x, i) => x.node.classList.toggle('lit', i === chosen));
  const b = document.createElement('b'), text = c.run.title ? [c.run.title, c.run.artist].filter(Boolean).join(', ') : '';
  b.textContent = c.app.name;
  sw.querySelector('p').replaceChildren(b, text);
}

function openSwitch(m) {
  setLang(m.state && m.state.settings && m.state.settings.lang, m.langs);
  data.own = (m.state && m.state.own) || [];
  choices = (m.apps || []).map((run) => ({ run, app: run.id === '' ? HOME : find(run.id) || { ...HOME, name: run.id } }))
    .map((c) => ({ ...c, node: tile(c.run, c.app, c.run.playing ? 'runs' : '') }));
  for (const c of choices) c.node.addEventListener('click', () => send({ t: 'switchTo', id: c.run.id }));
  sw.querySelector('.row').replaceChildren(...choices.map((c) => c.node));
  document.body.classList.add('switching');
  chosen = m.index || 0;
  mark();
}

onMessage((m) => {
  if (m.t === 'switch') return openSwitch(m);
  if (m.t === 'switchIndex') { chosen = m.index; return mark(); }
  if (m.t === 'switchEnd') { choices = []; document.body.classList.remove('switching'); return measure(); }
  if (m.t !== 'bar') return;
  setLang(m.state && m.state.settings && m.state.settings.lang, m.langs);
  data = { apps: m.apps || [], own: (m.state && m.state.own) || [], current: m.current };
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
