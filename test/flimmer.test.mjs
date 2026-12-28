import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const root = new URL('../', import.meta.url);
const file = (p) => readFile(new URL(p, root), 'utf8');
let browser, ui, pages;

before(async () => {
  ui = await serve(new URL('src/ui', root).pathname.replace(/^\/([A-Z]:)/, '$1'));
  pages = await serve(new URL('test', root).pathname.replace(/^\/([A-Z]:)/, '$1'));
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : { channel: 'msedge' });
});
after(async () => { if (browser) await browser.close(); ui.close(); pages.close(); });

async function shell(state = null, env = {}, viewport = { width: 1600, height: 900 }) {
  const p = await browser.newPage({ viewport });
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.goto(ui.url + 'index.html');
  p.recv = (m) => p.evaluate((x) => window.__recv(x), m);
  p.sent = (t) => p.evaluate((x) => (window.__sent || []).filter((m) => m.t === x), t);
  p.press = async (...ks) => { for (const k of ks) { await p.keyboard.press(k); await p.waitForTimeout(30); } };
  p.lit = () => p.evaluate(() => document.querySelector(`#${document.body.dataset.view} .tube.lit .n`)?.textContent);
  p.saved = async () => (await p.sent('save')).at(-1)?.state;
  await p.recv({ t: 'init', env: { version: '1.0.0', screens: 2, ...env }, state });
  return p;
}

test('Pfeiltasten wandern über die Reihe und stoppen am Rand', async () => {
  const p = await shell();
  assert.equal(await p.lit(), 'Netflix');
  await p.press('ArrowLeft');
  assert.equal(await p.lit(), 'Netflix');
  await p.press('ArrowRight', 'ArrowRight');
  assert.equal(await p.lit(), 'YouTube');
  for (let i = 0; i < 12; i++) await p.press('ArrowRight');
  assert.equal(await p.lit(), 'Alle Apps');
  assert.deepEqual(p.errors, []);
});

test('Enter öffnet die App, Esc bricht das Laden ab, danach geht es weiter', async () => {
  const p = await shell();
  await p.press('ArrowRight', 'Enter');
  assert.equal((await p.sent('open'))[0].app.url, 'https://open.spotify.com/');
  assert.equal((await p.sent('open'))[0].app.music, true);
  await p.press('Enter', 'ArrowRight');
  assert.equal((await p.sent('open')).length, 1);
  await p.press('Escape');
  assert.equal((await p.sent('cancelOpen')).length, 1);
  await p.press('ArrowRight');
  assert.equal(await p.lit(), 'YouTube');
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#splash')).visibility), 'hidden');
});

test('Fehlermeldung nennt die App', async () => {
  const p = await shell();
  await p.press('Enter');
  await p.recv({ t: 'home', id: 'netflix', message: 'ist gerade nicht erreichbar.' });
  assert.equal(await p.textContent('#note'), 'Netflix ist gerade nicht erreichbar.');
});

test('Optionen: verschieben, abnehmen und wieder auflegen wird gespeichert', async () => {
  const p = await shell();
  await p.press('m', 'ArrowDown', 'Enter');
  assert.deepEqual((await p.saved()).pinned.slice(0, 2), ['spotify', 'netflix']);
  assert.equal(await p.lit(), 'Netflix');
  await p.press('m');
  await p.click('#sheet >> text=Vom Startbildschirm nehmen');
  assert.ok(!(await p.saved()).pinned.includes('netflix'));
  for (let i = 0; i < 9; i++) await p.press('ArrowRight');
  await p.press('Enter');
  assert.equal(await p.lit(), 'Netflix');
  await p.press('Enter');
  await p.click('#sheet >> text=Auf den Startbildschirm legen');
  assert.equal((await p.saved()).pinned.at(-1), 'netflix');
});

test('Eigene App: prüft Eingaben, legt an und löscht wieder', async () => {
  const p = await shell();
  await p.evaluate(() => document.querySelector('#row .tube:last-child').click());
  await p.click('#apps >> text=App hinzufügen');
  await p.keyboard.type('Mein Server');
  await p.press('Enter');
  await p.keyboard.type('kein url');
  await p.click('#add .btn');
  assert.match(await p.textContent('#add .error'), /Adresse/);
  await p.fill('#add input >> nth=1', 'jellyfin.example.org');
  await p.click('#add .btn');
  const own = (await p.saved()).own[0];
  assert.equal(own.url, 'https://jellyfin.example.org/');
  assert.equal(await p.lit(), 'Mein Server');
  await p.press('m');
  await p.click('#sheet >> text=Löschen');
  assert.equal((await p.saved()).own.length, 0);
  assert.deepEqual(p.errors, []);
});

