import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
