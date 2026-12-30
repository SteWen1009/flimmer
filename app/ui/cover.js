// Cover groß und in seiner Farbe: holt die schärfere Fassung und die Lichtfarbe.

// Viele Dienste nennen nur das kleine Cover, das große liegt unter derselben Adresse.
export function sharper(url) {
  return url
    .replace(/(i\.scdn\.co\/image\/ab67616d)0000(?:1e02|4851)/, '$10000b273')
    .replace(/(googleusercontent\.com\/.*=)w\d+-h\d+/, '$1w1000-h1000')
    .replace(/(mzstatic\.com\/.*\/)\d+x\d+(bb|cc)/, '$11000x1000$2');
}

export function loadCover(url) {
  const one = (src, cors) => new Promise((ok, no) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = () => no(new Error('Cover fehlt'));
    img.src = src;
  });
  // Mit Freigabe lässt sich die Farbe lesen, ohne sie wenigstens das Bild zeigen.
  return one(sharper(url), true).catch(() => one(url, true)).catch(() => one(sharper(url), false)).catch(() => one(url, false));
}

// Lichtfarbe: der kräftigste Farbton des Covers, nicht die Mischung aus allen (die wird braun).
export function colorOf(img) {
  try {
    const n = 48, c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, n, n);
    return strongest(g.getImageData(0, 0, n, n).data);
  } catch { return null; }
}

export function strongest(px) {
  const BINS = 24;                       // je 15 Grad auf dem Farbkreis
  const bins = Array.from({ length: BINS }, () => [0, 0, 0, 0]);
  let vivid = 0, light = 0, count = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gr = px[i + 1], b = px[i + 2];
    const max = Math.max(r, gr, b), min = Math.min(r, gr, b), d = max - min;
    light += 0.2126 * r + 0.7152 * gr + 0.0722 * b; count++;
    if (d < 28 || max < 45) continue;    // Weiß, Grau und Schwarz haben keinen Farbton
    const h = max === r ? ((gr - b) / d + 6) % 6 : max === gr ? (b - r) / d + 2 : (r - gr) / d + 4;
    const w = (d / max) ** 1.6 * (max / 255) ** 1.2;
    const bin = bins[Math.floor(h / 6 * BINS) % BINS];
    bin[0] += r * w; bin[1] += gr * w; bin[2] += b * w; bin[3] += w;
    vivid += w;
  }
  let v, neutral = false;
  if (vivid / count < 0.004) {
    neutral = true;
    v = [1, 1, 1].map(() => Math.max(1, light / count));      // Schwarz-Weiß-Cover: neutrales Licht
  } else {
    // Nachbartöne zählen mit, damit ein Verlauf nicht gegen eine einzelne Fläche verliert
    const at = (i) => bins[(i + BINS) % BINS];
    let best = 0, top = -1;
    for (let i = 0; i < BINS; i++) {
      const s = at(i)[3] + 0.6 * (at(i - 1)[3] + at(i + 1)[3]);
      if (s > top) { top = s; best = i; }
    }
    const sum = [0, 0, 0, 0];
    for (const [k, w] of [[-1, 0.4], [0, 1], [1, 0.4]]) for (let j = 0; j < 4; j++) sum[j] += at(best + k)[j] * w;
    v = sum.slice(0, 3).map((x) => x / sum[3]);
    // Blasse Töne etwas kräftiger, damit das Licht als Farbe erkennbar ist
    const max = Math.max(...v), min = Math.min(...v), sat = (max - min) / max;
    if (sat < 0.8) { const f = 0.8 / sat; v = v.map((x) => max - (max - x) * f); }
  }
  // Helligkeit angleichen: Dunkles soll leuchten, Gelb und Weiß die Schrift nicht überstrahlen
  const lum = (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255;
  const max = Math.max(...v, 1);
  const k = neutral ? 160 / max : lum > 0.74 ? 0.74 / lum : max < 205 ? 205 / max : 1;
  return `rgb(${v.map((x) => Math.max(0, Math.min(255, Math.round(x * k)))).join(' ')})`;
}
