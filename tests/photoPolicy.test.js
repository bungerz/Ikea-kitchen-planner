import test from 'node:test';
import assert from 'node:assert/strict';
import { TMA_LIGHT_POINTS } from '../src/catalogs/furniture.js';
import {
  areaLightPosition, denoiseTiles, geometrySignature, photoDimensions, traceTiles
} from '../src/render/photoPolicy.js';

test('exports have exact requested dimensions regardless of viewport or DPR', () => {
  assert.deepEqual(photoDimensions({ aspect: 0.45 }), { width: 2560, height: 1440, scaled: false });
  const uhd = { width: 3840, height: 2160 };
  assert.deepEqual(photoDimensions(uhd), { ...uhd, scaled: false });
  assert.deepEqual(photoDimensions({ ...uhd, limited: true }), { width: 1280, height: 720, scaled: true });
  assert.deepEqual(photoDimensions({ ...uhd, maxSize: 2048 }), { width: 2048, height: 1152, scaled: true });
  assert.deepEqual(photoDimensions({ longSide: 1280, aspect: 0.45 }), { width: 576, height: 1280, scaled: false });
  assert.throws(() => photoDimensions({ width: NaN, height: 420 }), RangeError);
  assert.throws(() => photoDimensions({ width: -1 }), RangeError);
});

test('trace tiles bound work per frame on large and mobile exports', () => {
  assert.deepEqual(traceTiles(1920, 1080, false), [1, 1]);
  assert.deepEqual(traceTiles(3840, 2160, false), [2, 2]);
  assert.deepEqual(traceTiles(1280, 720, true), [2, 1]);
});

test('all TMA lights have an emitter just outside the corresponding shade', () => {
  assert.equal(TMA_LIGHT_POINTS.length, 12);
  for (const point of TMA_LIGHT_POINTS) {
    const [x, y, z] = areaLightPosition(point);
    assert.equal(x, point.x);
    if (point.kind === 'sconce') {
      assert.equal(z, point.z + 0.18);
      assert.equal(y, point.y + 0.04);
    } else {
      assert.equal(z, point.z);
      assert.ok(y < point.y && y > 1.4);
      assert.equal(areaLightPosition(point, { [point.room]: 'flush-minimal' })[1], point.y - 0.12);
    }
  }
});

test('denoise windows overlap while writing each output pixel exactly once', () => {
  for (const [width, height, limited] of [[884, 800, true], [1537, 769, false], [1, 1, false]]) {
    const seen = new Uint8Array(width * height);
    for (const t of denoiseTiles(width, height, limited)) {
      assert.ok(t.left >= 0 && t.bottom >= 0);
      assert.ok(t.left + t.width <= width && t.bottom + t.height <= height);
      if (t.x > 0) assert.equal(t.x - t.left, 64);
      if (t.y > 0) assert.equal(t.y - t.bottom, 64);
      for (let y = t.y; y < t.top; y++) {
        for (let x = t.x; x < t.right; x++) seen[y * width + x]++;
      }
    }
    assert.ok(seen.every(count => count === 1));
  }
});

test('geometry stamps detect transformed, replaced and deformed meshes without tracking exposure', () => {
  const mesh = {
    id: 1, isMesh: true, material: { id: 2 },
    geometry: { id: 3, attributes: { position: { version: 1 } }, drawRange: { start: 0, count: 6 } },
    matrixWorld: { elements: [1, 0, 0, 1] }
  };
  const scene = { updateMatrixWorld() {}, traverseVisible(fn) { fn(mesh); } };
  const signature = () => geometrySignature(scene);
  const first = signature();
  mesh.material.color = 'red';
  assert.equal(signature(), first);
  mesh.matrixWorld.elements[2] = 3;
  const moved = signature();
  assert.notEqual(moved, first);
  mesh.geometry.attributes.position.version++;
  const changed = signature();
  assert.notEqual(changed, moved);
  mesh.material = { id: 9 };
  assert.notEqual(signature(), changed);
  mesh.isSkinnedMesh = true;
  assert.equal(signature(), null);
});
