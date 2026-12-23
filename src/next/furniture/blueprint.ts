import {
  Box3, type BufferGeometry, CatmullRomCurve3, type Curve, DataTexture, Group, LatheGeometry, LinearFilter,
  LinearMipmapLinearFilter, type Material, Matrix4, Mesh, MeshStandardMaterial, QuadraticBezierCurve3, RepeatWrapping,
  SRGBColorSpace, TubeGeometry, Vector2, Vector3
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { projectUV } from '../look/surfaces.ts';
import { bakeOcclusion } from './occlusion.ts';
import { arcGeometry, bentPath, legGeometry, panelGeometries, slabGeometry } from './shapes.ts';
import { padGeometry, pillowGeometry, pillowSeam, trimGeometry } from './soft.ts';
import { assertBlueprint, BlueprintError } from './validate.ts';
import type { Blueprint, Finish, Part, Rim, Vec3 } from './types.ts';

/* A blueprint describes a product as data. An AI writes one from photos and a product
 * sheet; it is never executed as code. Metres, Y up. The origin is the floor under the
 * piece, or the ceiling point it hangs from, in which case heights are negative. */

export { BlueprintError };
export type { Blueprint, Finish, Part, Repeat, Rim, Surface, Vec3 } from './types.ts';

export const MAX_TRIANGLES = 250_000;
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

/** A list means the pieces get their texture coordinates one by one before they are joined. */
function geometry(p: Part, b: Blueprint, detail: number): BufferGeometry | BufferGeometry[] {
  if (p.shape === 'box') {
    return new RoundedBoxGeometry(...p.size, 3, p.bevel ?? Math.min(.003, Math.min(...p.size) / 4));
  }
  if (p.shape === 'pad') {
    const trims = (p.trims ?? []).map(t => trimGeometry(p.size, Math.max(p.radius ?? .02, p.corner ?? 0), t, p.seed));
    return mergeGeometries([padGeometry(p, detail), ...trims]);
  }
  if (p.shape === 'pillow') return p.seam ? merge(pillowGeometry(p, detail), pillowSeam(p, p.seam)) : pillowGeometry(p, detail);
  if (p.shape === 'lathe') return new LatheGeometry(p.profile.map(q => new Vector2(...q)), 48);
  if (p.shape === 'leg') return legGeometry(p.from, p.to, p.radius, p.tip, p.section);
  if (p.shape === 'slab') return slabGeometry(p);
  if (p.shape === 'panel') return panelGeometries(p);
  if (p.shape === 'arc') return arcGeometry(p, detail);
  if (p.shape === 'spokes') {
    const rim = b.rims![p.rim];
    return mergeGeometries(Array.from({ length: p.count }, (_, i) => {
      const a = i / p.count * Math.PI * 2, end = rimPoint(rim, a);
      const ring = (q: { r: number; y: number }) => new Vector3(Math.cos(a) * q.r, q.y, Math.sin(a) * q.r);
      return new TubeGeometry(new QuadraticBezierCurve3(ring(p.hub), ring(p.bend), end), Math.round(16 * detail), p.radius, 6);
    }));
  }
  const closed = p.shape === 'hoop';
  const points = p.shape === 'hoop'
    ? Array.from({ length: 96 }, (_, i) => rimPoint(b.rims![p.rim], i / 96 * Math.PI * 2))
    : p.path.map(q => new Vector3(...q));
  const bent = p.shape === 'tube' && p.corner !== undefined;
  const curve: Curve<Vector3> = bent ? bentPath(points, p.corner!) : new CatmullRomCurve3(points, closed);
  const segments = closed ? 240 : bent ? Math.min(400, Math.max(16, Math.round(curve.getLength() / .008))) : Math.max(2, points.length * 6);
  const geo = new TubeGeometry(curve, segments, p.radius, 10, closed);
  const wrap = b.finishes[p.finish].wrap;
  if (wrap) {
    // Eight strips per texture. A whole number of repeats hides the join.
    const repeats = Math.max(1, Math.round(curve.getLength() / wrap / 8)), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeats);
  }
  return geo;
}

/** Where the copies of a part go, the original first. */
function copies(p: Part) {
  const row: Matrix4[] = [];
  const r = p.repeat;
  for (let i = 0; i < (r?.count ?? 1); i++) {
    const m = new Matrix4();
    if (r?.step) m.makeTranslation(r.step[0] * i, r.step[1] * i, r.step[2] * i);
    else if (r?.angle !== undefined) {
      const [x, z] = r.center ?? [0, 0];
      // From +X towards +Z, like rims, which is a negative turn about Y.
      m.makeTranslation(x, 0, z).multiply(new Matrix4().makeRotationY(-r.angle * rad * i)).multiply(new Matrix4().makeTranslation(-x, 0, -z));
    }
    row.push(m);
  }
  const flips: [number, number][] = [[1, 1]];
  if (p.mirror?.includes('x')) flips.push([-1, 1]);
  if (p.mirror?.includes('z')) flips.push(...flips.map(([x]) => [x, -1] as [number, number]));
  return flips.flatMap(([x, z]) => row.map(m => new Matrix4().makeScale(x, 1, z).multiply(m)));
}

