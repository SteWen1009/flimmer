import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const root = new URL('../', import.meta.url);
const file = (p) => readFile(new URL(p, root), 'utf8');
let browser, ui, pages;

before(async () => {
  ui = await serve(new URL('app/ui', root).pathname.replace(/^\/([A-Z]:)/, '$1'));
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
  await p.recv({ t: 'init', env: { version: '1.0.0', screens: 2, langs: ['de-AT'], ...env }, state });
  return p;
}

test('Arrow keys walk along the row and stop at the edge', async () => {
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

test('Enter opens the app, Esc cancels loading, then it goes on', async () => {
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

test('The error message names the app', async () => {
  const p = await shell();
  await p.press('Enter');
  await p.recv({ t: 'home', id: 'netflix', message: 'error.unreachable' });
  assert.equal(await p.textContent('#note'), 'Netflix ist gerade nicht erreichbar. Prüf deine Internetverbindung.');
});

test('Options: moving, removing and adding back is saved', async () => {
  const p = await shell();
  await p.press('F3', 'ArrowDown', 'Enter');
  assert.deepEqual((await p.saved()).pinned.slice(0, 2), ['spotify', 'netflix']);
  assert.equal(await p.lit(), 'Netflix');
  await p.press('F3');
  await p.click('#sheet >> text=Vom Startbildschirm nehmen');
  assert.ok(!(await p.saved()).pinned.includes('netflix'));
  for (let i = 0; i < 9; i++) await p.press('ArrowRight');
  await p.press('Enter');
  assert.equal(await p.lit(), 'Netflix');
  await p.press('Enter');
  await p.click('#sheet >> text=Auf den Startbildschirm legen');
  assert.equal((await p.saved()).pinned.at(-1), 'netflix');
});

test('Own app: checks the input, creates and deletes it again', async () => {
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
  await p.press('F3');
  await p.click('#sheet >> text=Löschen');
  assert.equal((await p.saved()).own.length, 0);
  assert.deepEqual(p.errors, []);
});

test('Settings change with Enter and arrows', async () => {
  const p = await shell();
  await p.press('ArrowUp', 'ArrowRight', 'Enter', 'ArrowDown', 'Enter');
  assert.equal((await p.saved()).settings.sound, false);
  await p.press('ArrowDown', 'ArrowRight');
  assert.equal((await p.saved()).settings.volume, 70);
  await p.press('ArrowDown', 'ArrowDown', 'Enter');
  assert.equal((await p.saved()).settings.mini, false);
});

test('YouTube always opens as a website, even with old settings', async () => {
  for (const settings of [undefined, { youtube: 'tv' }, { youtubeView: 'tv' }]) {
    const p = await shell({ v: 1, last: 'youtube', settings });
    await p.press('Enter');
    const { app } = (await p.sent('open')).at(-1);
    assert.equal(app.url, 'https://www.youtube.com/');
  }
});

test('Apple TV always opens as a website, even with old settings', async () => {
  const p = await shell({ v: 1, pinned: ['appletv'], last: 'appletv', settings: { appleTv: 'app' } });
  await p.press('Enter');
  const { app } = (await p.sent('open'))[0];
  assert.equal(app.url, 'https://tv.apple.com/');
  assert.equal('native' in app, false);
});

test('Settings end with the maker and links to GitHub', async () => {
  const p = await shell();
  await p.click('[data-act=settings]');
  assert.equal(await p.textContent('.credit b'), 'Created by SteWen1009');
  assert.match(await p.textContent('.credit small'), /gratis/);
  await p.waitForFunction(() => document.querySelector('.credit figure img').naturalWidth === 624);      // code for the phone
  for (const b of await p.$$('.credit .btn')) await b.click();
  await p.click('.opt:has-text("Wunsch oder Fehler melden")');
  const links = (await p.sent('link')).map((m) => m.url);
  assert.deepEqual(links, ['https://ko-fi.com/stewen1009', 'https://github.com/SteWen1009', 'https://www.instagram.com/stewen1009/', 'https://github.com/SteWen1009/flimmer/issues/new/choose']);
  for (const f of ['windows/MainForm.cs', 'mac/Stage.swift']) {
    const code = await file(f);
    for (const url of links) assert.ok(code.includes(`"${url}"`), `${f} opens ${url}`);
  }
  for (let i = 0; i < 25; i++) await p.press('ArrowDown');
  assert.equal(await p.evaluate(() => document.activeElement.closest('.credit') !== null), true, 'reachable with the arrow keys');
});

test('Catalogue: unique ids, valid addresses, readable text', async () => {
  const { CATALOG, CATEGORIES, DEFAULT_PINS } = await import('../app/ui/catalog.js');
  const ids = CATALOG.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of DEFAULT_PINS) assert.ok(ids.includes(p));
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const a of CATALOG) {
    assert.ok(CATEGORIES.some((c) => c.id === a.cat), a.id);
    assert.equal(new URL(a.url).protocol, 'https:');
    // The name sits at the bottom left, about in the middle of the gradient
    const bg = (lum(a.light) + lum(a.deep)) / 2, ink = lum(a.ink || '#ffffff');
    const k = (Math.max(bg, ink) + 0.05) / (Math.min(bg, ink) + 0.05);
    assert.ok(k > 3, `${a.id}: Kontrast ${k.toFixed(2)}`);
  }
});

test('Every window shape: nothing sticks out, text stays readable', async () => {
  for (const [width, height] of [[380, 420], [640, 900], [700, 1400], [1280, 1400], [900, 900], [1280, 500], [2560, 1440], [3440, 1440]]) {
    const p = await shell(null, { version: '1.0.0' }, { width, height });
    await p.recv({ t: 'update', state: 'new', version: '9.0.0' });
    await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: true, title: 'Ein ziemlich langer Liedtitel zum Testen', artist: 'Band' }] });
    await p.waitForTimeout(450);
    const name = `${width}x${height}`;
    const inside = (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((n) => n.offsetParent).every((n) => { const r = n.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1; }), sel);
    assert.ok(await inside('#top button, #clock, #row .big, #player, .ctl button, #note'), `Start ${name}`);
    const apart = await p.evaluate(() => { const a = document.querySelector('.bottom').getBoundingClientRect(), b = document.querySelector('#row .big').getBoundingClientRect(), c = document.querySelector('.top').getBoundingClientRect(); return a.top >= b.bottom && c.bottom <= b.top; });
    assert.ok(apart, `overlap ${name}`);
    await p.press('ArrowUp', 'ArrowRight', 'ArrowRight', 'Enter');
    await p.waitForTimeout(250);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.opt')].every((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), `Einstellungen ${name}`);
    await p.close();
  }
});

