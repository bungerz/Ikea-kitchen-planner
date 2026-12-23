import {
  BufferAttribute, BufferGeometry, CurvePath, CylinderGeometry, LineCurve3, Matrix4, QuadraticBezierCurve3,
  Quaternion, Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_GAP } from './validate.ts';
import type { Vec3 } from './types.ts';

/* Legs, boards, slats and curved backs. Positions and smooth normals only:
 * texture coordinates are set later, from real size. */

const rad = Math.PI / 180;

function indexed(position: number[], index: number[]) {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** Quads between two rows of `n` points that start at `a` and `b`. Closed rows wrap around. */
function stitch(index: number[], a: number, b: number, n: number, closed: boolean) {
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    index.push(a + i, b + i, a + j, a + j, b + i, b + j);
  }
}

export function legGeometry(from: Vec3, to: Vec3, radius: number, tip = radius, section: 'round' | 'square' = 'round') {
  let a = new Vector3(...from), b = new Vector3(...to), ra = radius, rb = tip;
  if (b.y < a.y) [a, b, ra, rb] = [b, a, rb, ra];
  const d = b.clone().sub(a), square = section === 'square';
  // A leg keeps level ends however it splays, so its foot sits flat on the floor.
  const upright = d.y >= Math.hypot(d.x, d.z);
  const k = square ? Math.SQRT2 : 1;
  let geo: BufferGeometry = new CylinderGeometry(rb * k, ra * k, upright ? d.y : d.length(), square ? 4 : 24, 1, false, square ? Math.PI / 4 : 0);
  geo.deleteAttribute('uv');
  if (square) {
    geo = geo.toNonIndexed();
    geo.computeVertexNormals();
  }
  if (upright) geo.applyMatrix4(new Matrix4().set(1, d.x / d.y, 0, 0, 0, 1, 0, 0, 0, d.z / d.y, 1, 0, 0, 0, 0, 1));
  else geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize()));
  const mid = a.add(b).multiplyScalar(.5);
  return geo.translate(mid.x, mid.y, mid.z);
}

export interface Slab { size: Vec3; outline?: 'rect' | 'oval'; corner?: number; edge?: number; under?: number }

export function slabGeometry({ size: [w, t, d], outline = 'rect', corner = 0, edge, under = 0 }: Slab) {
  const a = w / 2, b = d / 2;
  const e = Math.max(.0015, Math.min(edge ?? .004, t / 2, a / 2, b / 2));
  const ring = (inset: number): [number, number][] => {
    const x = a - inset, z = b - inset;
    if (outline === 'oval') {
      return Array.from({ length: 96 }, (_, i) => [Math.cos(i / 96 * Math.PI * 2) * x, Math.sin(i / 96 * Math.PI * 2) * z]);
    }
    const c = Math.max(.001, Math.min(corner - inset, x, z)), steps = corner > .02 ? 12 : 3;
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sz], q) => Array.from({ length: steps + 1 }, (_, k) => {
      const angle = (q + k / steps) * Math.PI / 2;
      return [sx * (x - c) + Math.cos(angle) * c, sz * (z - c) + Math.sin(angle) * c] as [number, number];
    }));
  };
  // Rings from the underside to the top, as [inset, y].
  const profile: [number, number][] = [];
  const quarter = (from: number, to: number, base: number, y: number) => {
    for (let k = 0; k <= 4; k++) {
      const angle = (from + (to - from) * k / 4) * rad;
      profile.push([base + e * (1 - Math.cos(angle)), y + e * Math.sin(angle)]);
    }
  };
  quarter(-90, 0, under, -t / 2 + e);
  // A doubled ring keeps the edge of the chamfer crisp.
  if (under) {
    const kink = Math.min(t / 2 - e, -t / 2 + Math.max(e * 2, Math.min(t * .7, under)));
    profile.push([0, kink], [0, kink]);
  }
  quarter(0, 90, 0, t / 2 - e);
  const rows = profile.map(([inset, y]) => ring(inset).map(([x, z]) => [x, y, z]));
  const n = rows[0].length, position: number[] = [], index: number[] = [];
  for (const row of rows) for (const p of row) position.push(...p);
  for (let k = 0; k + 1 < rows.length; k++) stitch(index, k * n, (k + 1) * n, n, true);
  const sides = indexed(position, index);
  const cap = (row: number[][], up: boolean) => {
    const points = [[0, row[0][1], 0], ...row].flat(), tris: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = 1 + i, q = 1 + (i + 1) % n;
      tris.push(0, up ? q : p, up ? p : q);
    }
    return indexed(points, tris);
  };
  return mergeGeometries([sides, cap(rows[0], false), cap(rows[rows.length - 1], true)]);
}

