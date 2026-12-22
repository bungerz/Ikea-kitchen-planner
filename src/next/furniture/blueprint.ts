import {
  Box3, type BufferGeometry, CatmullRomCurve3, DataTexture, Group, LatheGeometry, LinearFilter, LinearMipmapLinearFilter,
  type Material, Mesh, MeshStandardMaterial, QuadraticBezierCurve3, RepeatWrapping, SRGBColorSpace, TubeGeometry, Vector2, Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { projectUV } from '../look/surfaces.ts';
import { padGeometry, pillowGeometry, pillowSeam, trimGeometry, type Pad, type Pillow, type Trim } from './soft.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* A blueprint describes a product as data. An AI writes one from photos and a product
 * sheet; it is never executed as code. Metres, Y up. The origin is the floor under the
 * piece, or the ceiling point it hangs from, in which case heights are negative. */

type Vec3 = [number, number, number];
/** A closed outline around the Y axis. Waves lift it: amp * cos(n * (angle - at)), angles in degrees from +X to +Z. */
export type Rim = { r: number; rz?: number; y: number; waves?: { n: number; amp: number; at: number }[] };
export type Finish = {
  color: string; roughness?: number; metalness?: number;
  /** Below 1 the material is see-through. */ opacity?: number;
  /** Brightness when the lamp is on. */ glow?: number;
  /** Strip of cord or paper wound around a tube: width in metres. */ wrap?: number;
  /** Scanned surface, tinted with the colour. */ surface?: Surface;
  /** Size of one repeat of the surface in metres, for a coarser or finer weave. */ weave?: number;
};
const SURFACES = ['linen', 'walnut', 'oak'] as const;
export type Surface = typeof SURFACES[number];
type Common = { finish: string; /** Included when the size is checked against the product sheet. */ sized?: boolean };
export type Part = Common & (
  /** `turn` is tilt back/forward, heading and roll in degrees. */
  | { shape: 'box'; at: Vec3; size: Vec3; turn?: Vec3; bevel?: number }
  /** Boxed cushion or upholstered panel. */
  | Pad & { shape: 'pad'; at: Vec3; turn?: Vec3; trims?: Trim[] }
  /** Loose pillow standing up, front towards +Z. */
  | Pillow & { shape: 'pillow'; at: Vec3; turn?: Vec3; seam?: number }
  | { shape: 'lathe'; at?: Vec3; profile: [number, number][] }
  | { shape: 'tube'; path: Vec3[]; radius: number }
  | { shape: 'hoop'; rim: string; radius: number }
  | { shape: 'spokes'; rim: string; count: number; radius: number; hub: { r: number; y: number }; bend: { r: number; y: number } }
);
export type Blueprint = {
  name: string; mount: 'floor' | 'ceiling';
  /** Width, height and depth on the product sheet. */ size: Vec3;
  finishes: Record<string, Finish>; rims?: Record<string, Rim>; parts: Part[];
};

export class BlueprintError extends Error {}
const LIMIT = 4;

function assertBlueprint(b: any): asserts b is Blueprint {
  const need = (ok: unknown, where: string) => { if (!ok) throw new BlueprintError('Invalid blueprint: ' + where); };
  const num = (v: unknown, lo: number, hi: number, where: string) =>
    need(typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi, where);
  const vec = (v: any, lo: number, hi: number, where: string) => {
    need(Array.isArray(v) && v.length === 3, where);
    v.forEach((n: unknown) => num(n, lo, hi, where));
  };
  const own = (o: any, key: unknown) => typeof key === 'string' && !!o && Object.hasOwn(o, key);
  need(b && typeof b.name === 'string' && b.name.length <= 120, 'name');
  need(b.mount === 'floor' || b.mount === 'ceiling', 'mount');
  vec(b.size, .01, LIMIT, 'size');
  need(b.finishes && typeof b.finishes === 'object', 'finishes');
  for (const [id, f] of Object.entries<any>(b.finishes)) {
    need(/^#[0-9a-f]{6}$/i.test(f?.color), id + '.color');
    for (const key of ['roughness', 'metalness', 'opacity']) if (f[key] !== undefined) num(f[key], 0, 1, id + '.' + key);
    if (f.glow !== undefined) num(f.glow, 0, 20, id + '.glow');
    need(f.surface === undefined || SURFACES.includes(f.surface), id + '.surface');
    if (f.weave !== undefined) num(f.weave, .05, 3, id + '.weave');
    if (f.wrap !== undefined) num(f.wrap, .002, .2, id + '.wrap');
  }
  for (const [id, r] of Object.entries<any>(b.rims ?? {})) {
    num(r?.r, .005, LIMIT, id + '.r'); num(r.y, -LIMIT, LIMIT, id + '.y');
    if (r.rz !== undefined) num(r.rz, .005, LIMIT, id + '.rz');
    need(r.waves === undefined || (Array.isArray(r.waves) && r.waves.length <= 4), id + '.waves');
    for (const w of r.waves ?? []) {
      num(w?.n, 1, 24, id + '.n'); need(Number.isInteger(w.n), id + '.n');
      num(w.amp, -1, 1, id + '.amp'); num(w.at, -360, 360, id + '.at');
    }
  }
  need(Array.isArray(b.parts) && b.parts.length > 0 && b.parts.length <= 200, 'parts');
  b.parts.forEach((p: any, i: number) => {
    const at = `parts[${i}]`;
    need(own(b.finishes, p?.finish), at + '.finish');
    if (p.shape === 'box') {
      vec(p.at, -LIMIT, LIMIT, at + '.at'); vec(p.size, .001, LIMIT, at + '.size');
      if (p.turn !== undefined) vec(p.turn, -360, 360, at + '.turn');
      if (p.bevel !== undefined) num(p.bevel, 0, Math.min(...p.size) / 2, at + '.bevel');
    } else if (p.shape === 'pad' || p.shape === 'pillow') {
      vec(p.at, -LIMIT, LIMIT, at + '.at'); vec(p.size, .01, LIMIT, at + '.size');
      if (p.turn !== undefined) vec(p.turn, -360, 360, at + '.turn');
      const least = Math.min(...p.size) / 2;
      for (const [key, max] of [['radius', least], ['puff', .2], ['folds', .05], ['pinch', least], ['round', .2], ['slump', .9], ['seam', .02], ['seed', 999]] as const) {
        if (p[key] !== undefined) num(p[key], 0, max, at + '.' + key);
      }
      if (p.quilt !== undefined) {
        for (const key of ['nx', 'nz']) { num(p.quilt?.[key], 1, 40, at + '.quilt'); need(Number.isInteger(p.quilt[key]), at + '.quilt'); }
        num(p.quilt.depth, 0, .1, at + '.quilt');
      }
      need(p.trims === undefined || (Array.isArray(p.trims) && p.trims.length <= 4), at + '.trims');
      for (const t of p.trims ?? []) {
        num(t?.y, -1, 1, at + '.trims'); num(t.radius, .0005, .03, at + '.trims');
        if (t.wave !== undefined) num(t.wave, 0, .03, at + '.trims');
      }
    } else if (p.shape === 'lathe') {
      if (p.at !== undefined) vec(p.at, -LIMIT, LIMIT, at + '.at');
      need(Array.isArray(p.profile) && p.profile.length >= 2 && p.profile.length <= 64, at + '.profile');
      for (const q of p.profile) {
        need(Array.isArray(q) && q.length === 2, at + '.profile');
        num(q[0], 0, LIMIT, at + '.profile'); num(q[1], -LIMIT, LIMIT, at + '.profile');
      }
    } else if (p.shape === 'tube') {
      need(Array.isArray(p.path) && p.path.length >= 2 && p.path.length <= 256, at + '.path');
      for (const q of p.path) vec(q, -LIMIT, LIMIT, at + '.path');
    } else if (p.shape === 'hoop' || p.shape === 'spokes') {
      need(own(b.rims, p.rim), at + '.rim');
      if (p.shape === 'spokes') {
        num(p.count, 3, 160, at + '.count'); need(Number.isInteger(p.count), at + '.count');
        for (const q of [p.hub, p.bend]) { num(q?.r, 0, LIMIT, at); num(q.y, -LIMIT, LIMIT, at); }
      }
    } else need(false, at + '.shape');
    if (p.shape === 'tube' || p.shape === 'hoop' || p.shape === 'spokes') num(p.radius, .0005, .5, at + '.radius');
  });
}

const rad = Math.PI / 180;
export function rimPoint(rim: Rim, angle: number) {
  let y = rim.y;
  for (const w of rim.waves ?? []) y += w.amp * Math.cos(w.n * (angle - w.at * rad));
  return new Vector3(Math.cos(angle) * rim.r, y, Math.sin(angle) * (rim.rz ?? rim.r));
}

let winding: { map: DataTexture; relief: DataTexture } | undefined;
/** Slightly uneven strips with a shadow line at each overlap, repeating along the tube. */
function windingTextures() {
  if (winding) return winding;
  const w = 128, h = 32, turns = 8;
  const color = new Uint8Array(w * h * 4), relief = new Uint8Array(w * h * 4);
  const shade = [.94, 1, .9, .98, .92, 1, .88, .96];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x / w * turns + y / h) % turns, f = t % 1, i = (y * w + x) * 4;
    const seam = Math.min(1, f / .12);
    const grain = 1 - .05 * ((x * 7 + y * 13) % 5) / 4;
    const c = 255 * shade[Math.floor(t)] * grain * (.62 + .38 * seam);
    color.set([c, c, c, 255], i);
    const b = 255 * Math.min(1, f / .1) * (1 - .55 * f);
    relief.set([b, b, b, 255], i);
  }
  const make = (data: Uint8Array) => {
    const t = new DataTexture(data as any, w, h);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  winding = { map: make(color), relief: make(relief) };
  winding.map.colorSpace = SRGBColorSpace;
  return winding;
}

function material(f: Finish) {
  const m = new MeshStandardMaterial({ color: f.color, roughness: f.roughness ?? .6, metalness: f.metalness ?? 0 });
  if (f.opacity !== undefined && f.opacity < 1) { m.transparent = true; m.opacity = f.opacity; m.depthWrite = false; }
  if (f.glow) { m.emissive.set(f.color); m.emissiveIntensity = f.glow; }
  if (f.wrap) { const t = windingTextures(); m.map = t.map; m.bumpMap = t.relief; m.bumpScale = 1.5; }
  return m;
}

function merge(body: BufferGeometry, seam: BufferGeometry) {
  // Texture coordinates are set later, from real size.
  seam.deleteAttribute('uv');
  return mergeGeometries([body, seam]);
}

function geometry(p: Part, b: Blueprint): BufferGeometry {
  if (p.shape === 'box') {
    return new RoundedBoxGeometry(...p.size, 3, p.bevel ?? Math.min(.003, Math.min(...p.size) / 4));
  }
  if (p.shape === 'pad') {
    const trims = (p.trims ?? []).map(t => trimGeometry(p.size, p.radius ?? .02, t, p.seed));
    return mergeGeometries([padGeometry(p), ...trims]);
  }
  if (p.shape === 'pillow') return p.seam ? merge(pillowGeometry(p), pillowSeam(p, p.seam)) : pillowGeometry(p);
  if (p.shape === 'lathe') return new LatheGeometry(p.profile.map(q => new Vector2(...q)), 48);
  if (p.shape === 'spokes') {
    const rim = b.rims![p.rim];
    return mergeGeometries(Array.from({ length: p.count }, (_, i) => {
      const a = i / p.count * Math.PI * 2, end = rimPoint(rim, a);
      const ring = (q: { r: number; y: number }) => new Vector3(Math.cos(a) * q.r, q.y, Math.sin(a) * q.r);
      return new TubeGeometry(new QuadraticBezierCurve3(ring(p.hub), ring(p.bend), end), 16, p.radius, 6);
    }));
  }
  const closed = p.shape === 'hoop';
  const points = p.shape === 'hoop'
    ? Array.from({ length: 96 }, (_, i) => rimPoint(b.rims![p.rim], i / 96 * Math.PI * 2))
    : p.path.map(q => new Vector3(...q));
  const curve = new CatmullRomCurve3(points, closed);
  const geo = new TubeGeometry(curve, closed ? 240 : Math.max(2, points.length * 6), p.radius, 10, closed);
  const wrap = b.finishes[p.finish].wrap;
  if (wrap) {
    // Eight strips per texture. A whole number of repeats hides the join.
    const repeats = Math.max(1, Math.round(curve.getLength() / wrap / 8)), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeats);
  }
  return geo;
}

