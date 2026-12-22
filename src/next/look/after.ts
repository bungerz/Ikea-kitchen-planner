import {
  BoxGeometry, Color, DoubleSide, Group, Material, Mesh, MeshStandardMaterial, PCFSoftShadowMap,
  PlaneGeometry, PMREMGenerator, Scene, Vector3
} from 'three';
import type { DirectionalLight, PerspectiveCamera, WebGLRenderer, WebGLRenderTarget } from 'three';
import { SOFA_FABRICS, WOOD_FINISHES } from '../../catalogs/materials.js';
import { IKEA_SOFAS } from '../../catalogs/furniture.js';
import { DynamicSkyIBL } from '../../core/ibl.js';
import { collectOccluders, computeDaylight, type Bounds, type Sky } from './daylight';
import { RoomLight } from './roomLight';
import { StillRenderer } from './stillRenderer';
import { projectUV, resurface, scanned } from './surfaces';
import { buildSofa } from './sofa';
import { celestinSofa, diningPendant, furnishedCorner } from './models';

// Séjour and kitchen, wall face to wall face.
const ROOM: Bounds = { min: [.26, 0, 3.12], max: [5.49, 2.5, 8.56] };
const NEARBY: Bounds = { min: [-3, -1, 0], max: [8, 5.5, 13] };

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