test('Playing music shows title and controls', async () => {
  const p = await shell();
  await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: true, title: 'Lied', artist: 'Band' }] });
  await p.press('ArrowDown', 'Enter', 'ArrowRight', 'Enter');
  assert.deepEqual((await p.sent('media')).map((m) => m.cmd), ['pause', 'nexttrack']);
  await p.recv({ t: 'running', apps: [] });
  assert.equal(await p.isVisible('#player'), false);
  await p.press('ArrowRight');
  assert.equal(await p.lit(), 'Spotify');
});

test('Space pauses and resumes instead of opening the app', async () => {
  const p = await shell();
  await p.press(' ');
  assert.equal((await p.sent('open')).length + (await p.sent('media')).length, 0);
  await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: true, title: 'Lied', artist: 'Band' }] });
  await p.press(' ');
  await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: false, title: 'Lied', artist: 'Band' }] });
  await p.press(' ');
  assert.deepEqual((await p.sent('media')).map((m) => m.cmd), ['pause', 'play']);
  assert.equal((await p.sent('open')).length, 0);
});

test('Mini player: video before music, slot is reported, click makes it big', async () => {
  const p = await shell();
  const yt = { id: 'youtube', playing: true, title: 'Ein Video', artist: 'Kanal', seek: true, dur: 600, pos: 10 };
  const sp = { id: 'spotify', playing: false, title: 'Lied', artist: 'Band' };
  await p.recv({ t: 'running', apps: [sp, yt] });
  assert.equal(await p.textContent('#player b'), 'Lied');
  await p.recv({ t: 'running', apps: [sp, yt], mini: 'youtube' });
  assert.equal(await p.textContent('#player b'), 'Ein Video');
  await p.waitForFunction(() => window.__sent.filter((m) => m.t === 'slot').at(-1)?.w > 0);
  await p.waitForTimeout(80);
  const slot = (await p.sent('slot')).at(-1), box = await p.locator('#player .art').boundingBox();
  assert.ok(Math.abs(slot.w / slot.h - 16 / 9) < 0.02 && slot.w > 200, JSON.stringify(slot));
  assert.ok(Math.abs(slot.x - box.x) < 1 && Math.abs(slot.y - box.y) < 1);
  await p.press(' ', 'ArrowDown', 'ArrowRight', 'Enter', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Enter');
  assert.deepEqual((await p.sent('media')).map((m) => m.cmd), ['pause', 'seekforward']);
  assert.equal((await p.sent('openMini')).length, 1);
  await p.recv({ t: 'running', apps: [sp, { ...yt, title: '', seek: false }], mini: 'youtube' });
  assert.equal(await p.textContent('#player b'), 'YouTube');
  assert.equal(await p.locator('#player .ctl button:visible').count(), 1);
  // In the settings it moves to the corner, without a video the slot is empty
  await p.press('Escape', 'ArrowUp', 'ArrowRight', 'Enter');
  await p.waitForTimeout(80);
  assert.ok((await p.sent('slot')).at(-1).x > 1000);
  await p.recv({ t: 'running', apps: [sp] });
  await p.waitForTimeout(80);
  assert.equal((await p.sent('slot')).at(-1).w, 0);
  assert.deepEqual(p.errors, []);
});

test('Big cover: opens by click, shows title and colour, Esc leads back', async () => {
  const p = await shell();
  await p.route('https://i.scdn.co/**', (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#2060d0"/></svg>' }));
  const sp = { id: 'spotify', playing: true, title: 'Lied', artist: 'Band', art: 'https://i.scdn.co/image/ab67616d00001e02abc', dur: 200, pos: 100 };
  await p.recv({ t: 'running', apps: [sp] });
  await p.click('#player .art');
  await p.waitForTimeout(400);
  assert.equal(await p.textContent('#now h1'), 'Lied');
  assert.match(await p.getAttribute('#now .cover img.on', 'src'), /ab67616d0000b273abc$/);
  assert.equal(await p.evaluate(() => document.querySelector('.light.on').style.getPropertyValue('--light').replace(/\s+/g, ' ')), 'rgb(32 96 208)');
  const done = await p.evaluate(() => Number(document.querySelector('#now .line').style.getPropertyValue('--done')));
  assert.ok(done >= 0.5 && done < 0.52, String(done));
  await p.press(' ', 'ArrowRight', 'Enter');
  assert.deepEqual((await p.sent('media')).map((m) => m.cmd), ['pause', 'nexttrack']);
  await p.recv({ t: 'running', apps: [{ ...sp, title: 'Zweites Lied', art: '' }] });
  assert.equal(await p.textContent('#now h1'), 'Zweites Lied');
  await p.press('Escape');
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'home');
  // Opened by keyboard, Esc puts you back on the cover
  await p.press('ArrowDown', 'ArrowLeft', 'ArrowLeft', 'Enter', 'Escape', 'Enter');
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'now');
  await p.recv({ t: 'running', apps: [] });
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'home');
  assert.deepEqual(p.errors, []);
});

test('Light colour: the strongest hue wins, black and white stays neutral', async () => {
  const p = await shell();
  // Areas in percent, as they occur on a cover
  const light = (...parts) => p.evaluate(async (parts) => {
    const { strongest } = await import('./cover.js');
    const px = parts.flatMap(([share, r, g, b]) => Array.from({ length: share * 10 }, () => [r, g, b, 255]).flat());
    return strongest(px).match(/\d+/g).map(Number);
  }, parts);
  const bunt = await light([45, 225, 222, 220], [15, 0, 0, 0], [20, 245, 200, 40], [10, 235, 95, 150], [10, 0, 160, 180]);
  assert.ok(bunt[0] > 200 && bunt[1] > 140 && bunt[2] < 80, 'yellow instead of brown: ' + bunt);
  const dunkel = await light([95, 10, 10, 12], [5, 90, 16, 32]);
  assert.ok(dunkel[0] >= 200 && dunkel[1] < 60, 'dark red glows: ' + dunkel);
  for (const g of [await light([60, 220, 220, 220], [40, 20, 20, 20]), await light([100, 0, 0, 0]), await light([100, 255, 255, 255])]) {
    assert.deepEqual(g, [160, 160, 160]);
  }
  assert.deepEqual(p.errors, []);
});