/** `surfaces` holds loaded materials by finish id. Without them finishes are plain colours.
 * Build the model and measure it, so a wrong size is caught before it is placed. */
export function buildBlueprint(input: unknown, surfaces: Partial<Record<string, Material>> = {}) {
  assertBlueprint(input);
  const group = new Group(), sized = new Box3();
  group.name = input.name;
  const finishes = new Map(Object.entries(input.finishes).map(([id, f]) => [id, surfaces[id] ?? material(f)]));
  for (const p of input.parts) {
    const mesh = new Mesh(geometry(p, input), finishes.get(p.finish));
    if ('at' in p && p.at) mesh.position.fromArray(p.at);
    if ('turn' in p && p.turn) mesh.rotation.set(p.turn[0] * rad, p.turn[1] * rad, p.turn[2] * rad, 'YXZ');
    const surface = input.finishes[p.finish].surface;
    if (surface && surfaces[p.finish]) projectUV(mesh, input.finishes[p.finish].weave ?? surfaces[p.finish]!.userData.metres, { grain: surface !== 'linen' });
    mesh.receiveShadow = true;
    mesh.castShadow = !(mesh.material as Material).transparent;
    group.add(mesh);
    if (p.sized !== false) sized.expandByObject(mesh, true);
  }
  const measured = sized.getSize(new Vector3()).toArray() as Vec3;
  if (!measured.every(Number.isFinite)) throw new BlueprintError('Invalid blueprint: it has no finite size');
  const error = Math.max(...measured.map((v, i) => Math.abs(v - input.size[i])));
  return { group, measured, error };
}