test('Einstellungen ändern sich mit Enter und Pfeilen', async () => {
  const p = await shell();
  await p.press('ArrowUp', 'Enter', 'Enter');
  assert.equal((await p.saved()).settings.sound, false);
  await p.press('ArrowDown', 'ArrowRight');
  assert.equal((await p.saved()).settings.volume, 70);
  await p.press('ArrowDown', 'ArrowDown', 'ArrowRight');
  assert.equal((await p.saved()).settings.youtubeView, 'tv');
  await p.press('Escape', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Enter');
  assert.equal((await p.sent('open'))[0].app.url, 'https://www.youtube.com/tv');
});

test('YouTube öffnet immer als Webseite, auch mit alten Einstellungen', async () => {
  for (const settings of [undefined, { youtube: 'tv' }, { youtubeView: 'auto' }]) {
    const p = await shell({ v: 1, last: 'youtube', settings });
    await p.press('Enter');
    const { app } = (await p.sent('open')).at(-1);
    assert.equal(app.url, 'https://www.youtube.com/');
    assert.equal(app.nav, 'web');
  }
});

test('Apple TV startet die Windows-App, auf Wunsch die Webseite', async () => {
  const p = await shell({ v: 1, pinned: ['appletv'], last: 'appletv' });
  await p.press('Enter');
  assert.equal((await p.sent('open'))[0].app.native, 'AppleInc.AppleTVWin_');
  await p.recv({ t: 'home', id: 'appletv', message: 'ist noch nicht installiert.' });
  assert.equal(await p.textContent('#note'), 'Apple TV ist noch nicht installiert.');
  const q = await shell({ v: 1, pinned: ['appletv'], last: 'appletv', settings: { appleTv: 'web' } });
  await q.press('Enter');
  assert.equal((await q.sent('open'))[0].app.native, '');
});

test('Katalog: Kennungen eindeutig, Adressen gültig, Schrift lesbar', async () => {
  const { CATALOG, CATEGORIES, DEFAULT_PINS } = await import('../src/ui/catalog.js');
  const ids = CATALOG.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of DEFAULT_PINS) assert.ok(ids.includes(p));
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const a of CATALOG) {
    assert.ok(CATEGORIES.some((c) => c.id === a.cat), a.id);
    assert.equal(new URL(a.url).protocol, 'https:');
    // Der Name steht unten links, ungefähr in der Mitte des Farbverlaufs
    const bg = (lum(a.light) + lum(a.deep)) / 2, ink = lum(a.ink || '#ffffff');
    const k = (Math.max(bg, ink) + 0.05) / (Math.min(bg, ink) + 0.05);
    assert.ok(k > 3, `${a.id}: Kontrast ${k.toFixed(2)}`);
  }
});

test('Jede Fensterform: nichts ragt hinaus, Schrift bleibt lesbar', async () => {
  for (const [width, height] of [[380, 420], [640, 900], [700, 1400], [1280, 1400], [900, 900], [1280, 500], [2560, 1440], [3440, 1440]]) {
    const p = await shell(null, { version: '1.0.0' }, { width, height });
    await p.recv({ t: 'update', state: 'new', version: '9.0.0' });
    await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: true, title: 'Ein ziemlich langer Liedtitel zum Testen', artist: 'Band' }] });
    await p.waitForTimeout(450);
    const name = `${width}x${height}`;
    const inside = (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((n) => n.offsetParent).every((n) => { const r = n.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1; }), sel);
    assert.ok(await inside('#top button, #clock, #row .big, #player, .ctl button, #note'), `Start ${name}`);
    const apart = await p.evaluate(() => { const a = document.querySelector('.bottom').getBoundingClientRect(), b = document.querySelector('#row .big').getBoundingClientRect(), c = document.querySelector('.top').getBoundingClientRect(); return a.top >= b.bottom && c.bottom <= b.top; });
    assert.ok(apart, `Überlappung ${name}`);
    await p.press('ArrowUp', 'ArrowRight', 'Enter');
    await p.waitForTimeout(250);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.opt')].every((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), `Einstellungen ${name}`);
    await p.close();
  }
});

test('Läuft Musik, erscheinen Titel und Bedienung', async () => {
  const p = await shell();
  await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: true, title: 'Lied', artist: 'Band' }] });
  await p.press('ArrowDown', 'Enter', 'ArrowRight', 'Enter');
  assert.deepEqual((await p.sent('media')).map((m) => m.cmd), ['pause', 'nexttrack']);
  await p.recv({ t: 'running', apps: [] });
  assert.equal(await p.isVisible('#player'), false);
  await p.press('ArrowRight');
  assert.equal(await p.lit(), 'Spotify');
});

