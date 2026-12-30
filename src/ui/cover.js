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

export function colorOf(img) {
  try {
    const n = 24, c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, n, n);
    const px = g.getImageData(0, 0, n, n).data;
    let r = 0, gr = 0, b = 0, sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const max = Math.max(px[i], px[i + 1], px[i + 2]), min = Math.min(px[i], px[i + 1], px[i + 2]);
      const w = 0.04 + ((max - min) / 255) ** 1.5 * (max / 255);     // kräftige Farben zählen mehr als Grau
      r += px[i] * w; gr += px[i + 1] * w; b += px[i + 2] * w; sum += w;
    }
    const v = [r / sum, gr / sum, b / sum];
    const top = Math.max(...v, 1), k = top < 150 ? 150 / top : 1;    // dunkle Cover sollen trotzdem leuchten
    return `rgb(${v.map((x) => Math.min(255, Math.round(x * k))).join(' ')})`;
  } catch { return null; }
}