test("Big cover: buttons don't stay highlighted, click beside it closes", async () => {
  const p = await shell();
  const view = () => p.evaluate(() => document.body.dataset.view);
  const lit = () => p.evaluate(() => [...document.querySelectorAll('#now button')].filter((n) => getComputedStyle(n).backgroundColor === 'rgb(240, 243, 238)').map((n) => n.dataset.media));
  await p.recv({ t: 'running', apps: [{ id: 'spotify', playing: true, title: 'Lied', artist: 'Band', dur: 200, pos: 100 }] });

  // Bottom left on the home screen: a mouse click works but highlights nothing
  await p.click('#player [data-media=next]');
  assert.equal(await p.locator('#player .f').count(), 0);
  assert.equal(await p.lit(), 'Netflix');

  await p.click('#player .art');
  await p.waitForTimeout(400);
  assert.deepEqual(await lit(), []);
  await p.click('#now [data-media=next]');
  await p.mouse.move(5, 5);
  await p.waitForTimeout(300);
  assert.equal(await view(), 'now');
  assert.deepEqual(await lit(), []);

  // Arrow keys highlight, it fades after Enter, and Enter keeps acting on the same button
  await p.press('ArrowLeft', 'ArrowRight');
  await p.waitForTimeout(300);
  assert.deepEqual(await lit(), ['next']);
  await p.press('Enter');
  await p.waitForTimeout(1100);
  assert.deepEqual(await lit(), []);
  await p.press('Enter');
  assert.deepEqual((await p.sent('media')).map((m) => m.cmd), Array(4).fill('nexttrack'));

  // Just between two buttons doesn't close, cover and empty space do
  const a = await p.locator('#now [data-media=toggle]').boundingBox();
  await p.mouse.click(a.x + a.width + 2, a.y + a.height / 2);
  assert.equal(await view(), 'now');
  for (const spot of ['#now .cover', '#now h1', null]) {
    if (await view() === 'home') { await p.click('#player .art'); await p.waitForTimeout(150); }
    if (spot) await p.click(spot); else await p.mouse.click(800, 860);
    assert.equal(await view(), 'home', String(spot));
    assert.equal(await p.locator('#player .f').count(), 0);
  }
  assert.equal(await p.lit(), 'Netflix');
  assert.deepEqual(p.errors, []);
});

const SONG = { id: 'spotify', playing: true, title: 'Lied', artist: 'Band', art: '', dur: 200, pos: 10 };
const WORDS = { t: 'lyrics', id: 'spotify', title: 'Lied', synced: true, by: 'Dienst', lines: [[0, 'Eins'], [9000, 'Zwei'], [13500, 'Drei'], [60000, '']] };

test('Lyrics: appear next to the cover, follow along and can be switched off', async () => {
  const p = await shell();
  await p.recv({ t: 'running', apps: [SONG] });
  assert.equal((await p.sent('lyrics')).length, 0, 'fetched only in the big cover');
  await p.click('#player .art');
  assert.deepEqual(await p.sent('lyrics'), [{ t: 'lyrics', id: 'spotify', on: true }]);
  assert.equal(await p.isVisible('#words'), false, 'no switch without lyrics');
  await p.recv({ ...WORDS, title: 'Anderes Lied' });
  assert.equal(await p.isVisible('#lyrics'), false);
  await p.recv(WORDS);
  await p.waitForTimeout(700);
  assert.equal(await p.textContent('#lyrics p.on'), 'Zwei');
  await p.waitForTimeout(3200);
  assert.equal(await p.textContent('#lyrics p.on'), 'Drei');
  assert.equal(await p.textContent('#lyrics p.past'), 'Eins');
  const right = await p.evaluate(() => document.querySelector('#lyrics').getBoundingClientRect().left > document.querySelector('#now .cover').getBoundingClientRect().right);
  assert.ok(right);
  await p.press('t');
  await p.waitForTimeout(700);
  assert.equal(await p.isVisible('#lyrics'), false);
  assert.equal((await p.saved()).settings.lyrics, false);
  assert.equal((await p.sent('lyrics')).at(-1).on, false);
  await p.click('#words');
  await p.waitForTimeout(700);
  assert.equal(await p.isVisible('#lyrics'), true);
  // Next song without lyrics: everything as if there were none
  await p.recv({ t: 'running', apps: [{ ...SONG, title: 'Neu' }] });
  await p.recv({ ...WORDS, title: 'Neu', lines: [] });
  await p.waitForTimeout(700);
  assert.equal(await p.isVisible('#lyrics'), false);
  assert.equal(await p.isVisible('#words'), false);
  await p.press('Escape');
  assert.equal((await p.sent('lyrics')).at(-1).on, false);
  assert.deepEqual(p.errors, []);
});

test('Up next: song at the bottom right, queue on hover, click skips ahead', async () => {
  const p = await shell();
  await p.recv({ t: 'running', apps: [SONG] });
  await p.click('#player .art');
  assert.equal(await p.isVisible('#next'), false);
  await p.recv({ t: 'queue', id: 'spotify', title: 'Lied', items: [{ title: 'Zwei', artist: 'B', art: '' }, { title: 'Drei', artist: 'C', art: '' }] });
  assert.equal(await p.textContent('#next b'), 'Drei');      // the list sits above the next song
  assert.equal(await p.textContent('#next button b'), 'Zwei');
  const at = await p.evaluate(() => { const r = document.querySelector('#next button').getBoundingClientRect(); return [innerWidth - r.right, innerHeight - r.bottom]; });
  assert.ok(at[0] < 100 && at[1] < 60, String(at));
  // Nothing moves for a while: only a small cover is left, further into the corner
  const size = () => p.evaluate(() => { const r = document.querySelector('#next button').getBoundingClientRect(); return [r.width, innerWidth - r.right, innerHeight - r.bottom].map(Math.round); });
  const awake = await size();
  await p.waitForTimeout(5600);
  const still = await size();
  assert.ok(still[0] < 60 && still[1] < awake[1] && still[2] < awake[2], `${awake} ${still}`);
  await p.mouse.move(300, 300);
  await p.waitForTimeout(900);
  assert.deepEqual(await size(), awake);
  await p.hover('#next button');
  await p.waitForTimeout(350);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#next ol')).opacity), '1');
  await p.click('#next button');
  assert.equal((await p.sent('media')).at(-1).cmd, 'nexttrack');
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'now', 'the view stays open');
  await p.recv({ t: 'running', apps: [{ ...SONG, title: 'Zwei' }] });
  assert.equal(await p.isVisible('#next'), false, 'the old queue disappears');
  assert.deepEqual(p.errors, []);
});

