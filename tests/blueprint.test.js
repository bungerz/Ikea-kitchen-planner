import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { BlueprintError, buildBlueprint, rimPoint } from '../src/next/furniture/blueprint.ts';

const alara = () => JSON.parse(readFileSync(new URL('../src/next/furniture/alara.json', import.meta.url)));

test('the Alara pendant matches its product sheet and hangs below the ceiling', () => {
  const { group, measured, error } = buildBlueprint(alara());
  assert.ok(error < .002, `measured ${measured}`);
  let triangles = 0, top = -Infinity;
  group.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry;
    triangles += (g.index?.count ?? g.attributes.position.count) / 3;
    g.computeBoundingBox();
    assert.ok(Number.isFinite(g.boundingBox.max.y));
    top = Math.max(top, g.boundingBox.max.y + o.position.y);
  });
  assert.ok(Math.abs(top) < 1e-3, `top ${top}`);
  assert.ok(triangles < 60000, `${triangles} triangles`);
});

const celestin = () => JSON.parse(readFileSync(new URL('../src/next/furniture/celestin.json', import.meta.url)));

test('the Célestin sofa matches its product sheet and stands on the floor', () => {
  const { group, measured, error } = buildBlueprint(celestin());
  assert.ok(error < .005, `measured ${measured}`);
  let low = Infinity;
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!o.isMesh) return;
    const { position, normal } = o.geometry.attributes, v = new Vector3();
    for (let i = 0; i < position.count; i++) {
      low = Math.min(low, v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).y);
      if (!(normal.getX(i) ** 2 + normal.getY(i) ** 2 + normal.getZ(i) ** 2 > .5)) assert.fail(`${i} has no normal`);
    }
  });
  assert.ok(Math.abs(low) < 1e-3, `lowest point ${low}`);
});

test('soft shapes are repeatable and reject values that would break them', () => {
  const read = () => [...buildBlueprint(celestin()).group.children[7].geometry.attributes.position.array.slice(0, 900)];
  assert.deepEqual(read(), read());
  for (const change of [p => { p.pinch = 1; }, p => { p.folds = Infinity; }, p => { p.size = [1, 0, 1]; }]) {
    const b = celestin();
    change(b.parts.find(p => p.shape === 'pillow'));
    assert.throws(() => buildBlueprint(b), BlueprintError);
  }
});

test('a wrong size is measured, not hidden', () => {
  const b = alara();
  b.size = [.6, .175, .6];
  assert.ok(Math.abs(buildBlueprint(b).error - .095) < .002);
});

test('waves lift a rim where they say', () => {
  const rim = { r: 1, y: 0, waves: [{ n: 2, amp: .1, at: 30 }] };
  assert.ok(Math.abs(rimPoint(rim, Math.PI / 6).y - .1) < 1e-9);
  assert.ok(Math.abs(rimPoint(rim, Math.PI / 6 + Math.PI / 2).y + .1) < 1e-9);
});

test('malformed blueprints are refused before any geometry is made', () => {
  const broken = [
    b => { b.parts[0].shape = 'script'; }, b => { b.parts[2].count = 1e6; }, b => { b.parts[0].rim = 'constructor'; },
    b => { b.parts[0].finish = 'toString'; }, b => { b.finishes.wire.color = 'url(x)'; }, b => { b.parts = []; },
    b => { b.rims.lower.r = NaN; }, b => { b.parts[4].profile = [[0, 0]]; }, b => { b.size = [1, 1]; }
  ];
  for (const change of broken) {
    const b = alara();
    change(b);
    assert.throws(() => buildBlueprint(b), BlueprintError, String(change));
  }
  assert.throws(() => buildBlueprint(null), BlueprintError);
});
