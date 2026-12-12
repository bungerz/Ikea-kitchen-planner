import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, SCENARIOS_KEY, LEGACY_STORAGE_KEY, LEGACY_SCENARIOS_KEY,
  createDefaultState, createDesignStore, createUndoManager, loadSavedState,
  mergeAndValidateState, saveState, loadScenarios, saveScenarioSlot, serializeDesignPayload
} from '../src/core/state.js';

function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => data.get(key) ?? null,
    setItem(key, value) { data.set(key, value); }
  };
}

const v2 = {
  schemaVersion: 2, items: [], lightingMode: 'daylight',
  kitchen: { doorId: 'bodbyn-blanc-casse' },
  showBuilding: false, showCurtains: false, sunSeason: 'winter', sunHour: 18
};
const slot = { savedAt: '2026-03-01T10:00:00Z', payload: v2 };

test('v2 autosave and scenarios upgrade independently and preserve original bytes', () => {
  const original = JSON.stringify(v2);
  const scenarios = JSON.stringify({ A: slot, C: slot });
  const db = storage({ [LEGACY_STORAGE_KEY]: original, [LEGACY_SCENARIOS_KEY]: scenarios });
  const next = loadSavedState(db);
  assert.equal(next.schemaVersion, 3);
  assert.deepEqual(next.items, []);
  assert.equal(next.kitchen.doorId, v2.kitchen.doorId);
  assert.equal(next.kitchen.hardware, 'black');
  assert.equal(next.qualityTier, 'auto');
  assert.equal(next.locale, 'fr');
  assert.deepEqual(next.purchases, {});
  assert.equal(next.d65Override, true);
  assert.equal(next.showBuilding, false);
  assert.equal(next.showCurtains, false);
  assert.equal(JSON.parse(db.getItem(STORAGE_KEY)).schemaVersion, 3);
  assert.equal(loadScenarios(db).A.savedAt, slot.savedAt);
  assert.equal(JSON.parse(db.getItem(SCENARIOS_KEY)).C.payload.schemaVersion, 3);
  assert.equal(saveScenarioSlot('B', next, db), true);
  assert.deepEqual(Object.keys(loadScenarios(db)).sort(), ['A', 'B', 'C']);
  assert.equal(saveScenarioSlot('D', next, db), false);
  next.sunHour = 14;
  assert.equal(saveState(next, db), true);
  assert.equal(loadSavedState(db).sunHour, 14);
  assert.equal(loadScenarios(db).B.payload.sunHour, 18);
  assert.equal(db.getItem(LEGACY_STORAGE_KEY), original);
  assert.equal(db.getItem(LEGACY_SCENARIOS_KEY), scenarios);
});

test('unversioned layouts preserve GLB references even when IndexedDB is absent', () => {
  const glb = { kind: 'customGlb', uid: 'table', glbId: 'local-only', room: 'sejour', x: 1, z: 7 };
  const state = mergeAndValidateState({ items: [glb] });
  assert.deepEqual(serializeDesignPayload(state).items, [glb]);
});

test('v2 shared library edits repair cached dimensions without relaxing v3 validation', () => {
  const template = { w: 1.2, d: 0.4, h: 0.48, spec: { w: 1.5, d: 0.4, h: 0.48, recipe: 'entry-bench' } };
  const placed = { ...template, kind: 'customParametric', uid: 'bench', x: 1, z: 2 };
  const design = { ...v2, items: [placed], customLibrary: [template] };
  const migrated = mergeAndValidateState(design);
  assert.equal(migrated.items[0].w, 1.5);
  assert.equal(migrated.customLibrary[0].spec.parts[0].size[0], 1.5);
  assert.equal(migrated.customLibrary[0].w, 1.5);
  assert.equal(template.w, 1.2);
  assert.throws(() => mergeAndValidateState({ ...design, schemaVersion: 3 }), /Inconsistent/);
});

test('quota errors recover legacy data in memory and never report a successful save', () => {
  const db = storage({ [LEGACY_STORAGE_KEY]: JSON.stringify(v2), [LEGACY_SCENARIOS_KEY]: JSON.stringify({ B: slot }) });
  db.setItem = () => { throw new Error('quota'); };
  const errors = [];
  const store = createDesignStore({ storage: db, onError: e => errors.push(e.message) });
  assert.equal(store.state.sunHour, 18);
  assert.equal(store.scenarios().B.payload.sunHour, 18);
  assert.equal(store.saveScenario('B'), false);
  store.state.sunHour = 14;
  assert.equal(store.commit('Light'), false);
  assert.equal(JSON.parse(store.exportJSON()).sunHour, 14);
  assert.deepEqual(errors, ['quota', 'quota', 'quota', 'quota']);
  assert.equal(db.getItem(STORAGE_KEY), null);
  assert.equal(db.getItem(SCENARIOS_KEY), null);
  assert.equal(saveState(store.state, null), false);
});

