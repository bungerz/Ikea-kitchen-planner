import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { buildRichComponentMesh } from '../src/builders/richComponent3d.js';
import { interpretPromptAsync } from '../src/promptStudio.js';

test('procedural designs fit their declared volume, floor and centre after rotations and overhangs', async () => {
  for (const prompt of [
    'sideboard', 'TV console', 'arched mirror', 'armchair', 'bookcase', 'round coffee table',
    'vanity', 'bar stools', 'floor lamp', 'bench', 'wine cabinet', 'desk'
  ]) {
    const { item } = await interpretPromptAsync(prompt);
    // Geometry test only. Avoid loading canvas-backed wood and fabric textures.
    for (const part of item.spec.parts) part.mat = { type: 'matte' };
    const mesh = buildRichComponentMesh(item);
    const box = new Box3().setFromObject(mesh, true);
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    assert.ok(size.distanceTo(new Vector3(item.w, item.h, item.d)) < 0.0001, prompt);
    assert.ok(Math.max(Math.abs(centre.x), Math.abs(centre.z), Math.abs(box.min.y)) < 0.0001, prompt);
  }
});

test('malformed model fails before the first mesh or texture is created', () => {
  assert.throws(() => buildRichComponentMesh({
    spec: { w: 1.2, d: 0.5, h: 0.8, parts: [
      { shape: 'box', pos: [0, 0.4, 0], size: [1.2, 0.8, 0.5], mat: { type: 'wood' } },
      { shape: 'bad' }
    ] }
  }), /Invalid model/);
});