test('Startup animation: only at the start, any key skips it without side effects', async () => {
  const p = await shell(null, { intro: true });
  assert.equal(await p.isVisible('#intro'), true);
  await p.press('ArrowRight');
  await p.waitForTimeout(400);
  assert.equal(await p.isVisible('#intro'), false);
  assert.equal(await p.lit(), 'Netflix');
  await p.press('ArrowRight');
  assert.equal(await p.lit(), 'Spotify');
  const q = await shell(null, { intro: true });
  await q.waitForTimeout(3000);
  assert.equal(await q.isVisible('#intro'), false);
  const off = await shell({ v: 1, pinned: ['netflix'], settings: { intro: false } }, { intro: true });
  assert.equal(await off.isVisible('#intro'), false);
  assert.deepEqual([...p.errors, ...q.errors], []);
});

test('Quick switch: card shows open apps and follows the selection', async () => {
  const p = await browser.newPage({ viewport: { width: 608, height: 206 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(ui.url + 'bar.html');
  const recv = (m) => p.evaluate((x) => window.__recv(x), m);
  await recv({ t: 'switchIndex', index: 1 });
  await recv({ t: 'switch', index: 1, state: null, langs: ['de-DE'], apps: [{ id: 'spotify', title: 'Lied', artist: 'Band', playing: true }, { id: '' }, { id: 'twitch' }] });
  assert.deepEqual(await p.$$eval('#switch .n', (l) => l.map((n) => n.textContent)), ['Spotify', 'Startseite', 'Twitch']);
  assert.equal(await p.textContent('#switch .lit .n'), 'Startseite');
  await recv({ t: 'switchIndex', index: 0 });
  assert.equal(await p.textContent('#switch p'), 'SpotifyLied, Band');
  await p.click('#switch .tube:last-child');
  assert.deepEqual(await p.evaluate(() => window.__sent.filter((m) => m.t === 'switchTo')), [{ t: 'switchTo', id: 'twitch' }]);
  await recv({ t: 'switchEnd' });
  assert.equal(await p.isVisible('#switch'), false);
  assert.deepEqual(errors, []);
});

test('Spotify: reads lyrics and queue without disturbing the page', async () => {
  const id = (c) => c.repeat(22);
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.exposeFunction('melde', () => {});
  await p.addInitScript(() => { window.__post = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.__post.push(m) }; });
  await p.addInitScript(await file('app/inject/spotify.js'));
  const page = `<!doctype html><div data-testid="now-playing-widget"><a id="lied" href="/album/x?highlight=spotify:track:${id('a')}">Lied</a></div><main>Playlist</main>
    <button data-testid="lyrics-button">Text</button><script>
    window.klicks = 0; window.gelesen = [];
    const lade = async () => { const t = decodeURIComponent(lied.getAttribute('href')).split('track:')[1]; const r = await fetch('https://spclient.wg.spotify.com/color-lyrics/v2/track/' + t + '?format=json'); gelesen.push(r.ok ? (await r.json()).lyrics.lines.length : r.status); };
    window.offen = false;
    document.querySelector('button').onclick = () => { klicks++; offen = !offen; history.pushState({}, '', offen ? '/lyrics' : '/playlist'); if (offen) lade(); };
    window.spiele = (t, name) => { lied.setAttribute('href', '/album/x?highlight=spotify:track:' + t); navigator.mediaSession.metadata = new MediaMetadata({ title: name }); if (offen) lade(); };
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Lied' });
    </script>`;
  const cors = { 'access-control-allow-origin': '*' };
  await p.route('https://open.spotify.com/**', (r) => (r.request().url().includes('oembed')
    ? r.fulfill({ json: { title: 'Aus der Vorschau', thumbnail_url: 'https://i.scdn.co/image/v' } }) : r.fulfill({ contentType: 'text/html', body: page })));
  await p.route('https://spclient.wg.spotify.com/**', (r) => {
    const u = r.request().url();
    if (u.includes('/connect-state/')) return r.fulfill({ headers: cors, json: { player_state: { track: { uri: `spotify:track:${id('a')}` }, next_tracks: [{ uri: `spotify:track:${id('b')}` }, { uri: 'spotify:delimiter' }, { uri: `spotify:track:${id('c')}`, metadata: { title: 'Drei', artist_name: 'C', image_url: 'spotify:image:cc' } }, { uri: `spotify:track:${id('d')}` }] } } });
    if (u.includes('/track-playback/')) return r.fulfill({ headers: cors, json: { state_machine: { states: [{ track: 0, transitions: { advance: { state_index: 1 } } }, { track: 1, transitions: {} }], tracks: [{ metadata: { uri: `spotify:track:${id('a')}`, name: 'Lied' } }, { metadata: { uri: `spotify:track:${id('b')}`, name: 'Zwei', authors: [{ name: 'B' }], images: [{ width: 64, url: 'https://i.scdn.co/image/klein' }, { width: 640, url: 'https://i.scdn.co/image/gross' }] } }] }, updated_state_ref: { state_index: 0 } } });
    if (u.includes(id('b'))) return r.fulfill({ status: 404, headers: cors, body: '' });
    return r.fulfill({ headers: cors, json: { lyrics: { syncType: 'LINE_SYNCED', providerDisplayName: 'Dienst', lines: [{ startTimeMs: '1200', words: 'Eins' }, { startTimeMs: '3400', words: 'Zwei' }] } } });
  });
  await p.goto('https://open.spotify.com/playlist');
  const got = (t) => p.evaluate((x) => window.__post.filter((m) => m.t === x), t);
  await p.waitForTimeout(700);
  assert.equal((await got('lyrics')).length, 0);
  assert.equal(await p.evaluate(() => window.klicks), 0, 'nothing happens without the big cover');
  await p.evaluate(() => fetch('https://spclient.wg.spotify.com/connect-state/v1/devices/x').then((r) => r.json()).then(() => fetch('https://spclient.wg.spotify.com/track-playback/v1/devices/x/state')).then((r) => r.json()));
  await p.waitForTimeout(1300);
  const q = (await got('queue')).at(-1);
  assert.deepEqual(q.items.map((x) => x.title), ['Zwei', 'Drei', 'Aus der Vorschau']);
  assert.deepEqual(q.items[0], { title: 'Zwei', artist: 'B', art: 'https://i.scdn.co/image/gross' });
  assert.equal(q.items[1].art, 'https://i.scdn.co/image/cc');

  await p.evaluate(() => window.__flimmerSpotify.lyrics(true));
  await p.waitForTimeout(1500);
  assert.deepEqual((await got('lyrics')).at(-1), { t: 'lyrics', title: 'Lied', synced: true, by: 'Dienst', lines: [[1200, 'Eins'], [3400, 'Zwei']] });
  await p.evaluate((x) => window.spiele(x, 'Zwei'), id('b'));      // no lyrics for this song
  await p.waitForTimeout(900);
  assert.deepEqual((await got('lyrics')).at(-1), { t: 'lyrics', title: 'Zwei', synced: false, by: '', lines: [] });
  assert.equal((await got('queue')).at(-1).items[0].title, 'Drei');
  await p.evaluate(() => window.__flimmerSpotify.lyrics(false));
  await p.waitForTimeout(200);
  assert.deepEqual(await p.evaluate(() => [window.klicks, location.pathname, window.gelesen]), [2, '/playlist', [2, 404]], 'back on the previous page, Spotify received everything itself');
  assert.deepEqual(errors, []);
  await p.close();
});

test('Mac: mini player without fullscreen, commands instead of F keys', async () => {
  const p = await browser.newPage({ viewport: { width: 1200, height: 700 } });
  await p.addInitScript(() => { window.__post = []; window.webkit = { messageHandlers: { flimmer: { postMessage: (m) => window.__post.push(m) } } }; });
  await p.addInitScript((await file('app/inject/media.js')).replace('/*PLAYER*/', ''));
  await p.goto(pages.url + 'page.html');
  await p.evaluate(async () => {
    document.body.innerHTML = '<div style="transform:translateX(20px);overflow:hidden;contain:paint;width:900px"><p id="t">Text</p><div id="h" style="opacity:.9;position:relative;z-index:1"></div></div>';
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); setInterval(() => { g.fillStyle = `hsl(${Date.now() % 360} 50% 50%)`; g.fillRect(0, 0, 640, 360); }, 40);
    const v = document.createElement('video'); v.style.cssText = 'width:800px;height:450px'; v.srcObject = c.captureStream(25); document.querySelector('#h').append(v); await v.play();
  });
  const look = () => p.evaluate(() => { const r = document.querySelector('video').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, getComputedStyle(document.querySelector('#t')).visibility, document.querySelector('video').paused, !!document.fullscreenElement]; });
  assert.equal(await p.evaluate(() => window.__flimmer.mini(true)), true);
  assert.deepEqual(await look(), [0, 0, 1200, 700, 'hidden', false, false]);
  await p.mouse.click(600, 350);
  assert.equal((await p.evaluate(() => window.__post.at(-1).t)), 'miniOpen');
  await p.evaluate(() => { const a = document.querySelector('video'), b = document.createElement('video'); b.srcObject = a.srcObject; a.replaceWith(b); b.play(); });
  await p.waitForTimeout(700);
  assert.ok(await p.evaluate(() => window.__post.some((m) => m.t === 'miniLost')));
  assert.equal(await p.evaluate(() => window.__flimmer.mini(true)), true);
  assert.equal((await look())[2], 1200);
  await p.evaluate(() => window.__flimmer.mini(false));
  const end = await look();
  assert.equal(end[4], 'visible');
  assert.ok(end[2] < 1200);
  assert.equal(await p.evaluate(() => document.querySelectorAll('[data-flimmer-weg],[data-flimmer-film]').length), 0);
  await p.close();

  const ui2 = await browser.newPage();
  await ui2.addInitScript(() => { window.__post = []; window.webkit = { messageHandlers: { flimmer: { postMessage: (m) => window.__post.push(m) } } }; });
  await ui2.goto(ui.url + 'index.html');
  await ui2.evaluate(() => window.__recv({ t: 'init', env: { version: '1.0.0', screens: 1 }, state: null }));
  assert.match(await ui2.textContent('#hints'), /⌘ O/);
  assert.ok(await ui2.evaluate(() => window.__post.some((m) => m.t === 'ready')));
  await ui2.close();
});

