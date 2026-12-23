import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBlueprint } from '../src/next/furniture/blueprint.ts';
import { catalogueBlueprint, chair } from '../src/next/furniture/catalogue.ts';
import { IKEA_BEDS, QUICK_ADD_ITEMS, createDefaultMovableItems } from '../src/catalogs/furniture.js';

test('every catalogue piece builds at its size, centred on the floor', () => {
  const items = [
    ...IKEA_BEDS.flatMap(b => b.finishes.map(f => ({ kind: 'bed', modelId: b.id, finish: f.id }))),
    ...QUICK_ADD_ITEMS, ...QUICK_ADD_ITEMS.map(i => ({ ...i, room: 'loggia' })), ...createDefaultMovableItems()
  ];
  const seen = new Set();
  for (const item of items) {
    const blueprint = catalogueBlueprint(item);
    if (!blueprint) continue;
    // Finishes share a shape.
    const { finishes, ...shape } = blueprint, key = JSON.stringify(shape);
    if (seen.has(key)) continue;
    seen.add(key);
    const { measured, origin, triangles } = buildBlueprint(blueprint, {}, { occlusion: false, detail: .5 });
    const name = `${item.modelId ?? item.kind} ${item.room ?? ''}`;
    measured.forEach((v, i) => assert.ok(Math.abs(v - blueprint.size[i]) < .035, `${name}: ${measured.map(n => n.toFixed(3))} for ${blueprint.size}`));
    origin.forEach((v, i) => assert.ok(Math.abs(v) < .02, `${name}: off by ${origin.map(n => n.toFixed(3))}`));
    assert.ok(triangles < 110_000, `${name}: ${triangles} triangles`);
  }
  assert.ok(seen.size > 20);
  assert.ok(buildBlueprint(chair(), {}, { occlusion: false }).error < .02);
});
