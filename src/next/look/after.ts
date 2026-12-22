import { Mesh, MeshStandardMaterial, PCFSoftShadowMap, Scene } from 'three';
import type { DirectionalLight, Group, PerspectiveCamera, WebGLRenderer, WebGLRenderTarget } from 'three';
import { DynamicSkyIBL } from '../../core/ibl.js';
import { collectOccluders, computeDaylight } from './daylight';
import { RoomLight } from './roomLight';
import { StillRenderer } from './stillRenderer';
import { celestinSofa, diningPendant, furnishedCorner } from './models';
import {
  KITCHEN_PROBE, NEARBY, PROBE, ROOM, aimSun, captureRoom, dressFixedRoom, exposureFor, holdExterior, layTiles,
  meanLight, newCapture, outsideLight, pleatedCurtains, resurfaceItem, roomSky, roomSurfaces, shadowFlags, sofaModel,
  upperSlab, woodClaustra
} from './room';

export async function improve({ renderer, scene, camera, sun, sunData, parts, state }: {
  renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; sun: DirectionalLight; sunData: any;
  parts: any; state: any;
}) {
  const { apartmentShell, kitchenBuilder, movableGroup, fixturesGroup, exterior } = parts;
  const surfaces = await roomSurfaces();

  /* ---- Surfaces ---- */
  layTiles(apartmentShell.root, surfaces.tile);
  woodClaustra(kitchenBuilder.claustraGroup, surfaces.oak);
  for (const item of movableGroup.children) {
    const design = state.items.find((i: any) => i.uid === item.userData.uid);
    if (design?.room !== 'sejour' || design.kind === 'sofa' || design.kind === 'plant') continue;
    resurfaceItem(item, design, surfaces);
  }

  const design = state.items.find((i: any) => i.kind === 'sofa' && i.room === 'sejour');
  const old = movableGroup.children.find((g: Group) => g.userData.uid === design.uid);
  const sofa = sofaModel(design, surfaces);
  sofa.position.copy(old.position); sofa.rotation.copy(old.rotation);
  sofa.userData = old.userData;
  movableGroup.remove(old); movableGroup.add(sofa);

  /* ---- Kitchen: matt lacquer with a fine texture, a real wall behind the sink ---- */
  dressFixedRoom(apartmentShell.root, kitchenBuilder);

  const curtains = pleatedCurtains(apartmentShell.curtainGroup);
  scene.add(curtains);

  const furnished = await furnishedCorner(movableGroup);
  const pendant = diningPendant(fixturesGroup);
  const newSofa = await celestinSofa(movableGroup);
  scene.add(furnished.pieces, pendant.group, newSofa.group);

  apartmentShell.ceilingGroup.add(upperSlab());
  shadowFlags([apartmentShell.root, apartmentShell.ceilingGroup, kitchenBuilder.root, movableGroup, fixturesGroup, curtains]);

  /* ---- Light ---- */
  parts.hemiLight.intensity = parts.fillLight.intensity = 0;
  const sky = roomSky(sunData);
  sun.color.copy(sunData.sunColor); sun.intensity = 11;
  aimSun(sun, sky.sunDir, PROBE.clone().setY(1), 5.2);
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.map?.dispose(); (sun.shadow as any).map = null;
  renderer.shadowMap.type = PCFSoftShadowMap;
  scene.updateMatrixWorld(true);

  const roots = [apartmentShell.root, apartmentShell.ceilingGroup, kitchenBuilder.root, movableGroup, exterior.group];
  const t0 = performance.now();
  const grid = computeDaylight(collectOccluders(roots, NEARBY), ROOM, sky);
  console.info(`daylight ${Math.round(performance.now() - t0)} ms`, grid.size.join('x'));

  const roomLight = new RoomLight();
  roomLight.setGrid(grid, PROBE, outsideLight(sky));
  const skyMap = new DynamicSkyIBL(renderer).update(sunData, false, 'high');
  holdExterior(exterior.group, skyMap);
  roomLight.apply(kitchenBuilder.root, { value: KITCHEN_PROBE });
  for (const root of [apartmentShell.root, apartmentShell.ceilingGroup, movableGroup, fixturesGroup, curtains, furnished.pieces, pendant.group, newSofa.group]) {
    roomLight.apply(root);
  }

  renderer.toneMappingExposure = exposureFor(grid);
  console.info('mean irradiance', meanLight(grid)[1].toFixed(3), 'exposure', renderer.toneMappingExposure.toFixed(2));

  // Capture reflections twice so the second one contains lit, reflective surfaces.
  const pmrem = newCapture(renderer);
  scene.environment = skyMap; scene.environmentIntensity = 1;
  let target: WebGLRenderTarget | null = null;
  for (let i = 0; i < 2; i++) {
    const next = captureRoom(pmrem, scene, PROBE);
    scene.environment = next.texture;
    target?.dispose(); target = next;
  }
  const kitchenView = captureRoom(pmrem, scene, KITCHEN_PROBE).texture;
  kitchenBuilder.root.traverse((o: Mesh) => {
    for (const m of [o.material ?? []].flat() as MeshStandardMaterial[]) {
      if (m.isMeshStandardMaterial) { m.envMap = kitchenView; m.needsUpdate = true; }
    }
  });

  const still = new StillRenderer(renderer, scene, camera, sun);
  still.syncSun();
  return { still, showFurniture: furnished.show, showPendant: pendant.show, showSofa: newSofa.show };
}
