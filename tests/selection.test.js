import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FurnitureManipulator } from '../src/interaction/manipulator.js';

const ctx = { beginPath() {}, roundRect() {}, fill() {}, stroke() {}, fillText() {} };
globalThis.document = { createElement: () => ({ getContext: () => ctx }) };

function fixture() {
  const handlers = {};
  const domElement = { style: {}, addEventListener(type, handler) { handlers[type] = handler; } };
  const items = [1.5, 2.5].map((x, i) => ({
    uid: 'a' + i, kind: 'desk', room: 'ch3', x, z: 1.5, rotY: 0, w: 0.6, d: 0.4
  }));
  const movableGroup = new THREE.Group();
  for (const item of items) {
    const mesh = new THREE.Group();
    mesh.userData = { uid: item.uid, footprint: { w: item.w, d: item.d } };
    mesh.position.set(item.x, 0, item.z);
    movableGroup.add(mesh);
  }
  const controls = { enabled: true };
  const actions = [];
  let mode = 'arrange';
  const m = new FurnitureManipulator({
    domElement, getItems: () => items, scene: new THREE.Scene(), movableGroup,
    getToolMode: () => mode, getControls: () => controls,
    onTransformEnd: (item, action) => actions.push(action)
  });
  // Supply floor intersections directly to isolate the gesture state machine.
  m._pickRotateHandle = () => false;
  m._pickMovable = e => movableGroup.children[e.index || 0];
  m._intersectFloor = e => m._hitPoint.set(e.clientX / 100, 0, e.clientY / 100);
  const emit = (event, props = {}) => handlers[event]({
    pointerId: 7, pointerType: 'mouse', button: 0, clientX: 150, clientY: 150,
    preventDefault() {}, ...props
  });
  const switchTo = value => { mode = value; m.syncToolMode(value); };
  return { m, items, actions, controls, emit, switchTo };
}

test('Shift-click adds and removes items, while normal selection replaces the group', () => {
  const { m, emit, switchTo } = fixture();
  for (const mode of ['navigate', 'arrange']) {
    switchTo(mode);
    m.select('a0');
    emit('pointerdown', { shiftKey: true, index: 1 });
    emit('pointerup', { shiftKey: true, index: 1 });
    assert.deepEqual(m.selectedUids, ['a0', 'a1']);
    assert.equal(m.selectedUid, 'a1');
    assert.equal(m._memberRings.visible, true);
    emit('pointerdown', { shiftKey: true });
    emit('pointerup', { shiftKey: true });
    assert.deepEqual(m.selectedUids, ['a1']);
    m.select('a0');
    assert.deepEqual(m.selectedUids, ['a0']);
    m.select(null);
    assert.deepEqual(m.selectedUids, []);
  }
});

test('one group drag keeps the original spacing and issues one undoable transform', () => {
  const { m, emit, items, actions, controls } = fixture();
  m.selectMany(['a0', 'a1', 'a0', 'removed']);
  emit('pointerdown');
  assert.equal(controls.enabled, false);
  emit('pointermove', { clientX: 205 });
  emit('pointermove', { clientX: 240 });
  assert.equal(actions.length, 0);
  emit('pointerup', { clientX: 240 });
  assert.equal(controls.enabled, true);
  assert.deepEqual(items.map(i => i.x), [2.4, 3.4]);
  assert.deepEqual(actions, ['move']);
  assert.equal(m._selectionRing.position.x, 2.9);
  assert.equal(m._selectionRing.position.z, 1.5);
});

test('keyboard steps and rotations share a single group transaction, blocked moves change nothing', () => {
  const { m, emit, items, actions, switchTo } = fixture();
  m.selectMany(['a0', 'a1']);
  emit('keydown', { key: 'ArrowRight' });
  assert.equal(items[0].x, 1.55);
  emit('keydown', { key: 'ArrowDown', shiftKey: true });
  assert.equal(items[1].z, 1.51);
  assert.equal(m.rotateSelected(Math.PI / 2), true);
  assert.equal(items[0].x, items[1].x);
  assert.ok(Math.abs(items[0].z - items[1].z - 1) < 1e-6);
  const before = structuredClone(items);
  assert.equal(m.nudgeSelected(-3, 0), false);
  switchTo('measure');
  assert.equal(m.nudgeSelected(0, 0.1), false);
  assert.deepEqual(items, before);
  assert.deepEqual(actions, ['move', 'move', 'rotate']);
});

test('sub-threshold motion, cancellation and switching modes never commit a partial placement', () => {
  const { m, emit, items, actions, controls, switchTo } = fixture();
  m.selectMany(['a0', 'a1']);
  const before = structuredClone(items);
  emit('pointerdown');
  emit('pointermove', { clientX: 153 });
  emit('pointerup', { clientX: 153 });
  assert.deepEqual(items, before);
  for (const abort of ['pointercancel', 'lostpointercapture', 'Escape', 'mode']) {
    emit('pointerdown');
    emit('pointermove', { clientX: 230 });
    assert.notDeepEqual(items, before);
    if (abort === 'mode') switchTo('studio');
    else if (abort === 'Escape') emit('keydown', { key: 'Escape' });
    else emit(abort);
    emit('pointerup');
    assert.equal(controls.enabled, true);
    assert.deepEqual(items, before);
  }
  assert.equal(m._selectionRing.visible, false);
  assert.deepEqual(actions, []);
});

test('a magnetic edge displays a guide at the snapped clearance', () => {
  const { m, emit } = fixture();
  m.selectMany(['a0', 'a1']);
  emit('pointerdown');
  emit('pointermove', { clientY: 46 });
  assert.ok(m._dimOverlay.getObjectByName('snap-north'));
  emit('pointermove', { clientY: 100 });
  assert.equal(m._dimOverlay.getObjectByName('snap-north'), undefined);
  emit('pointerup');
});

test('copy keeps a group together, away from originals, or refuses the whole operation', async () => {
  const { copyOffset } = await import('../src/interaction/selection.js');
  const group = [1.4, 2.4].map(x => ({ room: 'ch3', kind: 'plant', x, z: 1.6, w: .4, d: .4 }));
  const offset = copyOffset(group, group, item => item);
  assert.ok(offset && (Math.abs(offset.dx) >= .4 || Math.abs(offset.dz) >= .4));
  const full = [...group, { kind: 'customParametric', x: 2.5, z: 1.5, w: 6, d: 4 }];
  assert.equal(copyOffset(group, full, item => item), null);
  assert.deepEqual(group.map(item => item.x), [1.4, 2.4]);
});
