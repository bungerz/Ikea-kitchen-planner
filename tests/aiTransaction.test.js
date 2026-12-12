import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretPromptAsync } from '../src/promptStudio.js';
import { commitDesign } from '../src/ai/transaction.js';
import { createDefaultState, createDesignStore, STORAGE_KEY, SCHEMA_VERSION } from '../src/core/state.js';
import { proposePlacement, inspectPlacement } from '../src/core/placement.js';
import { computeApartmentBudget } from '../src/core/budget.js';
import { lineNotes, editPurchase } from '../src/core/shopping.js';

const offline = { aiConfig: { provider: 'offline' } };
const row = state => computeApartmentBudget(state).lines.find(line => line.itemUid);

function emptyStore(locale = 'fr') {
  const values = new Map([[STORAGE_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, items: [], locale })]]);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  return { store: createDesignStore({ storage }), storage };
}

function placement(store, result) {
  assert.equal(result.type, 'spawnComponent');
  const proposal = proposePlacement(result.item, store.state.items);
  assert.equal(proposal.ok, true, proposal.reason);
  return proposal.item;
}

test('mocked prompt → draft → accepted design and purchases → resized model → undo and redo', async t => {
  const { store, storage } = emptyStore();
  const { state, history } = store;
  const model = {
    name: 'Banc en bois', w: 1.2, d: .4, h: .8,
    parts: [{ shape: 'box', size: [1.2, .8, .4], pos: [0, .4, 0], mat: { type: 'wood', finish: 'oak' } }],
    priceEur: 1, reference: 'fabricated', url: 'https://made-up.example'
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ message: { content: JSON.stringify(model) } }]
  }));
  const result = await interpretPromptAsync(
    'banc, marque: Exemple, produit: Alba, réf. X-123, prix 89,99 €, budget 120 € https://example.org/banc',
    { aiConfig: { provider: 'openai', apiKey: 'example-only' } }
  );
  assert.equal(fetch.mock.callCount(), 1);
  assert.match(result.item.label, /Banc en bois/);
  const draft = placement(store, result);
  assert.equal(history.entries().length, 1);
  assert.equal(row(state), undefined);
  assert.deepEqual(state.customLibrary, []);
  const accepted = commitDesign(store, result, draft);
  assert.equal(accepted.ok, true, accepted.reason);
  assert.equal(inspectPlacement(accepted.item, state.items).ok, true);
  assert.equal(state.items[0].uid, draft.uid);
  assert.equal(state.customLibrary[0].uid, draft.uid);
  assert.deepEqual(state.customLibrary[0].spec, accepted.item.spec);
  assert.deepEqual(state.customLibrary[0].suggestion, { brand: 'Exemple', product: 'Alba' });
  const copy = { ...state.customLibrary[0], kind: 'customParametric', room: 'ch3', uid: 'copy' };
  assert.equal(row({ items: [copy], purchases: state.purchases }).unitPriceEur, null);
  assert.notEqual(state.customLibrary[0].spec, accepted.item.spec);
  assert.notEqual(accepted.item.spec, draft.spec);
  assert.equal(history.entries().length, 2);
  assert.equal(history.entries().at(-1).label, 'Placer le meuble');
  assert.doesNotMatch(store.exportJSON(), /example-only|fabricated|made-up/);
  const line = row(state);
  assert.equal(line.id, 'item:' + draft.uid);
  assert.equal(line.product, 'Alba');
  assert.equal(line.brand, 'Exemple');
  assert.equal(line.reference, 'X-123');
  assert.equal(line.unitPriceEur, 89.99);
  assert.equal(line.priceType, 'entered');
  assert.equal(line.status, 'to-buy');
  assert.equal(line.url, 'https://example.org/banc');
  assert.match(lineNotes(line, 'en'), /User-supplied/);
  assert.doesNotMatch(lineNotes(line, 'en'), /Unverified suggestion/);

  const edit = await interpretPromptAsync('30 cm wider', { ...offline, selectedItem: accepted.item });
  assert.equal(edit.edit, true);
  const changed = commitDesign(store, edit, placement(store, edit));
  assert.equal(changed.ok, true, changed.reason);
  assert.equal(changed.item.uid, draft.uid);
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].w, 1.5);
  assert.equal(state.customLibrary.length, 1);
  assert.equal(state.customLibrary[0].w, 1.5);
  assert.equal(row(state).dimensions, '150 × 40 × 80');
  assert.equal(row(state).reference, 'X-123');
  assert.equal(row(state).totalEur, 89.99);
  assert.equal(history.entries().length, 3);
  assert.equal(history.entries().at(-1).label, 'Modifier le meuble');
  assert.deepEqual(row(createDesignStore({ storage }).state), row(state));

  assert.ok(store.undo());
  assert.equal(state.items[0].w, 1.2);
  assert.equal(state.customLibrary[0].w, 1.2);
  assert.deepEqual(row(state), line);
  assert.ok(store.undo());
  assert.deepEqual(state.items, []);
  assert.deepEqual(state.purchases, {});
  assert.deepEqual(state.customLibrary, []);
  assert.equal(row(state), undefined);
  assert.ok(store.redo());
  assert.deepEqual(row(state), line);
});