test('Search: just type, pick a service, open with the search term', async () => {
  const p = await shell();
  await p.keyboard.type('mad max & co');
  assert.equal(await p.inputValue('#search input'), 'mad max & co');
  assert.equal(await p.lit(), 'Netflix');
  await p.press('ArrowRight', 'ArrowRight');
  assert.equal(await p.lit(), 'YouTube');
  await p.keyboard.type('!');
  assert.equal(await p.inputValue('#search input'), 'mad max & co!');
  await p.press('ArrowRight', 'ArrowRight', 'Enter');
  const { app } = (await p.sent('open')).at(-1);
  assert.equal(app.go, 'https://www.youtube.com/results?search_query=mad%20max%20%26%20co!');
  // Back from the app: home screen, and next time the service comes first
  await p.recv({ t: 'shown', id: 'youtube' });
  await p.recv({ t: 'home', id: 'youtube' });
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'home');
  await p.keyboard.type('xyz');
  assert.equal(await p.lit(), 'YouTube');
  await p.press('Escape');
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'home');
  assert.deepEqual(p.errors, []);
});

test('Search: services without a search address get the term typed into their field', async () => {
  const p = await shell({ v: 1, pinned: ['disney'], last: 'disney' });
  await p.keyboard.type('star wars');
  await p.press('Enter');
  const { app } = (await p.sent('open')).at(-1);
  assert.equal(app.go, 'https://www.disneyplus.com/browse/search');
  assert.equal(app.fill, 'star wars');
  const q = await browser.newPage();
  await q.addInitScript({ content: await file('app/inject/media.js') });
  await q.goto(pages.url + 'page.html');
  await q.evaluate(() => { const f = document.createElement('input'); f.type = 'search'; f.id = 's2'; f.style.width = '300px'; f.addEventListener('input', () => { window.getippt = f.value; }); setTimeout(() => document.querySelector('main').prepend(f), 500); });
  assert.equal(await q.evaluate(() => { document.querySelector('#suche').remove(); return window.__flimmer.fill('star "wars"'); }), true);
  assert.equal(await q.evaluate(() => window.getippt), 'star "wars"');
});

