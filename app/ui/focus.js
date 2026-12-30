// Richtungsnavigation über Bildschirmpositionen: sucht vom aktuellen Element
// aus das nächste in Pfeilrichtung.

export const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

export function nearest(from, list, dir) {
  const a = from.getBoundingClientRect();
  const horizontal = dir === 'left' || dir === 'right';
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    let ahead;
    if (dir === 'left') ahead = a.left - b.right;
    else if (dir === 'right') ahead = b.left - a.right;
    else if (dir === 'up') ahead = a.top - b.bottom;
    else ahead = b.top - a.bottom;
    if (ahead < -2) continue;
    const overlap = horizontal
      ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    if (horizontal && overlap <= 0) continue;
    const side = overlap > 0 ? 0 : -overlap;
    const center = horizontal
      ? Math.abs((a.top + a.bottom) - (b.top + b.bottom)) / 2
      : Math.abs((a.left + a.right) - (b.left + b.right)) / 2;
    const score = Math.max(0, ahead) + side * 2.5 + center * 0.2;
    if (score < bestScore) { best = el; bestScore = score; }
  }
  return best;
}

// Halten einer Pfeiltaste soll zügig, aber nicht rasend weiterlaufen.
export function throttle(ms) {
  let last = 0;
  return (repeat) => {
    const now = performance.now();
    if (repeat && now - last < ms) return false;
    last = now;
    return true;
  };
}