/** Reflections turn triangles inside out; turn them back. */
function rewind(geo: BufferGeometry) {
  if (geo.index) {
    const a = geo.index.array;
    for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
    return;
  }
  for (const attribute of Object.values(geo.attributes)) {
    const a = attribute.array, n = attribute.itemSize;
    for (let i = 0; i < attribute.count; i += 3) for (let k = 0; k < n; k++) {
      const j = (i + 1) * n + k, l = (i + 2) * n + k;
      [a[j], a[l]] = [a[l], a[j]];
    }
  }
}

const triangleCount = (geo: BufferGeometry) => (geo.index?.count ?? geo.attributes.position.count) / 3;

function assemble(input: Blueprint, materials: Map<string, Material>, surfaces: Partial<Record<string, Material>>, detail: number) {
  const meshes: { mesh: Mesh; part: Part }[] = [];
  let triangles = 0;
  for (const p of input.parts) {
    const finish = input.finishes[p.finish];
    const surface = finish.surface && Object.hasOwn(surfaces, p.finish) ? surfaces[p.finish] : undefined;
    const mapped = (geo: BufferGeometry) => {
      if (!surface) return geo;
      const holder = new Mesh(geo);
      projectUV(holder, finish.weave ?? surface.userData.metres, { grain: finish.surface !== 'linen' });
      return holder.geometry;
    };
    const made = geometry(p, input, detail);
    const mesh = new Mesh(Array.isArray(made) ? mergeGeometries(made.map(mapped)) : mapped(made), materials.get(p.finish));
    mesh.name = p.shape;
    if ('at' in p && p.at) mesh.position.fromArray(p.at);
    if ('turn' in p && p.turn) mesh.rotation.set(p.turn[0] * rad, p.turn[1] * rad, p.turn[2] * rad, 'YXZ');
    const places = copies(p);
    triangles += triangleCount(mesh.geometry) * places.length;
    if (triangles > MAX_TRIANGLES) return { meshes, triangles };
    mesh.updateMatrix();
    meshes.push({ mesh, part: p });
    for (const place of places.slice(1)) {
      // The copy keeps its own centre, so that its turn and mirroring are baked into the shape.
      const m = place.multiply(mesh.matrix), at = new Vector3().setFromMatrixPosition(m);
      const geo = mesh.geometry.clone().applyMatrix4(m.clone().setPosition(0, 0, 0));
      if (m.determinant() < 0) rewind(geo);
      const copy = new Mesh(geo, mesh.material);
      copy.name = p.shape;
      copy.position.copy(at);
      meshes.push({ mesh: copy, part: p });
    }
  }
  return { meshes, triangles };
}

/** Build the model and measure it, so a wrong size is caught before it is placed.
 * `surfaces` holds loaded materials by finish id. Without them finishes are plain colours. */
export function buildBlueprint(
  input: unknown, surfaces: Partial<Record<string, Material>> = {}, { occlusion = true, detail = 1 }: { occlusion?: boolean; /** Below 1, coarser cushions. */ detail?: number } = {}
) {
  assertBlueprint(input);
  const group = new Group(), sized = new Box3(), whole = new Box3();
  group.name = input.name;
  const materials = new Map(Object.entries(input.finishes).map(([id, f]) =>
    [id, (Object.hasOwn(surfaces, id) ? surfaces[id] : undefined) ?? material(f)]));
  // Cushions are dense meshes; a piece with many of them gets coarser ones.
  let built = assemble(input, materials, surfaces, detail);
  for (const less of [.65, .45]) if (built.triangles > MAX_TRIANGLES) built = assemble(input, materials, surfaces, Math.min(detail, less));
  if (built.triangles > MAX_TRIANGLES) {
    throw new BlueprintError(`Invalid blueprint: more than ${MAX_TRIANGLES} triangles; use fewer cushions, repeats or spokes`);
  }
  const soft: Mesh[] = [], solid: Mesh[] = [];
  for (const { mesh, part } of built.meshes) {
    const m = mesh.material as MeshStandardMaterial;
    mesh.receiveShadow = true;
    mesh.castShadow = !m.transparent;
    mesh.userData.sized = part.sized !== false;
    group.add(mesh);
    if (!m.transparent && !input.finishes[part.finish].glow) {
      solid.push(mesh);
      if (part.shape === 'pad' || part.shape === 'pillow' || part.shape === 'arc') soft.push(mesh);
    }
    whole.expandByObject(mesh, true);
    if (part.sized !== false) sized.expandByObject(mesh, true);
  }
  const measured = sized.getSize(new Vector3()).toArray() as Vec3;
  if (!measured.every(Number.isFinite)) throw new BlueprintError('Invalid blueprint: it has no finite size');
  const error = Math.max(...measured.map((v, i) => Math.abs(v - input.size[i])));
  // How far the piece sits from where it belongs: off centre, or off the floor or ceiling (cables included).
  const origin: Vec3 = [(sized.min.x + sized.max.x) / 2, input.mount === 'floor' ? whole.min.y : whole.max.y, (sized.min.z + sized.max.z) / 2];
  if (occlusion) bakeOcclusion(soft, solid, input.mount === 'floor');
  return { group, measured, error, origin, triangles: built.triangles };
}
