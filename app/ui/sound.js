// Navigationstöne, komplett im Code erzeugt (keine Sounddateien).
// Klangidee: ein Finger auf Filz. Tief, kurz, immer gleich hoch, eher gespürt als gehört.

let ctx = null;
let graph = null;
let enabled = true;
let volume = 0.6;

function noise(ac, seconds, decay = 0) {
  const n = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(2, n, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
  }
  return buf;
}

function buildGraph(ac, level) {
  const out = ac.createGain();
  out.gain.value = level;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  // Alles Spitze bleibt draußen
  const soft = ac.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 2600;
  out.connect(soft).connect(comp).connect(ac.destination);

  const room = ac.createConvolver();
  room.buffer = noise(ac, 1.4, 3.4);
  const wet = ac.createGain();
  wet.gain.value = 0.1;
  room.connect(wet).connect(out);
  return { ac, out, room, hiss: noise(ac, 0.05) };
}

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC({ latencyHint: 'interactive' });
  graph = buildGraph(ctx, volume);
  return true;
}

// Ein Anschlag: tiefer Sinus, der leicht absackt, dazu ein Hauch Filz.
function tap(g, t, freq, { len = 0.05, gain = 0.1, felt = 0.012, room = false } = {}) {
  const { ac } = g;
  for (const [mul, part] of [[1, 1], [2, 0.22]]) {
    const o = ac.createOscillator(), e = ac.createGain();
    o.frequency.setValueAtTime(freq * mul, t);
    o.frequency.exponentialRampToValueAtTime(freq * mul * 0.86, t + len);
    e.gain.setValueAtTime(0.0001, t);
    e.gain.exponentialRampToValueAtTime(gain * part, t + 0.004);
    e.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(e).connect(g.out);
    if (room) e.connect(g.room);
    o.start(t);
    o.stop(t + len + 0.02);
  }
  if (!felt) return;
  const n = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
  n.buffer = g.hiss;
  f.type = 'lowpass';
  f.frequency.value = 900;
  e.gain.setValueAtTime(felt, t);
  e.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
  n.connect(f).connect(e).connect(g.out);
  n.start(t);
  n.stop(t + 0.03);
}

// Startanimation: Die Röhre geht an, ein warmer Akkord hellt langsam auf und verklingt.
function glow(g, t) {
  const { ac } = g;
  const bright = ac.createBiquadFilter();
  bright.type = 'lowpass';
  bright.Q.value = 0.4;
  bright.frequency.setValueAtTime(180, t);
  bright.frequency.exponentialRampToValueAtTime(1500, t + 1.3);
  bright.frequency.exponentialRampToValueAtTime(400, t + 3.2);
  bright.connect(g.out);
  bright.connect(g.room);
  // D und A tief, darüber Fis und E: offen und ruhig
  [[73.4, 0.13, 0], [110, 0.1, 0.05], [146.8, 0.075, 0.12], [185, 0.05, 0.3], [220, 0.045, 0.4], [329.6, 0.032, 0.62]].forEach(([f, level, late], i) => {
    for (const drift of [-2.5, 2.5]) {
      const o = ac.createOscillator(), e = ac.createGain();
      o.type = i < 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      o.detune.value = drift;
      e.gain.setValueAtTime(0.0001, t + late);
      e.gain.exponentialRampToValueAtTime(level, t + late + 0.55);
      e.gain.setValueAtTime(level, t + 1.5);
      e.gain.exponentialRampToValueAtTime(0.0001, t + 3.3);
      o.connect(e).connect(bright);
      o.start(t + late);
      o.stop(t + 3.4);
    }
  });
  tap(g, t, 92, { len: 0.22, gain: 0.2, felt: 0.02, room: true });
}

const SOUNDS = {
  move: (g, t, soft) => tap(g, t, 208, { len: 0.045, gain: soft ? 0.045 : 0.085, felt: soft ? 0.006 : 0.012 }),
  edge: (g, t) => tap(g, t, 116, { len: 0.075, gain: 0.1, felt: 0 }),
  open: (g, t) => { tap(g, t, 196, { len: 0.13, gain: 0.1, room: true }); tap(g, t + 0.075, 262, { len: 0.22, gain: 0.07, felt: 0, room: true }); },
  back: (g, t) => { tap(g, t, 262, { len: 0.09, gain: 0.06, room: true }); tap(g, t + 0.065, 196, { len: 0.18, gain: 0.08, felt: 0, room: true }); },
  sheet: (g, t) => tap(g, t, 233, { len: 0.11, gain: 0.075 }),
  on: (g, t) => tap(g, t, 247, { len: 0.085, gain: 0.08 }),
  off: (g, t) => tap(g, t, 196, { len: 0.085, gain: 0.08 }),
  intro: glow,
};

let lastMove = 0;
export function play(name) {
  if (!enabled || !SOUNDS[name] || !ensure()) return;
  if (ctx.state === 'suspended') ctx.resume();
  // Beim schnellen Durchscrollen noch leiser, sonst wird daraus ein Rattern
  const t = performance.now(), fast = name === 'move' && t - lastMove < 190;
  if (name === 'move') lastMove = t;
  SOUNDS[name](graph, ctx.currentTime + 0.005, fast);
}

/** Bricht ab, was gerade klingt (übersprungene Startanimation). */
export function hush() {
  if (!ctx) return;
  const old = graph;
  old.out.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
  setTimeout(() => old.out.disconnect(), 700);
  graph = buildGraph(ctx, volume);
}

export function configureSound(on, percent) {
  enabled = on;
  volume = Math.max(0, Math.min(1, percent / 100));
  if (graph) graph.out.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

// Für den Test: rendert einen Ton offline und liefert Spitze, Dauer und Tonhöhe.
export async function measure(name, arg) {
  const ac = new OfflineAudioContext(2, 48000 * 5, 48000);
  SOUNDS[name](buildGraph(ac, 1), 0.01, arg);
  const d = (await ac.startRendering()).getChannelData(0);
  let peak = 0, last = 0, turns = 0, sum = 0;
  for (let i = 1; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    if (a > 0.002) last = i;
    if (i < 1800 && d[i - 1] < 0 && d[i] >= 0) turns++;
    sum += a * a;
  }
  return { peak, seconds: last / 48000, turns, energy: sum / 48000 };
}
