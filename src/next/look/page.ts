import { Color, Vector3 } from 'three';
import type { Object3D } from 'three';
import { DULUX_PAINTS } from '../../catalogs/materials.js';
import { buildFurnitureItemMesh, buildLightFixtures } from '../../builders/furniture3d.js';
import { createDefaultState } from '../../core/designSchema.js';
import { computeAmbillySun } from '../../environment/ambillySun.js';
import { buildCassiopeeEnvironment } from '../../environment/cassiopeeBuilding.js';
import { createRenderer } from '../../render/renderer.js';
import { buildScene } from '../../scene/buildScene.js';
import { improve } from './after';
import type { StillRenderer } from './stillRenderer';

/* Look test: the same room, camera and time of day in the v3 pipeline and in the
 * proposed one. ?mode=before|after, ?view=sejour|cuisine, ?bare=1 for captures. */

const query = new URLSearchParams(location.search);
const mode = query.get('mode') === 'before' ? 'before' : 'after';
const VIEWS: Record<string, [number[], number[], number]> = {
  sejour: [[2.3, 1.55, 8.35], [3.35, 1.0, 4.3], 60],
  cuisine: [[1.75, 1.5, 5.35], [4.6, 1.1, 3.9], 58]
};
const view = VIEWS[query.get('view') ?? ''] ?? VIEWS.sejour;
document.body.classList.toggle('bare', query.has('bare'));
document.querySelector(`nav a[href*="${mode}"]`)?.setAttribute('aria-current', 'page');
const status = document.getElementById('status')!;

async function start() {
  const host = document.getElementById('view')!;
  const { renderer, scene, camera, controls, skyIBL, postPipeline } = createRenderer(host) as any;
  const state = createDefaultState() as any;
  const parts = buildScene(scene, state.kitchen) as any;
  for (const item of state.items) parts.movableGroup.add(buildFurnitureItemMesh(item));
  buildLightFixtures(parts.fixturesGroup, state.roomFixtures, 'morning');
  parts.apartmentShell.ceilingGroup.visible = true;
  for (const id of Object.keys(state.roomPaints)) {
    const paint = DULUX_PAINTS.find((p: any) => p.id === state.roomPaints[id].paintId)!;
    for (const m of Object.values(parts.apartmentShell.roomPaintMaterials[id]) as any[]) {
      m.color.set(paint.hex); m.roughness = paint.roughness;
    }
  }
  const before = new Set(scene.children);
  const exterior = buildCassiopeeEnvironment(scene) as any;
  exterior.group = scene.children.find((c: Object3D) => !before.has(c));
  exterior.setUpperFloorsVisible(true);
  const sunData = computeAmbillySun(state.sunSeason, state.sunHour) as any;
  exterior.updateSky(sunData);
  parts.apartmentShell.studioGroundPlane.visible = false;
  parts.overlays?.group && (parts.overlays.group.visible = false);

  camera.fov = view[2];
  camera.position.set(...view[0] as [number, number, number]);
  controls.target.set(...view[1] as [number, number, number]);
  controls.update();

  let still: StillRenderer | undefined, dirty = true;
  if (mode === 'before') {
    // Same values as applyAmbillySun() in src/main.js.
    scene.background = sunData.skyHorizon.clone();
    scene.environmentIntensity = sunData.envIntensity * 1.15;
    parts.hemiLight.color.setHex(0xFFFDF8); parts.hemiLight.groundColor.setHex(0xCCC5BA);
    parts.hemiLight.intensity = sunData.hemiIntensity;
    parts.sunLight.color.copy(sunData.sunColor);
    parts.sunLight.intensity = sunData.sunIntensity * 1.08;
    parts.sunLight.position.copy(sunData.dir).multiplyScalar(24).add(new Vector3(5.6, 0, 5.6));
    parts.fillLight.color.setHex(0xE8F0FA); parts.fillLight.intensity = .38;
    scene.environment = skyIBL.update(sunData, false, 'high');
  } else {
    scene.background = new Color(sunData.skyHorizon).multiplyScalar(.3);
    status.textContent = 'Calcul de la lumière du jour…';
    await new Promise(r => setTimeout(r, 30));
    still = await improve({ renderer, scene, camera, sun: parts.sunLight, sunData, parts: { ...parts, exterior }, state });
  }

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    const ratio = Math.min(devicePixelRatio, Math.sqrt(2560 * 1440 / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (still) still.setSize(Math.floor(w * ratio), Math.floor(h * ratio));
    else postPipeline.setSize(w, h, ratio);
    dirty = true;
  };
  new ResizeObserver(resize).observe(host);
  resize();
  controls.addEventListener('change', () => { dirty = true; still?.reset(); });
  status.textContent = '';

  (window as any).look = { still, camera, controls, scene, renderer, ready: false, frame: 0 };
  renderer.setAnimationLoop(() => {
    controls.update();
    if (still) still.render();
    else if (dirty) postPipeline.render();
    dirty = false;
    Object.assign((window as any).look, { ready: true, frame: still?.frame ?? 1 });
  });
}

start().catch(error => { status.textContent = 'Erreur : ' + error.message; console.error(error); });
