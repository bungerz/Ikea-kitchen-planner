import {
  BufferAttribute, BufferGeometry, Color, Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D,
  RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, Vector3
} from 'three';

/* Scanned materials at real scale. See public/textures/LICENSE.txt. */

interface Scan { color?: string; shade?: string; normal: string; rough?: string; metres: number; average: [number, number, number] }

// `average` is the mean linear colour. A "shade" sheet is grey with mean 0.8 and gets tinted.
const SCANS: Record<string, Scan> = {
  walnut: { color: 'walnut_color', normal: 'walnut_normal', rough: 'walnut_rough', metres: 1.8, average: [.17, .085, .047] },
  oak: { color: 'oak_color', normal: 'oak_normal', rough: 'oak_rough', metres: 1.83, average: [.33, .2, .095] },
  linen: { shade: 'linen_shade', normal: 'linen_normal', metres: .27, average: [.8, .8, .8] },
  tile: { shade: 'tile_shade', normal: 'tile_normal', rough: 'tile_rough', metres: 2.4, average: [.78, .78, .78] }
};
export type ScanId = 'walnut' | 'oak' | 'linen' | 'tile';

const loader = new TextureLoader();
const cache = new Map<string, Promise<Texture>>();
function load(name: string, srgb: boolean) {
  if (!cache.has(name)) cache.set(name, loader.loadAsync(`./textures/${name}.jpg`).then(t => {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = SRGBColorSpace;
    return t;
  }));
  return cache.get(name)!;
}

export async function scanned(id: ScanId, { tint = '#ffffff', relief = 1, roughness = 1, sheen = 0 } = {}) {
  const scan = SCANS[id];
  const [map, normalMap, roughnessMap] = await Promise.all([
    load((scan.color ?? scan.shade)!, true), load(scan.normal, false), scan.rough ? load(scan.rough, false) : null]);
  const color = new Color(tint);
  if (scan.shade) color.multiplyScalar(1 / .8);
  const Kind = sheen ? MeshPhysicalMaterial : MeshStandardMaterial;
  const m = new Kind({ map, normalMap, roughnessMap, color, roughness });
  m.normalScale.setScalar(relief);
  if (sheen) Object.assign(m, { sheen, sheenRoughness: .7, sheenColor: new Color(tint) });
  m.userData.averageColor = scan.average;
  m.userData.metres = scan.metres;
  return m;
}

/** Map a texture at real size from the dominant face direction. Wood grain
 * (vertical in the scans) follows the longest side of each part. */
export function projectUV(mesh: Mesh, metres: number, { grain = false, offset = 0 } = {}) {
  const source = mesh.geometry;
  const geo: BufferGeometry = source.index ? source.toNonIndexed() : source.clone();
  geo.computeBoundingBox();
  const size = geo.boundingBox!.getSize(new Vector3());
  const long = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const [nx, ny, nz] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const axis = nx > ny && nx > nz ? 0 : ny > nz ? 1 : 2;
    let [u, v] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1];
    if (grain && u === long) [u, v] = [v, u];
    [a, b, c].forEach((q, k) => {
      uv[(i + k) * 2] = q.getComponent(u) / metres + offset;
      uv[(i + k) * 2 + 1] = q.getComponent(v) / metres + offset * 1.7;
    });
  }
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  mesh.geometry = geo;
}

/** Swap materials under `root`. The choice is made per mesh; undefined keeps the original. */
export function resurface(root: Object3D, choose: (mesh: Mesh, material: Material) => Material | undefined, wood: (m: Material) => boolean) {
  let part = 0;
  root.traverse(o => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const next = choose(mesh, mesh.material);
    if (!next) return;
    projectUV(mesh, next.userData.metres, { grain: wood(next), offset: wood(next) ? (part++ * .37) % 1 : 0 });
    mesh.material = next;
  });
}
