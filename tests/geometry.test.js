import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { IKEA_BEDS, IKEA_SOFAS, MOBILIFIVER_TABLES } from '../src/catalogs/furniture.js';
import { DOORS, COUNTERTOPS } from '../src/catalogs/materials.js';
import { KitchenBuilder } from '../src/builders/kitchen.js';
import { IKEA_LAYOUT, SHAFT, moveBay } from '../src/next/kitchen/layout.ts';
import { buildFurnitureItemMesh } from '../src/builders/furniture3d.js';
import { buildApartmentShell } from '../src/builders/apartment.js';
import { buildSrgbDataTexture } from '../src/builders/textures.js';
import { clampAndSnapItemToRoom, getItemFootprint, getFootprintBounds, evaluateErgonomics } from '../src/core/floorplan.js';
import { FurnitureManipulator } from '../src/interaction/manipulator.js';

// CPU-only inventory. Stub the canvas surface, not the Three geometries,
// transforms, raycaster or materials used by the actual scene.
const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
const ctx = {
  createImageData: pixels, getImageData: (x, y, w, h) => pixels(w, h),
  putImageData() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
  arc() {}, fill() {}, stroke() {}, strokeRect() {}
};
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };

function close(actual, expected, label = 'distance') {
  assert.ok(Math.abs(actual - expected) < 0.00001, `${label}: ${actual} vs ${expected}`);
}

function verifyLevels(item, height) {
  const mesh = buildFurnitureItemMesh(item);
  assert.deepEqual(mesh.userData.footprint, getItemFootprint(item));
  mesh.updateMatrixWorld(true);
  assert.equal(mesh.levels.length, 2);
  const expected = getFootprintBounds(item);
  for (const { object } of mesh.levels) {
    const { min, max } = new THREE.Box3().setFromObject(object, true);
    for (const [actual, target] of [[min.x, expected.minX], [max.x, expected.maxX],
      [min.z, expected.minZ], [max.z, expected.maxZ], [min.y, 0], [max.y, height]]) {
      close(actual, target, item.modelId);
    }
  }
  return mesh;
}

test('12 bed frames sit on the floor and retain their catalogue dimensions at both distances', () => {
  for (const def of IKEA_BEDS) {
    const mesh = verifyLevels({ kind: 'bed', modelId: def.id, x: 2, z: 3 }, def.headboardH);
    close(mesh.userData.footprint.w, def.outerW);
    close(mesh.userData.footprint.d, def.outerL);
  }
});

test('all sofa variants match their envelope through four rotations, with stable v2 anchors', () => {
  for (const def of IKEA_SOFAS) {
    for (const chaise of ['none', 'left', 'right']) {
      const item = { kind: 'sofa', modelId: def.id, x: 3.2, z: 5.7, chaise };
      const depth = def.supportsChaise && chaise !== 'none' ? def.chaiseD : def.d;
      const bounds = getFootprintBounds(item);
      close(bounds.halfX * 2, def.w);
      close(bounds.minZ, item.z - def.d / 2);
      close(bounds.maxZ, item.z + depth - def.d / 2);
      for (let i = 0; i < 4; i++) verifyLevels({ ...item, rotY: i * Math.PI / 2 }, def.h);
    }
  }
});

test('chaise offset drives wall snapping, TMA diagnostics, live clearance and LOD switching', () => {
  const item = { kind: 'sofa', uid: 'a', modelId: 'soderhamn', room: 'sejour', x: 1.7, z: 7.0 };
  const b = getFootprintBounds(item);
  close(b.centerZ, item.z + 0.26);
  const snapped = clampAndSnapItemToRoom({ ...item, z: 8.3 }, getItemFootprint(item), { gridSnap: false });
  close(getFootprintBounds({ ...item, ...snapped }).maxZ, 8.56 - 0.015);
  assert.equal(snapped.snappedWall, 'west+south');
  assert.ok(evaluateErgonomics([item], getItemFootprint).occludedOutlets.some(o => o.pointId === 'tma-sej-west-2'));
  const mesh = buildFurnitureItemMesh(item);
  const cl = FurnitureManipulator.prototype.computeClearance(item, mesh);
  assert.equal(cl.southCm, Math.round((8.56 - b.maxZ) * 100));
  const camera = new THREE.PerspectiveCamera();
  mesh.updateMatrixWorld(true);
  for (const [distance, level] of [[12, 1], [1, 0]]) {
    camera.position.set(item.x, 0, item.z + distance);
    camera.updateMatrixWorld(true);
    mesh.update(camera);
    assert.ok(mesh.levels[level].object.visible);
    assert.ok(!mesh.levels[1 - level].object.visible);
  }
});