test('invalid or newer saves survive later edits, even if another tab wrote them', () => {
  const db = storage();
  const state = createDefaultState();
  assert.equal(saveState(state, db), true);
  for (const raw of ['{', 'null', '[]', '{}', '{"items":[null]}', '{"schemaVersion":999,"items":[]}']) {
    db.setItem(STORAGE_KEY, raw);
    assert.equal(saveState(state, db), false);
    const errors = [];
    assert.deepEqual(loadSavedState(db, e => errors.push(e)), createDefaultState());
    assert.equal(errors.length, 1);
    assert.equal(db.getItem(STORAGE_KEY), raw);
  }
  const mixed = JSON.stringify({ A: slot, B: { ...slot, payload: { ...v2, schemaVersion: 4 } } });
  db.setItem(SCENARIOS_KEY, mixed);
  assert.deepEqual(Object.keys(loadScenarios(db)), ['A']);
  assert.equal(saveScenarioSlot('C', state, db), false);
  assert.equal(db.getItem(SCENARIOS_KEY), mixed);
});

test('invalid JSON import is atomic and exported designs omit transient UI and provider config', () => {
  const store = createDesignStore({ storage: storage() });
  const live = store.state;
  const first = live.items[0];
  for (const invalid of [
    { schemaVersion: 4, items: [] }, { items: [first, first] }, { items: [{ ...first, x: Infinity }] },
    { purchases: [] }, { kitchen: { doorId: 'unknown' } }, { showCurtains: 'false' }, { sunHour: -1 }
  ]) assert.throws(() => store.restore(invalid));
  assert.deepEqual(live, createDefaultState());
  assert.equal(store.history.canUndo(), false);
  live.openDrawer = 'storage';
  live.aiConfig = { apiKey: 'example' };
  store.restore({ ...v2, openDrawer: 'prompt', toolMode: 'studio' });
  assert.equal(live, store.state);
  assert.equal(live.openDrawer, 'storage');
  assert.equal(live.toolMode, 'navigate');
  assert.equal(live.showCurtains, false);
  const json = store.exportJSON();
  assert.doesNotMatch(json, /openDrawer|toolMode|apiKey|aiConfig/);
  assert.equal(JSON.parse(json).schemaVersion, 3);
});

test('one history step preserves geometry, custom library and purchase details together', () => {
  const db = storage();
  const store = createDesignStore({ storage: db });
  const state = store.state;
  const prior = state.items.length;
  state.items.push({ uid: 'desk', kind: 'desk', room: 'ch3', x: 2, z: 1 });
  state.customLibrary.push({ label: 'Desk', spec: { w: 1.6, d: 0.5, h: 0.75, recipe: 'desk' } });
  state.purchases['item:desk'] = { status: 'ordered', qty: 1 };
  state.qualityTier = 'mobile';
  state.locale = 'en';
  assert.equal(store.commit('Desk'), true);
  assert.equal(store.undo(), true);
  assert.equal(state.items.length, prior);
  assert.deepEqual(state.customLibrary, []);
  assert.deepEqual(state.purchases, {});
  assert.equal(store.redo(), true);
  assert.equal(state.customLibrary[0].spec.w, 1.6);
  assert.equal(state.purchases['item:desk'].status, 'ordered');
  assert.equal(loadSavedState(db).locale, 'en');
  assert.equal(loadSavedState(db).qualityTier, 'mobile');
  assert.equal(store.history.entries()[1].label, 'Desk');
  assert.equal(store.jump(0), true);
  assert.equal(store.history.entries()[0].current, true);
  assert.equal(store.jump(4), false);
  store.commit('No change');
  assert.equal(store.history.canRedo(), true);
  state.theme = 'dark';
  store.commit('New branch');
  assert.equal(store.history.canRedo(), false);
  assert.equal(loadSavedState(db).items.length, prior);
});

test('history limits bound memory and detached snapshots cannot mutate prior edits', () => {
  const history = createUndoManager(2);
  const state = createDefaultState();
  for (const hour of [12, 13, 14]) {
    state.sunHour = hour;
    history.snapshot(state, String(hour));
  }
  assert.deepEqual(history.entries().map(e => e.label), ['13', '14']);
  history.undo().items.length = 0;
  assert.equal(history.undo(), null);
  history.redo();
  assert.deepEqual(history.undo().items, state.items);
});
