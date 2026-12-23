/* The new look of the séjour and kitchen, shared by the test page and the planner. */
import {
  BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Material, Mesh, MeshStandardMaterial, PlaneGeometry, PMREMGenerator,
  Scene, Vector3
} from 'three';
import type { DirectionalLight, Object3D, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
import { SOFA_FABRICS } from '../../catalogs/materials.js';
import { IKEA_SOFAS } from '../../catalogs/furniture.js';
import type { Bounds, DaylightGrid, Sky } from './daylight';
import { projectUV, resurface, scanned } from './surfaces';
import { buildSofa } from './sofa';
import { ZONES } from './zones';

// Séjour and kitchen, wall face to wall face.
export const ROOM: Bounds = ZONES.living.bounds;
export const NEARBY: Bounds = { min: [-3, -1, 0], max: [8, 5.5, 13] };
/** Where reflections are captured. The slats hide the kitchen from the living room, so it has its own. */
export const PROBE = new Vector3(...ZONES.living.probe);
export const KITCHEN_PROBE = new Vector3(3.7, 1.35, 4.3);

export async function roomSurfaces() {
  const fabric = SOFA_FABRICS.find((f: any) => f.id === 'beige-lin')!;
  const [walnut, oak, linen, accent, seat, tile, rug] = await Promise.all([
    scanned('walnut', { relief: .5, roughness: .95 }), scanned('oak', { relief: .5 }),
    scanned('linen', { tint: fabric.hex, relief: .8, roughness: .95, sheen: .25 }),
    scanned('linen', { tint: '#A88D73', relief: .8, roughness: .95, sheen: .25 }),
    scanned('linen', { tint: '#E2D9CB', relief: .8, roughness: .95, sheen: .2 }),
    scanned('tile', { tint: '#9E968C', relief: .8 }),
    scanned('linen', { tint: '#D9D0C2', relief: 1.6, roughness: 1 })
  ]);
  // The rug is a coarser weave than upholstery.
  rug.userData.metres = .9;
  return { walnut, oak, linen, accent, seat, tile, rug };
}
export type Surfaces = Awaited<ReturnType<typeof roomSurfaces>>;

export function layTiles(apartmentRoot: Object3D, tile: MeshStandardMaterial) {
  apartmentRoot.traverse(o => {
    if (o.name === 'floor-4880309') projectWorld(o as Mesh, tile);
  });
}

/** Oak boards of the bedrooms: each one takes its own piece of the scanned wood. */
export function layBoards(apartmentRoot: Object3D, oak: MeshStandardMaterial) {
  const boards = oak.clone(), joint = new MeshStandardMaterial({ color: '#6b5236', roughness: 1 });
  boards.color.setRGB(1.5, 1.82, 2.7);
  boards.vertexColors = true;
  boards.roughness = .8;
  const floors: Mesh[] = [];
  apartmentRoot.traverse(o => { if (o.name === 'floor-EL2970') floors.push(o as Mesh); });
  const [width, length, gap] = [.192, 1.286, .0012], random = (n: number) => { const s = Math.sin(n * 91.7) * 43758.5; return s - Math.floor(s); };
  for (const floor of floors) {
    const { width: w, depth: d } = (floor.geometry as BoxGeometry).parameters;
    // Boards run towards the window.
    const alongX = w > d, long = alongX ? w : d, wide = alongX ? d : w;
    const position: number[] = [], uv: number[] = [], color: number[] = [], normal: number[] = [];
    for (let row = 0, seed = 1; row * width < wide; row++) {
      for (let start = -random(row + 7) * length; start < long; start += length, seed++) {
        const a0 = Math.max(0, start) + gap / 2, a1 = Math.min(long, start + length) - gap / 2;
        const b0 = row * width + gap / 2, b1 = Math.min(wide, (row + 1) * width) - gap / 2;
        if (a1 - a0 < .01 || b1 - b0 < .005) continue;
        const u = random(seed), v = random(seed + 500), tone = .90 + .16 * random(seed + 900);
        const corner = (a: number, b: number) => {
          position.push(...(alongX ? [a - w / 2, .0004, b - d / 2] : [b - w / 2, .0004, a - d / 2]));
          uv.push(u + (b - b0) / oak.userData.metres, v + (a - a0) / oak.userData.metres);
          color.push(tone, tone, tone);
          normal.push(0, 1, 0);
        };
        const quad = [[a0, b0], [a0, b1], [a1, b1], [a0, b0], [a1, b1], [a1, b0]];
        for (const [a, b] of alongX ? quad : quad.reverse()) corner(a, b);
      }
    }
    const geo = new BufferGeometry();
    for (const [name, list, n] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]] as const) {
      geo.setAttribute(name, new Float32BufferAttribute(list, n));
    }
    const top = new Mesh(geo, boards);
    top.position.set(floor.position.x, floor.position.y + .07, floor.position.z);
    top.name = 'boards';
    floor.material = joint;
    floor.parent!.add(top);
  }
}

