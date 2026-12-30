import { CATALOG, CATEGORIES, DEFAULT_PINS, OWN_COLORS } from './catalog.js';
import { send, onMessage, isMac, keyName } from './host.js';
import { LANGUAGES, setLang, say, currentLang, systemLang, clock } from './say.js';
import { play, configureSound, hush } from './sound.js';
import { ARROWS, nearest, throttle } from './focus.js';
import { startPad } from './pad.js';
import { loadLogo, putLogo } from './logo.js';
import { loadCover, colorOf } from './cover.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const body = document.body;

// State --------------------------------------------------------------

const DEFAULTS = {
  v: 1,
  pinned: DEFAULT_PINS,
  own: [],
  last: DEFAULT_PINS[0],
  opened: 0,               // how often something was opened (for the key hints)
  settings: {
    sound: true, volume: 60, arrows: true, pauseMusic: true,
    zoom: 100, fullscreen: true, mini: true, lyrics: true, intro: true, lang: 'auto',
  },
};
let state = structuredClone(DEFAULTS);
let env = { version: '', screens: 1, autostart: false, fullscreen: true };
let running = [];          // [{ id, playing, title, artist, art, pos, dur, seek }]
let miniId = null;         // App whose video keeps playing in the mini player
let view = 'home';
let zone = 'row';          // row | top | player
let index = 0;
let topIndex = 0;
let ctlIndex = 2;          // 0 is the cover, then the buttons next to it
let sheet = null;
let opening = null;
let note = null;
let update = null;         // { version, notes, state }
const logos = new Map();   // id -> prepared icon
const ownLogo = new Set();

// Ask the host program for the icons of the visible apps
const asked = new Set();
function askIcons(list) {
  const fresh = list.filter((a) => a && !a.id.startsWith('+') && !asked.has(a.id));
  fresh.forEach((a) => asked.add(a.id));
  if (fresh.length) send({ t: 'icons', apps: fresh.map((a) => ({ id: a.id, url: a.url })) });
}

const save = () => send({ t: 'save', state });

function load(saved) {
  if (saved && saved.v === 1) {
    state = { ...structuredClone(DEFAULTS), ...saved, settings: { ...DEFAULTS.settings, ...saved.settings } };
    // left over from older versions
    for (const k of ['youtube', 'youtubeView', 'appleTv']) delete state.settings[k];
  }
  state.own = (state.own || []).filter((a) => a && a.id && a.name && /^https?:/.test(a.url));
  state.pinned = (state.pinned || []).filter((id) => find(id));
}

const all = () => [...CATALOG, ...state.own.map((a) => ({ ...a, cat: 'own', own: true }))];
const find = (id) => all().find((a) => a.id === id);
const isRunning = (id) => running.some((r) => r.id === id);

const MORE = { id: '+more', get name() { return say('apps'); }, light: '#aab4ae', deep: '#3a423e', ink: '#070908' };
const rowApps = () => [...state.pinned.map(find), MORE];

// Building blocks --------------------------------------------------------------

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter((x) => x != null));
  return n;
}

function paint(node, app) {
  node.style.setProperty('--c1', app.light);
  node.style.setProperty('--c2', app.deep);
  node.style.setProperty('--ink', app.ink || '#fff');
}

function tube(app) {
  const n = el('button', { class: 'tube', 'data-id': app.id, tabIndex: -1 },
    el('span', { class: 'n' }, app.name), el('i', { class: 'led' }));
  paint(n, app);
  // Long names a bit smaller so they fit the big screen
  n.style.setProperty('--fit', Math.min(1, 9.4 / app.name.length).toFixed(3));
  n.classList.toggle('runs', isRunning(app.id));
  putLogo(n, logos.get(app.id));
  return n;
}

const KEYS = { Enter: 'key.enter', Esc: 'key.esc', Space: 'key.space' };
function keys(...pairs) {
  const f = document.createDocumentFragment();
  for (const [k, v] of pairs) f.append(el('kbd', {}, KEYS[k] ? say(KEYS[k]) : keyName(k)), v);
  return f;
}

// Home screen ---------------------------------------------------------

// Must match --u in shell.css
const U = () => { const w = innerWidth / 100, h = innerHeight / 100; return Math.min(1.7778 * h, Math.max(w, Math.min(1.9 * w, 1.2 * h))); };

function buildRow() {
  const row = $('#row');
  row.replaceChildren(...rowApps().map((app, i) => {
    const n = tube(app);
    n.setAttribute('role', 'listitem');
    n.addEventListener('click', () => { goZone('row', i, true); activate(); });
    n.addEventListener('contextmenu', () => { goZone('row', i, true); options(); });
    return n;
  }));
  index = Math.min(index, rowApps().length - 1);
}

function layoutRow() {
  const u = U(), pad = 5 * u, small = 15.4 * u, big = 34 * u, gap = 1.3 * u;
  const n = rowApps().length;
  const total = big + (n - 1) * (small + gap);
  const left = index * (small + gap);
  let x = pad;
  const free = innerWidth - 2 * pad;
  if (total > free) {
    x = pad - (left + big / 2 - free / 2);
    x = Math.min(pad, Math.max(pad + free - total, x));
  }
  $('#row').style.setProperty('--x', `${x}px`);
  $('#note').style.setProperty('--nx', `${x + left - pad}px`);
  const cx = `${x + left + big / 2}px`;
  for (const l of $$('.light')) { l.style.setProperty('--lx', cx); l.style.setProperty('--ly', '50vh'); }
}

let lamp = 0;
let lampColor = '';
function light(color) {
  if (color === lampColor) return;
  lampColor = color;
  const lights = $$('.light');
  lights[lamp].classList.remove('on');
  lamp = 1 - lamp;
  lights[lamp].style.setProperty('--light', color);
  lights[lamp].classList.add('on');
}

const ctlButtons = () => $$('#player button:not([hidden])');
const toggleIndex = () => ctlButtons().findIndex((n) => n.dataset.media === 'toggle');
const topButtons = () => $$('#top button:not([hidden])');

function current() { return rowApps()[index]; }

function paintHome() {
  body.dataset.zone = zone;
  $$('#row .tube').forEach((n, i) => {
    n.classList.toggle('big', i === index);
    const lit = i === index && zone === 'row';
    if (n.classList.contains('lit') !== lit) n.classList.toggle('lit', lit);
  });
  topButtons().forEach((n, i) => n.classList.toggle('f', zone === 'top' && i === topIndex));
  ctlButtons().forEach((n, i) => n.classList.toggle('f', zone === 'player' && i === ctlIndex));
  layoutRow();
  light(current().light);

  const app = current();
  const run = running.find((r) => r.id === app.id);
  $('#note').replaceChildren(note || (run ? say(run.playing ? 'playing' : 'stillOpen') : ''));
  if (run && !note) {
    const x = el('button', { class: 'close', tabIndex: -1, on: { click: () => { goZone('row', index, true); key('F4', false); } } }, say('close'), el('kbd', {}, keyName('F4')));
    $('#note').append(x);
  }
  $('#hints').className = 'keys';
  $('#hints').replaceChildren(zone !== 'row' ? '' : app === MORE
    ? keys(['Enter', say('open')])
    : keys(['Enter', say(run ? 'resume' : 'open')], ['F3', say('options')], ['A–Z', say('find')], ...spaceHint()));

  if (view === 'home' && !sheet && !opening) {
    const t = zone === 'row' ? $$('#row .tube')[index]
      : zone === 'top' ? topButtons()[topIndex] : ctlButtons()[ctlIndex];
    t && t.focus({ preventScroll: true });
  }
}

