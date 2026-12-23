import { BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, TubeGeometry, Vector3 } from 'three';

/* Upholstery. Shapes are deterministic: the same seed gives the same folds. */

const hash = (x: number) => { const s = Math.sin(x * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth 1D noise in -1..1. */
function noise(x: number, seed: number) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return (hash(i + seed * 57) * (1 - u) + hash(i + 1 + seed * 57) * u) * 2 - 1;
}
const noise2 = (x: number, y: number, seed: number) =>
  .5 * (noise(x + .7 * noise(y, seed + 3), seed) + noise(y + .7 * noise(x, seed + 5), seed + 1));

export type Trim = { /** Height of the seam, -1 bottom to 1 top. */ y: number; radius: number; wave?: number };
export type Pad = {
  size: [number, number, number]; radius?: number; puff?: number; folds?: number; seed?: number;
  /** Radius of the corners seen from above, for a rounded or D-shaped cushion. */ corner?: number;
  /** Stitched points pulled into the top. */ quilt?: { nx: number; nz: number; depth: number };
};
export type Pillow = {
  /** Width, height and thickness of the filled pillow. */ size: [number, number, number];
  /** How far the middle of each edge draws in. */ pinch?: number; /** Blunt corners, as a share of the size. */ round?: number; slump?: number; folds?: number; seed?: number;
};

/** A boxed cushion or upholstered panel. `detail` below 1 makes a coarser mesh. */
export function padGeometry({ size: [w, h, d], radius = .02, puff = 0, folds = 0, seed = 1, quilt, corner = 0 }: Pad, detail = 1) {
  const steps = (v: number) => Math.max(8, Math.min(Math.round((quilt || folds ? 110 : 40) * detail), Math.round(v / .018 * detail)));
  const geo = new BoxGeometry(w, h, d, steps(w), Math.round(12 * detail), steps(d));
  const p = geo.attributes.position, half = [w / 2, h / 2, d / 2];
  const r = Math.min(radius, ...half.map(v => v * .98));
  const v = new Vector3(), core = new Vector3(), out = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (let a = 0; a < 3; a++) {
      // Spend more of the grid on the rounded edges.
      const s = v.getComponent(a) / half[a];
      v.setComponent(a, half[a] * Math.sign(s) * (1 - Math.pow(Math.max(0, 1 - Math.abs(s)), 1.35)));
    }
    core.set(...half.map((x, a) => Math.max(-(x - r), Math.min(x - r, v.getComponent(a)))) as [number, number, number]);
    out.copy(v).sub(core);
    if (out.lengthSq() > 0) v.copy(core).addScaledVector(out.normalize(), r);
    const [x, y, z] = [v.x / half[0], v.y / half[1], v.z / half[2]];
    const bulge = (a: number, b: number) => Math.sqrt(Math.max(0, 1 - a ** 4) * Math.max(0, 1 - b ** 4));
    let ny = 0, nx = 0, nz = 0;
    ny += Math.sign(y) * Math.abs(y) ** 3 * bulge(x, z) * puff;
    nx += Math.sign(x) * Math.abs(x) ** 8 * bulge(y, z) * puff * .5;
    nz += Math.sign(z) * Math.abs(z) ** 8 * bulge(x, y) * puff * .7;
    if (folds) {
      const side = Math.abs(z) ** 12, top = Math.abs(y) ** 4;
      ny += Math.sign(y) * top * folds * (noise2(v.x * 5, v.z * 6, seed) + .5 * noise2(v.x * 13, v.z * 15, seed + 9));
      nz += Math.sign(z) * side * folds * (noise2(v.x * 6, v.y * 9, seed + 4) + .5 * noise(v.x * 21 + v.y * 9, seed + 6));
    }
    if (quilt && y > 0) {
      const gx = (x + 1) / 2 * quilt.nx, gz = (z + 1) / 2 * quilt.nz;
      const dx = (gx - Math.floor(gx) - .5) * w / quilt.nx, dz = (gz - Math.floor(gz) - .5) * d / quilt.nz;
      const dist = Math.hypot(dx, dz), cell = Math.min(w / quilt.nx, d / quilt.nz);
      const cellId = Math.floor(gx) + 31 * Math.floor(gz);
      const pucker = 1 + .35 * Math.sin(Math.atan2(dz, dx) * 6 + hash(cellId) * 6.28);
      ny -= y ** 2 * quilt.depth * (.8 + .4 * hash(cellId + 5)) * pucker * Math.exp(-((dist / (cell * .24)) ** 1.4));
    }
    let px = v.x + nx, pz = v.z + nz;
    if (corner > r) {
      // Pull the square corners of the plan onto a circle.
      const cx = half[0] - corner, cz = half[2] - corner;
      const dx = Math.abs(px) - cx, dz = Math.abs(pz) - cz;
      if (dx > 0 && dz > 0) {
        const k = Math.max(dx, dz) / Math.hypot(dx, dz);
        px = Math.sign(px) * (cx + dx * k); pz = Math.sign(pz) * (cz + dz * k);
      }
    }
    p.setXYZ(i, px, v.y + ny, pz);
  }
  geo.computeVertexNormals();
  return geo;
}

