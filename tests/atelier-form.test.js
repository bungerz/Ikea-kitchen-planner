import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCm, parsePrice } from '../src/next/atelier/fields.ts';
import { applyLookup, EMPTY, missing, priceOf, sizeInMetres } from '../src/next/atelier/form.ts';
import { STRINGS } from '../src/next/atelier/strings.ts';

test('figures are read as people type them, and nothing is invented', () => {
  for (const [text, value] of [['349,90 €', 349.9], ['1 299', 1299], ['1.299', 1299], ['1.299,50', 1299.5], ['1,299.50', 1299.5], ['12.5', 12.5]]) assert.equal(parsePrice(text), value, text);
  for (const text of ['', 'environ 300', '-4', '0', '12,3,4']) assert.equal(parsePrice(text), null, text);
  assert.equal(parseCm('69,5 cm'), 69.5);
  assert.equal(parseCm('900'), null);
});

test('dimensions and a photo are required, the price is not', () => {
  assert.deepEqual(missing(EMPTY), ['photo', 'width', 'height', 'depth']);
  const full = { ...EMPTY, photos: [{ id: 1, full: '', thumb: '' }], width: '110', height: '75', depth: '110' };
  assert.deepEqual(missing(full), []);
  assert.equal(priceOf(full), null);
  assert.deepEqual(sizeInMetres(full), [1.1, .75, 1.1]);
});

test('a page fills empty fields only, and marks them to be checked', () => {
  const found = { blocked: false, from: 'page', name: 'Table', price: null, width: 110, height: 75, depth: null, mount: 'floor', note: '' };
  const { form, count } = applyLookup({ ...EMPTY, width: '120' }, found, String);
  assert.deepEqual([form.name, form.price, form.width, form.height, form.depth], ['Table', '', '120', '75', '']);
  assert.deepEqual(form.unchecked, ['name', 'height']);
  assert.equal(count, 2);
});

test('French and English say the same things', () => {
  const shape = value => typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)])) : typeof value;
  assert.deepEqual(shape(STRINGS.en), shape(STRINGS.fr));
});