function projectWorld(mesh: Mesh, material: MeshStandardMaterial) {
  const geo = mesh.geometry, p = geo.attributes.position, uv = geo.attributes.uv;
  mesh.updateWorldMatrix(true, false);
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
    // Joints line up with the kitchen's north-west corner.
    uv.setXY(i, (v.x - .26) / material.userData.metres, -(v.z - 3.12) / material.userData.metres);
  }
  uv.needsUpdate = true;
  mesh.material = material;
}

/** Sofa, coffee table, rug and wood furniture of the séjour get scanned surfaces. */
export function resurfaceItem(group: Object3D, design: { kind: string; finish?: string },
  { walnut, oak, seat, rug }: Surfaces) {
  const isWood = (m: Material) => m === walnut || m === oak;
  resurface(group, (_mesh, m) => {
    const std = m as MeshStandardMaterial;
    if (std.metalness > .2 || !std.map) return undefined;
    if (design.kind === 'rug') return rug;
    if ((std as any).isMeshPhysicalMaterial) return seat;
    return design.finish === 'walnut' ? walnut : design.finish === 'oak' ? oak : undefined;
  }, isWood);
}

export function sofaModel(design: { modelId?: string; chaise?: string }, { linen, accent }: Surfaces) {
  const model = IKEA_SOFAS.find((s: any) => s.id === design.modelId)!;
  const sofa = buildSofa(model as any, design.chaise, linen, accent);
  sofa.traverse(o => {
    const m = o as Mesh;
    if (m.isMesh && (m.material === linen || m.material === accent)) projectUV(m, .27);
  });
  return sofa;
}

export function woodClaustra(claustraGroup: Object3D, wood: MeshStandardMaterial) {
  resurface(claustraGroup, () => wood, m => m === wood);
}

/** Changes to the fixed room that only need doing once. */
export function dressFixedRoom(apartmentRoot: Object3D, oak: MeshStandardMaterial) {
  resurface(apartmentRoot, mesh => mesh.name === 'wc-cabinet' || mesh.parent?.name === 'architectural-baseboards'
    && !!(mesh.material as MeshStandardMaterial).map ? oak : undefined, () => true);
  apartmentRoot.traverse(o => {
    // The framed picture was placed on what is now the splashback.
    const mesh = o as Mesh;
    if (mesh.isMesh && (mesh.geometry as BoxGeometry).parameters?.width === .56 && o.parent) o.parent.visible = false;
  });
}

function curtain(width: number, height: number, folds: number, material: Material) {
  const geo = new PlaneGeometry(width, height, folds * 10, 6);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / width + .5, v = .5 - p.getY(i) / height;
    const phase = u * folds * Math.PI * 2 + .5 * Math.sin(u * 9);
    p.setZ(i, (.022 + .014 * v) * Math.sin(phase) + .008 * Math.sin(phase * 2 + v * 2));
    p.setX(i, p.getX(i) + .010 * Math.sin(phase * 2) * v);
  }
  geo.computeVertexNormals();
  return new Mesh(geo, material);
}