test('Search finds apps, too', async () => {
  const p = await shell();
  await p.keyboard.type('twi');
  assert.equal(await p.lit(), 'Twitch');
  await p.press('Enter');
  const { app } = (await p.sent('open')).at(-1);
  assert.equal(app.id, 'twitch');
  assert.equal(app.go, '');
});

test('Search addresses belong to their service', async () => {
  const { CATALOG } = await import('../app/ui/catalog.js');
  const tail = (u) => new URL(u).hostname.split('.').slice(-2).join('.');
  for (const a of CATALOG.filter((x) => x.search)) {
    assert.equal(tail(a.search.replace('{q}', 'x')), tail(a.url), a.id);
  }
});

test('Update: button, news, progress, errors', async () => {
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

test('Update: shows the German news from the hidden part of the release text', async () => {
  const p = await shell();
  await p.recv({ t: 'update', state: 'new', version: '9.0.0', notes: '- New logo\n- Faster\n\n<!-- de\n- Neues Logo\n- Schneller\n-->\n' });
  await p.click('[data-act=update]');
  assert.equal(await p.textContent('#sheet p'), 'Neues Logo\nSchneller');
  await p.close();
});

test('Languages: follow the system, fall back to English and can be switched at once', async () => {
  const top = (p) => p.textContent('#top [data-act=settings]');
  for (const [langs, word, tag] of [[['fr-CA', 'en-US'], 'Réglages', 'fr'], [['es-MX'], 'Ajustes', 'es'], [['ru-RU'], 'Настройки', 'ru'], [['it-IT', 'de-CH'], 'Einstellungen', 'de'], [['ja-JP'], 'Settings', 'en'], [['zh-CN', 'ko-KR'], 'Settings', 'en']]) {
    const p = await shell(null, { langs });
    assert.equal(await top(p), word, langs.join());
    assert.equal(await p.evaluate(() => document.documentElement.lang), tag);
    await p.close();
  }
  const p = await shell(null, { langs: ['fr-FR'] });
  await p.click('[data-act=settings]');
  assert.match(await p.textContent('#settings .opt.f'), /Automatique \(Français\)/);
  await p.press('ArrowRight', 'ArrowRight');
  assert.equal((await p.saved()).settings.lang, 'de');
  assert.equal(await p.textContent('#settings h1'), 'Einstellungen');
  assert.match(await p.textContent('#settings .opt.f'), /Sprache.*Deutsch/, 'the row stays selected');
  await p.press('Escape');
  assert.equal(await top(p), 'Einstellungen');
  const own = await shell({ v: 1, pinned: ['netflix'], settings: { lang: 'ru' } }, { langs: ['de-DE'] });
  assert.equal(await top(own), 'Настройки', 'the own choice beats the system');
  assert.deepEqual([...p.errors, ...own.errors], []);
});

test('Languages: every file has the same keys and placeholders, every text used exists', async () => {
  const { LANGUAGES } = await import('../app/ui/say.js');
  const { CATEGORIES, OWN_COLORS } = await import('../app/ui/catalog.js');
  const holes = (t) => (t.match(/\{\w+\}/g) || []).sort().join();
  for (const [id, texts] of Object.entries(LANGUAGES)) {
    assert.deepEqual(Object.keys(texts), Object.keys(LANGUAGES.en), id);
    for (const k in texts) { assert.ok(texts[k].trim(), `${id} ${k}`); assert.equal(holes(texts[k]), holes(LANGUAGES.en[k]), `${id} ${k}`); }
  }
  const used = new Set([...CATEGORIES.map((c) => `cat.${c.id}`), ...OWN_COLORS.map((c) => `color.${c.id}`)]);
  for (const f of ['app/ui/shell.js', 'app/ui/bar.js', 'app/ui/index.html', 'app/ui/bar.html']) {
    const text = await file(f);
    for (const m of text.matchAll(/\bsay\(([^()]*)/g)) for (const k of m[1].matchAll(/'([a-zA-Z.]+)'/g)) used.add(k[1]);
    for (const m of text.matchAll(/data-(?:say|label)="([^"]+)"/g)) used.add(m[1]);
  }
  for (const k of ['new', 'offline']) used.delete(k);
  for (const k of used) assert.ok(k in LANGUAGES.en, `missing text: ${k}`);
});

test('Languages: nothing is cut off or sticks out in any of them', async () => {
  for (const lang of ['de', 'en', 'fr', 'es', 'ru']) for (const viewport of [{ width: 1600, height: 900 }, { width: 700, height: 900 }, { width: 420, height: 760 }]) {
    const p = await shell({ v: 1, pinned: ['netflix', 'spotify'], settings: { lang } }, {}, viewport);
    const wide = () => p.evaluate(() => [...document.querySelectorAll('#top button, #clock, #hints, #note, .opt b, .opt .val, .foot, h1, h2, #search .ask, .form')].filter((n) => n.offsetParent && getComputedStyle(n).visibility !== 'hidden').filter((n) => { const b = n.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > innerWidth + 1); }).map((n) => n.textContent.slice(0, 40)));
    assert.deepEqual(await wide(), [], `${lang} ${viewport.width} home`);
    const lap = await p.evaluate(() => { const a = document.querySelector('#top').getBoundingClientRect(), b = document.querySelector('#clock').getBoundingClientRect(); return a.right > b.left && a.bottom > b.top; });
    assert.equal(lap, false, `${lang} ${viewport.width}: menu covers the clock`);
    for (const act of ['settings', 'search']) { await p.click(`[data-act=${act}]`); await p.waitForTimeout(60); assert.deepEqual(await wide(), [], `${lang} ${viewport.width} ${act}`); await p.press('Escape'); }
    await p.close();
  }
});

test('Progress bar: drag, click and arrow keys jump inside the song', async () => {
  const p = await shell();
  await p.recv({ t: 'running', apps: [{ ...SONG, seek: true }] });
  await p.click('#player .art');
  await p.waitForTimeout(500);
  const r = await p.evaluate(() => { const b = document.querySelector('#now .line div').getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2, w: b.width }; });
  const done = () => p.evaluate(() => Number(document.querySelector('#now .line').style.getPropertyValue('--done')));
  await p.mouse.move(r.x + r.w * 0.05, r.y);
  await p.mouse.down();
  await p.mouse.move(r.x + r.w * 0.5, r.y + 60, { steps: 4 });
  assert.ok(Math.abs((await done()) - 0.5) < 0.01, 'the bar follows the pointer');
  assert.equal(await p.textContent('#now .at'), '1:40');
  assert.equal((await p.sent('seek')).length, 0, 'the song jumps only on release');
  await p.mouse.up();
  const s = (await p.sent('seek')).at(-1);
  assert.equal(s.id, 'spotify');
  assert.ok(Math.abs(s.pos - 100) < 1);
  assert.equal(await p.evaluate(() => document.body.dataset.view), 'now', 'the view stays open');
  await p.recv({ t: 'running', apps: [{ ...SONG, seek: true, pos: 12 }] });
  assert.ok((await done()) > 0.49, 'an old report does not pull the bar back');
  await p.mouse.click(r.x + r.w * 0.25, r.y);
  assert.ok(Math.abs((await p.sent('seek')).at(-1).pos - 50) < 1);
  await p.press('ArrowUp', 'ArrowRight');
  assert.ok(Math.abs((await p.sent('seek')).at(-1).pos - 55) < 1.5);
  await p.recv({ t: 'running', apps: [{ ...SONG, seek: false }] });
  const n = (await p.sent('seek')).length;
  await p.mouse.click(r.x + r.w * 0.8, r.y);
  assert.equal((await p.sent('seek')).length, n, 'nothing happens where jumping is impossible');
  assert.deepEqual(p.errors, []);
});

test('Page: jumps through the way the player offers', async () => {
  const start = async (setup) => {
    const p = await browser.newPage();
    await p.addInitScript(() => { window.__post = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.__post.push(m) }; });
    await p.addInitScript((await file('app/inject/media.js')).replace('/*PLAYER*/', ''));
    await p.goto(pages.url + 'page.html');
    await p.evaluate(setup);
    const ok = await p.evaluate(() => window.__flimmer.seek(90));
    const at = await p.evaluate(() => window.at);
    await p.close();
    return [ok, at];
  };
  // through the media session
  assert.deepEqual(await start(() => { const go = (s) => { window.at = s; navigator.mediaSession.setPositionState({ duration: 200, position: s }); }; go(0); navigator.mediaSession.setActionHandler('seekto', (d) => go(d.seekTime)); }), [true, 90]);
  // a handler that does nothing, then the bar of the page
  const [ok, at] = await start(() => {
    navigator.mediaSession.setPositionState({ duration: 200, position: 0 });
    navigator.mediaSession.setActionHandler('seekto', () => {});
    const box = document.createElement('div');
    box.innerHTML = '<div data-testid="playback-progressbar"><div data-testid="progress-bar" style="width:400px;height:12px"></div></div>';
    document.body.prepend(box);
    let down = false;
    const bar = box.querySelector('[data-testid=progress-bar]');
    bar.addEventListener('mousedown', () => { down = true; });
    document.addEventListener('mouseup', (e) => { if (!down) return; const r = bar.getBoundingClientRect(); window.at = Math.round((e.clientX - r.left) / r.width * 200); navigator.mediaSession.setPositionState({ duration: 200, position: window.at }); });
  });
  assert.equal(ok, true);
  assert.ok(Math.abs(at - 90) <= 1, String(at));
});

