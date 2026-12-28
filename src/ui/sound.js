// Navigationstöne, komplett im Code erzeugt (keine Sounddateien).
// Klangidee: weiche Holz-/Glasschläge mit etwas Raum, damit sie auch beim
// hundertsten Tastendruck nicht nerven.

let ctx = null;
let master = null;
let room = null;
let enabled = true;
let volume = 0.6;

function impulse(ac, seconds, decay) {
  const n = Math.floor(ac.sampleRate * seconds);
  const buf = ac.createBuffer(2, n, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
  }
  return buf;
}

export function buildGraph(ac, level) {
  const out = ac.createGain();
  out.gain.value = level;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  out.connect(comp).connect(ac.destination);

  const verb = ac.createConvolver();
  verb.buffer = impulse(ac, 0.9, 3.2);
  const wet = ac.createGain();
  wet.gain.value = 0.16;
  verb.connect(wet).connect(out);
  return { out, verb };
}

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC({ latencyHint: 'interactive' });
  const g = buildGraph(ctx, volume);
  master = g.out;
  room = g.verb;
  return true;
}

// Ein Schlag: Sinus mit kurzem Obertonanteil und exponentiellem Ausklang.
function strike(ac, bus, verb, t, freq, { len = 0.12, gain = 0.3, to = freq, bright = 0.18 } = {}) {
  const parts = [[1, gain], [2.76, gain * bright]];
  for (const [mul, g] of parts) {
    const o = ac.createOscillator();
    const e = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * mul, t);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(to * mul, t + len * 0.8);
    const l = mul === 1 ? len : len * 0.35;
    e.gain.setValueAtTime(0.0001, t);
    e.gain.exponentialRampToValueAtTime(g, t + 0.004);
    e.gain.exponentialRampToValueAtTime(0.0001, t + l);
    o.connect(e);
    e.connect(bus);
    e.connect(verb);
    o.start(t);
    o.stop(t + l + 0.02);
  }
}

export const SOUNDS = {
  // pos 0..1: weiter rechts klingt minimal höher
  move: (s, t, pos = 0.5) => s(t, 540 + 150 * pos, { len: 0.07, gain: 0.2 }),
  edge: (s, t) => s(t, 150, { len: 0.11, gain: 0.34, to: 110, bright: 0.04 }),
  open: (s, t) => {
    s(t, 330, { len: 0.34, gain: 0.26 });
    s(t + 0.07, 494, { len: 0.42, gain: 0.24 });
    s(t + 0.15, 740, { len: 0.6, gain: 0.17 });
  },
  back: (s, t) => {
    s(t, 494, { len: 0.2, gain: 0.22 });
    s(t + 0.065, 330, { len: 0.32, gain: 0.24 });
  },
  sheet: (s, t) => {
    s(t, 440, { len: 0.12, gain: 0.18 });
    s(t + 0.05, 587, { len: 0.2, gain: 0.18 });
  },
  on: (s, t) => {
    s(t, 587, { len: 0.09, gain: 0.18 });
    s(t + 0.07, 784, { len: 0.18, gain: 0.18 });
  },
  off: (s, t) => {
    s(t, 587, { len: 0.09, gain: 0.18 });
    s(t + 0.07, 415, { len: 0.18, gain: 0.18 });
  },
  start: (s, t) => {
    s(t, 220, { len: 1.1, gain: 0.2, bright: 0.05 });
    s(t + 0.1, 330, { len: 1.2, gain: 0.17, bright: 0.05 });
    s(t + 0.22, 494, { len: 1.4, gain: 0.13, bright: 0.05 });
    s(t + 0.36, 740, { len: 1.5, gain: 0.08, bright: 0.05 });
  },
};

export function play(name, arg) {
  if (!enabled || !SOUNDS[name] || !ensure()) return;
  if (ctx.state === 'suspended') ctx.resume();
  SOUNDS[name]((t, f, o) => strike(ctx, master, room, t, f, o), ctx.currentTime + 0.005, arg);
}

export function configureSound(on, percent) {
  enabled = on;
  volume = Math.max(0, Math.min(1, percent / 100));
  if (master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

// Für den Test: rendert einen Ton offline und liefert Spitze und Dauer.
export async function measure(name) {
  const ac = new OfflineAudioContext(2, 48000 * 3, 48000);
  const g = buildGraph(ac, 1);
  SOUNDS[name]((t, f, o) => strike(ac, g.out, g.verb, t, f, o), 0.01, 1);
  const d = (await ac.startRendering()).getChannelData(0);
  let peak = 0, last = 0;
  for (let i = 0; i < d.length; i++) {
    const a = Math.abs(d[i]);
    if (a > peak) peak = a;
    if (a > 0.003) last = i;
  }
  return { peak, seconds: last / 48000 };
}
