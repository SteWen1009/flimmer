// Bereitet die Icons der Dienste einheitlich auf: gleiche Form, gleiche Ränder.
// Freigestellte Logos bekommen eine ruhige Platte, damit sie auf jeder
// Kachelfarbe lesbar bleiben. Das Logo selbst wird nicht verändert.

const SIZE = 320;
const cache = new Map();

export async function loadLogo(id, stamp, own) {
  const key = `${id}?${stamp}`;
  if (!cache.has(key)) cache.set(key, prepare(`icon/${encodeURIComponent(id)}?v=${stamp}`, own));
  return cache.get(key);
}

async function prepare(src, own) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const iw = img.naturalWidth || SIZE, ih = img.naturalHeight || SIZE;
  const k = Math.min(SIZE / iw, SIZE / ih);
  const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));

  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;

  // Umriss, Deckung und Helligkeit des sichtbaren Teils
  let x0 = w, y0 = h, x1 = -1, y1 = -1, solid = 0, lum = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (px[i + 3] < 24) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    solid++;
    lum += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
  }
  if (x1 < 0) throw new Error('leeres Bild');
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const aspect = bw / bh, fill = solid / (bw * bh);
  lum /= solid;

  const out = document.createElement('canvas');
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';

  // Breite Schriftzüge (nur bei selbst gewählten Logos) bleiben frei stehen.
  if (own && aspect > 1.5) {
    out.width = Math.round(SIZE * Math.min(aspect, 5)); out.height = SIZE;
    const s = Math.min(out.width / bw, SIZE / bh);
    o.drawImage(c, x0, y0, bw, bh, 0, (SIZE - bh * s) / 2, bw * s, bh * s);
    return { src: out.toDataURL(), wide: true };
  }

  out.width = out.height = SIZE;
  if (fill > 0.93 && aspect > 0.9 && aspect < 1.12) {
    // Fertiges App-Icon: formatfüllend, die Ecken schneidet das CSS
    const z = fill < 0.995 ? 1.04 : 1;
    o.drawImage(c, x0, y0, bw, bh, SIZE * (1 - z) / 2, SIZE * (1 - z) / 2, SIZE * z, SIZE * z);
  } else {
    o.fillStyle = lum < 60 ? '#f0f3ee' : '#0c0f0d';
    o.fillRect(0, 0, SIZE, SIZE);
    const s = SIZE * 0.64 / Math.max(bw, bh);
    o.drawImage(c, x0, y0, bw, bh, (SIZE - bw * s) / 2, (SIZE - bh * s) / 2, bw * s, bh * s);
  }
  return { src: out.toDataURL(), wide: false };
}

export function putLogo(tube, logo) {
  let n = tube.querySelector('.logo');
  if (!logo) { if (n) n.remove(); return; }
  if (!n) { n = document.createElement('img'); n.alt = ''; n.draggable = false; tube.prepend(n); }
  n.className = logo.wide ? 'logo wide' : 'logo';
  if (n.src !== logo.src) n.src = logo.src;
}