export interface Slats { size: Vec3; count: number; gap?: number; profile?: 'flat' | 'round' }

/** A half-elliptic reed standing on its flat back at z = -depth / 2. */
function reed(width: number, height: number, depth: number) {
  const n = 12, position: number[] = [], index: number[] = [];
  const section = Array.from({ length: n + 1 }, (_, i) => {
    const angle = Math.PI * (1 - i / n);
    return [Math.cos(angle) * width / 2, -depth / 2 + Math.sin(angle) * depth];
  });
  for (const y of [-height / 2, height / 2]) for (const [x, z] of section) position.push(x, y, z);
  stitch(index, n + 1, 0, n + 1, false);
  const front = indexed(position, index);
  const flat = (points: number[], tris: number[]) => indexed(points, tris);
  const [h, half, back] = [height / 2, width / 2, -depth / 2];
  const rear = flat([-half, -h, back, half, -h, back, half, h, back, -half, h, back], [0, 3, 2, 0, 2, 1]);
  const caps = [-h, h].map(y => {
    const points = section.flatMap(([x, z]) => [x, y, z]), tris: number[] = [];
    for (let i = 1; i < n; i++) tris.push(0, y > 0 ? i : i + 1, y > 0 ? i + 1 : i);
    return flat(points, tris);
  });
  return mergeGeometries([front, rear, ...caps]);
}

/** One geometry per slat, so that wood grain can follow each of them. */
export function panelGeometries({ size: [w, h, d], count, gap = DEFAULT_GAP, profile = 'flat' }: Slats) {
  const slat = (w - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => {
    const geo: BufferGeometry = profile === 'round' ? reed(slat, h, d)
      : new RoundedBoxGeometry(slat, h, d, 2, Math.min(.004, slat / 4, d / 4, h / 4));
    return geo.translate(-w / 2 + slat / 2 + i * (slat + gap), 0, 0);
  });
}

export interface Arc {
  radii: [number, number]; angles: [number, number]; thickness: number; height: number;
  ends?: number; round?: number; puff?: number;
}

