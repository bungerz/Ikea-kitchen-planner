import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EAST_WALL, IKEA_LAYOUT, KIND_IDS, NORTH_WALL, ROW_IDS, addBay, bayOf, changeBay, fits, layoutOf, moveBay, partsOf, removeBay, spare,
  spotsOf, validLayout, warnings
} from '../src/next/kitchen/layout.ts';
import { setKitchen, setLayout, takeChoice } from '../src/next/store/commands.ts';
import { parseSave, serialize } from '../src/next/store/persist.ts';
import { defaultState } from '../src/next/store/seed.ts';
import { createStore } from '../src/next/store/store.ts';
import { differences } from '../src/next/versions/differences.ts';

const spot = (layout, id) => ROW_IDS.flatMap(r => spotsOf(layout, r)).find(s => s.id === id);
const near = (a, b, by = .003) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const what = { fr: 'x', en: 'x' };

test('the starting kitchen stands where the IKEA plan of 18/05/2026 puts it', () => {
  // Millimetres from the east wall, read on the plan seen from above.
  for (const [id, right] of [['fridge', 3193], ['dishwasher', 2558], ['sink', 1957], ['north-drawers', 1355], ['oven', 743]]) {
    near(EAST_WALL - spot(IKEA_LAYOUT, id).b, right / 1000);
  }
  near(spot(IKEA_LAYOUT, 'pullout').a - NORTH_WALL, .775);
  near(spot(IKEA_LAYOUT, 'hob').a - NORTH_WALL, .975);
  near(spot(IKEA_LAYOUT, 'pen-1').a + EAST_WALL, 1.275);
  near(spot(IKEA_LAYOUT, 'pen-2').b + EAST_WALL, 2.475);
  assert.ok(validLayout(IKEA_LAYOUT) && fits(IKEA_LAYOUT));
  assert.deepEqual(warnings(IKEA_LAYOUT), []);
});

test('cabinets can be resized, moved, swapped, removed and added without leaving their row', () => {
  assert.ok(!fits(changeBay(IKEA_LAYOUT, 'north-drawers', { w: 80 })), 'the wall is full');
  let layout = removeBay(IKEA_LAYOUT, 'north-drawers');
  near(spare(layout, 'north'), .602);
  near(spot(layout, 'oven').b, spot(IKEA_LAYOUT, 'oven').b, 0);
  assert.equal(addBay(layout, 'north', 'fridge'), null, 'one fridge is enough');
  assert.equal(addBay(layout, 'peninsula', 'sink'), null);
  const added = addBay(layout, 'north', 'doors');
  assert.ok(added && validLayout(added.layout));
  layout = changeBay(added.layout, added.id, { w: 40 });
  assert.equal(bayOf(layout, added.id).w, 40);
  assert.equal(bayOf(changeBay(layout, added.id, { kind: 'larder' }), added.id).wall, 0, 'nothing hangs above a tall unit');
  assert.equal(moveBay(IKEA_LAYOUT, 'fridge', -1), IKEA_LAYOUT);
  const ids = moveBay(IKEA_LAYOUT, 'fridge', 1).north.map(b => b.id);
  assert.deepEqual(ids.slice(0, 2), ['dishwasher', 'fridge']);
  const again = addBay(removeBay(IKEA_LAYOUT, 'north-drawers'), 'north', 'drawers');
  assert.equal(again.layout.north[0].kind, 'fridge', 'the fridge stays at the end');
  assert.equal(bayOf(again.layout, again.id).w, 60, 'what was removed can come back');
});

test('no sequence of offered changes makes cabinets overlap or produces an invalid kitchen', () => {
  let seed = 7;
  const random = n => (seed = (seed * 48271) % 2147483647) % n;
  let layout = IKEA_LAYOUT;
  for (let i = 0; i < 3000; i++) {
    const row = ROW_IDS[random(3)], bay = layout[row][random(Math.max(1, layout[row].length))];
    const kind = KIND_IDS[random(KIND_IDS.length)];
    const next = [
      () => addBay(layout, row, kind)?.layout, () => bay && random(3) === 0 && removeBay(layout, bay.id),
      () => bay && moveBay(layout, bay.id, random(2) ? 1 : -1),
      () => bay && changeBay(layout, bay.id, { w: [20, 30, 40, 60, 80][random(5)], wall: [0, 60, 80, 100][random(4)] })
    ][random(4)]();
    if (next && fits(next)) layout = next;
    assert.ok(validLayout(layout));
    for (const r of ROW_IDS) spotsOf(layout, r).forEach((s, n, all) => assert.ok(!n || s.a >= all[n - 1].b - 1e-9));
  }
});

test('a sink far from the water, a hob beside a column or a missing appliance is pointed out', () => {
  const keys = layout => warnings(layout).map(w => w.key);
  assert.deepEqual(keys(moveBay(moveBay(IKEA_LAYOUT, 'sink', 1), 'dishwasher', -1)), ['water', 'washer']);
  assert.deepEqual(keys(removeBay(IKEA_LAYOUT, 'hob')), ['no-hob']);
  const other = changeBay(removeBay(IKEA_LAYOUT, 'hob'), 'north-drawers', { kind: 'hob' });
  assert.deepEqual(keys(other), ['outlet', 'hob-tall']);
});

test('the cabinet list counts equal cabinets together', () => {
  const list = Object.fromEntries(partsOf(IKEA_LAYOUT).map(p => [p.fr, p.count]));
  assert.equal(list['Meuble à 3 tiroirs 60 cm'], 3);
  assert.equal(list['Meuble haut 60 × 100 cm'], 4);
  assert.equal(list['Meuble haut avec hotte 60 × 100 cm'], 1);
});

test('cabinets are undone, saved, compared and taken from another version like any other choice', () => {
  const store = createStore(defaultState()), before = store.getState().design;
  const next = changeBay(IKEA_LAYOUT, 'pen-1', { kind: 'pans' });
  assert.ok(store.dispatch(setLayout(next, what)));
  assert.equal(store.dispatch(setLayout(next, what)), false);
  const changed = store.getState();
  assert.deepEqual(parseSave(serialize(changed)).state.design.kitchen.layout, next);
  store.dispatch(setKitchen('hardware', 'brass'));

  const [back] = differences(store.getState().design, before, store.getState()).filter(d => d.key === 'kitchen:layout');
  assert.equal(back.label.fr, 'Meubles de cuisine');
  store.dispatch(takeChoice(back, {}));
  assert.equal(layoutOf(store.getState().design.kitchen), IKEA_LAYOUT);
  assert.equal(store.getState().design.kitchen.hardware, 'brass');
  store.undo();
  assert.deepEqual(store.getState().design.kitchen.layout, next);
  store.dispatch(setLayout(IKEA_LAYOUT, what));
  assert.ok(!('layout' in store.getState().design.kitchen));

  const broken = JSON.parse(serialize(changed));
  broken.design.kitchen.layout.north.push({ id: 'z', kind: 'larder', w: 60, wall: 0 });
  const read = parseSave(JSON.stringify(broken));
  assert.equal(read.dropped, 1);
  assert.equal(read.state.design.kitchen.layout, undefined);
});
