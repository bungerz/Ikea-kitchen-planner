import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultMovableItems } from '../src/catalogs/furniture.js';
import { getFootprintBounds } from '../src/core/floorplan.js';
import { inspectPlacement, proposePlacement } from '../src/core/placement.js';
import { interpretPromptAsync } from '../src/promptStudio.js';

const piece = {
  uid: 'draft', kind: 'customParametric', room: 'ch3',
  w: .2, d: .2, h: .7, x: 3.3, z: 1.55, rotY: 0
};
const inspect = (attrs = {}, others = []) => inspectPlacement({ ...piece, ...attrs }, others);
const blocked = reason => ({ ok: false, reason });
const offline = { aiConfig: { provider: 'offline' } };

test('actual entrance bench request fits the default layout with 81 cm in front of the built-in', async () => {
  const { item } = await interpretPromptAsync('banc en chêne dans l’entrée, 120 × 40 × 48 cm', offline);
  const items = createDefaultMovableItems();
  const before = structuredClone({ item, items });
  const result = proposePlacement(item, items);
  assert.equal(result.ok, true);
  assert.equal(result.routeCm, 80);
  const { w, d, h, room, rotY } = result.item;
  assert.deepEqual([w, d, h, room, rotY], [1.2, .4, .48, 'entree', -Math.PI / 2]);
  assert.deepEqual(result.gapsCm, { west: 81, east: 2, north: 120, south: 120 });
  assert.deepEqual(inspectPlacement(result.item, items), result);
  assert.deepEqual({ item, items }, before);
  const alternate = proposePlacement(result.item, [...items, result.item], 1);
  assert.equal(alternate.ok, true);
  assert.notDeepEqual(alternate.item, result.item);
  assert.deepEqual(inspectPlacement({ ...result.item, x: 10.1 }, items), blocked('walkway'));
});

test('the 123 cm hall retains a continuous 80 cm route, with no row wrapping or rounding up', () => {
  // A barrier across the hall isolates its western landing. Its own near
  // face is still accessible from the entrance, so checking only that face
  // (or wrapping from the rightmost grid column to the left) would miss this.
  const barrier = d => ({ room: 'entree', w: .5, x: 9.55, z: 6.71 - d / 2, d });
  for (const d of [.42, .43]) {
    const report = inspect(barrier(d));
    assert.equal(report.ok, true);
    assert.equal(report.gapsCm.north, Math.round((1.23 - d) * 100));
  }
  for (const d of [.43001, .44, .68]) assert.deepEqual(inspect(barrier(d)), blocked('walkway'));
  const crossHall = { ...piece, ...barrier(.45), uid: 'existing' };
  const entry = { room: 'entree', x: 10.89, z: 4.9 };
  assert.equal(inspect(entry).ok, true);
  assert.deepEqual(inspect(entry, [crossHall]), blocked('walkway'));
  assert.equal(inspect(entry, [{ ...crossHall, kind: 'rug', h: .014 }]).ok, true);
});

test('all six door sweeps, the opposite bedroom landing, access to the loggia and WC clearances are protected', () => {
  for (const [room, x, z] of [
    ['ch3', .7, 2.68], ['ch1', 8.85, 7.15], ['ch2', 7.7, 7.15],
    ['sdb', 7.6, 4.9], ['entree', 8.65, 5.75], ['entree', 10.23, 3.55]
  ]) assert.deepEqual(inspect({ room, x, z }), blocked('door'), room);
  assert.deepEqual(inspect({ room: 'sejour', x: .6, z: 3.5 }), blocked('walkway'));
  assert.deepEqual(inspect({ room: 'sejour', x: 1.15, z: 8.1 }), blocked('window'));
  assert.deepEqual(inspect({ room: 'loggia', x: 1.15, z: 9.16 }), blocked('window'));
  assert.deepEqual(inspect({ room: 'wc', x: 8.57, z: 4.38 }), blocked('walkway'));
});

test('wall-facing desk has reachable working space only with the front toward the room', () => {
  const desk = { kind: 'desk', x: 3.65, z: .82, w: .6, d: .48 };
  assert.equal(inspect(desk).ok, true);
  assert.deepEqual(inspect({ ...desk, rotY: Math.PI }), blocked('walkway'));
  const sideboard = { ...desk, kind: 'customParametric', spec: { recipe: 'fluted-sideboard' } };
  assert.deepEqual(inspect({ ...sideboard, rotY: Math.PI }), blocked('walkway'));
});

test('accessories count toward physical clearance, preserving the product dimensions', () => {
  const desk = { kind: 'desk', x: 3.65, z: .53, w: .6, d: .48 };
  // The desk top fits here but its attached chair would cross the wall.
  assert.deepEqual(inspect({ ...desk, rotY: Math.PI }), blocked('bounds'));
  const proposal = proposePlacement({ ...piece, ...desk, anchor: 'north' });
  assert.equal(proposal.item.d, .48);
  assert.equal(proposal.gapsCm.north, 2);
  // Television above a low console and light above a bedside table.
  for (const kind of ['tvUnit', 'nightstand']) {
    assert.deepEqual(inspect({ kind, x: .4, z: 1.42, h: .35 }), blocked('window'));
  }
});