// What sits at the bottom left: the mini player video, otherwise the music.
const nowPlaying = () => {
  const video = miniId && running.find((r) => r.id === miniId);
  if (video && find(miniId)) return video;
  const music = running.filter((r) => r.title && find(r.id) && find(r.id).music);
  return music.find((r) => r.playing) || music[0] || null;
};
const isVideo = (now) => !!now && now.id === miniId;
const spaceHint = () => { const now = nowPlaying(); return now ? [['Space', say(now.playing ? 'pause' : 'resume')]] : []; };
const safeArt = (now) => (/^https:\/\/[^"\\)]+$/.test(now.art || '') ? now.art : '');

function paintPlayer() {
  const now = nowPlaying();
  const p = $('#player');
  p.hidden = !now;
  if (!now) { if (zone === 'player') zone = 'row'; sendSlot(); return; }
  const app = find(now.id), video = isVideo(now);
  const title = now.title || app.name;
  $('b', p).textContent = title;
  $('span', p).textContent = now.artist || (title === app.name ? '' : app.name);
  p.classList.toggle('video', video);
  p.classList.toggle('playing', !!now.playing);
  const art = $('.art', p);
  art.style.backgroundImage = !video && safeArt(now) ? `url("${now.art}")` : '';
  art.setAttribute('aria-label', video ? say('showBig', { app: app.name }) : say('showCover'));
  putLogo(art, logos.get(app.id));
  const was = zone === 'player' && ctlButtons()[ctlIndex];
  for (const n of $$('.ctl button', p)) n.hidden = video && !now.seek && n.dataset.media !== 'toggle';
  if (was) ctlIndex = Math.max(0, ctlButtons().indexOf(was));
  sendSlot();
}

// Tell the host program where to put the small video.
let slotSent = '';
function sendSlot() {
  requestAnimationFrame(() => {
    const node = miniId && nowPlaying() ? (view === 'home' ? $('#player .art') : $('#pip')) : null;
    const r = node ? node.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const m = { t: 'slot', x: r.left, y: r.top, w: r.width, h: r.height };
    const s = JSON.stringify(m);
    if (s !== slotSent) { slotSent = s; send(m); }
  });
}

function goZone(z, i, quiet) {
  note = null;
  const before = `${zone}${index}${topIndex}${ctlIndex}`;
  zone = z;
  if (z === 'row') index = i;
  if (z === 'top') topIndex = i;
  if (z === 'player') ctlIndex = i;
  if (!quiet && before !== `${zone}${index}${topIndex}${ctlIndex}`) play('move');
  paintHome();
}

function moveHome(dir) {
  const last = rowApps().length - 1;
  if (zone === 'row') {
    if (dir === 'left') return index > 0 ? goZone('row', index - 1) : play('edge');
    if (dir === 'right') return index < last ? goZone('row', index + 1) : play('edge');
    if (dir === 'up') return goZone('top', topIndex);
    return $('#player').hidden ? play('edge') : goZone('player', toggleIndex());
  }
  if (zone === 'top') {
    if (dir === 'left') return topIndex > 0 ? goZone('top', topIndex - 1) : play('edge');
    if (dir === 'right') return topIndex < topButtons().length - 1 ? goZone('top', topIndex + 1) : play('edge');
    return dir === 'down' ? goZone('row', index) : play('edge');
  }
  if (dir === 'left') return ctlIndex > 0 ? goZone('player', ctlIndex - 1) : play('edge');
  if (dir === 'right') return ctlIndex < ctlButtons().length - 1 ? goZone('player', ctlIndex + 1) : play('edge');
  return dir === 'up' ? goZone('row', index) : play('edge');
}

function activate() {
  if (zone === 'top') return act(topButtons()[topIndex].dataset.act);
  if (zone === 'player') return media(ctlButtons()[ctlIndex].dataset.media);
  const app = current();
  if (app === MORE) return show('apps');
  openApp(app, $$('#row .tube')[index]);
}

function act(name) {
  if (name === 'search') startSearch('');
  if (name === 'settings') show('settings');
  if (name === 'quit') send({ t: 'quit' });
  if (name === 'update') askUpdate();
}

function media(cmd) {
  const now = nowPlaying();
  if (!now) return play('edge');
  const video = isVideo(now);
  if (cmd === 'big') {
    if (!video) return show('now');
    play('open');
    return send({ t: 'openMini' });
  }
  if (cmd === 'app') return openApp(find(now.id), $('#now .cover'));
  const c = cmd === 'toggle' ? (now.playing ? 'pause' : 'play')
    : cmd === 'previous' ? (video ? 'seekbackward' : 'previoustrack')
      : cmd === 'next' ? (video ? 'seekforward' : 'nexttrack') : cmd;
  play(c === 'pause' ? 'off' : 'on');
  send({ t: 'media', id: now.id, cmd: c });
}

const togglePlay = () => media('toggle');

// Opening and coming back ----------------------------------------------------

function launchInfo(app, go, fill) {
  return {
    id: app.id,
    url: app.url,
    music: !!app.music,
    player: app.player || '',
    hint: state.opened <= 4,
    go: go || '',
    fill: fill || '',
  };
}

function clipFor(node) {
  const r = node.getBoundingClientRect();
  return `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round ${1.6 * U()}px)`;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let slowTimer = 0;

function openApp(app, from, go, fill) {
  if (opening) return;
  opening = app.id;
  note = null;
  askLyrics();
  play('open');
  state.last = app.id;
  state.opened = (state.opened || 0) + 1;
  save();
  const s = $('#splash');
  paint(s, app);
  $('h1', s).textContent = app.name;
  $('p', s).textContent = '';
  putLogo($('.mark', s), logos.get(app.id));
  s.className = 'on';
  s.animate([{ clipPath: clipFor(from) }, { clipPath: 'inset(0 round 0)' }],
    { duration: calm ? 1 : 360, easing: 'cubic-bezier(.3,.7,.1,1)' });
  for (const n of [$('h1', s), $('.mark', s)]) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm ? 1 : 300, delay: calm ? 0 : 60, fill: 'backwards' });
  if (!isRunning(app.id) || go) requestAnimationFrame(() => s.classList.add('wait'));
  clearTimeout(slowTimer);
  slowTimer = setTimeout(() => {
    $('p', s).textContent = say('loading', { key: say('key.esc') });
    s.classList.add('slow');
  }, 3500);
  send({ t: 'open', app: launchInfo(app, go, fill) });
}

function closeSplash(id) {
  clearTimeout(slowTimer);
  const s = $('#splash');
  if (!s.classList.contains('on')) return;
  const target = view === 'home' && $(`#row .tube[data-id="${CSS.escape(id || '')}"]`);
  s.classList.remove('wait', 'slow');
  if (!target || calm) { s.className = ''; return; }
  $('h1', s).style.opacity = $('.mark', s).style.opacity = 0;
  const a = s.animate([{ clipPath: 'inset(0 round 0)' }, { clipPath: clipFor(target) }],
    { duration: 300, easing: 'cubic-bezier(.3,.7,.1,1)', fill: 'forwards' });
  a.onfinish = () => { s.className = ''; $('h1', s).style.opacity = $('.mark', s).style.opacity = ''; a.cancel(); };
}

function backHome(id, message, silent) {
  opening = null;
  note = message ? say(message, { app: id && find(id) ? find(id).name : 'Flimmer' }) : null;
  if (view !== 'home') show('home', true);
  const i = rowApps().findIndex((a) => a.id === id);
  if (i >= 0) index = i;
  zone = 'row';
  paintHome();
  requestAnimationFrame(() => closeSplash(id));
  if (!silent) play(message ? 'edge' : 'back');
}

// All apps, settings, new app -------------------------------------------

let spot = null;            // selected element in list views and in the side menu
const layer = () => (sheet ? $('#sheet') : $(`#${view}`));
const spots = () => $$('[data-f]', layer());

function pick(node, quiet) {
  if (!node) return;
  spots().forEach((n) => n.classList.remove('f', 'lit'));
  spot = node;
  node.classList.add(node.dataset.f === 'tube' ? 'lit' : 'f');
  if (view !== 'search' || sheet) node.focus({ preventScroll: true });   // while searching the cursor stays in the text field
  const sc = node.closest('.scroll');
  if (sc) {
    const r = node.getBoundingClientRect();
    const first = spots()[0] === node;
    const over = r.bottom - innerHeight * 0.78, under = innerHeight * 0.22 - r.top;
    if (first) sc.scrollTop = 0;
    else if (over > 0) sc.scrollTop += over;
    else if (under > 0) sc.scrollTop -= under;
  }
  if (node.dataset.color) light(node.dataset.color);
  if (!quiet) play('move');
}

function moveSpot(dir) {
  const row = spot && spot._row;
  if (row && row.step && (dir === 'left' || dir === 'right')) return row.step(dir === 'right' ? 1 : -1);
  const next = spot && nearest(spot, spots(), dir);
  if (next) pick(next); else play('edge');
}

function show(name, quiet) {
  view = name;
  body.dataset.view = name;
  spot = null;
  askLyrics();
  if (name === 'home') {
    buildRow();
    paintPlayer();
    paintHome();
    if (!quiet) play('back');
    return;
  }
  ({ apps: buildApps, settings: buildSettings, add: buildAdd, search: buildSearch, now: buildNow })[name]();
  pick(name === 'now' ? $('#now [data-media=toggle]') : spots()[0], true);
  sendSlot();
  if (!quiet) play('sheet');
}

function buildApps(focusId) {
  const parts = [el('h1', {}, say('apps'))];
  for (const c of CATEGORIES) {
    const list = all().filter((a) => a.cat === c.id);
    const grid = el('div', { class: 'grid' }, ...list.map((app) => {
      const n = tube(app);
      n.dataset.f = 'tube';
      n.dataset.color = app.light;
      n.classList.toggle('pinned', state.pinned.includes(app.id));
      n.addEventListener('click', () => { pick(n, true); options(app); });
      n.addEventListener('contextmenu', () => { pick(n, true); options(app); });
      return n;
    }));
    if (c.id === 'own') {
      const add = tube({ id: '+add', name: say('addApp'), light: MORE.light, deep: MORE.deep, ink: MORE.ink });
      add.dataset.f = 'tube';
      add.dataset.color = MORE.light;
      add.addEventListener('click', () => show('add'));
      grid.append(add);
    }
    parts.push(el('h2', {}, say(`cat.${c.id}`)), grid);
  }
  $('#apps').replaceChildren(el('div', { class: 'scroll' }, ...parts),
    el('p', { class: 'foot keys' }, say('pinnedNote'), keys(['Esc', say('back')])));
  askIcons(all());
  if (focusId) pick($(`#apps [data-id="${CSS.escape(focusId)}"]`) || spots()[0], true);
}

function option({ title, text, value, run, step }) {
  const val = el('span', { class: 'val' });
  const n = el('button', { class: 'opt', tabIndex: -1, 'data-f': 'row' },
    el('span', {}, el('b', {}, title), text ? el('small', {}, text) : null), val);
  const refresh = () => {
    const v = value ? value() : '';
    val.textContent = v === true ? say('on') : v === false ? say('off') : v;
    val.classList.toggle('yes', v === true);
  };
  refresh();
  n._refresh = refresh;
  n._row = { step: step && ((d) => { step(d); refresh(); }) };
  n.addEventListener('click', () => { pick(n, true); run(); refresh(); });
  return n;
}

/** Switches the language at once, without a restart. */
function applyLang() {
  setLang(state.settings.lang);
  showTime();
  const at = spots().indexOf(spot), top = $('#settings .scroll').scrollTop;
  buildSettings();
  pick(spots()[at], true);
  $('#settings .scroll').scrollTop = top;
}

let checking = false;
let updateRow = null;

function buildSettings() {
  const s = state.settings;
  const toggle = (title, text, key, after) => option({
    title, text, value: () => s[key],
    run: () => { s[key] = !s[key]; if (after) after(); play(s[key] ? 'on' : 'off'); save(); },
  });
  const choice = (title, text, key, list, after) => {
    const step = (d) => {
      const i = list.findIndex(([v]) => v === s[key]);
      const j = i + d;
      if (j < 0 || j >= list.length) return play('edge');
      s[key] = list[j][0]; play('move'); save(); if (after) after();
    };
    return option({
      title, text, step, value: () => (list.find(([v]) => v === s[key]) || list[0])[1],
      run: () => {
        const i = list.findIndex(([v]) => v === s[key]);
        s[key] = list[(i + 1) % list.length][0]; play('on'); save(); if (after) after();
      },
    });
  };
  const sound = () => configureSound(s.sound, s.volume);
  const vol = (d) => {
    const v = Math.max(10, Math.min(100, s.volume + d * 10));
    if (v === s.volume) return play('edge');
    s.volume = v; sound(); play('on'); save();
  };

  const rows = [
    choice(say('set.language'), say('set.languageText'), 'lang',
      [['auto', `${say('set.auto')} (${LANGUAGES[systemLang()].name})`], ...Object.entries(LANGUAGES).map(([id, t]) => [id, t.name])], applyLang),
    el('h2', {}, say('set.controls')),
    toggle(say('set.sounds'), '', 'sound', sound),
    option({ title: say('set.soundVolume'), value: () => `${s.volume} %`, step: vol, run: () => vol(s.volume >= 100 ? -9 : 1) }),
    toggle(say('set.arrows'), say('set.arrowsText'), 'arrows'),
    el('h2', {}, say('set.playback')),
    toggle(say('set.mini'), say('set.miniText'), 'mini'),
    toggle(say('set.pauseMusic'), '', 'pauseMusic'),
    toggle(say('set.lyrics'), say('set.lyricsText'), 'lyrics'),
    choice(say('set.zoom'), say('set.zoomText'), 'zoom', [[100, '100 %'], [110, '110 %'], [125, '125 %'], [150, '150 %']]),
    el('h2', {}, say('set.window')),
    toggle(say('set.fullscreen'), say('set.fullscreenText', { key: keyName('F11') }), 'fullscreen'),
    toggle(say('set.intro'), say('set.introText'), 'intro'),
    env.screens > 1 ? option({ title: say('set.nextScreen'), run: () => { play('on'); send({ t: 'nextScreen' }); } }) : null,
    option({
      title: say(isMac ? 'set.autostartMac' : 'set.autostartWin'), value: () => env.autostart,
      run: () => { env.autostart = !env.autostart; play(env.autostart ? 'on' : 'off'); send({ t: 'autostart', on: env.autostart }); },
    }),
    isMac ? null : option({
      title: say('set.shortcut'), value: () => (env.shortcut ? say('set.created') : ''),
      run: () => { env.shortcut = true; play('on'); send({ t: 'shortcut' }); },
    }),
    el('h2', {}, say('set.version')),
    updateRow = option({
      title: say('set.check'), text: say('set.installed', { v: env.version }),
      value: () => (checking ? say('set.checking') : !update ? '' : update.state === 'new' ? say('set.available', { v: update.version }) : say(update.state === 'offline' ? 'set.offline' : 'set.upToDate')),
      run: () => {
        if (update && update.state === 'new') return askUpdate();
        checking = true; play('on'); send({ t: 'checkUpdate' });
      },
    }),
    el('h2', {}, say('set.accounts')),
    option({ title: say('set.signOut'), text: say('set.signOutText'), run: askLogout }),
    el('h2', {}, say('set.help')),
    option({ title: say('set.wish'), text: say('set.wishText'), run: () => { play('on'); send({ t: 'link', url: LINKS.wish }); } }),
    credit(),
  ].filter(Boolean);
  $('#settings').replaceChildren(
    el('div', { class: 'scroll' }, el('div', { class: 'set' }, el('h1', {}, say('settings')), ...rows)),
    el('p', { class: 'foot keys' }, el('img', { class: 'brand', src: 'brand/mark.png', alt: '' }), `Flimmer ${env.version}`, keys(['← →', say('change')], ['Esc', say('back')])));
}

// The host program opens these in the normal browser, and only these (MainForm.cs, Stage.swift).
const LINKS = {
  wish: 'https://github.com/SteWen1009/flimmer/issues/new/choose',
  coffee: 'https://ko-fi.com/stewen1009',
  github: 'https://github.com/SteWen1009',
  instagram: 'https://www.instagram.com/stewen1009/',
};

// Who made it
function credit() {
  const link = (text, url) => el('button', { class: 'btn', tabIndex: -1, 'data-f': 'btn', on: { click(e) { pick(e.currentTarget, true); play('on'); send({ t: 'link', url }); } } }, text);
  return el('div', { class: 'credit' }, el('img', { src: 'brand/mark.png', alt: '' }),
    el('div', {}, el('b', {}, say('credit.by', { name: 'SteWen1009' })), el('small', {}, say('credit.free')),
      el('div', { class: 'links' }, link(say('credit.coffee'), LINKS.coffee), link('GitHub', LINKS.github), link('Instagram', LINKS.instagram))),
    el('figure', {}, el('img', { src: 'brand/ko-fi.png', alt: LINKS.coffee }), el('figcaption', {}, say('credit.scan'))));
}

function askLogout() {
  openSheet(say('signOut.title'), say('signOut.text'), [
    [say('cancel'), closeSheet],
    [say('set.signOut'), () => { closeSheet(true); play('off'); send({ t: 'clearData' }); }],
  ]);
}

// Update -------------------------------------------------------------------------

function askUpdate() {
  if (!update || update.state !== 'new') return;
  // The release text is English, hidden comments hold the other languages
  const all = update.notes || '', mine = new RegExp(`<!--\\s*${currentLang()}\\b([\\s\\S]*?)-->`).exec(all);
  const notes = (mine ? mine[1] : all.replace(/<!--[\s\S]*?-->/g, '')).split('\n').map((l) => l.replace(/^[\s#*-]+/, '').replace(/[*`_]/g, '').trim()).filter(Boolean).slice(0, 6).join('\n');
  openSheet(say('version', { v: update.version }), notes, [
    [say('update.now'), () => {
      $$('#sheet .opt').forEach((n) => { n.hidden = true; });
      $('#sheet p').textContent = say('update.loading');
      sheet.locked = true;
      play('on');
      send({ t: 'installUpdate' });
    }],
    [say('update.later'), closeSheet],
  ]);
}

function updateProgress(percent) {
  if (!sheet || !sheet.locked) return;
  if (percent >= 0) { $('#sheet p').textContent = percent < 100 ? say('update.percent', { n: percent }) : say('update.done'); return; }
  sheet.locked = false;
  closeSheet(true);
  note = say('update.failed');
  play('edge');
  if (view === 'home') paintHome();
}

function buildAdd() {
  let color = 0;
  const err = el('p', { class: 'error', role: 'alert' });
  const name = el('input', { type: 'text', maxLength: 24, spellcheck: false, placeholder: say('add.nameExample'), 'data-f': 'input' });
  const url = el('input', { type: 'text', maxLength: 500, spellcheck: false, placeholder: say('add.addressExample'), 'data-f': 'input' });
  const sw = OWN_COLORS.map((c, i) => {
    const n = el('button', { class: 'tube', tabIndex: -1, 'data-f': 'swatch', role: 'radio', 'aria-label': say(`color.${c.id}`), 'aria-checked': String(i === 0) });
    paint(n, c);
    n.addEventListener('click', () => {
      color = i; pick(n, true); play('on'); light(c.light);
      sw.forEach((m, j) => m.setAttribute('aria-checked', String(j === i)));
    });
    return n;
  });
  const submit = () => {
    const title = name.value.trim();
    let u = null;
    try {
      const raw = url.value.trim();
      u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      if (!/^https?:$/.test(u.protocol) || !/\.|^localhost$|^\[/.test(u.hostname)) u = null;
    } catch { u = null; }
    if (!title) { err.textContent = say('add.noName'); play('edge'); return pick(name, true); }
    if (!u) { err.textContent = say('add.badAddress'); play('edge'); return pick(url, true); }
    const c = OWN_COLORS[color];
    const app = { id: `own-${Date.now().toString(36)}`, name: title, url: u.href, light: c.light, deep: c.deep, ink: c.ink };
    state.own.push(app);
    state.pinned.push(app.id);
    index = state.pinned.length - 1;
    zone = 'row';
    save();
    askIcons([app]);
    play('on');
    show('home', true);
  };
  for (const i of [name, url]) i.addEventListener('pointerdown', () => pick(i, true));
  const btn = el('button', { class: 'btn', tabIndex: -1, 'data-f': 'btn', on: { click: submit } }, say('addApp'));
  $('#add').replaceChildren(el('div', { class: 'scroll' }, el('h1', {}, say('addApp')),
    el('div', { class: 'form' },
      el('label', {}, say('add.name'), name), el('label', {}, say('add.address'), url),
      el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': say('add.color') }, ...sw), err, btn)),
  el('p', { class: 'foot keys' }, keys(['Esc', say('back')])));
}

// Search ---------------------------------------------------------------------------

const plain = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function startSearch(text) {
  show('search');
  const f = $('#search input');
  f.value = text;
  f.focus();
  f.setSelectionRange(text.length, text.length);
  results();
}

function buildSearch() {
  const f = el('input', { type: 'text', maxLength: 120, spellcheck: false, autocomplete: 'off', placeholder: say('search.placeholder'), 'aria-label': say('find') });
  f.addEventListener('input', results);
  $('#search').replaceChildren(el('div', { class: 'ask' }, f), el('div', { class: 'scroll' }),
    el('p', { class: 'foot keys' }, keys(['← →', say('search.pick')], ['Enter', say('find')], ['Esc', say('back')])));
  askIcons(all().filter((a) => a.search));
  results();
}

function results() {
  const q = $('#search input').value.trim();
  const box = $('#search .scroll');
  spot = null;
  box.scrollTop = 0;
  if (!q) {
    box.replaceChildren(el('p', { class: 'empty' }, say('search.empty')));
    return light(MORE.light);
  }
  const tile = (app, run) => {
    const n = tube(app);
    n.dataset.f = 'tube';
    n.dataset.color = app.light;
    n.addEventListener('click', () => { pick(n, true); run(n); });
    return n;
  };
  const p = plain(q);
  const hits = all().filter((a) => plain(a.name).includes(p)).sort((a, b) => plain(a.name).indexOf(p) - plain(b.name).indexOf(p)).slice(0, 6);
  // Last used service first, then the home screen, then the rest
  const rank = (a) => (a.id === state.searchIn ? -1 : state.pinned.includes(a.id) ? state.pinned.indexOf(a.id) : 1000);
  const where = CATALOG.filter((a) => a.search).sort((a, b) => rank(a) - rank(b));
  const apps = el('div', { class: 'grid' }, ...hits.map((a) => tile(a, (n) => openApp(a, n))));
  const services = el('div', { class: 'grid' }, ...where.map((a) => tile(a, (n) => {
    state.searchIn = a.id;
    openApp(a, n, a.search.replace('{q}', encodeURIComponent(q)), a.search.includes('{q}') ? '' : q);
  })));
  box.replaceChildren(...(hits.length ? [el('h2', {}, say('search.apps')), apps] : []), el('h2', {}, say('search.in', { q })), services);
  const named = hits.length && q.length > 1 && plain(hits[0].name).startsWith(p);
  pick(named ? apps.firstChild : services.firstChild, true);
}

// Now playing: big cover -----------------------------------------------------------

let coverUrl = null;
let coverTurn = 0;
let stillTimer = 0;
let seenAt = 0;             // when the positions were last reported

function wakeNow() {
  if (view !== 'now') return;
  $('#now').classList.remove('still');
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => $('#now').classList.add('still'), 4500);
}

// The highlight shows only while selecting with the arrow keys.
let markTimer = 0;
function mark() { clearTimeout(markTimer); $('#now').classList.add('marked'); }
function unmark(ms) {
  clearTimeout(markTimer);
  if (!ms) return $('#now').classList.remove('marked');
  markTimer = setTimeout(() => $('#now').classList.remove('marked'), ms);
}

function placeNowLight() {
  const r = $('#now .cover').getBoundingClientRect();
  $('#now').style.setProperty('--clock', `${$('#now time').offsetWidth}px`);
  for (const l of $$('.light')) { l.style.setProperty('--lx', `${r.left + r.width / 2}px`); l.style.setProperty('--ly', `${r.top + r.height / 2}px`); }
}

function buildNow() {
  coverUrl = null;
  unmark(0);
  for (const i of $$('#now .cover img')) { i.classList.remove('on'); i.hidden = true; }
  delete $('#now').dataset.open;
  paintNow();
  placeNowLight();
  wakeNow();
  $('#now').dataset.open = '1';
}

function paintNow() {
  const now = nowPlaying();
  if (!now || isVideo(now)) return show('home', true);
  const app = find(now.id), box = $('#now');
  $('h1', box).textContent = now.title;
  $('h1', box).classList.toggle('long', now.title.length > 34);
  $('.who', box).textContent = now.artist || app.name;
  $('.btn', box).textContent = say('openApp', { app: app.name });
  box.classList.toggle('playing', !!now.playing);
  paintWords();
  paintNext();
  paintLine();
  const url = safeArt(now);
  if (url === coverUrl) return;
  coverUrl = url;
  const turn = ++coverTurn;
  const old = $('#now .cover img.on'), next = $$('#now .cover img').find((i) => i !== old);
  const done = (src, color) => {
    if (turn !== coverTurn || view !== 'now') return;
    if (src) { next.src = src; next.hidden = false; void next.offsetWidth; next.classList.add('on'); }
    if (old) old.classList.remove('on');
    light(color || app.light);
  };
  if (!url) return done(logos.get(app.id) && logos.get(app.id).src, null);
  loadCover(url).then((img) => done(img.src, colorOf(img)), () => done(logos.get(app.id) && logos.get(app.id).src, null));
}

function paintLine() {
  const now = nowPlaying(), line = $('#now .line');
  if (!now) return;
  const pos = dragging !== null ? dragging : now.pos + (now.playing ? (performance.now() - seenAt) / 1000 : 0);
  line.classList.toggle('off', !(now.dur > 0));
  line.classList.toggle('fixed', !now.seek);
  line.style.setProperty('--done', now.dur > 0 ? Math.min(1, pos / now.dur).toFixed(4) : 0);
  $('.at', line).textContent = minutes(Math.min(pos, now.dur || 0));
  $('.of', line).textContent = minutes(now.dur || 0);
  line.setAttribute('aria-valuemax', Math.round(now.dur || 0));
  line.setAttribute('aria-valuenow', Math.round(pos));
}

const minutes = (s) => { const n = Math.max(0, Math.floor(s)), h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(n % 60).padStart(2, '0')}`; };

// Drag or click the bar: while dragging only the bar moves, the song jumps on release.
let dragging = null;
let jumpedAt = 0, jumpedTo = 0;
function seekTo(pos) {
  const now = nowPlaying();
  if (!now || !now.seek || !(now.dur > 0)) return play('edge');
  const to = Math.max(0, Math.min(now.dur - 1, pos));
  now.pos = to;
  seenAt = jumpedAt = performance.now();
  jumpedTo = to;
  send({ t: 'seek', id: now.id, pos: Math.round(to * 10) / 10 });
  paintLine();
  lineAt = -2;
  paintLyrics();
  return undefined;
}
{
  const line = $('#now .line');
  const where = (e) => { const r = $('i', line).parentNode.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * nowPlaying().dur; };
  line.addEventListener('pointerdown', (e) => {
    const now = nowPlaying();
    if (e.button || !now || !now.seek || !(now.dur > 0)) return;
    line.setPointerCapture(e.pointerId);
    dragging = where(e);
    line.classList.add('drag');
    paintLine();
  });
  line.addEventListener('pointermove', (e) => { if (dragging !== null && nowPlaying()) { dragging = where(e); wakeNow(); paintLine(); } });
  const drop = (go) => () => {
    if (dragging === null) return;
    const to = dragging;
    dragging = null;
    line.classList.remove('drag');
    if (go) { play('on'); seekTo(to); } else paintLine();
  };
  line.addEventListener('pointerup', drop(true));
  line.addEventListener('pointercancel', drop(false));
  // Arrow keys: up to the bar, then left and right move by five seconds
  line._row = { step: (d) => { const now = nowPlaying(); if (!now || !now.seek) return play('edge'); play('move'); return seekTo(now.pos + (now.playing ? (performance.now() - seenAt) / 1000 : 0) + d * 5); } };
}
setInterval(() => { if (view === 'now') paintLine(); }, 500);

// Side menu ----------------------------------------------------------------

function openSheet(title, text, items) {
  sheet = { back: spot };
  body.classList.add('sheet');
  const s = $('#sheet');
  s.setAttribute('aria-label', title);
  s.replaceChildren(el('h1', {}, title), el('p', {}, text || ''),
    ...items.filter(Boolean).map(([label, run]) => el('button', { class: 'opt', tabIndex: -1, 'data-f': 'row', on: { click: run } }, el('b', {}, label))));
  s.hidden = false;
  pick(spots()[0], true);
  play('sheet');
}

function closeSheet(quiet) {
  if (!sheet || sheet.locked) return;
  const back = sheet.back;
  sheet = null;
  body.classList.remove('sheet');
  $('#sheet').hidden = true;
  if (view === 'home') paintHome(); else pick(back && back.isConnected ? back : spots()[0], true);
  if (quiet !== true) play('back');
}

function options(app) {
  const onHome = !app;
  app = app || current();
  if (app === MORE || zone !== 'row' && onHome) return play('edge');
  const i = state.pinned.indexOf(app.id);
  const refresh = () => {
    save();
    if (onHome) { buildRow(); paintHome(); } else buildApps(app.id);
  };
  const swap = (d) => {
    const p = state.pinned;
    [p[i], p[i + d]] = [p[i + d], p[i]];
    if (onHome) index = i + d;
    closeSheet(true); play('on'); refresh();
  };
  openSheet(app.name, app.own ? new URL(app.url).hostname : '', [
    [say('open'), () => {
      const node = onHome ? $$('#row .tube')[index] : $(`#apps [data-id="${CSS.escape(app.id)}"]`);
      closeSheet(true);
      openApp(app, node);
    }],
    isRunning(app.id) && [say('opt.close'), () => { closeSheet(true); play('off'); send({ t: 'closeApp', id: app.id }); }],
    i > 0 && [say('opt.forward'), () => swap(-1)],
    i >= 0 && i < state.pinned.length - 1 && [say('opt.backward'), () => swap(1)],
    i >= 0
      ? [say('opt.unpin'), () => { state.pinned.splice(i, 1); closeSheet(true); play('off'); refresh(); }]
      : [say('opt.pin'), () => { state.pinned.push(app.id); closeSheet(true); play('on'); refresh(); }],
    [say('opt.logo'), () => { closeSheet(true); send({ t: 'pickLogo', id: app.id }); }],
    ownLogo.has(app.id) && [say('opt.resetLogo'), () => { closeSheet(true); play('off'); send({ t: 'resetLogo', id: app.id }); }],
    app.own && [say('opt.delete'), () => {
      state.own = state.own.filter((a) => a.id !== app.id);
      state.pinned = state.pinned.filter((p) => p !== app.id);
      send({ t: 'closeApp', id: app.id });
      closeSheet(true); play('off'); refresh();
    }],
  ]);
}

// Lyrics and next song ---------------------------------------------------------

const TEXTED = 'spotify';     // only Spotify provides lyrics and queue
let words = null;             // { title, synced, by, lines: [[ms, text]] }
let queue = { title: '', items: [] };
let lyricsAsked = false;
let lineAt = -2;
let lineTimer = 0;

/** Lyrics are fetched only while the big cover is open and lyrics are switched on. */
function askLyrics() {
  const now = nowPlaying();
  const on = view === 'now' && !opening && state.settings.lyrics && !!now && now.id === TEXTED;
  if (on === lyricsAsked) return;
  lyricsAsked = on;
  send({ t: 'lyrics', id: TEXTED, on });
}

function takeLyrics(m) {
  const lines = (Array.isArray(m.lines) ? m.lines : []).slice(0, 500).map((l) => [Number(l && l[0]) || 0, String((l && l[1]) || '').slice(0, 300)]);
  words = { title: String(m.title || ''), synced: !!m.synced, by: String(m.by || '').slice(0, 60), lines };
  if (view === 'now') paintNow();
}

function takeQueue(m) {
  queue = {
    title: String(m.title || ''),
    items: (Array.isArray(m.items) ? m.items : []).slice(0, 6).map((s) => ({ title: String(s.title || '').slice(0, 200), artist: String(s.artist || '').slice(0, 200), art: String(s.art || '') })),
  };
  if (view === 'now') paintNow();
}

const hasWords = (now) => !!(words && now && now.id === TEXTED && words.title === now.title && words.lines.length);

let wordsShown = null;
let textOn = false;
function paintWords() {
  const now = nowPlaying(), box = $('#now'), b = $('#words');
  askLyrics();
  const mine = !!now && now.id === TEXTED, on = mine && state.settings.lyrics && hasWords(now);
  // No lyrics for this song means there is nothing to switch
  b.hidden = !mine || (state.settings.lyrics && !on);
  b.title = b.ariaLabel = say(state.settings.lyrics ? 'lyrics.hide' : 'lyrics.show');
  const key = on ? words : null;
  if (key === wordsShown && textOn === on) return paintLyrics();
  const switching = textOn !== on;
  wordsShown = key;
  textOn = on;
  const change = () => {
    if (textOn !== on) return;      // changed again in the meantime
    box.classList.toggle('text', on);
    box.classList.toggle('free', on && !words.synced);
    if (on) {
      $('#lyrics div').replaceChildren(...words.lines.map(([, t]) => el('p', {}, t || '♪')), ...(words.by ? [el('small', {}, say('lyrics.by', { by: words.by }))] : []));
      $('#lyrics').scrollTop = 0;
    }
    lineAt = -2;
    paintLyrics();
    placeNowLight();
  };
  // Cover and title glide to their new place instead of jumping
  if (switching && !calm && document.startViewTransition && box.dataset.open) {
    const t = document.startViewTransition(change);
    for (const p of [t.ready, t.finished, t.updateCallbackDone]) p.catch(() => {});      // replaced by the next one
  } else change();
  return undefined;
}

function paintLyrics() {
  clearTimeout(lineTimer);
  const now = nowPlaying();
  if (view !== 'now' || !$('#now').classList.contains('text') || !words || !words.synced) return;
  const pos = (now.pos + (now.playing ? (performance.now() - seenAt) / 1000 : 0)) * 1000 + 180;
  let i = -1;
  while (i + 1 < words.lines.length && words.lines[i + 1][0] <= pos) i++;
  if (i !== lineAt) {
    const jump = lineAt === -2;
    lineAt = i;
    const box = $('#lyrics div'), ps = $$('p', box);
    ps.forEach((p, j) => { p.classList.toggle('on', j === i); p.classList.toggle('past', j < i); });
    const at = ps[Math.max(0, i)], h = $('#lyrics').clientHeight;
    box.classList.toggle('jump', jump);
    box.style.setProperty('--y', `${Math.round(h * 0.4 - at.offsetTop - at.offsetHeight / 2)}px`);
  }
  const next = words.lines[i + 1];
  if (now.playing && next) lineTimer = setTimeout(paintLyrics, Math.max(30, Math.min(1000, next[0] - pos)));
}

function toggleWords() {
  const now = nowPlaying();
  if (!now || now.id !== TEXTED) return play('edge');
  state.settings.lyrics = !state.settings.lyrics;
  save();
  play(state.settings.lyrics ? 'on' : 'off');
  return paintNow();
}

function paintNext() {
  const now = nowPlaying(), box = $('#next');
  const items = now && now.id === TEXTED && queue.title === now.title ? queue.items : [];
  box.hidden = !items.length;
  $('#now').classList.toggle('more', !!items.length);
  const key = JSON.stringify(items);
  if (!items.length || box.dataset.key === key) return;
  box.dataset.key = key;
  const pic = (n, s) => { n.style.backgroundImage = safeArt(s) ? `url("${s.art}")` : ''; return n; };
  pic($('button i', box), items[0]);
  $('b', box).textContent = items[0].title;
  $('button', box).title = items[0].artist ? `${items[0].title}, ${items[0].artist}` : items[0].title;
  $('ol', box).replaceChildren(...items.slice(1).reverse().map((s) => el('li', {}, pic(el('i'), s), el('span', {}, el('b', {}, s.title), s.artist ? el('small', {}, s.artist) : null))));
}

// Startup animation ----------------------------------------------------------------------
// The mark flickers on like a lamp, its spark flares up, the name appears, then the room opens.

let introEnd = null;
function intro() {
  const box = $('#intro');
  if (calm) return;
  box.hidden = false;
  body.classList.add('intro');
  play('intro');
  const go = (sel, frames, options) => $(sel, box).animate(frames, { fill: 'both', ...options });
  const snap = 'cubic-bezier(.2,.85,.2,1)';
  go('.mark img', [{ opacity: 0 }, { opacity: 0.55, offset: 0.14 }, { opacity: 0.12, offset: 0.24 }, { opacity: 0.8, offset: 0.4 }, { opacity: 0.5, offset: 0.52 }, { opacity: 1 }], { duration: 620, delay: 140 });
  go('.mark', [{ transform: 'scale(.93)' }, { transform: 'none' }], { duration: 1500, delay: 140, easing: snap });
  go('.mark i', [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1)', offset: 0.35 }, { opacity: 0, transform: 'scale(1.25)' }], { duration: 1000, delay: 620, easing: 'ease-out' });
  go('.glow', [{ opacity: 0 }, { opacity: 0.35, offset: 0.12 }, { opacity: 0.12, offset: 0.2 }, { opacity: 0.75, offset: 0.45 }, { opacity: 0.55 }], { duration: 1500, delay: 160 });
  go('.word', [{ opacity: 0, transform: 'translateY(35%)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 760, easing: snap });

  const finish = (skip) => {
    if (!introEnd) return;
    introEnd = null;
    clearTimeout(timer);
    if (skip) hush();
    body.classList.remove('intro');
    box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: skip ? 'none' : 'scale(1.06)' }], { duration: skip ? 160 : 480, fill: 'forwards', easing: 'ease-in' })
      .onfinish = () => { box.hidden = true; box.getAnimations({ subtree: true }).forEach((x) => x.cancel()); };
  };
  introEnd = finish;
  const timer = setTimeout(() => finish(false), 2100);
}
for (const t of ['keydown', 'mousedown', 'wheel']) {
  addEventListener(t, (e) => { if (introEnd) { e.stopImmediatePropagation(); if (t !== 'wheel') e.preventDefault(); introEnd(true); } }, { capture: true, passive: t === 'wheel' });
}

// Input ------------------------------------------------------------------

function goBack() {
  if (opening) { const id = opening; send({ t: 'cancelOpen' }); return backHome(id); }
  if (sheet) return closeSheet();
  if (view === 'add') return show('apps');
  if (view !== 'home') return show('home');
  if (zone !== 'row') return goZone('row', index);
  play('edge');
}

const pace = throttle(85);

function key(k, repeat) {
  if (k === 'Escape' || k === 'Back') { if (!repeat) goBack(); return true; }
  if (opening || (sheet && sheet.locked)) return true;
  if (k === 'Space') { if (!repeat) togglePlay(); return true; }
  if (k === 'Words') { if (!repeat) toggleWords(); return true; }
  if (ARROWS[k]) {
    if (!pace(repeat)) return true;
    if (view === 'now') mark();
    if (sheet || view !== 'home') moveSpot(ARROWS[k]); else moveHome(ARROWS[k]);
    return true;
  }
  if (k === 'Enter') {
    if (repeat) return true;
    if (sheet || view !== 'home') {
      if (spot && spot.tagName === 'INPUT') moveSpot('down'); else if (spot) spot.click();
      if (view === 'now') unmark(700);
    } else activate();
    return true;
  }
  if (k === 'F4' && !repeat && !sheet) {
    const now = nowPlaying();
    const app = view === 'home' ? (zone === 'row' ? current() : zone === 'player' && now ? find(now.id) : null) : view === 'apps' && spot && find(spot.dataset.id);
    if (app && isRunning(app.id)) { play('off'); send({ t: 'closeApp', id: app.id }); } else play('edge');
    return true;
  }
  if (k === 'Options' && !repeat && !sheet) {
    if (view === 'home') options();
    else if (view === 'apps' && spot && find(spot.dataset.id)) options(find(spot.dataset.id));
    return true;
  }
  return false;
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  body.classList.add('no-cursor');
  const typing = e.target instanceof HTMLInputElement;
  let k = e.key;
  if (typing) {
    const side = view === 'search' && (k === 'ArrowLeft' || k === 'ArrowRight');
    if (view === 'search' && k === ' ' && !e.target.value) k = 'Space';
    else if (!side && k !== 'ArrowUp' && k !== 'ArrowDown' && k !== 'Enter' && k !== 'Escape' && k !== 'Tab') return;
  } else {
    if (k === ' ') k = 'Space';
    if (k === 'Backspace') k = 'Back';
    if (k === 'F3' || k === 'ContextMenu') k = 'Options';
    if (view === 'now' && !sheet && !opening && (k === 't' || k === 'T' || (e.code === 'KeyT' && !/^[a-z]$/i.test(k)))) k = 'Words';
    // Just start typing: every letter starts the search
    if (k.length === 1 && /[\p{L}\p{N}]/u.test(k) && !sheet && !opening && ['home', 'apps', 'now', 'search'].includes(view)) {
      e.preventDefault();
      if (view === 'search') { const f = $('#search input'); f.focus(); f.value += k; return f.dispatchEvent(new Event('input')); }
      return startSearch(k);
    }
  }
  if (k === 'Tab') { e.preventDefault(); return key(e.shiftKey ? 'ArrowUp' : 'ArrowDown', e.repeat); }
  if (key(k, e.repeat)) e.preventDefault();
}, true);

$$('#top button').forEach((n) => { n.tabIndex = -1; n.addEventListener('click', () => { goZone('top', topButtons().indexOf(n), true); activate(); }); });
// Pressed with the mouse nothing stays highlighted, that only happens with the arrow keys.
$$('#player button').forEach((n) => { n.tabIndex = -1; n.addEventListener('click', () => { if (zone === 'player') goZone('row', index, true); media(n.dataset.media); }); });
$$('#now button[data-media]').forEach((n) => {
  n.tabIndex = -1;
  n.addEventListener('click', (e) => {
    if (n.dataset.f) pick(n, true);
    if (e.detail) unmark(0);      // a real mouse click, with Enter detail is 0
    media(n.dataset.media);
  });
});
// A click on the cover or beside it closes the view. The gaps between the buttons don't count,
// otherwise a near miss would close everything.
$('#now').addEventListener('click', (e) => { if (!e.target.closest('button, .ctl, .line, #next')) goBack(); });
$('#words').tabIndex = $('#next button').tabIndex = -1;
$('#words').addEventListener('click', () => toggleWords());
$('#scrim').addEventListener('click', () => closeSheet());
addEventListener('contextmenu', (e) => e.preventDefault());
// Mouse: the wheel scrolls, the back button goes back, the pointer hides by itself.
const wheelPace = throttle(140);
addEventListener('wheel', (e) => {
  if (view !== 'home' || sheet || opening || !wheelPace(true)) return;
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (!d) return;
  if (zone !== 'row') goZone('row', index, true);
  moveHome(d > 0 ? 'right' : 'left');
}, { passive: true });
addEventListener('mouseup', (e) => { if (e.button === 3) goBack(); });
let idle = 0;
addEventListener('mousemove', () => {
  body.classList.remove('no-cursor');
  clearTimeout(idle);
  idle = setTimeout(() => body.classList.add('no-cursor'), 3000);
});
addEventListener('resize', () => { if (view === 'home') layoutRow(); else if (view === 'now') { placeNowLight(); lineAt = -2; paintLyrics(); } sendSlot(); });
for (const t of ['keydown', 'mousemove', 'mousedown']) addEventListener(t, wakeNow, true);

startPad((k, repeat) => {
  if (k === 'Menu' || k === 'Home') return;
  body.classList.add('no-cursor');
  key(k, repeat);
});

// Clock and grain --------------------------------------------------------------

const showTime = () => { $('#clock').textContent = $('#now time').textContent = clock(new Date()); };
function tick() {
  showTime();
  setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}
tick();

(function grain() {
  // Fine grain so the dark gradients don't show bands.
  const c = $('#grain');
  c.width = innerWidth; c.height = innerHeight;
  const g = c.getContext('2d');
  const img = g.createImageData(c.width, c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.random() * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
})();

// Messages from the host program ---------------------------------------------------------

onMessage((m) => {
  if (m.t === 'init') {
    env = { ...env, ...m.env };
    load(m.state);
    setLang(state.settings.lang, env.langs);
    showTime();
    configureSound(state.settings.sound, state.settings.volume);
    index = Math.max(0, rowApps().findIndex((a) => a.id === state.last));
    if (env.updated) note = say('updated', { v: env.version });
    buildRow(); paintPlayer(); paintHome();
    askIcons(state.pinned.map(find));
    if (env.intro && state.settings.intro) intro();
  }
  if (m.t === 'running') {
    running = m.apps || [];
    miniId = m.mini || null;
    seenAt = performance.now();
    // Right after a jump the page may still report the old position, don't let the bar twitch back
    const now = nowPlaying(), since = (seenAt - jumpedAt) / 1000;
    if (now && jumpedAt && since < 2.5 && Math.abs(now.pos - jumpedTo) > 4) now.pos = jumpedTo + (now.playing ? since : 0);
    for (const n of $$('.tube[data-id]')) n.classList.toggle('runs', isRunning(n.dataset.id));
    paintPlayer();
    if (view === 'home') paintHome();
    if (view === 'now') paintNow();
  }
  if (m.t === 'home') backHome(m.id, m.message, m.silent);
  if (m.t === 'shown') { opening = null; if (view !== 'home') { view = 'home'; body.dataset.view = 'home'; buildRow(); } askLyrics(); }
  if (m.t === 'lyrics') takeLyrics(m);
  if (m.t === 'queue') takeQueue(m);
  if (m.t === 'icon') {
    if (m.own) ownLogo.add(m.id); else ownLogo.delete(m.id);
    if (!m.v) { logos.delete(m.id); return; }
    loadLogo(m.id, m.v, m.own).then((l) => {
      logos.set(m.id, l);
      for (const n of $$('.tube')) if (n.dataset.id === m.id) putLogo(n, l);
      paintPlayer();
    }).catch(() => {});
  }
  if (m.t === 'update') {
    const was = topButtons()[topIndex];
    checking = false;
    update = m;
    $('#top [data-act=update]').hidden = m.state !== 'new';
    if (zone === 'top') topIndex = Math.max(0, topButtons().indexOf(was)); else topIndex = 0;
    if (updateRow && updateRow.isConnected) updateRow._refresh();
    if (view === 'home') paintHome();
    if (m.asked) play(m.state === 'new' ? 'sheet' : 'off');
  }
  if (m.t === 'updateProgress') updateProgress(m.percent);
  if (m.t === 'sound') play(m.name);
  if (m.t === 'pad') key(m.key, false);
});

setLang('auto');
showTime();
buildRow();
paintHome();
send({ t: 'ready' });
