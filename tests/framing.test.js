import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { APARTMENT_DIMS, OVERVIEW_CAMERAS } from '../src/catalogs/furniture.js';
import { fitCutaway, planHalfSize } from '../src/interaction/framing.js';

test('cover, inner screen, docked panes and desktop frame every shell corner with margin', () => {
  const { totalW, totalD, ceilingH } = APARTMENT_DIMS;
  const saved = structuredClone(OVERVIEW_CAMERAS);
  for (const aspect of [360 / 800, 884 / 800, 440 / 800, 2560 / 1440, 360 / 324]) {
    const { pos, target } = fitCutaway(aspect);
    const camera = new PerspectiveCamera(42, aspect, .1, 560);
    camera.position.set(...pos);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    assert.ok(camera.position.distanceTo(new Vector3(...target)) < 72);
    for (const x of [0, totalW]) for (const z of [0, totalD]) for (const y of [0, ceilingH]) {
      const pt = new Vector3(x, y, z).project(camera);
      assert.ok(Math.max(Math.abs(pt.x), Math.abs(pt.y)) <= .930001);
      assert.ok(pt.z > -1 && pt.z < 1);
    }
    const { halfH, halfW } = planHalfSize(13.8, aspect);
    assert.ok(halfW * 2 > totalW && halfH * 2 > totalD);
  }
  assert.deepEqual(OVERVIEW_CAMERAS, saved);
});
