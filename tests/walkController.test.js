import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { CameraModeController } from '../src/interaction/cameraModes.js';

test('walking keeps eye level, respects focus, and releases held keys across mode and window changes', t => {
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const camera = new PerspectiveCamera(42);
  camera.position.set(3, 1.65, 6);
  const domElement = Object.assign(new EventTarget(), { getRootNode: () => document, style: {} });
  const control = new CameraModeController({
    domElement, perspCamera: camera, controls: { target: new Vector3(3, 1.65, 5), update() {} }
  });
  t.after(() => { control.dispose(); delete globalThis.window; delete globalThis.document; });
  const press = key => window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
  assert.equal(press('z'), true);
  control.setMode('walk');
  assert.equal(control.update(0.01), false);
  assert.equal(press('w'), false);
  assert.equal(control.update(0.05), true);
  assert.equal(camera.position.y, 1.65);
  assert.equal(camera.position.z, 5.87);
  for (const event of ['blur', 'resize', 'orientationchange', 'pagehide']) {
    press('d');
    window.dispatchEvent(new Event(event));
    assert.equal(control.update(), false);
  }
  press('q');
  document.querySelector = () => ({ open: true });
  document.dispatchEvent(new Event('focusin'));
  assert.equal(press('w'), true);
  assert.equal(control.update(), false);
  document.querySelector = () => null;
  press('s');
  control.setMode('orbit');
  control.setMode('walk');
  assert.equal(control.update(), false);
});
