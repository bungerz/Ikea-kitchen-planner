import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { distantFacade, distantRidge } from '../src/environment/distantViews.js';

test('distant residences share one mipmapped facade map, switch back up close and stay out of the BVH', () => {
  globalThis.document = { createElement: () => ({ getContext: () => ({
    fillRect() {}, getImageData: () => ({ data: new Uint8ClampedArray(256 * 256 * 4) })
  }) }) };
  const make = () => {
    const group = new THREE.Group();
    group.position.set(1, -12, 3);
    return distantFacade(group, { w: 16, d: 10, h: 12, colsX: 4, colsZ: 3, floors: 5, color: 0xffffff });
  };
  const lod = make();
  const camera = new THREE.PerspectiveCamera();
  const proxy = lod.levels[1].object;
  assert.equal(proxy.material.map, make().levels[1].object.material.map);
  assert.equal(proxy.material.map.mipmaps.length, 9);
  assert.deepEqual(lod.position.toArray(), [1, -12, 3]);
  lod.updateMatrixWorld(true);
  for (const [x, visible] of [[0, false], [100, true], [0, false]]) {
    camera.position.x = x;
    camera.updateMatrixWorld();
    lod.update(camera);
    assert.equal(proxy.visible, visible);
    assert.equal(lod.levels[0].object.visible, !visible);
  }
  lod.traverse(obj => assert.equal(obj.userData.hideInRT, true));
});

test('ridge strip retains the skyline and responds to the same twilight colour', () => {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  const lod = distantRidge(mesh, [[0, 0.5], [2, 1], [4, 0.4]], 30, -2);
  const strip = lod.levels[1].object;
  assert.equal(strip.material.color, mesh.material.color);
  assert.equal(strip.geometry.attributes.position.getY(3), 30);
  assert.equal(strip.geometry.index.count, 12);
});
