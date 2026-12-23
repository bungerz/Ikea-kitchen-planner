import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/next/store/store.ts';
import { SEED_PIECES, defaultState } from '../src/next/store/seed.ts';
import {
  deletePiece, moveThing, placePiece, removeThing, openVersion, setBudget, setKitchen, setPaint, setPrefs, setPurchase, takePlaceOf,
  updatePiece
} from '../src/next/store/commands.ts';
import { shoppingList, snapshotOf } from '../src/next/store/shopping.ts';
import { CEILING_Y, asItem, floorItems, problemAt, replacedPoints, sameKind, spotFor } from '../src/next/store/place.ts';

const sofa = SEED_PIECES['seed-celestin'], lamp = SEED_PIECES['seed-alara'];
const row = (store, start) => shoppingList(store.getState()).rows.find(r => r.key.startsWith(start));
const mark = (store, r, patch) => store.dispatch(setPurchase(r.key, r.name, { ...patch, snapshot: snapshotOf(r) }));
const place = (store, piece, room, uid = 'p1', replaces) => {
  const { design, project } = store.getState();
  const spot = spotFor(piece, room, design, project.pieces);
  store.dispatch(placePiece(piece, { uid, pieceId: piece.id, room, x: spot.x, z: spot.z, rotY: spot.rotY }, replaces));
  return spot;
};

test('commands change the design with a description, and undo and redo walk through them', () => {
  const saves = [];
  const store = createStore(defaultState(), { save: s => (saves.push(s), true) });
  const before = store.getState().design;

  assert.equal(store.dispatch(setKitchen('doorId', before.kitchen.doorId)), false, 'no change, no step');
  assert.ok(store.dispatch(setKitchen('doorId', 'stensund-beige')));
  assert.ok(store.dispatch(setPaint('ch1', { paintId: 'dv-lin-naturel', coverage: 'all' })));
  assert.deepEqual(store.getSnapshot().past, [
    { fr: 'Façades : STENSUND Beige', en: 'Fronts: STENSUND Beige' },
    { fr: 'Murs : Lin Naturel (Chambre 1)', en: 'Walls: Lin Naturel (Bedroom 1)' }
  ]);
  assert.equal(saves.length, 2);

  assert.equal(store.undo().en, 'Walls: Lin Naturel (Bedroom 1)');
  store.undo();
  assert.equal(store.getState().design.kitchen.doorId, before.kitchen.doorId);
  assert.equal(store.getSnapshot().canUndo, false);
  assert.equal(store.undo(), null);
  store.redo();
  assert.equal(store.getState().design.kitchen.doorId, 'stensund-beige');
  store.dispatch(setKitchen('hardware', 'brass'));
  assert.equal(store.getSnapshot().canRedo, false, 'a new change drops the undone ones');
});

test('quick repeated moves are one step; view settings are not undone', () => {
  let time = 0;
  const store = createStore(defaultState(), { now: () => time });
  const { x, z } = store.getState().design.items.find(i => i.uid === 'coffee-sejour');
  for (let i = 1; i <= 3; i++) {
    time += 100;
    store.dispatch(moveThing(store.getState(), 'coffee-sejour', { x: x + i * .05, z, rotY: 0 }, { merge: true }));
  }
  assert.equal(store.getSnapshot().past.length, 1);
  store.dispatch(setPrefs({ sunHour: 9 }));
  store.undo();
  const table = store.getState().design.items.find(i => i.uid === 'coffee-sejour');
  assert.equal(table.x, x);
  assert.equal(store.getState().prefs.sunHour, 9);
});