export function arcGeometry({ radii: [rx, rz], angles: [a0, a1], thickness, height, ends = height, round, puff = 0 }: Arc, detail = 1) {
  const half = thickness / 2, lowest = Math.min(height, ends);
  const r = Math.max(.002, Math.min(round ?? thickness * .35, half, lowest / 2));
  // The cross-section, as points (outward, up from the bottom) with fixed topology.
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const, bend = 6, run = Math.max(2, Math.round(12 * detail));
  const section = (h: number, inset: number) => {
    const w = half - inset, hh = h / 2 - inset, c = Math.max(.001, Math.min(r - inset, w, hh));
    const points: [number, number][] = [];
    corners.forEach(([sx, sy], q) => {
      for (let k = 0; k <= bend; k++) {
        const angle = (q + k / bend) * Math.PI / 2;
        points.push([sx * (w - c) + Math.cos(angle) * c, sy * (hh - c) + Math.sin(angle) * c]);
      }
      // Straight run to the next corner.
      const next = corners[(q + 1) % 4], from = points[points.length - 1];
      const to = [next[0] * (w - c) + Math.cos((q + 1) * Math.PI / 2) * c, next[1] * (hh - c) + Math.sin((q + 1) * Math.PI / 2) * c];
      for (let k = 1; k < run; k++) points.push([from[0] + (to[0] - from[0]) * k / run, from[1] + (to[1] - from[1]) * k / run]);
    });
    return points.map(([x, y]) => {
      const u = w > 0 ? x / w : 0, v = hh > 0 ? y / hh : 0;
      const out = puff * Math.sign(u) * u ** 4 * Math.sqrt(Math.max(0, 1 - v ** 4));
      const up = v > 0 ? puff * .5 * v ** 3 * Math.sqrt(Math.max(0, 1 - u ** 4)) : 0;
      return [x + out, y + h / 2 + up] as [number, number];
    });
  };
  const length = (a1 - a0) * rad * (rx + rz) / 2;
  const stations = Math.max(12, Math.min(160, Math.round(length / .02 * detail)));
  const rows: number[][][] = [];
  /** A row at parameter t along the arc, shrunk by `inset` and pushed `along` past the end. */
  const row = (t: number, inset: number, along: number) => {
    const angle = (a0 + (a1 - a0) * t) * rad;
    const tangent = new Vector3(-rx * Math.sin(angle), 0, rz * Math.cos(angle)).normalize();
    const outward = new Vector3(tangent.z, 0, -tangent.x);
    const rise = Math.min(1, Math.min(t, 1 - t) / .45), h = ends + (height - ends) * rise * rise * (3 - 2 * rise);
    rows.push(section(h, inset).map(([x, y]) => [
      rx * Math.cos(angle) + outward.x * x + tangent.x * along, -height / 2 + y,
      rz * Math.sin(angle) + outward.z * x + tangent.z * along]));
  };
  const tip = Math.min(r, half * .9);
  const cap = [4, 3, 2, 1].map(k => k / 4 * Math.PI / 2);
  for (const q of cap) row(0, tip * (1 - Math.cos(q)), -tip * Math.sin(q));
  for (let i = 0; i <= stations; i++) row(i / stations, 0, 0);
  for (const q of [...cap].reverse()) row(1, tip * (1 - Math.cos(q)), tip * Math.sin(q));
  const n = rows[0].length, position: number[] = [], index: number[] = [];
  for (const points of rows) for (const p of points) position.push(...p);
  for (let k = 0; k + 1 < rows.length; k++) stitch(index, (k + 1) * n, k * n, n, true);
  const body = indexed(position, index);
  const close = (points: number[][], first: boolean) => {
    const centre = [0, 1, 2].map(i => points.reduce((sum, p) => sum + p[i], 0) / n);
    const tris: number[] = [];
    for (let i = 0; i < n; i++) tris.push(0, 1 + (first ? (i + 1) % n : i), 1 + (first ? i : (i + 1) % n));
    return indexed([centre, ...points].flat(), tris);
  };
  return mergeGeometries([body, close(rows[0], true), close(rows[rows.length - 1], false)]);
}

/** Straight runs between the points, with bends of the given radius. */
export function bentPath(points: Vector3[], corner: number) {
  const path = new CurvePath<Vector3>();
  let from = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const [before, at, after] = [points[i - 1], points[i], points[i + 1]];
    const cut = Math.min(corner, at.distanceTo(before) / 2, at.distanceTo(after) / 2);
    if (cut < 1e-4) continue;
    const enter = at.clone().add(before.clone().sub(at).setLength(cut));
    const leave = at.clone().add(after.clone().sub(at).setLength(cut));
    if (from.distanceTo(enter) > 1e-5) path.add(new LineCurve3(from, enter));
    path.add(new QuadraticBezierCurve3(enter, at, leave));
    from = leave;
  }
  path.add(new LineCurve3(from, points[points.length - 1]));
  return path;
}
