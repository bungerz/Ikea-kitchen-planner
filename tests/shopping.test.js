import test from 'node:test';
import assert from 'node:assert/strict';
import { computeApartmentBudget, estimateItemPriceEur, exportBudgetCsv } from '../src/core/budget.js';
import { createDefaultState } from '../src/core/state.js';
import {
  editPurchase, exportRows, groupLines, lineNotes, safeProductUrl, shoppingView, summarizeLines
} from '../src/core/shopping.js';
import { printQuoteHtml, renderBudgetPanel } from '../src/ui/budgetPanel.js';

const row = (state, id) => computeApartmentBudget(state).lines.find(line => line.id === id);

test('default design accounts for every item and fixture with stable order keys', () => {
  const state = createDefaultState();
  const budget = computeApartmentBudget(state);
  assert.equal(budget.lines.length, 34);
  assert.equal(budget.totals.grandTotalEur, 13270);
  assert.equal(new Set(budget.lines.map(line => line.id)).size, 34);
  assert.equal(budget.lines.filter(line => line.category === 'Lighting').length, 12);
  for (const item of state.items) assert.ok(budget.lines.some(line => line.itemUid === item.uid));
  assert.equal(row(state, 'item:sofa-sejour').dimensions, '285 × 151 × 83');
  assert.equal(row(state, 'item:bed-ch3').product, 'TUFJORD 160×200');
  assert.equal(row(state, 'item:bed-ch3').priceType, 'catalog');
  for (const line of budget.lines) {
    assert.equal(line.reference, '');
    assert.equal(line.status, 'to-buy');
    assert.match(line.url, /\/search\/?\?q=/);
  }
  state.kitchen.claustraHeight = 'off';
  assert.equal(row(state, 'kitchen:claustra'), undefined);
});

test('both SÄLJAN worktops cost the 5.2 m project allowance at €135/m', () => {
  const state = createDefaultState();
  for (const id of ['saljan-mineral-noir', 'saljan-blanc-pierre']) {
    state.kitchen.countertopId = id;
    const line = row(state, 'kitchen:worktop');
    assert.equal(line.totalEur, 702);
    assert.equal(line.priceType, 'estimate');
    assert.match(line.product, /^SÄLJAN/);
    assert.equal(computeApartmentBudget(state).totals.kitchenEur, 3850 + 702 + 320);
  }
});

test('the 45.46 m² case is rounded only after pot count and shared paint is counted once', () => {
  const state = createDefaultState();
  for (const [room, coverage] of Object.entries({ ch1: 'accent', ch2: 'all', sejour: 'accent' })) {
    state.roomPaints[room] = { paintId: 'dv-taupe-clair', coverage };
  }
  const { lines, totals, paintSummary } = computeApartmentBudget(state);
  assert.equal(paintSummary.length, 1);
  assert.equal(paintSummary[0].areaM2, 45.46);
  assert.equal(paintSummary[0].liters, 10.0012);
  assert.equal(paintSummary[0].pots, 5);
  assert.equal(totals.paintEur, 210);
  for (const room of ['ch1', 'ch2', 'sejour']) {
    assert.equal(shoppingView(lines, { room, brand: 'Dulux Valentine' }).totalEur, 210);
  }
  for (const key of ['room', 'brand']) {
    assert.equal(groupLines(lines, key).reduce((sum, group) => sum + group.totalEur, 0), totals.grandTotalEur);
  }
});

test('AI suggestions cannot invent price, direct links or references, custom allowances are explicit', () => {
  const state = createDefaultState();
  state.items = [
    { uid: 'a', room: 'ch1', kind: 'customGlb', label: 'Imported', w: 1, d: .4, h: .8, scaleFactor: 1.5 },
    { uid: 'b', room: 'ch1', kind: 'customParametric', label: 'Console', w: 1, d: .4, h: .8 },
    { uid: 'c', room: 'ch1', kind: 'customParametric', label: 'Cabinet', priceEur: 149,
      suggestion: { brand: 'IKEA', product: 'BESTÅ', reference: 'invented', url: 'https://example.com', priceEur: 99 } }
  ];
  const budget = computeApartmentBudget(state);
  const [imported, custom, suggestion] = budget.lines;
  assert.equal(imported.unitPriceEur, null);
  assert.equal(imported.totalEur, null);
  assert.equal(imported.dimensions, '150 × 60 × 120');
  assert.equal(custom.brand, 'Custom / to be made');
  assert.equal(custom.dimensions, '100 × 40 × 80');
  assert.match(lineNotes(custom, 'en'), /Rough estimate/);
  assert.equal(suggestion.reference, '');
  assert.equal(suggestion.unitPriceEur, null);
  assert.match(suggestion.url, /^https:\/\/www.ikea.com\/fr\/fr\/search/);
  assert.match(lineNotes(suggestion, 'fr'), /vérifier/);
  assert.equal(budget.totals.unpriced, 2);
  assert.equal(estimateItemPriceEur({ kind: 'bed', modelId: 'absent' }), null);
  assert.equal(estimateItemPriceEur({ kind: 'other' }), null);
  assert.equal(estimateItemPriceEur({ kind: 'other', priceEur: 0 }), 0);
});