test('purchases survive replacing the design, and undo never drops them', () => {
  const store = createStore(defaultState());
  const first = store.getState().design;
  const doors = row(store, 'kitchen:doors');
  mark(store, doors, { status: 'bought' });
  place(store, sofa, 'sejour');
  mark(store, row(store, 'piece:seed-celestin'), { status: 'ordered' });

  const other = { ...first, kitchen: { ...first.kitchen, doorId: 'stensund-beige' }, items: [] };
  store.dispatch(openVersion('v2', other, {}, 'Autre idée'));
  const list = shoppingList(store.getState());
  assert.equal(list.rows.find(r => r.key.startsWith('kitchen:doors')).status, 'to-buy', 'another front is not bought');
  assert.deepEqual(list.elsewhere.map(r => r.status).sort(), ['bought', 'ordered']);
  assert.equal(list.committedEur, doors.totalEur + 1199);
  assert.ok(store.getState().project.pieces[sofa.id]);

  store.dispatch(openVersion('v1', first, {}, 'Retour'));
  assert.equal(row(store, 'kitchen:doors').status, 'bought');
  store.undo(); store.undo();
  assert.equal(row(store, 'kitchen:doors').status, 'bought');
});

test('a blueprint piece is placed, listed once with its real price, and removed', () => {
  const store = createStore(defaultState());
  const spot = place(store, sofa, 'sejour');
  assert.ok(Number.isFinite(spot.x) && Number.isFinite(spot.z));
  let line = row(store, 'piece:seed-celestin');
  assert.equal(line.totalEur, 1199);
  assert.equal(line.estimate, false);
  place(store, sofa, 'ch3', 'p2');
  line = row(store, 'piece:seed-celestin');
  assert.equal(line.qty, 2);
  assert.equal(line.totalEur, 2398);
  store.dispatch(removeThing(store.getState(), 'p1'));
  store.dispatch(removeThing(store.getState(), 'p2'));
  assert.equal(row(store, 'piece:seed-celestin'), undefined);
  assert.ok(store.getState().project.pieces[sofa.id], 'the library keeps it');
});

test('a piece keeps its real size and finds a free place in an empty room', () => {
  const empty = { ...defaultState().design, items: [] };
  const spot = spotFor(sofa, 'ch3', empty, SEED_PIECES);
  const item = asItem({ uid: 'a', pieceId: sofa.id, room: 'ch3', ...spot }, sofa);
  assert.deepEqual([item.w, item.d, item.h], [2, .95, .85]);
  assert.equal(problemAt(item, floorItems(empty, SEED_PIECES)), null);
  assert.equal(spot.problem, null);
});

test('a hanging piece goes to the ceiling light point and takes its place on the list', () => {
  const store = createStore(defaultState());
  const price = shoppingList(store.getState()).totalEur;
  const spot = place(store, lamp, 'sejour');
  assert.equal(CEILING_Y, 2.5);
  assert.deepEqual([spot.x, spot.z], [1.55, 6.4]);
  const { design, project } = store.getState();
  assert.deepEqual([...replacedPoints(design, project.pieces)], ['dcl-sejour-dining']);
  assert.ok(!floorItems(design, project.pieces).some(i => i.uid === 'p1'), 'takes no floor space');
  const list = shoppingList(store.getState());
  assert.ok(!list.rows.some(r => r.key.startsWith('light:dcl-sejour-dining')));
  assert.equal(list.totalEur, Math.round((price - 79 + 69.9) * 100) / 100);
});

test('replacing a piece is one step', () => {
  const store = createStore(defaultState());
  const old = store.getState().design.items.find(i => i.uid === 'sofa-sejour');
  store.dispatch(placePiece(sofa, { uid: 'p1', pieceId: sofa.id, room: 'sejour', x: old.x, z: old.z, rotY: old.rotY }, old.uid));
  assert.ok(!store.getState().design.items.some(i => i.uid === old.uid));
  store.undo();
  assert.ok(store.getState().design.items.some(i => i.uid === old.uid));
  assert.equal(store.getState().design.placed.length, 0);
});

test('a price is never invented, but one can be entered', () => {
  const store = createStore(defaultState());
  const unknown = { ...sofa, id: 'mine', price: null };
  place(store, unknown, 'ch3');
  let line = row(store, 'piece:mine');
  assert.equal(line.unitPriceEur, null);
  assert.equal(shoppingList(store.getState()).unpriced, 1);
  mark(store, line, { unitPriceEur: 250 });
  assert.equal(row(store, 'piece:mine').totalEur, 250);
  assert.equal(shoppingList(store.getState()).unpriced, 0);
  store.dispatch(updatePiece({ ...unknown, name: 'Banquette' }));
  assert.equal(row(store, 'piece:mine').name, 'Banquette');
  store.dispatch(setBudget(9000));
  assert.equal(store.getState().project.budgetEur, 9000);
  store.undo();
  assert.equal(store.getState().project.budgetEur, null);
});

