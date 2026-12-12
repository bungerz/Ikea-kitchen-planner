import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'three/addons/libs/fflate.module.js';
import { exportBudgetXlsx } from '../src/core/shoppingWorkbook.js';
import { computeApartmentBudget } from '../src/core/budget.js';
import { createDefaultState } from '../src/core/state.js';
import { editPurchase, shoppingView } from '../src/core/shopping.js';

test('XLSX package holds typed amounts, literal references, safe hyperlinks and filtered totals', () => {
  const state = createDefaultState();
  const first = computeApartmentBudget(state).lines[0];
  editPurchase(state, first, {
    status: 'bought', name: '=2+2 & <x>', reference: '001-2', qty: 3, unitPriceEur: 1.2,
    url: 'https://example.com/product?id=2&colour=red'
  });
  const view = shoppingView(computeApartmentBudget(state).lines, { status: 'bought' });
  const files = unzipSync(exportBudgetXlsx(view, 'fr'));
  assert.ok(files['[Content_Types].xml']);
  const list = strFromU8(files['xl/worksheets/sheet1.xml']);
  const totals = strFromU8(files['xl/worksheets/sheet2.xml']);
  assert.match(list, /<autoFilter ref="A1:M2"\/>/);
  assert.match(list, /<c r="H2" s="0"><v>3<\/v>/);
  assert.match(list, /<c r="J2" s="2"><v>3.6<\/v>/);
  assert.match(list, /<c r="J3" s="4"><v>3.6<\/v>/);
  assert.match(list, />001-2<\/t>/);
  assert.match(list, />=2\+2 &amp; &lt;x&gt;<\/t>/);
  assert.ok(!list.includes('<f>'));
  assert.ok(!list.includes('MALM'));
  assert.match(list, /<hyperlink ref="K2" r:id="rId1"/);
  assert.match(strFromU8(files['xl/worksheets/_rels/sheet1.xml.rels']), /id=2&amp;colour=red/);
  assert.equal((totals.match(/<v>3.6<\/v>/g) ?? []).length, 3);
});
