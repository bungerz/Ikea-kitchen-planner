import { DULUX_PAINTS, DOORS, COUNTERTOPS } from '../catalogs/materials.js';

// Order is also the on-disk interchange format for chart PNGs. Preserve the
// supplied catalog codes and LRVs independently of their display conversion.
export const SWATCHES = [...DULUX_PAINTS, ...DOORS, ...COUNTERTOPS].map(item => ({
  id: item.id, name: item.name, hex: item.hex ?? item.baseHex, lrv: item.lrv
}));
export const COLUMNS = 7;
export const ROWS = Math.ceil(SWATCHES.length / COLUMNS);

function linear(byte) {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

// IEC sRGB -> XYZ, D65 2° reference white -> Lab. No D50 adaptation.
export function linearToLab([r, g, b]) {
  const f = t => t > (6 / 29) ** 3 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29;
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = f((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// CIEDE2000, unit parametric factors. Sharma, Wu & Dalal, doi:10.1002/col.20070.
export function deltaE00([l1, a1, b1], [l2, a2, b2]) {
  const rad = Math.PI / 180;
  const cos = degrees => Math.cos(degrees * rad);
  const chromaFactor = c => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
  const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const gain = 1 + (1 - chromaFactor(meanC)) / 2;
  const c1 = Math.hypot(a1 * gain, b1), c2 = Math.hypot(a2 * gain, b2);
  const hue = (a, b) => (Math.atan2(b, a * gain) / rad + 360) % 360;
  const h1 = hue(a1, b1), h2 = hue(a2, b2);
  const achromatic = c1 * c2 === 0;
  let dh = h2 - h1;
  let h = (h1 + h2) / 2;
  if (achromatic) {
    dh = 0;
    h = h1 + h2;
  } else if (Math.abs(dh) > 180) {
    dh -= Math.sign(dh) * 360;
    h += h < 180 ? 180 : -180;
  }
  const t = 1 - 0.17 * cos(h - 30) + 0.24 * cos(2 * h) +
    0.32 * cos(3 * h + 6) - 0.20 * cos(4 * h - 63);
  const c = (c1 + c2) / 2;
  const l = ((l1 + l2) / 2 - 50) ** 2;
  const dl = (l2 - l1) / (1 + 0.015 * l / Math.sqrt(20 + l));
  const dc = (c2 - c1) / (1 + 0.045 * c);
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin(dh * rad / 2) / (1 + 0.015 * c * t);
  const rotation = -2 * chromaFactor(c) * Math.sin(60 * rad * Math.exp(-(((h - 275) / 25) ** 2)));
  return Math.sqrt(dl * dl + dc * dc + dH * dH + rotation * dc * dH);
}

// Sample the middle half of each patch. Average radiance before converting to
// Lab. Invalid or blank frames cannot count as a successful colour match.
export function sampleChart({ data, width, height }) {
  if (width < COLUMNS * 4 || height < ROWS * 4 || data.length !== width * height * 4 ||
      width * ROWS !== height * COLUMNS) throw new RangeError('7 × 5');
  const side = width / COLUMNS;
  const values = SWATCHES.map((_, i) => {
    const x = (i % COLUMNS) * side;
    const y = Math.floor(i / COLUMNS) * side;
    const rgb = [0, 0, 0];
    let count = 0;
    for (let row = Math.ceil(y + side / 4); row < y + 3 * side / 4; row++) {
      for (let col = Math.ceil(x + side / 4); col < x + 3 * side / 4; col++) {
        const k = 4 * (row * width + col);
        if (data[k + 3] !== 255) throw new RangeError('alpha');
        for (let j = 0; j < 3; j++) rgb[j] += linear(data[k + j]);
        count++;
      }
    }
    return linearToLab(rgb.map(v => v / count));
  });
  const lightness = values.map(v => v[0]);
  if (Math.max(...lightness) - Math.min(...lightness) < 10) throw new RangeError('blank');
  return values;
}

export function compareCharts(realtime, traced) {
  const a = sampleChart(realtime), b = sampleChart(traced);
  const patches = SWATCHES.map((s, i) => ({ id: s.id, delta: deltaE00(a[i], b[i]) }));
  const peak = Math.max(...patches.map(p => p.delta));
  const mean = patches.reduce((sum, p) => sum + p.delta, 0) / patches.length;
  return { patches, peak, mean, pass: peak < 3 };
}
