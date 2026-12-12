import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene } from 'three';
import { createDesignStore } from '../src/core/state.js';
import { interpretPromptAsync } from '../src/promptStudio.js';
import { createPreview, fromTemplate } from '../src/features/preview.js';

class Element extends EventTarget {
  children = [];
  classList = { toggle() {} };
  dataset = {};
  append(element) { this.children.push(element); }
  setAttribute() {}
  replaceChildren() { this.children.length = 0; }
  querySelector(name) { return this.children.find(e => '.' + e.className === name); }
  querySelectorAll(tag) { return this.children.flatMap(e => e.children).filter(e => e.tag === tag); }
  scrollIntoView() {}
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}

async function setup(t, prompt = 'banc IKEA dans l’entrée, max 120 €') {
  const root = new Element();
  const prior = globalThis.document;
  globalThis.document = {
    createElement(tag) { return Object.assign(new Element(), { tag }); },
    getElementById(id) { assert.equal(id, 'ai-preview'); return root; }
  };
  t.after(() => { if (prior) globalThis.document = prior; else delete globalThis.document; });
  const scene = new Scene(), movableGroup = new Group();
  const store = createDesignStore({ storage: { getItem() { return null; }, setItem() {} } });
  const result = await interpretPromptAsync(prompt, { aiConfig: { provider: 'local' } });
  // The actual recipe and builder, without a browser canvas for texture maps.
  for (const part of result.item.spec.parts) part.mat = { type: 'matte' };
  const accepted = [];
  const preview = createPreview({
    store, scene, movableGroup, frame() {}, requestRender() {}, cancel: () => preview.clear(),
    accepted: item => accepted.push(item)
  });
  const button = control => root.querySelectorAll('button').find(b => b.dataset.control === control);
  return { scene, movableGroup, store, preview, result, root, button, accepted };
}

test('show, invalid nudge, recover and accept a 3D preview with one purchase and one undo record', async t => {
  const { scene, store, result, preview, root, button, accepted } = await setup(t);
  const original = JSON.stringify(store.state);
  preview.show(result);
  assert.equal(scene.children.length, 1);
  assert.equal(scene.children[0].children.length, 2);
  assert.match(root.querySelector('.draft-status').textContent, /80 cm/);
  assert.match(root.querySelector('.draft-summary').textContent, /120/);
  const moves = root.querySelectorAll('button').filter(b => b.dataset.control === 'move');
  moves[3].click(); // 2 cm from east wall + 5 cm east
  assert.ok(button('place').disabled);
  assert.equal(scene.children.length, 0);
  moves[0].click();
  assert.ok(!button('place').disabled);
  assert.equal(JSON.stringify(store.state), original);
  button('place').click();
  assert.equal(accepted.length, 1);
  assert.equal(scene.children.length, 0);
  assert.equal(root.children.length, 0);
  assert.equal(store.state.purchases['item:' + accepted[0].uid].status, 'to-buy');
  const copy = fromTemplate(store.state.customLibrary[0], 'entree');
  assert.notEqual(copy.item.uid, accepted[0].uid);
  assert.equal(copy.item.suggestion.brand, 'IKEA');
  assert.ok(store.undo());
  assert.equal(JSON.stringify(store.state), original);
});

test('cancel restores the original mesh and stale edits cannot overwrite newer changes', async t => {
  const { scene, store, result, movableGroup, preview, button, accepted } = await setup(t);
  preview.show(result);
  button('place').click();
  const first = accepted[0];
  const old = new Group();
  old.userData.uid = first.uid;
  movableGroup.add(old);
  const edit = { ...result, edit: true, item: structuredClone(first) };
  const previous = JSON.stringify(first);
  preview.show(edit, previous);
  assert.equal(old.visible, false);
  preview.clear();
  assert.equal(old.visible, true);
  assert.equal(scene.children.length, 0);
  preview.show(edit, previous);
  first.label = 'A different edit';
  button('place').click();
  assert.equal(accepted.length, 1);
  assert.equal(store.state.items.at(-1).label, 'A different edit');
  assert.ok(button('place').disabled);
  assert.equal(old.visible, true);
});

test('an obstructed window request never becomes an accepted preview', async t => {
  const { scene, store, result, preview, button, accepted } = await setup(t, 'Fluted walnut sideboard 160 cm under the living room window');
  const original = JSON.stringify(store.state);
  preview.show(result);
  assert.equal(scene.children.length, 0);
  assert.ok(button('place').disabled);
  button('place').click();
  assert.equal(accepted.length, 0);
  assert.equal(JSON.stringify(store.state), original);
});