test('a new piece is offered the place of one of the same kind, and takes it in one step', () => {
  const store = createStore(defaultState(), { save: () => true });
  const offers = () => sameKind(sofa, 'sejour', store.getState().design, store.getState().project.pieces);
  assert.deepEqual(offers(), ['sofa-sejour']);
  assert.deepEqual(sameKind({ ...sofa, id: 'x', name: 'Table basse ronde' }, 'sejour', store.getState().design, {}), ['coffee-sejour']);
  assert.deepEqual(sameKind({ ...sofa, id: 'x', name: 'Objet' }, 'sejour', store.getState().design, {}), []);

  place(store, sofa, 'sejour');
  assert.deepEqual(offers(), ['sofa-sejour'], 'the piece does not offer to replace itself');
  const before = store.getState().design, old = before.items.find(i => i.uid === 'sofa-sejour');
  assert.ok(store.dispatch(takePlaceOf(store.getState(), 'p1', 'sofa-sejour')));
  const { design } = store.getState();
  assert.ok(!design.items.some(i => i.uid === 'sofa-sejour'));
  const [moved] = design.placed;
  assert.deepEqual([moved.x, moved.z, moved.rotY], [old.x, old.z, old.rotY]);
  store.undo();
  assert.deepEqual(store.getState().design, before);
  assert.equal(store.dispatch(takePlaceOf(store.getState(), 'p1', 'missing')), false);
});

test('a corrected or deleted piece can be undone, without losing pieces added since', () => {
  const store = createStore(defaultState());
  const mine = { ...sofa, id: 'mine', name: 'fauteuil Berti' }, other = { ...sofa, id: 'other' };
  place(store, mine, 'sejour', 'u1');
  assert.equal(store.dispatch(updatePiece({ ...mine, price: 5 })), true);
  place(store, other, 'sejour', 'u2');
  store.undo();
  store.undo();
  assert.equal(store.getState().project.pieces.mine.price, sofa.price);
  assert.ok(store.getState().project.pieces.other, 'undoing the correction keeps the later piece');
  store.redo();
  assert.equal(store.getState().project.pieces.mine.price, 5);

  store.dispatch(deletePiece(store.getState().project.pieces.mine));
  assert.ok(!('mine' in store.getState().project.pieces));
  assert.equal(store.getState().design.placed.length, 0);
  store.undo();
  assert.equal(store.getState().project.pieces.mine.price, 5);
  assert.equal(store.getState().design.placed[0].uid, 'u1');
  assert.equal(shoppingList(store.getState()).rows.find(r => r.key.startsWith('piece:mine')).name, 'Fauteuil Berti');
});

test('the exports hold the same lines and total as the screen', async () => {
  const { exportRows, exportBudgetCsv } = await import('../src/core/shopping.js');
  const store = createStore(defaultState());
  place(store, { ...sofa, id: 'mine', name: 'fauteuil Berti', price: 679.5, brand: 'Marque', url: 'https://example.com/berti' }, 'sejour');
  const list = shoppingList(store.getState()), lines = list.rows.map(r => r.full), rows = exportRows(lines, 'fr');
  assert.equal(rows.length, list.rows.length + 2);
  assert.equal(rows.at(-1)[9], list.totalEur);
  const mine = rows.find(r => r[1] === 'Fauteuil Berti');
  assert.deepEqual([mine[2], mine[8], mine[10]], ['Marque', 679.5, 'https://example.com/berti']);
  assert.match(mine[5], /^\d+(\.\d)? × \d+(\.\d)? × \d+(\.\d)?$/);
  assert.match(exportBudgetCsv({ lines }, 'fr', ';'), /;679,5;679,5;https:/);
  assert.ok(rows.slice(1, -1).filter(r => r !== mine).every(r => !r[12].includes('Lien saisi')), 'search links are not product links');
});