test('accept rechecks model, purchase, identity and current placement before a single write', async () => {
  const { store } = emptyStore();
  const result = await interpretPromptAsync('banc', offline);
  const draft = placement(store, result);
  function reject(change, item, reason) {
    const before = structuredClone(store.state);
    const history = store.history.entries();
    assert.deepEqual(commitDesign(store, change, item), { ok: false, reason });
    assert.deepEqual(store.state, before);
    assert.deepEqual(store.history.entries(), history);
  }
  reject(result, { ...draft, w: 2.1 }, 'model');
  reject(result, { ...draft, spec: { ...draft.spec, parts: [] } }, 'model');
  reject(result, { ...draft, uid: 'other' }, 'model');
  reject({ ...result, edit: true }, draft, 'stale');
  reject({ ...result, purchase: { url: 'javascript:alert(1)' } }, draft, 'purchase');
  reject({ ...result, purchase: { unitPriceEur: -1 } }, draft, 'purchase');
  reject(result, { ...draft, x: -55 }, 'bounds');
  store.state.items.push({ ...draft, uid: 'new-obstacle' });
  reject(result, draft, 'collision');
  store.state.items.pop();
  assert.ok(commitDesign(store, result, draft).ok);
  reject(result, draft, 'stale');
});

test('cheaper IKEA searches do not inherit custom estimates, references or purchase status', async () => {
  const { store } = emptyStore('en');
  const result = await interpretPromptAsync('create a bench', offline);
  const accepted = commitDesign(store, result, placement(store, result));
  const { state } = store;
  const line = row(state);
  assert.equal(line.priceType, 'custom');
  assert.equal(line.brand, 'Custom / to be made');
  assert.equal(store.history.entries().at(-1).label, 'Place piece');
  editPurchase(state, line, { status: 'ordered', reference: 'ABC', unitPriceEur: 295 });
  store.commit('Order');
  const cheaper = await interpretPromptAsync('cheaper alternative', { ...offline, selectedItem: accepted.item });
  assert.equal(commitDesign(store, cheaper, placement(store, cheaper)).ok, true);
  const suggestion = row(state);
  assert.equal(suggestion.status, 'to-buy');
  assert.equal(suggestion.unitPriceEur, null);
  assert.equal(suggestion.reference, '');
  assert.equal(suggestion.brand, 'IKEA');
  assert.match(suggestion.url, /^https:\/\/www.ikea.com\/fr\/fr\/search/);
  assert.match(lineNotes(suggestion, 'en'), /Unverified suggestion/);
  assert.equal(store.history.entries().at(-1).label, 'Edit piece');
  assert.ok(store.undo());
  assert.equal(row(state).status, 'ordered');
  assert.equal(row(state).reference, 'ABC');
  assert.equal(row(state).totalEur, 295);
});

test('a priced catalogue replacement stays at the selected index and gets a fresh order', async () => {
  const { store } = emptyStore();
  const { state } = store;
  const get = uid => createDefaultState().items.find(item => item.uid === uid);
  const bed = get('bed-ch3');
  state.items = [get('bed-ch1'), bed, get('bed-ch2')];
  const bedLine = () => computeApartmentBudget(state).lines.find(line => line.itemUid === bed.uid);
  editPurchase(state, bedLine(), { status: 'bought', reference: 'OLD' });
  store.commit('Initial purchase');
  const cheaper = await interpretPromptAsync('cheaper', { ...offline, selectedItem: bed });
  const result = commitDesign(store, cheaper, placement(store, cheaper));
  assert.ok(result.ok, result.reason);
  assert.deepEqual(state.items.map(i => i.uid), ['bed-ch1', 'bed-ch3', 'bed-ch2']);
  assert.equal(state.items[1].modelId, 'slattum');
  assert.equal(state.customLibrary.length, 0);
  assert.equal(bedLine().priceType, 'catalog');
  assert.equal(bedLine().unitPriceEur, 199);
  assert.equal(bedLine().status, 'to-buy');
  assert.equal(bedLine().reference, '');
  assert.ok(store.undo());
  assert.equal(bedLine().status, 'bought');
  assert.equal(bedLine().reference, 'OLD');
});

test('quota errors leave a single complete undoable edit in memory for JSON export', async () => {
  const { storage } = emptyStore();
  const errors = [];
  storage.setItem = () => { throw new Error('Quota'); };
  const store = createDesignStore({ storage, onError: error => errors.push(error.message) });
  const result = await interpretPromptAsync('a bench', offline);
  const candidate = placement(store, result);
  assert.ok(commitDesign(store, result, candidate).ok);
  assert.deepEqual(errors, ['Quota']);
  assert.equal(store.history.entries().length, 2);
  const saved = JSON.parse(store.exportJSON());
  assert.equal(saved.items[0].uid, candidate.uid);
  assert.equal(saved.customLibrary[0].uid, candidate.uid);
  assert.equal(saved.purchases['item:' + candidate.uid].status, 'to-buy');
  assert.ok(store.undo());
  assert.equal(store.state.items.length, 0);
});
