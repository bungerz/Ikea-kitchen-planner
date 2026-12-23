import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/core/designSchema.js';
import { LEGACY_SCENARIOS_KEY, LEGACY_STORAGE_KEY, SCENARIOS_KEY, STORAGE_KEY } from '../src/core/state.js';
import { BACKUP_KEY, HISTORY_KEY, NEXT_KEY, loadHistory, loadState, saveState } from '../src/next/store/persist.ts';
import { SEED_PIECES, defaultState } from '../src/next/store/seed.ts';
import { createStore } from '../src/next/store/store.ts';
import { placePiece, setKitchen, setPaint } from '../src/next/store/commands.ts';
import { shoppingList } from '../src/next/store/shopping.ts';

function storage(entries = {}, { full = false } = {}) {
  const data = new Map(Object.entries(entries)), writes = [];
  return {
    data, writes,
    getItem: k => data.get(k) ?? null,
    setItem(k, v) { if (full) throw new Error('QuotaExceededError'); writes.push(k); data.set(k, v); },
    removeItem() { throw new Error('nothing is ever deleted'); }
  };
}
const OLD_KEYS = [STORAGE_KEY, LEGACY_STORAGE_KEY, SCENARIOS_KEY, LEGACY_SCENARIOS_KEY];
const oldSave = (version, change = {}) => {
  const state = createDefaultState();
  state.kitchen.doorId = 'bodbyn-blanc-casse';
  state.locale = 'en';
  state.items = state.items.filter(i => i.room === 'sejour');
  state.purchases = { 'item:sofa-sejour': { status: 'bought', variant: undefined } };
  const payload = {
    kitchen: state.kitchen, items: state.items, roomPaints: state.roomPaints, roomFixtures: state.roomFixtures,
    locale: state.locale, purchases: state.purchases, sunHour: 11, ...change
  };
  if (version > 1) payload.schemaVersion = version;
  return JSON.stringify(payload);
};

for (const [version, key] of [[1, LEGACY_STORAGE_KEY], [2, LEGACY_STORAGE_KEY], [3, STORAGE_KEY]]) {
  test(`a v${version} save is imported on first run without touching the old keys`, () => {
    const db = storage({ [key]: oldSave(version), [SCENARIOS_KEY]: '{"A":{}}' });
    const before = new Map(db.data);
    const { state, notice, writable } = loadState(db);
    assert.equal(notice, 'imported');
    assert.ok(writable);
    assert.equal(state.design.kitchen.doorId, 'bodbyn-blanc-casse');
    assert.equal(state.prefs.lang, 'en');
    assert.equal(state.prefs.sunHour, 11);
    assert.equal(shoppingList(state).rows.find(r => r.key.startsWith('item:sofa-sejour')).status, 'bought');
    assert.deepEqual(db.writes, []);
    saveState(db, state);
    assert.deepEqual(db.writes, [NEXT_KEY]);
    for (const k of OLD_KEYS) assert.equal(db.data.get(k), before.get(k));
  });
}

test('the current old save wins over the older one, and later runs keep the new save', () => {
  const db = storage({
    [STORAGE_KEY]: oldSave(3),
    [LEGACY_STORAGE_KEY]: oldSave(2, { sunHour: 7 })
  });
  const first = loadState(db);
  assert.equal(first.state.prefs.sunHour, 11);
  const store = createStore(first.state, { save: s => saveState(db, s) });
  store.dispatch(setKitchen('doorId', 'havstorp-beige'));
  const sofa = SEED_PIECES['seed-celestin'];
  store.dispatch(placePiece({ ...sofa, id: 'mine', name: 'Mon canapé' },
    { uid: 'p1', pieceId: 'mine', room: 'ch3', x: 2, z: 1.5, rotY: 0 }));
  const again = loadState(db);
  assert.equal(again.notice, null);
  assert.equal(again.state.design.kitchen.doorId, 'havstorp-beige');
  assert.deepEqual(again.state.design.placed, store.getState().design.placed);
  assert.equal(again.state.project.pieces.mine.name, 'Mon canapé');
  assert.equal(again.state.project.pieces['seed-celestin'], sofa);
  assert.ok(!JSON.parse(db.data.get(NEXT_KEY)).project.pieces['seed-celestin'], 'built-ins are not copied');
});

