// A CPU inventory of the real builders. This deliberately does no WebGL work.
// Canvas pixels are placeholders. Keep dimensions, mip counts and allocations.
import * as THREE from 'three';
import { buildCassiopeeEnvironment } from '../src/environment/cassiopeeBuilding.js';
import { buildApartmentShell } from '../src/builders/apartment.js';
import { KitchenBuilder } from '../src/builders/kitchen.js';
import { buildFurnitureItemMesh, buildLightFixtures } from '../src/builders/furniture3d.js';
import { createDefaultState } from '../src/core/state.js';
import { OVERVIEW_CAMERAS } from '../src/catalogs/furniture.js';
import { orbitPosition, ORBIT_MS } from '../src/dev/benchmark.js';
import { estimateSceneBytes } from '../src/dev/estimateSceneBytes.js';

function image(width, height) {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}
const context = {
  fillRect() {}, strokeRect() {}, arc() {}, beginPath() {}, fill() {}, stroke() {}, putImageData() {},
  createImageData: image, getImageData: (x, y, w, h) => image(w, h)
};
globalThis.document = { createElement: () => ({ getContext: () => context }) };

const state = createDefaultState();
const scene = new THREE.Scene();
const exterior = buildCassiopeeEnvironment(scene);
const shell = buildApartmentShell(scene);
const kitchen = new KitchenBuilder(scene);
kitchen.applyAll(state.kitchen);
const items = new THREE.Group(), lights = new THREE.Group();
scene.add(items, lights);
for (const item of state.items) items.add(buildFurnitureItemMesh(item));
buildLightFixtures(lights, state.roomFixtures, state.lightingMode);
scene.updateMatrixWorld(true);

function count(root, frustum = null) {
  let meshes = 0, triangles = 0, casters = 0;
  root.traverseVisible(obj => {
    if (!obj.isMesh || (frustum && obj.frustumCulled && !frustum.intersectsObject(obj))) return;
    meshes++;
    if (obj.castShadow) casters++;
    const geometry = obj.geometry;
    const elements = geometry.index?.count ?? geometry.attributes.position.count;
    triangles += (obj.isInstancedMesh ? obj.count : 1) * elements / 3;
  });
  return { meshes, triangles, casters };
}

// A single hypothetical beauty pass. Includes whole instanced batches, but no
// shadows, draw groups, depth/transparent repeats, overlays or screen passes.
function orbit(width, height) {
  const view = OVERVIEW_CAMERAS.cutaway;
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 560);
  const frames = Array.from({ length: 120 }, (_, i) => {
    camera.position.set(...orbitPosition(view, i * ORBIT_MS / 120));
    camera.lookAt(...view.target);
    camera.updateMatrixWorld();
    scene.traverse(obj => { if (obj.isLOD && obj.autoUpdate) obj.update(camera); });
    const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return count(scene, new THREE.Frustum().setFromProjectionMatrix(matrix));
  });
  const mean = key => frames.reduce((s, f) => s + f[key], 0) / frames.length;
  return { width, height, meanMeshes: mean('meshes'), meanTriangles: mean('triangles') };
}

console.log(JSON.stringify({
  threeRevision: THREE.REVISION,
  cutaway: count(scene), exterior: count(exterior.group), shell: count(shell.root), curtains: count(shell.curtainGroup),
  kitchen: count(kitchen.root), furniture: count(items), fixtures: count(lights),
  estimatedSceneBytes: estimateSceneBytes(scene),
  orbit: [orbit(2560, 1440), orbit(360, 800), orbit(884, 800)]
}, null, 2));