test('Sounds are quiet, short and keep the same pitch while scrolling', async () => {
  const p = await shell();
  const r = await p.evaluate(async () => {
    const s = await import('./sound.js');
    const out = {};
    for (const n of ['move', 'edge', 'open', 'back', 'sheet', 'on', 'off', 'intro']) out[n] = await s.measure(n);
    out.fast = await s.measure('move', true);
    return out;
  });
  for (const [n, { peak, seconds, turns }] of Object.entries(r)) {
    assert.ok(peak > (n === 'fast' ? 0.008 : 0.02) && peak < (n === 'intro' ? 0.7 : 0.2), `${n}: peak ${peak}`);
    assert.ok(seconds < (n === 'intro' ? 4.6 : 0.9), `${n}: ${seconds}s`);
    assert.ok(turns <= 14, `${n}: too high, ${turns} cycles in 37 ms`);
  }
  assert.ok(Math.abs(r.move.turns - r.fast.turns) <= 3);
  assert.ok(r.fast.peak < r.move.peak * 0.7);
});

test('Controller operates the interface', async () => {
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

// Arrow keys on other people's websites --------------------------------------------------

async function site() {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.addInitScript(() => { window.posts = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.posts.push(m) }; });
  await p.addInitScript({ content: await file('app/inject/media.js') });
  await p.addInitScript({ content: (await file('app/inject/nav.js')).replace('/*PLAYER*/', '/watch/') });
  await p.goto(pages.url + 'page.html');
  p.press = async (...ks) => { for (const k of ks) { await p.keyboard.press(k); await p.waitForTimeout(60); } };
  p.at = () => p.evaluate(() => document.activeElement.id);
  p.posts = (t) => p.evaluate((x) => window.posts.filter((m) => m.t === x), t);
  return p;
}

test('Website: starts in the content, cards in all directions', async () => {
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

test('Website: scrolls along, pages sideways and skips invisible things', async () => {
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

test('Website: a dialog captures the selection, a text field keeps its arrows', async () => {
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

test('Website: in the player the arrows belong to the player', async () => {
  const p = await site();
  await p.press('ArrowDown', 'ArrowRight');
  await p.evaluate(() => history.pushState(null, '', '/watch/1'));
  await p.press('ArrowRight');
  assert.equal(await p.at(), 'k0-1');
});

test('Website: wrappers and texts with tabindex are skipped', async () => {
  const p = await site();
  await p.evaluate(() => {
    document.querySelectorAll('.reihe')[1].tabIndex = 0;
    const t = document.createElement('h2'); t.tabIndex = 0; t.id = 'titel'; t.textContent = 'Nur Text';
    document.querySelectorAll('.reihe')[1].before(t);
  });
  await p.press('ArrowDown', 'ArrowDown');
  assert.equal(await p.at(), 'k1-0');
});

test('Website: bar at the top edge for the mouse', async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await p.addInitScript(() => { window.posts = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.posts.push(m) }; });
  await p.addInitScript({ content: await file('app/inject/leave.js') });
  await p.goto(pages.url + 'page.html');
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

test('Volume belongs to the app: Flimmer never changes it, not even on the next song', async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await p.addInitScript({ content: await file('app/inject/media.js') });
  await p.addInitScript({ content: await file('app/inject/leave.js') });
  await p.goto(pages.url + 'page.html');
  // Like Spotify: the player isn't in the document and the app sets its volume itself
  await p.evaluate(() => { window.lied = new Audio(); window.lied.volume = 0.3; window.lied.play().catch(() => {}); });
  await p.mouse.move(640, 300);
  await p.mouse.move(640, 2);
  await p.waitForTimeout(500);
  await p.mouse.move(640, 28);
  await p.mouse.wheel(0, -400);
  await p.keyboard.press('+');
  await p.waitForTimeout(100);
  await p.evaluate(() => { window.__flimmer.leave(); window.lied.volume = 0.3; window.lied.play().catch(() => {}); });
  assert.equal(await p.evaluate(() => window.lied.volume), 0.3);
});

test('Website: the bar can be clicked in fullscreen, too', async () => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await p.addInitScript(() => { window.posts = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.posts.push(m) }; });
  await p.addInitScript({ content: await file('app/inject/leave.js') });
  await p.goto(pages.url + 'page.html');
  await p.evaluate(() => document.querySelector('header').addEventListener('click', () => {}));
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Runtime.evaluate', { expression: "document.querySelector('main').requestFullscreen()", userGesture: true, awaitPromise: true });
  await p.mouse.move(640, 300);
  await p.mouse.move(640, 2);
  await p.waitForTimeout(500);
  await p.mouse.click(520, 28);
  assert.deepEqual(await p.evaluate(() => window.posts), [{ t: 'goHome' }]);
});

test('F4 on the home screen closes an open app', async () => {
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

test('Media: reports titles and passes commands on', async () => {
  const p = await site();
  await p.evaluate(() => {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Lied', artist: 'Band', artwork: [{ src: 'https://example.org/a.png' }] });
    navigator.mediaSession.playbackState = 'playing';
    navigator.mediaSession.setActionHandler('pause', () => { window.pausiert = true; navigator.mediaSession.playbackState = 'paused'; });
  });
  await p.waitForTimeout(1200);
  assert.deepEqual((await p.posts('media')).at(-1), { t: 'media', playing: true, title: 'Lied', artist: 'Band', art: 'https://example.org/a.png', seek: false, dur: 0, pos: 0 });
  await p.evaluate(() => window.__flimmer.cmd('pause'));
  await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => window.pausiert), true);
  assert.equal((await p.posts('media')).at(-1).playing, false);
});

// Mini player in the page ------------------------------------------------------------

async function filmseite(player = '') {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await p.addInitScript(() => { window.posts = []; window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => window.posts.push(m) }; });
  await p.addInitScript({ content: (await file('app/inject/media.js')).replace('/*PLAYER*/', player) });
  await p.goto(pages.url + 'page.html');
  await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const g = c.getContext('2d'); setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 80% 50%)`; g.fillRect(0, 0, 640, 360); }, 40);
    const v = document.createElement('video'); v.id = 'film'; v.style.cssText = 'width:800px;height:450px';
    v.srcObject = c.captureStream(25); document.querySelector('main').prepend(v); await v.play();
  });
  await p.waitForFunction(() => document.querySelector('#film').readyState > 2);
  const cdp = await p.context().newCDPSession(p);
  p.ask = async (expression) => (await cdp.send('Runtime.evaluate', { expression, userGesture: true, awaitPromise: true, returnByValue: true })).result.value;
  return p;
}

test('Page: the main video becomes the mini player and back again', async () => {
  const p = await filmseite();
  assert.equal(await p.ask('window.__flimmer.canMini()'), true);
  assert.equal(await p.ask('window.__flimmer.mini(true)'), true);
  assert.equal(await p.evaluate(() => document.fullscreenElement.id), 'film');
  await p.waitForTimeout(150);
  await p.mouse.click(300, 300);
  await p.mouse.click(1255, 25);
  assert.deepEqual(await p.evaluate(() => window.posts.map((m) => m.t).filter((t) => t.startsWith('mini'))), ['miniOpen', 'miniClose']);
  assert.equal(await p.ask('window.__flimmer.mini(false)'), true);
  assert.equal(await p.evaluate(() => document.fullscreenElement), null);
  assert.equal(await p.evaluate(() => document.querySelector('#film').paused), false);
  assert.equal(await p.evaluate(() => document.querySelector('flimmer-mini')), null);
});

test('Page: if the video was fullscreen before, it stays so after the mini player', async () => {
  const p = await filmseite();
  await p.ask("document.querySelector('main').requestFullscreen().then(()=>true)");
  assert.equal(await p.ask('window.__flimmer.mini(true)'), true);
  assert.equal(await p.ask('window.__flimmer.mini(false)'), true);
  assert.equal(await p.evaluate(() => document.fullscreenElement.tagName), 'MAIN');
});

test('Page: no mini player for paused, muted and preview videos', async () => {
  const p = await filmseite();
  await p.evaluate(() => { document.querySelector('#film').muted = true; });
  assert.equal(await p.ask('window.__flimmer.canMini()'), false);
  await p.evaluate(() => { const v = document.querySelector('#film'); v.muted = false; v.pause(); });
  assert.equal(await p.ask('window.__flimmer.canMini()'), false);
  const q = await filmseite('/watch/');
  assert.equal(await q.ask('window.__flimmer.canMini()'), false);
  await q.evaluate(() => history.pushState(null, '', '/watch/1'));
  assert.equal(await q.ask('window.__flimmer.canMini()'), true);
});

test('Page: if it swaps the video, the mini player reports back', async () => {
  const p = await filmseite();
  await p.ask('window.__flimmer.mini(true)');
  await p.evaluate(() => document.querySelector('#film').remove());
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => window.posts.some((m) => m.t === 'miniLost')), true);
});
