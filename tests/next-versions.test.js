import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { importProject, markVersion, moveThing, openVersion, placePiece, removeThing, setBudget, setKitchen, setPaint, setPurchase, takeChoice }
  from '../src/next/store/commands.ts';
import { loadState, saveState } from '../src/next/store/persist.ts';
import { SEED_PIECES, defaultState } from '../src/next/store/seed.ts';
import { createStore } from '../src/next/store/store.ts';
import { differences, same, suggestName } from '../src/next/versions/differences.ts';
import { createLibrary, exportProject, parseVersion, readProject, versionOf } from '../src/next/versions/library.ts';

const OWN = { ...SEED_PIECES['seed-celestin'], id: 'own-1', name: 'Notre canapé', price: 900 };
let n = 0;
const library = async (name = 'test-' + n++) => { const l = createLibrary(() => indexedDB, name); await l.load(); return l; };
const words = list => list.map(d => d.label.fr);
/** Save the current plan the way the app does. */
async function save(store, lib, name) {
  const v = versionOf(store.getState(), name, store.getState().openVersion);
  await lib.add(v);
  store.dispatch(markVersion(v.id));
  return v;
}

test('versions are builds to return to and continue from; later ones stay', async () => {
  const store = createStore(defaultState()), lib = await library();
  const light = await save(store, lib, 'Cuisine claire');
  store.dispatch(setKitchen('countertopId', 'x'));
  const second = await save(store, lib, 'Autre plan');
  store.dispatch(setPurchase('k', 'Canapé', { status: 'bought' }));

  store.dispatch(openVersion(light.id, light.design, light.pieces, light.name));
  assert.ok(same(store.getState().design, light.design));
  assert.equal(store.getState().project.purchases.k.status, 'bought', 'purchases belong to the project');
  store.dispatch(setKitchen('hardware', 'brass'));
  const branch = await save(store, lib, 'Claire et laiton');
  assert.equal(branch.parentId, light.id);
  assert.deepEqual(lib.getSnapshot().versions.map(v => v.id).sort(), [light.id, second.id, branch.id].sort());
  assert.notEqual(light.design.kitchen.hardware, 'brass', 'a saved version never changes');

  // Undo walks back over the save and the opening, with the right starting point each time.
  store.undo();
  assert.equal(store.getState().design.kitchen.hardware, light.design.kitchen.hardware);
  store.undo();
  assert.equal(store.getState().openVersion, second.id);
  assert.equal(store.getState().design.kitchen.countertopId, 'x');
});

test('versions survive a reload, renaming and removal', async () => {
  const store = createStore(defaultState()), lib = await library('kept');
  store.dispatch(placePiece(OWN, { uid: 'p1', pieceId: OWN.id, room: 'sejour', x: 2, z: 2, rotY: 0 }));
  const a = await save(store, lib, 'A'), b = await save(store, lib, 'B'), c = await save(store, lib, 'C');
  assert.deepEqual(Object.keys(a.pieces), [OWN.id], 'it carries the pieces it uses');
  await lib.rename(a.id, '  Départ ');
  await lib.remove(b.id);
  const again = (await library('kept')).getSnapshot();
  assert.equal(again.status, 'ready');
  assert.equal(again.versions.find(v => v.id === a.id).name, 'Départ');
  assert.equal(again.versions.find(v => v.id === c.id).parentId, a.id);
  assert.equal(again.versions.length, 2);
  assert.ok(same(again.versions.find(v => v.id === a.id).design, a.design), 'reading it back is not a change');

  const data = new Map(), db = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  saveState(db, store.getState());
  assert.equal(loadState(db).state.openVersion, c.id);
});

test('without storage nothing is lost silently', async () => {
  const lib = createLibrary(() => { throw new Error('private'); });
  await lib.load();
  assert.equal(lib.getSnapshot().status, 'unavailable');
  await assert.rejects(lib.add(versionOf(defaultState(), 'A', null)));
  assert.equal(lib.getSnapshot().versions.length, 0);
});

test('differences are told in words, and each can be taken alone', () => {
  const store = createStore(defaultState()), from = store.getState().design;
  store.dispatch(setKitchen('doorId', 'stensund-beige'));
  store.dispatch(moveThing(store.getState(), 'coffee-sejour', { x: 1, z: 1, rotY: 0 }));
  store.dispatch(removeThing(store.getState(), 'sofa-sejour'));
  store.dispatch(placePiece(OWN, { uid: 'p1', pieceId: OWN.id, room: 'sejour', x: 2, z: 2, rotY: 0 }));
  store.dispatch(setPaint('ch1', { paintId: 'dv-lin-naturel', coverage: 'all' }));
  const to = store.getState().design, list = differences(from, to, store.getState());
  assert.equal(list.length, 5);
  assert.equal(words(list)[0], 'Façades : STENSUND Beige');
  for (const end of [/déplacé \(Séjour/, /retiré \(Séjour/, /^Notre canapé : ajouté \(Séjour/, /^Murs : Lin Naturel \(Chambre 1\)/]) {
    assert.ok(words(list).some(w => end.test(w)), `${end} in ${words(list)}`);
  }
  assert.ok(same(list.reduce((d, x) => x.apply(d), from), to), 'taking them all gives the other version');
  assert.deepEqual(differences(to, to, store.getState()), []);

  const other = createStore(defaultState());
  const added = list.find(d => d.key === 'thing:p1');
  assert.ok(other.dispatch(takeChoice(added, { [OWN.id]: OWN })));
  assert.equal(other.getState().project.pieces[OWN.id], OWN, 'the piece comes with the choice');
  assert.equal(other.getState().design.kitchen.doorId, from.kitchen.doorId);
  assert.equal(other.dispatch(takeChoice(added, {})), false, 'already taken');

  assert.equal(suggestName(list.slice(0, 1), 3).fr, 'Façades : STENSUND Beige');
  assert.match(suggestName(list, 3).fr, / \+ [34]$/);
  assert.equal(suggestName([], 3).fr, 'Version 4');
});

test('a project file carries everything to another device', async () => {
  const store = createStore(defaultState()), lib = await library();
  store.dispatch(placePiece(OWN, { uid: 'p1', pieceId: OWN.id, room: 'sejour', x: 2, z: 2, rotY: 0 }));
  const a = await save(store, lib, 'A');
  store.dispatch(setBudget(20000));
  const file = exportProject(store.getState(), lib.getSnapshot().versions);
  const read = readProject(file);
  assert.equal(read.skipped, 0);

  const phone = createStore(defaultState()), phoneLib = await library();
  phone.dispatch(setPurchase('mine', 'Lampe', { status: 'ordered' }));
  assert.equal(await phoneLib.add(...read.versions), 1);
  assert.equal(await phoneLib.add(...read.versions), 0, 'importing twice adds nothing');
  phone.dispatch(importProject(read.state, read.state.openVersion));
  const { design, project, openVersion: open } = phone.getState();
  assert.ok(same(design, store.getState().design));
  assert.deepEqual([open, project.budgetEur, project.purchases.mine.status], [a.id, 20000, 'ordered']);
  phone.undo();
  assert.equal(phone.getState().design.placed.length, 0);

  for (const bad of ['', '{}', '[]', '{"format":"cassiopee-project","version":1,"versions":[]}']) assert.throws(() => readProject(bad), bad);
  const damaged = JSON.parse(file);
  damaged.versions.push({ id: 'x' }, null);
  assert.equal(readProject(JSON.stringify(damaged)).skipped, 2);
  assert.equal(parseVersion({ ...a, thumbnail: 'https://tracker.example/x.jpg' }).thumbnail, undefined);
});
