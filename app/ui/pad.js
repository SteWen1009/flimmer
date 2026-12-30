// Controller: übersetzt Steuerkreuz, Stick und Tasten in Tastennamen.

export const PAD_BUTTONS = {
  0: 'Enter', 1: 'Back', 2: 'Options', 3: 'Options',
  8: 'Home', 9: 'Menu', 16: 'Home',
  12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight',
};

export function startPad(onKey) {
  const held = new Map();
  let armed = false;
  const read = () => {
    const now = new Set();
    for (const p of navigator.getGamepads ? navigator.getGamepads() : []) {
      if (!p || !p.connected || p.mapping !== 'standard') continue;
      for (const i in PAD_BUTTONS) if (p.buttons[i] && p.buttons[i].pressed) now.add(PAD_BUTTONS[i]);
      const [x = 0, y = 0] = p.axes;
      if (Math.abs(x) > 0.6 && Math.abs(x) > Math.abs(y)) now.add(x < 0 ? 'ArrowLeft' : 'ArrowRight');
      else if (Math.abs(y) > 0.6) now.add(y < 0 ? 'ArrowUp' : 'ArrowDown');
    }
    return now;
  };
  const tick = () => {
    const t = performance.now();
    const now = document.hasFocus() ? read() : new Set();
    // Nach einem Wechsel zählen erst Tasten, die neu gedrückt werden.
    if (!armed) { if (now.size === 0) armed = true; return; }
    for (const k of now) {
      const h = held.get(k);
      if (h === undefined) { held.set(k, t + 420); onKey(k, false); }
      else if (k.startsWith('Arrow') && t >= h) { held.set(k, t + 110); onKey(k, true); }
    }
    for (const k of [...held.keys()]) if (!now.has(k)) held.delete(k);
  };
  setInterval(tick, 16);
  const rearm = () => { armed = false; held.clear(); };
  window.addEventListener('focus', rearm);
  document.addEventListener('visibilitychange', rearm);
}