export async function improve({ renderer, scene, camera, sun, sunData, parts, state }: {
  renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; sun: DirectionalLight; sunData: any;
  parts: any; state: any;
}) {
  const { apartmentShell, kitchenBuilder, movableGroup, fixturesGroup, exterior } = parts;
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
  const isWood = (m: Material) => m === walnut || m === oak;

  /* ---- Surfaces ---- */
  apartmentShell.root.traverse((m: Mesh) => {
    if (m.name !== 'floor-4880309') return;
    projectWorld(m, tile);
  });
  resurface(kitchenBuilder.claustraGroup, () => oak, isWood);
  const fabricTints = new Map<Material, Material>();
  for (const item of movableGroup.children) {
    const design = state.items.find((i: any) => i.uid === item.userData.uid);
    if (design?.room !== 'sejour' || design.kind === 'sofa' || design.kind === 'plant') continue;
    resurface(item, (_mesh, m) => {
      const std = m as MeshStandardMaterial;
      if (std.metalness > .2 || !std.map) return undefined;
      if (design.kind === 'rug') return rug;
      if ((std as any).isMeshPhysicalMaterial) return fabricTints.get(m) ?? (fabricTints.set(m, seat), seat);
      return design.finish === 'walnut' ? walnut : design.finish === 'oak' ? oak : undefined;
    }, isWood);
  }

  const design = state.items.find((i: any) => i.kind === 'sofa' && i.room === 'sejour');
  const model = IKEA_SOFAS.find((s: any) => s.id === design.modelId)!;
  const old = movableGroup.children.find((g: Group) => g.userData.uid === design.uid);
  const sofa = buildSofa(model as any, design.chaise, linen, accent);
  sofa.traverse(o => {
    const m = o as Mesh;
    if (m.isMesh && (m.material === linen || m.material === accent)) projectUV(m, .27);
  });
  sofa.position.copy(old.position); sofa.rotation.copy(old.rotation);
  sofa.userData = old.userData;
  movableGroup.remove(old); movableGroup.add(sofa);

  /* ---- Kitchen: matt lacquer with a fine texture, a real wall behind the sink ---- */
  apartmentShell.root.traverse((o: Mesh) => {
    // The framed picture was placed on what is now the splashback.
    if (o.isMesh && (o.geometry as BoxGeometry).parameters?.width === .56 && o.parent) o.parent.visible = false;
  });

  // White fillers where the frames leave a step or gap.
  const white = new MeshStandardMaterial({ color: '#F4F3EF', roughness: .62 });
  const filler = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d), white);
    m.position.set(x, y, z);
    kitchenBuilder.root.add(m);
  };
  filler(.6, .024, .014, 4.67, .892, 3.715);     // Under the oven
  filler(.014, .92, .16, 5.105, 1.94, 5.28);     // Beside the last wall unit
  filler(.014, .78, .18, 4.892, .47, 4.69);      // Base corner

  // Printed hob zones, not lights.
  kitchenBuilder.appliances.traverse((o: Mesh) => {
    if ((o.material as any)?.isMeshBasicMaterial) o.material = new MeshStandardMaterial({ color: '#6E7278', roughness: .4 });
  });

  /* ---- Sheer curtains as continuous pleats ---- */
  const sheer = new MeshStandardMaterial({ color: '#f4efe6', roughness: 1, transparent: true, opacity: .86, side: DoubleSide });
  const curtains = new Group();
  for (const [x, z, turn] of [[.42, 6.06, 1], [.42, 7.74, 1], [.72, 8.40, 0], [4.9, 8.40, 0]] as const) {
    const c = curtain(.46, 2.36, 6, sheer);
    c.position.set(x, 1.22, z);
    c.rotation.y = turn * Math.PI / 2;
    curtains.add(c);
  }
  apartmentShell.curtainGroup.traverse((o: Mesh) => {
    if (o.isMesh && (o.material as Material).transparent) o.visible = false;
  });
  scene.add(curtains);

  const furnished = await furnishedCorner(movableGroup);
  const pendant = diningPendant(fixturesGroup);
  const newSofa = await celestinSofa(movableGroup);
  scene.add(furnished.pieces, pendant.group, newSofa.group);

  // The storey above. Without it the sun slips in along the top of the walls.
  const slab = new Mesh(new BoxGeometry(11.6, .2, 11.4), new MeshStandardMaterial({ color: '#ddd' }));
  slab.position.set(5.7, 2.612, 5.6);
  slab.castShadow = true;
  apartmentShell.ceilingGroup.add(slab);

  // Anything left out of the shadow pass would be lit through walls.
  for (const root of [apartmentShell.root, apartmentShell.ceilingGroup, kitchenBuilder.root, movableGroup, fixturesGroup, curtains]) {
    root.traverse((o: Mesh) => {
      if (!o.isMesh) return;
      const m = o.material as Material;
      o.receiveShadow = true;
      if (!m.transparent) o.castShadow = true;
    });
  }

  /* ---- Light. Units: the sky is about 1, so the sun is far brighter. ---- */
  parts.hemiLight.intensity = parts.fillLight.intensity = 0;
  const sky: Sky = {
    zenith: sunData.skyZenith.clone().lerp(new Color('#ffffff'), .25), horizon: sunData.skyHorizon.clone(),
    ground: new Color('#8f8b7c').multiplyScalar(.75), sunDir: sunData.dir.clone().normalize(),
    sun: sunData.sunColor.clone().multiplyScalar(11)
  };
  sun.color.copy(sunData.sunColor); sun.intensity = 11;
  sun.target.position.set(2.9, 1, 5.9);
  sun.position.copy(sun.target.position).addScaledVector(sky.sunDir, 18);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -5.2; cam.right = cam.top = 5.2; cam.near = 4; cam.far = 32;
  cam.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.map?.dispose(); (sun.shadow as any).map = null;
  sun.shadow.bias = -.0002; sun.shadow.normalBias = .012; sun.shadow.radius = 1.5;
  renderer.shadowMap.type = PCFSoftShadowMap;
  scene.updateMatrixWorld(true);

  const roots = [apartmentShell.root, apartmentShell.ceilingGroup, kitchenBuilder.root, movableGroup, exterior.group];
  const t0 = performance.now();
  const grid = computeDaylight(collectOccluders(roots, NEARBY), ROOM, sky);
  console.info(`daylight ${Math.round(performance.now() - t0)} ms`, grid.size.join('x'));

  const outside = sky.horizon.clone().multiplyScalar(Math.PI * .7);
  const roomLight = new RoomLight();
  const probe = new Vector3(2.9, 1.45, 5.9);
  roomLight.setGrid(grid, probe, outside);
  // Outdoor surfaces keep the plain sky. The view is held back so windows don't burn out,
  // as a photographer would do by blending two exposures.
  const skyMap = new DynamicSkyIBL(renderer).update(sunData, false, 'high');
  const held = new Set<Material>();
  exterior.group.traverse((o: Mesh) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat() as any[]) {
      if (held.has(m)) continue;
      held.add(m);
      if (m.isMeshStandardMaterial) { m.envMap = skyMap; m.envMapIntensity = .8; }
      m.color?.multiplyScalar(.3);
    }
  });
  // From the living room the slats hide the kitchen, so it gets its own capture point.
  const inKitchen = new Vector3(3.7, 1.35, 4.3);
  roomLight.apply(kitchenBuilder.root, { value: inKitchen });
  for (const root of [apartmentShell.root, apartmentShell.ceilingGroup, movableGroup, fixturesGroup, curtains, furnished.pieces, pendant.group, newSofa.group]) {
    roomLight.apply(root);
  }

  // Auto exposure from the average light in the room.
  const mean = grid.channels[1].reduce((s, v, i) => i % 4 ? s : s + v, 0) / (grid.channels[1].length / 4);
  renderer.toneMappingExposure = Math.min(16, Math.max(1, 3.2 / mean));
  console.info('mean irradiance', mean.toFixed(3), 'exposure', renderer.toneMappingExposure.toFixed(2));

  // Capture reflections twice so the second one contains lit, reflective surfaces.
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = skyMap; scene.environmentIntensity = 1;
  let target: WebGLRenderTarget | null = null;
  for (let i = 0; i < 2; i++) {
    const next = pmrem.fromScene(scene, 0, .05, 60, { position: probe, size: 256 } as never);
    scene.environment = next.texture;
    target?.dispose(); target = next;
  }
  const kitchenView = pmrem.fromScene(scene, 0, .05, 60, { position: inKitchen, size: 256 } as never).texture;
  kitchenBuilder.root.traverse((o: Mesh) => {
    for (const m of [o.material ?? []].flat() as MeshStandardMaterial[]) {
      if (m.isMeshStandardMaterial) { m.envMap = kitchenView; m.needsUpdate = true; }
    }
  });

  const still = new StillRenderer(renderer, scene, camera, sun);
  still.syncSun();
  return { still, showFurniture: furnished.show, showPendant: pendant.show, showSofa: newSofa.show };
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