test('table lengths, width and height follow every extension and include chairs only in clearance', () => {
  for (const def of MOBILIFIVER_TABLES) {
    for (const [extensionStep, length] of def.lengths.entries()) {
      const mesh = verifyLevels({ kind: 'diningTable', modelId: def.id, extensionStep, x: 0, z: 0 }, 0.82);
      const table = new THREE.Box3().setFromObject(mesh.getObjectByName('table-without-chairs'), true);
      close(table.max.x - table.min.x, length);
      close(table.max.z - table.min.z, def.width);
      close(table.max.y, def.height);
      close(table.min.y, 0);
    }
  }
});

test('METOD fronts keep 2.5 mm joints, profile depths, slab thickness and a bounded mesh count', () => {
  const kitchen = new KitchenBuilder(new THREE.Scene());
  for (const def of DOORS) {
    kitchen.applyDoor(def.id);
    let count = 0;
    kitchen.frontsGroup.traverse(o => { if (o.isMesh) count++; });
    assert.ok(count <= 59, `${def.id}: ${count} meshes`);
    const panels = kitchen.frontsGroup.children.map(group => group.children[0]);
    kitchen.root.updateMatrixWorld(true);
    for (const [i, panel] of panels.entries()) {
      const local = new THREE.Box3().setFromBufferAttribute(panel.geometry.attributes.position);
      const { w, h } = kitchen.frontSpecs[i];
      close(local.max.x - local.min.x, w);
      close(local.max.y - local.min.y, h);
      close(local.max.z - local.min.z, def.thicknessMm / 1000);
    }
    const bounds = panels.map(m => new THREE.Box3().setFromObject(m, true));
    // Three drawers of one cabinet, then the same drawer of its neighbour.
    const of = id => bounds.filter((_, i) => kitchen.frontSpecs[i].bay === id);
    const [a, b] = [of('pen-1'), of('pen-2')];
    close(a[0].min.y - a[1].max.y, 0.0025);
    close(a[1].min.y - a[2].max.y, 0.0025);
    close(a[0].min.x - b[0].max.x, 0.0025);
    if (def.profile === 'bodbyn' || def.profile === 'stensund') {
      const p = panels[0];
      const ray = new THREE.Raycaster(p.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0, 1)),
        new THREE.Vector3(0, 0, -1));
      const hit = ray.intersectObject(p)[0];
      assert.ok(hit && hit.point.z < bounds[0].max.z - 0.001);
    }
  }
});

test('all worktops leave both cutouts open, expose the drain and support the hob and rim', () => {
  const kitchen = new KitchenBuilder(new THREE.Scene());
  const ray = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 1.30, z), new THREE.Vector3(0, -1, 0));
  for (const def of COUNTERTOPS) {
    kitchen.applyCountertop(def.id);
    kitchen.root.updateMatrixWorld(true);
    const top = 0.88 + def.thicknessCm / 100;
    for (const slab of kitchen.countertopGroup.children) {
      const box = new THREE.Box3().setFromObject(slab, true);
      close(box.min.y, 0.88);
      close(box.max.y, top);
    }
    for (const name of ['sink-rim', 'hob-glass']) {
      close(new THREE.Box3().setFromObject(kitchen.root.getObjectByName(name), true).min.y, top);
    }
    for (const [x, z] of [[3.235, 3.44], [5.17, 4.395]]) {
      assert.equal(ray(x, z).intersectObject(kitchen.countertopGroup, true).length, 0);
    }
    assert.ok(ray(3.8, 3.44).intersectObject(kitchen.countertopGroup, true).length);
    assert.equal(ray(3.235, 3.44).intersectObject(kitchen.root, true)[0].object.name, 'sink-drain');
  }
});