test('Update: Knopf, Neuigkeiten, Fortschritt, Fehler', async () => {
  const p = await shell();
  assert.equal(await p.isVisible('#top [data-act=update]'), false);
  await p.recv({ t: 'update', state: 'new', version: '1.1.0', notes: '- Neu' });
  await p.press('ArrowUp', 'Enter');
  assert.equal(await p.textContent('#sheet h1'), 'Version 1.1.0');
  await p.press('Enter');
  assert.equal((await p.sent('installUpdate')).length, 1);
  await p.recv({ t: 'updateProgress', percent: 40 });
  assert.equal(await p.textContent('#sheet p'), '40 % geladen');
  await p.press('Escape', 'Enter');
  assert.equal(await p.isVisible('#sheet'), true);
  assert.equal((await p.sent('installUpdate')).length, 1);
  await p.recv({ t: 'updateProgress', percent: -1 });
  assert.equal(await p.isVisible('#sheet'), false);
  assert.match(await p.textContent('#note'), /nicht geklappt/);
});

test('Töne sind hörbar, kurz und übersteuern nicht', async () => {
  const p = await shell();
  const r = await p.evaluate(async () => {
    const s = await import('./sound.js');
    const out = {};
    for (const n in s.SOUNDS) out[n] = await s.measure(n);
    return out;
  });
  for (const [n, { peak, seconds }] of Object.entries(r)) {
    assert.ok(peak > 0.05 && peak < 0.95, `${n}: Spitze ${peak}`);
    assert.ok(seconds < (n === 'start' ? 2.6 : 1.6), `${n}: ${seconds}s`);
  }
});

test('Controller steuert die Oberfläche', async () => {
  const p = await shell();
  await p.evaluate(() => {
    const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
    window.pad = pad;
    navigator.getGamepads = () => [pad];
  });
  const tap = async (i) => { await p.evaluate((n) => { window.pad.buttons[n].pressed = true; }, i); await p.waitForTimeout(60); await p.evaluate((n) => { window.pad.buttons[n].pressed = false; }, i); await p.waitForTimeout(60); };
  await p.waitForTimeout(60);
  await tap(15);
  assert.equal(await p.lit(), 'Spotify');
  await tap(0);
  assert.equal((await p.sent('open')).length, 1);
});

// Pfeiltasten auf fremden Webseiten --------------------------------------------------

async function site() {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(() => { window.posts = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.posts.push(m) }; });
  await p.addInitScript({ content: await file('src/inject/media.js') });
  await p.addInitScript({ content: (await file('src/inject/nav.js')).replace('/*PLAYER*/', '/watch/') });
  await p.goto(pages.url + 'seite.html');
  p.press = async (...ks) => { for (const k of ks) { await p.keyboard.press(k); await p.waitForTimeout(60); } };
  p.at = () => p.evaluate(() => document.activeElement.id);
  p.posts = (t) => p.evaluate((x) => window.posts.filter((m) => m.t === x), t);
  return p;
}

