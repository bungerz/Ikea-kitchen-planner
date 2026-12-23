import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MeshStandardMaterial, Vector3 } from 'three';
import { BlueprintError, buildBlueprint, MAX_TRIANGLES } from '../src/next/furniture/blueprint.ts';

const load = name => JSON.parse(readFileSync(new URL(`../src/next/furniture/${name}.json`, import.meta.url)));
const piece = (parts, extra = {}) => ({
  name: 'test', mount: 'floor', size: [1, 1, 1], finishes: { a: { color: '#888888' } },
  parts: parts.map(p => ({ finish: 'a', ...p })), ...extra
});
const meshes = group => group.children.filter(o => o.isMesh);
const bounds = g => { g.computeBoundingBox(); return g.boundingBox; };

/** Positive when the triangles face outwards. */
function volume(mesh) {
  const { position } = mesh.geometry.attributes, index = mesh.geometry.index;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let sum = 0;
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k));
    sum += a.dot(b.cross(c)) / 6;
  }
  return sum;
}

const SHAPES = {
  leg: { shape: 'leg', from: [.2, .5, 0], to: [.3, 0, .1], radius: .025, tip: .012 },
  square: { shape: 'leg', from: [0, .5, 0], to: [0, 0, 0], radius: .02, section: 'square' },
  round: { shape: 'slab', at: [0, .5, 0], size: [.9, .04, .9], outline: 'oval', edge: .01, under: .03 },
  rounded: { shape: 'slab', at: [0, .5, 0], size: [1, .04, .6], corner: .3 },
  slats: { shape: 'panel', at: [0, .5, 0], size: [.8, .6, .02], count: 12 },
  reeds: { shape: 'panel', at: [0, .5, 0], size: [.8, .6, .02], count: 20, profile: 'round' },
  arc: { shape: 'arc', at: [0, .5, 0], radii: [.3, .3], angles: [130, 410], thickness: .1, height: .5, ends: .3, puff: .01 }
};

test('each new shape builds with faces turned outwards', () => {
  for (const [name, part] of Object.entries(SHAPES)) {
    const [mesh] = meshes(buildBlueprint(piece([part]), {}, { occlusion: false }).group);
    assert.ok(volume(mesh) > 0, `${name} has volume ${volume(mesh)}`);
    for (const v of mesh.geometry.attributes.position.array) assert.ok(Number.isFinite(v), `${name} has a bad vertex`);
  }
});

test('legs reach exactly from floor to seat and slabs keep their size', () => {
  const leg = meshes(buildBlueprint(piece([SHAPES.leg])).group)[0];
  const box = bounds(leg.geometry);
  assert.ok(Math.abs(box.min.y + leg.position.y) < 1e-6 && Math.abs(box.max.y + leg.position.y - .5) < 1e-6);
  const size = bounds(meshes(buildBlueprint(piece([SHAPES.round])).group)[0].geometry).getSize(new Vector3());
  assert.deepEqual(size.toArray().map(v => +v.toFixed(3)), [.9, .04, .9]);
});

test('mirror and repeat copy a part without turning it inside out', () => {
  const leg = { shape: 'leg', from: [.2, .5, .2], to: [.3, 0, .3], radius: .02, mirror: 'xz' };
  const four = meshes(buildBlueprint(piece([leg]), {}, { occlusion: false }).group);
  assert.equal(four.length, 4);
  for (const mesh of four) assert.ok(volume(mesh) > 0);
  const row = meshes(buildBlueprint(piece([{ shape: 'box', at: [-.3, .1, 0], size: [.1, .1, .1], repeat: { count: 3, step: [.3, 0, 0] } }])).group);
  assert.deepEqual(row.map(m => +m.position.x.toFixed(3)), [-.3, 0, .3]);
  const ring = meshes(buildBlueprint(piece([{ shape: 'box', at: [.4, .1, 0], size: [.1, .1, .1], repeat: { count: 4, angle: 90 } }])).group);
  assert.deepEqual(ring.map(m => [m.position.x, m.position.z].map(v => Math.round(v * 10) / 10 + 0)), [[.4, 0], [0, .4], [-.4, 0], [0, -.4]]);
});

