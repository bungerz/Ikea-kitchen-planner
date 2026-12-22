import { BufferAttribute, BufferGeometry, Color, DoubleSide, Matrix4, Ray, Vector3 } from 'three';
import type { InstancedMesh, Material, Mesh, Object3D } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/* Daylight inside one room, computed on the CPU so it needs no GPU and can be
 * tested in Node. A grid of probes traces rays against the room once, then
 * reuses those hits for several light bounces. Each probe stores a first-order
 * description of the light arriving from every direction. */

export interface Bounds { min: [number, number, number]; max: [number, number, number] }

export interface Sky {
  zenith: Color;
  horizon: Color;
  /** Radiance seen when looking below the horizon. */
  ground: Color;
  sunDir: Vector3;
  /** Irradiance on a surface facing the sun. */
  sun: Color;
}

export interface DaylightGrid {
  bounds: Bounds;
  size: [number, number, number];
  /** Per channel r, g, b: 4 floats per probe, mean irradiance then its direction. */
  channels: [Float32Array, Float32Array, Float32Array];
}

export interface Occluders { bvh: MeshBVH; geometry: BufferGeometry; albedo: Float32Array }

const white = [1, 1, 1];

function materialAlbedo(material: Material): number[] {
  const m = material as Material & { color?: Color };
  const c = m.color ?? { r: .5, g: .5, b: .5 };
  // Textured materials record their average colour because pixels are not read here.
  const t: number[] = m.userData.averageColor ?? white;
  return [c.r * t[0], c.g * t[1], c.b * t[2]].map(v => Math.min(.92, v));
}

export function collectOccluders(roots: Object3D[], clip: Bounds): Occluders {
  const positions: number[] = [], albedo: number[] = [];
  const v = [new Vector3(), new Vector3(), new Vector3()];
  const world = new Matrix4(), instance = new Matrix4();

  function add(mesh: Mesh, matrix: Matrix4) {
    const { index, attributes, groups } = mesh.geometry;
    const pos = attributes.position;
    const count = index ? index.count : pos.count;
    const mats = Array.isArray(mesh.material) ? mesh.material : null;
    let color = materialAlbedo(mats ? mats[0] : mesh.material as Material);
    for (let i = 0; i < count; i += 3) {
      if (mats) {
        const g = groups.find(x => i >= x.start && i < x.start + x.count);
        color = materialAlbedo(mats[g?.materialIndex ?? 0]);
      }
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(matrix);
      let outside = false;
      for (let a = 0; a < 3 && !outside; a++) {
        const p = v.map(q => q.getComponent(a));
        outside = Math.max(...p) < clip.min[a] || Math.min(...p) > clip.max[a];
      }
      if (outside) continue;
      for (const q of v) positions.push(q.x, q.y, q.z);
      albedo.push(...color);
    }
  }

  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverseVisible(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || mesh.userData.ignoreDaylight) return;
      const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material;
      // Glass and sheer curtains let daylight through.
      if (material.transparent || !(material as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial) return;
      if ((mesh as InstancedMesh).isInstancedMesh) {
        const batch = mesh as InstancedMesh;
        for (let i = 0; i < batch.count; i++) {
          batch.getMatrixAt(i, instance);
          add(mesh, world.multiplyMatrices(mesh.matrixWorld, instance));
        }
      } else add(mesh, mesh.matrixWorld);
    });
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  // Indirect mode keeps triangle order, so face indices still match the albedo list.
  const bvh = new MeshBVH(geometry, { indirect: true });
  return { bvh, geometry, albedo: new Float32Array(albedo) };
}

export function skyRadiance(sky: Sky, d: Vector3, out: number[]) {
  if (d.y < 0) { out[0] = sky.ground.r; out[1] = sky.ground.g; out[2] = sky.ground.b; return; }
  const t = Math.pow(d.y, .55);
  out[0] = sky.horizon.r + (sky.zenith.r - sky.horizon.r) * t;
  out[1] = sky.horizon.g + (sky.zenith.g - sky.horizon.g) * t;
  out[2] = sky.horizon.b + (sky.zenith.b - sky.horizon.b) * t;
}