/** A seam or flange around a pad. */
export function trimGeometry(size: [number, number, number], corner: number, { y, radius, wave = 0 }: Trim, seed = 1) {
  const [x, z] = [size[0] / 2, size[2] / 2], r = Math.min(corner, x, z), points: Vector3[] = [];
  const add = (a: number, b: number) => {
    const t = (a + b * 1.7) * 9;
    const n = wave * (noise(t, seed + 2) + .4 * noise(t * 2.7, seed + 8)), out = 1 + wave * .25 * noise(t * 1.3, seed + 4) / Math.max(x, z);
    points.push(new Vector3(a * out, y * size[1] / 2 + n, b * out));
  };
  for (const [sx, sz, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
    for (let k = 0; k <= 4; k++) {
      const a = (from + k / 4) * Math.PI / 2;
      add(sx * (x - r) + Math.cos(a) * r, sz * (z - r) + Math.sin(a) * r);
    }
    const along = from % 2 === 0 ? x - r : z - r, n = Math.max(2, Math.round(along * 2 / .05));
    for (let k = 1; k < n; k++) {
      const s = 1 - 2 * k / n;
      if (from === 0) add(s * along, z); else if (from === 1) add(-x, s * along);
      else if (from === 2) add(-s * along, -z); else add(x, -s * along);
    }
  }
  return new TubeGeometry(new CatmullRomCurve3(points, true, 'centripetal'), points.length * 4, radius, 7, true);
}

function pillowOutline(pillow: Pillow, s: number, t: number): [number, number] {
  const { size: [w, h], pinch = .04 } = pillow;
  const corner = 1 - (pillow.round ?? .04) * (s * s * t * t) ** 3;
  return [
    s * corner * (w / 2 - pinch * Math.abs(s) ** 3 * (1 - t * t)),
    t * corner * (h / 2 - pinch * Math.abs(t) ** 3 * (1 - s * s))
  ];
}

/** A loose pillow with one seam around it. It stands in the XY plane, front towards +Z. */
export function pillowGeometry(pillow: Pillow, detail = 1) {
  const { size: [w, h, thick], slump = .15, folds = .006, seed = 1 } = pillow, n = Math.round(56 * detail);
  const position: number[] = [], index: number[] = [];
  for (const side of [1, -1]) {
    const base = position.length / 3;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const s = Math.sin((i / n * 2 - 1) * Math.PI / 2), t = Math.sin((j / n * 2 - 1) * Math.PI / 2);
      const [x, y] = pillowOutline(pillow, s, t);
      const full = Math.sqrt(Math.max(0, 1 - Math.abs(s) ** 3.4) * Math.max(0, 1 - Math.abs(t) ** 3.4));
      let z = thick / 2 * full * (1 - slump * t) * (1 + .1 * noise2(s * 1.6, t * 1.6, seed + side));
      // Creases run from the corners, where the cover is pulled tight, and shorter ones off the seams.
      let crease = 0;
      for (const [k, [cs, ct]] of [[1, 1], [-1, 1], [-1, -1], [1, -1]].entries()) {
        const dx = (cs - s) * w / 2, dy = (ct - t) * h / 2, dist = Math.hypot(dx, dy);
        const angle = Math.atan2(Math.abs(dy), Math.abs(dx));
        crease += Math.exp(-((dist / (.26 * Math.min(w, h) + .04)) ** 2)) * noise(angle * 5.5 + k * 9, seed + k * 2);
      }
      const seams = Math.exp(-(1 - Math.abs(s)) / .09) * noise(t * h * 16, seed + 21) + Math.exp(-(1 - Math.abs(t)) / .09) * noise(s * w * 16, seed + 23);
      z += folds * Math.min(1, full * 2.2) * (1.3 * crease + .45 * seams + .8 * noise2(x * 7 + y * 3, y * 8, seed + 30));
      position.push(x, y, side * Math.max(0, z));
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      if (side > 0) index.push(a, b, d, a, d, c); else index.push(a, d, b, a, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function pillowSeam(pillow: Pillow, radius: number) {
  const points: Vector3[] = [], n = 14;
  const add = (s: number, t: number) => points.push(new Vector3(...pillowOutline(pillow, s, t), 0));
  for (let k = 0; k < n; k++) add(-1 + 2 * k / n, -1);
  for (let k = 0; k < n; k++) add(1, -1 + 2 * k / n);
  for (let k = 0; k < n; k++) add(1 - 2 * k / n, 1);
  for (let k = 0; k < n; k++) add(-1, 1 - 2 * k / n);
  return new TubeGeometry(new CatmullRomCurve3(points, true, 'centripetal'), 220, radius, 7, true);
}