test('an unreadable new save is copied aside before anything replaces it', () => {
  for (const raw of ['{oops', '{"format":"cassiopee-next","version":1,"design":{},"project":{}}', '[1]']) {
    const db = storage({ [NEXT_KEY]: raw });
    const { state, notice, writable } = loadState(db);
    assert.equal(notice, 'invalid');
    assert.ok(writable);
    assert.equal(db.data.get(BACKUP_KEY), raw);
    assert.deepEqual(state.design, defaultState().design);
  }
});

test('a bad piece or placement is left out and the rest is kept', () => {
  const state = defaultState();
  state.design.placed = [
    { uid: 'ok', pieceId: 'seed-alara', room: 'sejour', x: 1.55, z: 6.4, rotY: 0 },
    { uid: 'gone', pieceId: 'missing', room: 'sejour', x: 1, z: 6, rotY: 0 }
  ];
  const data = JSON.parse(JSON.stringify({ format: 'cassiopee-next', version: 1, ...state }));
  data.project.pieces = { bad: { id: 'bad', name: 'x', price: -3 } };
  const db = storage({ [NEXT_KEY]: JSON.stringify(data) });
  const loaded = loadState(db);
  assert.equal(loaded.notice, 'invalid');
  assert.deepEqual(loaded.state.design.placed.map(p => p.uid), ['ok']);
  assert.ok(!loaded.state.project.pieces.bad);
  assert.ok(db.data.has(BACKUP_KEY));
});

test('a save from a newer version, a full disk or a bad old save never destroys data', () => {
  const newer = JSON.stringify({ format: 'cassiopee-next', version: 9 });
  let db = storage({ [NEXT_KEY]: newer });
  let loaded = loadState(db);
  assert.equal(loaded.notice, 'newer');
  assert.equal(loaded.writable, false);
  assert.deepEqual(db.writes, []);

  db = storage({ [NEXT_KEY]: '{oops' }, { full: true });
  loaded = loadState(db);
  assert.equal(loaded.writable, false, 'no copy could be made, so the save stays as it is');
  assert.equal(saveState(db, loaded.state), false);
  assert.equal(db.data.get(NEXT_KEY), '{oops');

  db = storage({ [STORAGE_KEY]: '{"schemaVersion":99}' });
  loaded = loadState(db);
  assert.equal(loaded.notice, 'old-invalid');
  assert.deepEqual(loaded.state.design, defaultState().design);
  assert.equal(db.data.get(STORAGE_KEY), '{"schemaVersion":99}');

  loaded = loadState({ getItem() { throw new Error('private mode'); }, setItem() {} });
  assert.equal(loaded.notice, 'unavailable');
  assert.equal(loaded.writable, false);
});

test('changes can still be undone after a reload, but only on the save they belong to', () => {
  const db = new Map(), storage = { getItem: k => db.get(k) ?? null, setItem: (k, v) => db.set(k, v), removeItem: k => db.delete(k) };
  const open = () => {
    const { state } = loadState(storage);
    return createStore(state, { save: (s, h) => saveState(storage, s, h), history: loadHistory(storage, state) });
  };
  const first = open(), before = first.getState().design.kitchen.doorId;
  first.dispatch(setKitchen('doorId', 'stensund-beige'));
  first.dispatch(setPaint('ch1', { paintId: 'dv-lin-naturel', coverage: 'all' }));
  first.undo();

  const again = open();
  assert.equal(again.redo().fr, 'Murs : Lin Naturel (Chambre 1)');
  again.undo();
  assert.equal(again.undo().fr, 'Façades : STENSUND Beige');
  assert.equal(again.getState().design.kitchen.doorId, before);

  const kept = db.get(HISTORY_KEY);
  db.set(HISTORY_KEY, kept.replace('"doorId":"stensund-beige"', '"doorId":7'));
  saveState(storage, loadState(storage).state);
  assert.doesNotThrow(open);
  db.set(HISTORY_KEY, kept);
  saveState(storage, { ...loadState(storage).state, openVersion: 'elsewhere' });
  assert.equal(open().getSnapshot().canUndo, false, 'another save: its history is ignored');
});

test('when storage is full, the undo history gives way to the work', () => {
  const db = new Map([[HISTORY_KEY, 'x'.repeat(500)]]);
  const storage = {
    getItem: k => db.get(k) ?? null, removeItem: k => db.delete(k),
    setItem(k, v) { if (k === HISTORY_KEY || db.has(HISTORY_KEY)) throw new Error('full'); db.set(k, v); }
  };
  assert.equal(saveState(storage, loadState(storage).state, { past: [], future: [] }), true);
  assert.ok(db.has(NEXT_KEY) && !db.has(HISTORY_KEY));
});