test('grout UVs follow physical 60×60 and 40×25 cm tiles across slabs and aprons', () => {
  const scene = new THREE.Scene();
  buildApartmentShell(scene);
  let count = 0;
  scene.traverse(m => {
    const floor = m.name === 'floor-4880309';
    if (!floor && !['wall-4880347', 'wall-4880348'].includes(m.name)) return;
    count++;
    const { position, uv, normal } = m.geometry.attributes;
    const { width, depth } = m.geometry.parameters;
    const direction = floor ? 'Y' : width > depth ? 'Z' : 'X';
    const u = [], v = [], x = [], y = [];
    for (let i = 0; i < position.count; i++) {
      if (normal['get' + direction](i) !== 1) continue;
      u.push(uv.getX(i));
      v.push(uv.getY(i));
      x.push(direction === 'X' ? position.getZ(i) : position.getX(i));
      y.push(floor ? position.getZ(i) : position.getY(i));
    }
    const span = a => Math.max(...a) - Math.min(...a);
    close(span(x) / (span(u) * m.material.map.repeat.x), floor ? 0.60 : 0.40);
    close(span(y) / (span(v) * m.material.map.repeat.y), floor ? 0.60 : 0.25);
  });
  assert.equal(count, 6);
});

test('Android manual sRGB mip pyramid averages in linear light and keeps linear alpha', () => {
  const data = new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  const tex = buildSrgbDataTexture({ width: 2, height: 2, getContext: () => ({ getImageData: () => ({ data }) }) });
  assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
  assert.equal(tex.generateMipmaps, false);
  assert.equal(tex.mipmaps.length, 2);
  assert.deepEqual(Array.from(tex.mipmaps[1].data), [188, 188, 188, 128]);
});

test('nothing in the IKEA layout overlaps, and the oven column clears the hob side by 12 cm', () => {
  const kitchen = new KitchenBuilder(new THREE.Scene());
  kitchen.root.updateMatrixWorld(true);
  const fronts = kitchen.frontsGroup.children.map(g => ({
    bay: g.userData.bay, box: new THREE.Box3().setFromObject(g.children[0], true).expandByScalar(-0.001)
  }));
  const duct = new THREE.Box3().setFromObject(kitchen.root.getObjectByName('service-duct'), true);
  close(duct.min.x, SHAFT.minX);
  close(duct.max.z, SHAFT.maxZ);
  for (const [i, a] of fronts.entries()) {
    assert.ok(!a.box.intersectsBox(duct), a.bay + ' in the duct');
    for (const b of fronts.slice(i + 1)) assert.ok(!a.box.intersectsBox(b.box), `${a.bay} in ${b.bay}`);
  }
  const edge = (id, pick) => fronts.filter(f => f.bay === id).map(f => pick(f.box));
  const oven = Math.max(...edge('oven', b => b.max.x).filter(x => x < 4.75));
  const hob = Math.min(...edge('hob', b => b.min.x).filter(x => x > 4.5));
  assert.ok(hob - oven > 0.10 && hob - oven < 0.13, String(hob - oven));
});

test('moving a cabinet moves its fronts, its appliance and the hole in the worktop', () => {
  const kitchen = new KitchenBuilder(new THREE.Scene());
  kitchen.applyAll({ ...kitchen.currentState, layout: moveBay(IKEA_LAYOUT, 'sink', 1) });
  kitchen.root.updateMatrixWorld(true);
  const down = x => new THREE.Raycaster(new THREE.Vector3(x, 1.3, 3.44), new THREE.Vector3(0, -1, 0));
  assert.equal(down(3.835).intersectObject(kitchen.countertopGroup, true).length, 0);
  assert.ok(down(3.235).intersectObject(kitchen.countertopGroup, true).length);
  assert.equal(down(3.835).intersectObject(kitchen.root, true)[0].object.name, 'sink-drain');
  assert.ok(Math.abs(kitchen.boxes.get('sink').x - 3.835) < 0.001);
});