test('limits and unknown fields are refused with the reason', () => {
  const refused = (part, message) => assert.throws(() => buildBlueprint(piece([part])), e => e instanceof BlueprintError && message.test(e.message), JSON.stringify(part));
  refused({ ...SHAPES.leg, radius: .5 }, /radius must be a number from/);
  refused({ ...SHAPES.leg, section: 'star' }, /section must be one of/);
  refused({ ...SHAPES.round, edge: .05 }, /edge/);
  refused({ ...SHAPES.rounded, corner: .4 }, /corner/);
  refused({ ...SHAPES.slats, count: 200 }, /count/);
  refused({ ...SHAPES.slats, count: 60, size: [.3, .6, .02] }, /slat|gap/i);
  refused({ ...SHAPES.arc, angles: [0, 360] }, /angles/);
  refused({ ...SHAPES.arc, thickness: .4, radii: [.15, .15] }, /thickness/);
  refused({ ...SHAPES.leg, colour: 'red' }, /not a known field/);
  refused({ ...SHAPES.leg, repeat: { count: 100, step: [0, 0, 0] } }, /count/);
  refused({ ...SHAPES.leg, repeat: { count: 3 } }, /step|angle/);
  refused({ ...SHAPES.leg, mirror: 'y' }, /mirror/);
  refused({ shape: 'cylinder' }, /shape must be one of/);
  assert.throws(() => buildBlueprint(piece(Array.from({ length: 10 }, () => ({ ...SHAPES.square, repeat: { count: 64, step: [0, 0, 0] } })))), BlueprintError);
});

test('a heavy piece is simplified or refused, never left over the triangle budget', () => {
  const cushion = { shape: 'pillow', at: [0, .5, 0], size: [.5, .5, .2], repeat: { count: 30, step: [0, 0, .01] } };
  try {
    assert.ok(buildBlueprint(piece([cushion]), {}, { occlusion: false }).triangles <= MAX_TRIANGLES);
  } catch (error) {
    assert.ok(error instanceof BlueprintError && /triangle/i.test(error.message), error.message);
  }
});

test('the example pieces match their sizes and stand on the floor', () => {
  for (const name of ['table', 'armchair']) {
    const { error, origin, triangles } = buildBlueprint(load(name));
    assert.ok(error < .005, `${name} is off by ${error}`);
    assert.ok(origin.every(v => Math.abs(v) < .01), `${name} origin ${origin}`);
    assert.ok(triangles < MAX_TRIANGLES);
  }
});

test('occlusion darkens soft parts only, on a copy of the material', () => {
  const lent = new MeshStandardMaterial();
  const b = piece([
    { shape: 'pad', at: [0, .1, 0], size: [.6, .2, .6], radius: .03 },
    { shape: 'pad', at: [0, .28, 0], size: [.6, .18, .6], radius: .03 },
    { shape: 'leg', from: [0, .2, 0], to: [0, 0, 0], radius: .02 }
  ], { finishes: { a: { color: '#888888', surface: 'linen' } } });
  const [lower, upper, leg] = meshes(buildBlueprint(b, { linen: lent }).group);
  assert.equal(leg.geometry.attributes.color, undefined);
  assert.equal(lent.vertexColors, false);
  assert.ok(lower.material.vertexColors && lower.material === upper.material);
  // The top of the lower cushion is covered; the top of the upper one is open.
  const shade = (mesh, y) => {
    const { position, color } = mesh.geometry.attributes, found = [];
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - y) < .004 && Math.abs(position.getX(i)) < .15 && Math.abs(position.getZ(i)) < .15) found.push(color.getX(i));
    }
    return found.reduce((a, v) => a + v, 0) / found.length;
  };
  assert.ok(shade(lower, .1) < shade(upper, .09) - .2, `${shade(lower, .1)} against ${shade(upper, .09)}`);
});

test('shade runs on across triangles that do not share their corners', () => {
  const sofa = JSON.parse(readFileSync(new URL('../src/next/furniture/celestin.json', import.meta.url)));
  const { group } = buildBlueprint(sofa);
  let shaded = 0;
  group.traverse(o => {
    const { color, position } = o.geometry?.attributes ?? {};
    if (!color) return;
    const seen = new Map();
    for (let i = 0; i < position.count; i++) {
      const key = [position.getX(i), position.getY(i), position.getZ(i)].map(v => v.toFixed(6)).join();
      if (seen.has(key)) assert.ok(Math.abs(seen.get(key) - color.getX(i)) < 1e-6, `split shade at ${key}`);
      seen.set(key, color.getX(i));
      if (color.getX(i) < .8) shaded++;
    }
  });
  assert.ok(shaded > 1000, 'crevices are darkened');
});
