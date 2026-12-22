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
 * proposed one. The page runs the new one and shows stills of the old one. For captures:
 * ?mode=before|after, ?view=cuisine|sejour|meubles|lampe|canape, ?bare=1. */

const query = new URLSearchParams(location.search);
const mode = query.get('mode') === 'before' ? 'before' : 'after';
const VIEWS: Record<string, [number[], number[], number]> = {
  sejour: [[2.3, 1.55, 8.35], [3.35, 1.0, 4.3], 60],
  meubles: [[2.75, 1.5, 8.2], [4.75, .62, 6.55], 60],
  canape: [[4.85, 1.4, 8.3], [2.95, .55, 6.75], 52],
  lampe: [[3.15, 1.35, 7.75], [1.6, 1.32, 6.25], 50],
  cuisine: [[1.75, 1.5, 5.35], [4.6, 1.1, 3.9], 58]
};
let arrange = (_view: string) => {};
let viewId = Object.hasOwn(VIEWS, query.get('view') ?? '') ? query.get('view')! : 'cuisine';
document.body.classList.toggle('bare', query.has('bare'));
const status = document.getElementById('status')!;

function bindControls(show: () => void) {
  const old = document.getElementById('old') as HTMLImageElement;
  const compare = document.getElementById('compare')!;
  const views = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
  const sync = (before: boolean) => {
    // The still only matches the starting camera, so go back there first.
    show();
    const hasStill = viewId === 'cuisine' || viewId === 'sejour';
    if (hasStill) old.src = `./look/avant-${viewId}.jpg`;
    old.hidden = !before;
    (compare as HTMLButtonElement).disabled = !hasStill;
    compare.setAttribute('aria-pressed', String(before));
    for (const b of views) b.setAttribute('aria-pressed', String(b.dataset.view === viewId));
  };
  for (const b of views) b.addEventListener('click', () => { viewId = b.dataset.view!; sync(false); });
  compare.addEventListener('click', () => sync(old.hidden));
  sync(false);
}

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

  let still: StillRenderer | undefined, dirty = true;
  controls.maxDistance = 7;
  const show = () => {
    const [position, target, fov] = VIEWS[viewId];
    camera.fov = fov;
    camera.position.fromArray(position);
    controls.target.fromArray(target);
    camera.updateProjectionMatrix();
    controls.update();
    arrange(viewId);
    still?.reset();
  };
  show();
  bindControls(show);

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
    const improved = await improve({ renderer, scene, camera, sun: parts.sunLight, sunData, parts: { ...parts, exterior }, state });
    still = improved.still;
    arrange = view => {
      improved.showFurniture(view === 'meubles' || view === 'canape');
      improved.showSofa(view === 'canape');
      improved.showPendant(view === 'lampe' || view === 'meubles' || view === 'canape');
    };
    arrange(viewId);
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