test('fixed kitchen, entrance cutout, radiators, duct and bathroom fittings block placements', () => {
  for (const [room, x, z] of [
    ['sejour', 3, 4.7], ['entree', 7.35, 4.9], ['entree', 9.54, 4.86],
    ['ch3', 1.78, 2.9], ['sejour', .4, 5.6], ['entree', 6.6, 6.5], ['ch2', 8.12, 8.98], ['ch1', 8.42, 8.98],
    ['sdb', 5.92, 5.1], ['sdb', 6.5, 3.45], ['wc', 9.04, 4.68]
  ]) assert.deepEqual(inspect({ room, x, z }), blocked('collision'), room);
});

test('nothing invisible blocks the open passage between the living room and the hallway', () => {
  assert.notEqual(inspect({ room: 'sejour', x: 5.2, z: 6.12, w: .3, d: .3 }).reason, 'collision');
});

test('existing furniture is checked again after a preview, with an exception only for the item being edited', () => {
  const same = { ...piece };
  assert.equal(inspect({}, [same]).ok, true);
  const other = { ...same, uid: 'other', w: .8, x: 3.7 };
  assert.deepEqual(inspect({}, [other]), blocked('collision'));
  assert.equal(inspect({}, [{ ...other, rotY: Math.PI / 2 }]).ok, true);
  assert.deepEqual(inspectPlacement({ ...piece, uid: undefined }, [{ ...same, uid: undefined }]), blocked('collision'));
  const overhead = { ...other, y: 2.1, h: .35 };
  assert.equal(inspect({}, [overhead]).ok, true);
  assert.deepEqual(inspect({ h: 2.3 }, [overhead]), blocked('collision'));
  const glb = { ...other, kind: 'customGlb', x: 4.1, scaleFactor: 2 };
  assert.deepEqual(inspect({}, [glb]), blocked('collision'));
});

test('outlet checks use height, offset and plan location', () => {
  const underSocket = { x: 2.83, z: .40 };
  assert.deepEqual(inspect(underSocket), blocked('outlet'));
  assert.equal(inspect({ ...underSocket, h: .20 }).ok, true);
  assert.equal(inspect({ ...underSocket, h: .20, y: .60 }).ok, true);
  assert.deepEqual(inspect({ x: 5.54, z: 2.45 }), blocked('outlet'));
  assert.equal(inspect({ x: 5.25, z: 2.45 }).ok, true);
});

test('only low objects fit under a window and a blocked default Séjour is reported without a fallback', async () => {
  const atSill = { x: .4, z: 1.42, h: .43 };
  assert.equal(inspect(atSill).ok, true);
  assert.deepEqual(inspect({ ...atSill, h: .431 }), blocked('window'));
  assert.deepEqual(inspect({ ...atSill, y: .03 }), blocked('window'));
  const { item } = await interpretPromptAsync('a fluted walnut sideboard, 160 cm, under the séjour window', offline);
  const emptyRoom = proposePlacement(item);
  assert.equal(emptyRoom.ok, true);
  assert.equal(emptyRoom.gapsCm.west, 2);
  assert.equal(emptyRoom.item.w, 1.6);
  // The west radiator takes the only other spot under a window.
  assert.deepEqual(proposePlacement(item, createDefaultMovableItems()), blocked('collision'));
});

test('new anchors on edits take precedence over a previously feasible saved position', () => {
  const old = { ...piece, w: .6, h: .43, anchor: 'free' };
  const edit = changes => proposePlacement({ ...old, ...changes }, [old]);
  assert.deepEqual(edit({}).item, old);
  assert.deepEqual(edit({ anchor: 'window', h: .44 }), blocked('window'));
  const window = edit({ anchor: 'window' });
  assert.equal(window.gapsCm.west, 2);
  assert.equal(window.item.z, 1.62);
  for (const [anchor, direction] of [
    ['left', 'west'], ['right', 'east'], ['north', 'north'], ['south', 'south']
  ]) assert.equal(edit({ anchor }).gapsCm[direction], 2);
  const center = edit({ anchor: 'center' });
  assert.equal(center.item.x, 2.985);
  assert.equal(center.item.z, 1.64);
  assert.equal(edit({ anchor: 'window', room: 'ch1' }).gapsCm.south, 2);
});

test('wall positions use the real, asymmetric chaise envelope without changing the saved body anchor', () => {
  const sofa = { uid: 'sofa', kind: 'sofa', modelId: 'soderhamn', room: 'ch3', chaise: 'right', anchor: 'south' };
  const placement = proposePlacement(sofa);
  assert.equal(placement.ok, true);
  assert.equal(placement.gapsCm.south, 2);
  const bounds = getFootprintBounds(placement.item);
  assert.ok(Math.abs(bounds.maxZ - 3) < 1e-8);
  assert.ok(bounds.centerZ < placement.item.z);
});

test('invalid dimensions, underground or nonfinite poses and unknown rooms fail closed', () => {
  for (const fields of [
    { x: NaN }, { z: Infinity }, { rotY: NaN }, { y: -.1 }, { y: 2 },
    { w: 0 }, { h: -1 }, { d: NaN }, { scaleFactor: 0 }, { h: 2.51 },
    { kind: 'customGlb', h: 1.5, scaleFactor: 2 }, { x: 5.66, w: .7 }
  ]) assert.deepEqual(inspect(fields), blocked('bounds'));
  assert.deepEqual(proposePlacement({ ...piece, w: 8 }), blocked('bounds'));
  assert.deepEqual(proposePlacement({ ...piece, room: 'inconnu' }), blocked('room'));
  assert.deepEqual(inspectPlacement(null), blocked('room'));
});