/** Irradiance from the first-order data. Uses the non-linear fit from Geomerics,
 * which stays positive when light comes mostly from one side. Matches the shader. */
export function evaluate(mean: number, bx: number, by: number, bz: number, n: { x: number; y: number; z: number }) {
  if (mean <= 1e-6) return 0;
  const len = Math.hypot(bx, by, bz) / 2;
  const ratio = Math.min(.98, len / mean);
  const q = len > 1e-9 ? .5 * (1 + (bx * n.x + by * n.y + bz * n.z) / (2 * len)) : .5;
  const p = 1 + 2 * ratio, a = (1 - ratio) / (1 + ratio);
  return mean * (a + (1 - a) * (p + 1) * Math.pow(Math.max(0, q), p));
}

const wrap = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));

export function sampleGrid(grid: DaylightGrid, p: Vector3, n: Vector3, out: number[]) {
  const { bounds, size, channels } = grid;
  const f = [p.x, p.y, p.z].map((x, a) =>
    Math.max(0, Math.min(size[a] - 1, (x - bounds.min[a]) / (bounds.max[a] - bounds.min[a]) * size[a] - .5)));
  const c = f.map(Math.floor), t = f.map((x, a) => x - c[a]);
  for (let ch = 0; ch < 3; ch++) {
    const s = [0, 0, 0, 0];
    for (let k = 0; k < 8; k++) {
      const o = [k & 1, k >> 1 & 1, k >> 2];
      let w = 1;
      for (let a = 0; a < 3; a++) w *= o[a] ? t[a] : 1 - t[a];
      if (!w) continue;
      const at = 4 * (wrap(c[0] + o[0], size[0]) + size[0] * (wrap(c[1] + o[1], size[1]) + size[1] * wrap(c[2] + o[2], size[2])));
      for (let i = 0; i < 4; i++) s[i] += w * channels[ch][at + i];
    }
    out[ch] = evaluate(s[0], s[1], s[2], s[3], n);
  }
}

export interface DaylightOptions { cell?: number; rays?: number; bounces?: number }