test('Webseite: Einstieg im Inhalt, Karten in alle Richtungen', async () => {
  const p = await site();
  await p.press('ArrowDown');
  assert.equal(await p.at(), 'k0-0');
  await p.press('ArrowRight', 'ArrowRight');
  assert.equal(await p.at(), 'k0-2');
  await p.press('ArrowDown');
  assert.equal(await p.at(), 'k1-2');
  await p.press('ArrowLeft', 'ArrowUp');
  assert.equal(await p.at(), 'k0-1');
  await p.press('Enter');
  assert.match(p.url(), /#film-0-1$/);
  assert.deepEqual(p.errors, []);
});

test('Webseite: scrollt mit, blättert waagrecht und überspringt Unsichtbares', async () => {
  const p = await site();
  await p.press('ArrowDown');
  for (let i = 0; i < 7; i++) { await p.press('ArrowDown'); await p.waitForTimeout(350); }
  assert.equal(await p.at(), 'k7-0');
  await p.press('ArrowDown', 'Enter');
  assert.equal(await p.at(), 'rolle');
  assert.equal(await p.evaluate(() => window.geklickt), 1);
  await p.evaluate(() => scrollTo(0, 0));
  await p.mouse.click(640, 700);
  await p.press('ArrowDown');
  for (let i = 0; i < 8; i++) { await p.press('ArrowRight'); await p.waitForTimeout(300); }
  assert.equal(await p.at(), 'k0-8');
});

test('Webseite: Dialog fängt die Auswahl, Textfeld behält seine Pfeile', async () => {
  const p = await site();
  await p.evaluate(() => document.querySelector('#dialog').classList.add('auf'));
  await p.press('ArrowDown');
  assert.equal(await p.at(), 'ja');
  await p.press('ArrowRight');
  assert.equal(await p.at(), 'nein');
  await p.press('ArrowDown');
  assert.equal(await p.at(), 'nein');
  await p.evaluate(() => document.querySelector('#dialog').classList.remove('auf'));
  await p.focus('#suche');
  await p.keyboard.type('abc');
  await p.press('ArrowLeft', 'Backspace');
  assert.equal(await p.inputValue('#suche'), 'ac');
  assert.equal((await p.posts('editing')).at(-1).on, true);
  assert.equal((await p.posts('back')).length, 0);
  await p.press('ArrowDown');
  assert.match(await p.at(), /^k0-/);
  await p.press('Backspace');
  assert.equal((await p.posts('back')).length, 1);
});

test('Webseite: im Player gehören die Pfeile dem Player', async () => {
  const p = await site();
  await p.press('ArrowDown', 'ArrowRight');
  await p.evaluate(() => history.pushState(null, '', '/watch/1'));
  await p.press('ArrowRight');
  assert.equal(await p.at(), 'k0-1');
});

test('Webseite: Hüllen und Texte mit tabindex werden übersprungen', async () => {
  const p = await site();
  await p.evaluate(() => {
    document.querySelectorAll('.reihe')[1].tabIndex = 0;
    const t = document.createElement('h2'); t.tabIndex = 0; t.id = 'titel'; t.textContent = 'Nur Text';
    document.querySelectorAll('.reihe')[1].before(t);
  });
  await p.press('ArrowDown', 'ArrowDown');
  assert.equal(await p.at(), 'k1-0');
});

test('Webseite: Leiste am oberen Rand für die Maus', async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await p.addInitScript(() => { window.posts = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.posts.push(m) }; });
  await p.addInitScript({ content: await file('src/inject/leave.js') });
  await p.goto(pages.url + 'seite.html');
  await p.mouse.move(640, 300);
  await p.mouse.move(640, 2);
  await p.waitForTimeout(500);
  await p.mouse.click(520, 28);
  assert.deepEqual(await p.evaluate(() => window.posts), [{ t: 'goHome' }]);
  await p.mouse.move(640, 2);
  await p.waitForTimeout(500);
  await p.mouse.click(645, 28);
  assert.deepEqual(await p.evaluate(() => window.posts.at(-1)), { t: 'closeMe' });
  await p.mouse.move(640, 300);
  await p.waitForTimeout(500);
  await p.mouse.click(520, 28);
  assert.equal(await p.evaluate(() => window.posts.length), 2);
});

test('Fernseh-Ansicht: Lautstärke mit Plus und Minus, gilt auch fürs nächste Video', async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await p.route('https://www.youtube.com/tv', (r) => r.fulfill({ contentType: 'text/html', body: '<body><video id=v></video></body>' }));
  await p.addInitScript({ content: await file('src/inject/media.js') });
  await p.addInitScript({ content: await file('src/inject/leave.js') });
  await p.goto('https://www.youtube.com/tv');
  for (let i = 0; i < 6; i++) await p.keyboard.press('-');
  assert.equal(await p.evaluate(() => document.querySelector('#v').volume), 0.7);
  await p.evaluate(() => { document.querySelector('#v').volume = 1; });
  await p.waitForTimeout(80);
  await p.keyboard.press('+');
  assert.equal(await p.evaluate(() => document.querySelector('#v').volume), 0.75);
  await p.reload();
  await p.evaluate(() => { document.querySelector('#v').play().catch(() => {}); });
  assert.equal(await p.evaluate(() => document.querySelector('#v').volume), 0.75);
});

test('F4 schließt am Startbildschirm eine offene App', async () => {
  const p = await shell();
  await p.press('F4');
  assert.equal((await p.sent('closeApp')).length, 0);
  await p.recv({ t: 'running', apps: [{ id: 'netflix' }] });
  assert.match(await p.textContent('#note'), /Noch offen.*F4/);
  await p.press('F4');
  assert.deepEqual(await p.sent('closeApp'), [{ t: 'closeApp', id: 'netflix' }]);
  await p.click('#note .close');
  assert.equal((await p.sent('closeApp')).length, 2);
  await p.recv({ t: 'running', apps: [] });
  assert.equal(await p.textContent('#note'), '');
});

test('Medien: meldet Titel und reicht Befehle weiter', async () => {
  const p = await site();
  await p.evaluate(() => {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Lied', artist: 'Band', artwork: [{ src: 'https://example.org/a.png' }] });
    navigator.mediaSession.playbackState = 'playing';
    navigator.mediaSession.setActionHandler('pause', () => { window.pausiert = true; navigator.mediaSession.playbackState = 'paused'; });
  });
  await p.waitForTimeout(1200);
  assert.deepEqual((await p.posts('media')).at(-1), { t: 'media', playing: true, title: 'Lied', artist: 'Band', art: 'https://example.org/a.png', volume: 100 });
  await p.evaluate(() => window.__flimmer.cmd('pause'));
  await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => window.pausiert), true);
  assert.equal((await p.posts('media')).at(-1).playing, false);
});