test('edits follow an item to another room, survive reorder, and do not transfer to replacements', () => {
  const state = createDefaultState();
  const id = 'item:bed-ch3';
  const original = row(state, id);
  editPurchase(state, original, {
    reference: '001-2', url: 'https://example.com/product?id=2', qty: 3, unitPriceEur: 12.35,
    status: 'ordered', notes: 'Satin'
  });
  const bed = state.items.find(item => item.uid === original.itemUid);
  bed.room = 'ch2';
  state.items.reverse();
  const edited = row(state, id);
  assert.equal(edited.reference, '001-2');
  assert.equal(edited.room, 'Chambre 2');
  assert.equal(edited.url, 'https://example.com/product?id=2');
  assert.equal(edited.totalEur, 37.05);
  assert.equal(edited.priceType, 'entered');
  assert.equal(edited.status, 'ordered');
  assert.equal(computeApartmentBudget(state).totals.grandTotalEur, 13270 - 649 + 37.05);
  const changed = shoppingView(computeApartmentBudget(state).lines, {
    room: 'ch2', status: 'ordered', brand: 'IKEA', search: 'satin'
  });
  assert.equal(changed.lines.length, 1);
  assert.equal(changed.totalEur, 37.05);
  bed.modelId = 'malm';
  assert.equal(row(state, id).reference, '');
  assert.equal(row(state, id).status, 'to-buy');
  state.items = state.items.filter(item => item.uid !== original.itemUid);
  assert.equal(row(state, id), undefined);
});

test('invalid edits are atomic, explicit blank differs from zero and edits can be reset', () => {
  const state = createDefaultState();
  const id = 'item:bed-ch3';
  const original = row(state, id);
  for (const invalid of [{ qty: 0 }, { qty: 1.5 }, { unitPriceEur: -1 }, { unitPriceEur: NaN },
    { unitPriceEur: Infinity }, { url: 'javascript:alert(1)' }, { status: 'unknown' }]) {
    assert.throws(() => editPurchase(state, original, { notes: 'no', ...invalid }), RangeError);
    assert.equal(row(state, id).notes, '');
  }
  for (const invalid of ['data:text/html,test', 'https://user:pass@host', 'https://example.com/?api_key=SECRET']) {
    assert.equal(safeProductUrl(invalid), '');
  }
  editPurchase(state, original, { unitPriceEur: null });
  assert.equal(row(state, id).totalEur, null);
  editPurchase(state, row(state, id), { unitPriceEur: 0 });
  assert.equal(row(state, id).totalEur, 0);
  editPurchase(state, row(state, id), null);
  assert.equal(row(state, id).totalEur, original.totalEur);
});

test('sorting is numeric, missing amounts last, and scoped CSV and quotes reconcile in both locales', () => {
  const state = createDefaultState();
  editPurchase(state, row(state, 'item:bed-ch3'), { unitPriceEur: null });
  const all = computeApartmentBudget(state);
  for (const desc of [true, false]) {
    const view = shoppingView(all.lines, { sort: 'totalEur', desc, room: 'ch3' });
    assert.equal(view.lines.at(-1).totalEur, null);
    const amounts = view.lines.slice(0, -1).map(l => l.totalEur);
    assert.deepEqual(amounts, [...amounts].sort((a, b) => desc ? b - a : a - b));
    assert.equal(view.totalEur, summarizeLines(view.lines).totalEur);
    for (const locale of ['fr', 'en']) {
      const rows = exportRows(view.lines, locale);
      assert.ok(rows.every(r => r.length === 13));
      assert.equal(rows.at(-1)[9], view.totalEur);
      assert.equal(rows.at(-2)[8], null);
      const csv = exportBudgetCsv(view, locale);
      assert.equal(csv.split('\r\n').length, view.lines.length + 2);
      const quote = printQuoteHtml(view.lines, locale);
      assert.ok(quote.includes(new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(view.totalEur)));
      assert.ok(!quote.includes('MALM'));
    }
  }
});

test('UI, print and CSV escape imported values without exporting provider credentials', t => {
  const state = createDefaultState();
  state.items[0].label = '  =SUM(2,5)"<script>alert(1)</script>';
  state.apiKey = 'NEVEREXPORT';
  const budget = computeApartmentBudget(state);
  const csv = exportBudgetCsv(budget);
  assert.ok(csv.includes('"\'=SUM(2,5)""<script>'));
  assert.ok(!csv.includes('NEVEREXPORT'));
  const host = {};
  globalThis.document = { getElementById: () => host };
  t.after(() => { delete globalThis.document; });
  renderBudgetPanel(state, { warnings: [{ message: '<img src=x>' }] });
  for (const html of [host.innerHTML, printQuoteHtml(budget.lines, 'fr')]) {
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('<img src=x>'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('NEVEREXPORT'));
  }
  assert.equal((host.innerHTML.match(/<th scope=/g) || []).length, 13);
});