export function computeDaylight(occluders: Occluders, bounds: Bounds, sky: Sky,
  { cell = .4, rays = 320, bounces = 4 }: DaylightOptions = {}): DaylightGrid {
  const size = bounds.min.map((lo, a) => Math.max(2, Math.round((bounds.max[a] - lo) / cell))) as [number, number, number];
  const probes = size[0] * size[1] * size[2];
  const { bvh, albedo } = occluders;
  const pos = occluders.geometry.attributes.position as BufferAttribute;

  const dirs = Array.from({ length: rays }, (_, i) => {
    const y = 1 - 2 * (i + .5) / rays, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
    return new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  });

  // First hits, sun visibility and surface normals never change between bounces.
  const face = new Int32Array(probes * rays).fill(-1);
  const hitPoint = new Float32Array(probes * rays * 3), hitNormal = new Float32Array(probes * rays * 3);
  const sunCos = new Float32Array(probes * rays);
  const valid = new Uint8Array(probes);
  const ray = new Ray(), sunRay = new Ray(new Vector3(), sky.sunDir);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  const origin = (i: number, target: Vector3) => target.set(
    ...([i % size[0], Math.floor(i / size[0]) % size[1], Math.floor(i / (size[0] * size[1]))]
      .map((v, k) => bounds.min[k] + (v + .5) / size[k] * (bounds.max[k] - bounds.min[k])) as [number, number, number]));

  for (let i = 0; i < probes; i++) {
    origin(i, ray.origin);
    let behind = 0;
    for (let r = 0; r < rays; r++) {
      ray.direction.copy(dirs[r]);
      const hit = bvh.raycastFirst(ray, DoubleSide);
      if (!hit) continue;
      const at = i * rays + r, f = hit.faceIndex!;
      a.fromBufferAttribute(pos, f * 3); b.fromBufferAttribute(pos, f * 3 + 1); c.fromBufferAttribute(pos, f * 3 + 2);
      n.subVectors(b, a).cross(c.sub(a)).normalize();
      if (n.dot(ray.direction) > 0) { n.negate(); if (hit.distance < 1.2) behind++; }
      face[at] = f;
      hit.point.toArray(hitPoint, at * 3); n.toArray(hitNormal, at * 3);
      const cos = n.dot(sky.sunDir);
      if (cos > 0) {
        sunRay.origin.copy(hit.point).addScaledVector(n, .004);
        if (!bvh.raycastFirst(sunRay, DoubleSide)) sunCos[at] = cos;
      }
    }
    // Mostly seeing the inside of surfaces means the probe sits in a cabinet or wall.
    valid[i] = behind < rays * .2 ? 1 : 0;
  }

  const make = () => [0, 0, 0].map(() => new Float32Array(probes * 4)) as DaylightGrid['channels'];
  let grid: DaylightGrid = { bounds, size, channels: make() };
  const point = new Vector3(), bounced = [0, 0, 0], radiance = [0, 0, 0];
  const sun = [sky.sun.r, sky.sun.g, sky.sun.b];

  for (let bounce = 0; bounce < bounces; bounce++) {
    const next = make();
    for (let i = 0; i < probes; i++) {
      if (!valid[i]) continue;
      for (let r = 0; r < rays; r++) {
        const at = i * rays + r, d = dirs[r];
        if (face[at] < 0) skyRadiance(sky, d, radiance);
        else {
          n.fromArray(hitNormal, at * 3);
          if (bounce) sampleGrid(grid, point.fromArray(hitPoint, at * 3).addScaledVector(n, .12), n, bounced);
          for (let ch = 0; ch < 3; ch++) {
            radiance[ch] = albedo[face[at] * 3 + ch] / Math.PI * (sun[ch] * sunCos[at] + (bounce ? bounced[ch] : 0));
          }
        }
        for (let ch = 0; ch < 3; ch++) {
          // Mean irradiance over all normals is pi times mean radiance. The
          // directional part is scaled so that E(n) = mean + dot(b, n).
          const w = radiance[ch] * Math.PI / rays, o = i * 4, t = next[ch];
          t[o] += w; t[o + 1] += 2 * w * d.x; t[o + 2] += 2 * w * d.y; t[o + 3] += 2 * w * d.z;
        }
      }
    }
    fillInvalid(next, size, valid);
    smooth(next, size);
    grid = { bounds, size, channels: next };
  }
  return grid;
}

/** Copy light into probes that sit inside solids, so interpolation next to a
 * cabinet doesn't pick up black. */
function fillInvalid(channels: Float32Array[], size: number[], valid: Uint8Array) {
  const done = Uint8Array.from(valid);
  for (let pass = 0; pass < 8; pass++) {
    const ready = Uint8Array.from(done);
    let missing = false;
    for (let i = 0; i < done.length; i++) {
      if (done[i]) continue;
      const x = i % size[0], y = Math.floor(i / size[0]) % size[1], z = Math.floor(i / (size[0] * size[1]));
      const near: number[] = [];
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const X = x + dx, Y = y + dy, Z = z + dz;
        if (X < 0 || Y < 0 || Z < 0 || X >= size[0] || Y >= size[1] || Z >= size[2]) continue;
        const j = X + size[0] * (Y + size[1] * Z);
        if (ready[j]) near.push(j);
      }
      if (!near.length) { missing = true; continue; }
      for (const t of channels) for (let k = 0; k < 4; k++) t[i * 4 + k] = near.reduce((s, j) => s + t[j * 4 + k], 0) / near.length;
      done[i] = 1;
    }
    if (!missing) break;
  }
}

/** Small sun patches hit only a few rays per probe. A light blur along each axis
 * hides that noise and stays well below the size of real light changes. */
function smooth(channels: Float32Array[], size: number[]) {
  const stride = [4, size[0] * 4, size[0] * size[1] * 4];
  for (const data of channels) for (let axis = 0; axis < 3; axis++) {
    const src = data.slice();
    for (let i = 0; i < src.length; i++) {
      const at = Math.floor(i / stride[axis]) % size[axis];
      const lo = at > 0 ? src[i - stride[axis]] : src[i], hi = at < size[axis] - 1 ? src[i + stride[axis]] : src[i];
      data[i] = src[i] * .5 + (lo + hi) * .25;
    }
  }
}