/** Sheer curtains as continuous pleats, in place of the flat ones. */
export function pleatedCurtains(oldCurtains: Object3D) {
  const sheer = new MeshStandardMaterial({ color: '#f4efe6', roughness: 1, transparent: true, opacity: .86, side: DoubleSide });
  const curtains = new Group();
  for (const [x, z, turn] of [[.42, 6.06, 1], [.42, 7.74, 1], [.72, 8.40, 0], [4.9, 8.40, 0]] as const) {
    const c = curtain(.46, 2.36, 6, sheer);
    c.position.set(x, 1.22, z);
    c.rotation.y = turn * Math.PI / 2;
    curtains.add(c);
  }
  oldCurtains.traverse(o => {
    const mesh = o as Mesh;
    if (mesh.isMesh && (mesh.material as Material).transparent) o.visible = false;
  });
  return curtains;
}

/** The storey above. Without it the sun slips in along the top of the walls. */
export function upperSlab() {
  const slab = new Mesh(new BoxGeometry(11.6, .2, 11.4), new MeshStandardMaterial({ color: '#ddd' }));
  slab.position.set(5.7, 2.612, 5.6);
  slab.castShadow = true;
  return slab;
}

/** Anything left out of the shadow pass would be lit through walls. */
export function shadowFlags(roots: Object3D[]) {
  for (const root of roots) {
    root.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      if (!(mesh.material as Material).transparent) mesh.castShadow = true;
    });
  }
}

/** Units: the sky is about 1, so the sun is far brighter. */
export function roomSky(sunData: any): Sky {
  return {
    zenith: sunData.skyZenith.clone().lerp(new Color('#ffffff'), .25), horizon: sunData.skyHorizon.clone(),
    ground: new Color('#8f8b7c').multiplyScalar(.75), sunDir: sunData.dir.clone().normalize(),
    sun: sunData.sunColor.clone().multiplyScalar(11)
  };
}

export const outsideLight = (sky: Sky) => sky.horizon.clone().multiplyScalar(Math.PI * .7);

/** Point the shadow-casting sun at a square of `half` metres around `centre`. */
export function aimSun(sun: DirectionalLight, direction: Vector3, centre: Vector3, half: number) {
  sun.target.position.copy(centre);
  sun.position.copy(centre).addScaledVector(direction, 18);
  sun.target.updateMatrixWorld();
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 4; cam.far = 32 + half - 5.2;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -.0002; sun.shadow.normalBias = .012; sun.shadow.radius = 1.5;
}

/** Outdoor surfaces keep the plain sky. The view is held back so windows don't burn
 * out, as a photographer would do by blending two exposures. */
export function holdExterior(root: Object3D, skyMap: Texture | null, dim = .3) {
  const held = new Set<Material>();
  root.traverse(o => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of [mesh.material].flat() as any[]) {
      if (held.has(m)) continue;
      held.add(m);
      if (m.isMeshStandardMaterial) { m.envMap = skyMap; m.envMapIntensity = .8; }
      if (m.color) m.color.copy(m.userData.fullColor ??= m.color.clone()).multiplyScalar(dim);
    }
  });
}

/** Mean light in the room, per colour. */
export function meanLight(grid: DaylightGrid): [number, number, number] {
  return grid.channels.map(c => c.reduce((s, v, i) => i % 4 ? s : s + v, 0) / (c.length / 4)) as [number, number, number];
}

/** Auto exposure from the average light in the room. */
export const exposureFor = (grid: DaylightGrid) => Math.min(16, Math.max(1, 3.2 / meanLight(grid)[1]));

/** Capture reflections of the lit room. */
export function captureRoom(pmrem: PMREMGenerator, scene: Scene, position: Vector3): WebGLRenderTarget {
  return pmrem.fromScene(scene, 0, .05, 60, { position, size: 256 } as never);
}

export function newCapture(renderer: WebGLRenderer) {
  return new PMREMGenerator(renderer);
}
