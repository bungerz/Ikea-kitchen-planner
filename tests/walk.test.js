import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsWalkKey, mountWalkControls, thumbAxis, walkAxes } from '../src/interaction/walkControls.js';

test('movement is proportional and bounds simultaneous keyboard and thumb travel', () => {
  assert.deepEqual(thumbAxis(6, 0), { x: 0, y: 0 });
  assert.deepEqual(thumbAxis(0, -24), { x: 0, y: -0.5 });
  assert.equal(Math.hypot(...Object.values(thumbAxis(120, 160))), 1);
  assert.deepEqual(walkAxes(new Set(['z', 'w'])), { x: 0, y: -1 });
  assert.deepEqual(walkAxes(new Set(['s', 'w', 'q', 'd'])), { x: 0, y: 0 });
  const result = walkAxes(new Set(['arrowup', 'arrowright']), { x: 1, y: -1 });
  assert.ok(Math.abs(Math.hypot(result.x, result.y) - 1) < 1e-10);
});

test('native text editing, commands and dialogs take priority over walk shortcuts', t => {
  assert.ok(acceptsWalkKey({ target: { closest: () => null } }));
  for (const key of ['metaKey', 'ctrlKey', 'altKey', 'isComposing', 'defaultPrevented']) {
    assert.equal(acceptsWalkKey({ [key]: true }), false);
  }
  for (const target of ['input', 'textarea', 'select', 'dialog', '[contenteditable]']) {
    assert.equal(acceptsWalkKey({ target: { closest: query => query.split(',').includes(target) } }), false);
  }
  t.after(() => { delete globalThis.document; });
  globalThis.document = { querySelector: () => ({ open: true }) };
  assert.equal(acceptsWalkKey({}), false);
});

test('separate touch IDs, cancellation, tap steps and locale changes work without stuck controls', t => {
  class Button extends EventTarget {
    closest() { return this; }
    setPointerCapture(id) { this.id = id; }
    hasPointerCapture(id) { return this.id === id; }
    releasePointerCapture() { this.id = null; }
    setAttribute(name, value) { this[name] = value; }
  }
  class Pad extends Button {
    buttons = Array.from({ length: 4 }, () => new Button());
    thumb = { style: {} };
    querySelectorAll() { return this.buttons; }
    querySelector() { return this.thumb; }
  }
  let translate;
  globalThis.document = { createElement: () => new Pad(), documentElement: { lang: 'fr' } };
  globalThis.MutationObserver = class { constructor(cb) { translate = cb; } observe() {} disconnect() {} };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  t.after(() => { delete globalThis.document; delete globalThis.MutationObserver; delete globalThis.ResizeObserver; });
  const pads = [], steps = [];
  const root = { append: pad => pads.push(pad), replaceChildren: () => { pads.length = 0; } };
  const controls = mountWalkControls(root, (...step) => steps.push(step));
  controls.show(true);
  const [move, look] = pads;
  const fire = (pad, event, pointerId, clientX = 0, clientY = 0) => {
    pad.dispatchEvent(Object.assign(new Event(event), { pointerId, button: 0, clientX, clientY }));
  };
  fire(move, 'pointerdown', 1);
  fire(look, 'pointerdown', 2);
  fire(move, 'pointermove', 1, 0, -42);
  fire(look, 'pointermove', 2, 42, 0);
  assert.deepEqual(controls.move, { x: 0, y: -1 });
  assert.deepEqual(controls.look, { x: 1, y: 0 });
  fire(move, 'pointercancel', 2);
  assert.equal(controls.move.y, -1);
  fire(move, 'pointercancel', 1);
  assert.equal(controls.move.y, 0);
  assert.equal(controls.look.x, 1);
  fire(look, 'lostpointercapture', 2);
  assert.equal(controls.look.x, 0);
  assert.equal(move.buttons[0].title, 'Avancer');
  globalThis.document.documentElement.lang = 'en';
  translate();
  assert.equal(move.buttons[0].title, 'Step forward');
  move.buttons[0].dispatchEvent(new Event('click'));
  assert.deepEqual(steps, [['move', 0, -1]]);
  fire(move, 'pointerdown', 4);
  fire(move, 'pointermove', 4, 30, 0);
  controls.show(false);
  assert.deepEqual(controls.move, { x: 0, y: 0 });
  assert.equal(move.id, null);
  controls.dispose();
  assert.equal(pads.length, 0);
});
