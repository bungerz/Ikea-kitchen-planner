import test from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_VIEWS, photoName, renderViews } from '../src/features/studio.js';

function fixture() {
  const point = value => ({ value, clone() { return point(this.value); }, copy(v) { this.value = v.value; } });
  const state = {
    activeView: 'cutaway', sunSeason: 'winter', sunHour: 10,
    d65Override: true, showCeilings: false
  };
  const camera = { position: point(1), quaternion: point(2), updateMatrixWorld() {} };
  const controls = { target: point(3), enabled: true };
  const calls = [];
  const tracer = {
    renderPhoto({ width, height }) {
      assert.equal(this.photoActive, undefined);
      assert.equal(controls.enabled, false);
      this.photoActive = true;
      calls.push(state.activeView);
      return Promise.resolve({ width, height, denoised: state.activeView !== 'loggia' });
    },
    endPhoto() { delete this.photoActive; },
    cancelPhoto() { this.endPhoto(); },
    notifyCameraChanged() {}
  };
  const api = {
    store: { state }, camera, controls,
    renderer: { domElement: { toBlob(fn) { fn(new Blob(['PNG'])); } } },
    getTracer: () => tracer,
    jump(id, sunset) {
      state.activeView = id;
      state.d65Override = false;
      state.sunSeason = 'summer';
      state.sunHour = sunset ? 21 : 16;
      state.showCeilings = true;
      camera.position.value = camera.quaternion.value = controls.target.value = 42;
    },
    requestRender() {}, restoreScene() {}, syncDisplay() {}
  };
  const job = new AbortController();
  const options = {
    batch: true, views: PHOTO_VIEWS.map(view => view.id), signal: job.signal,
    width: 3840, progress() {}
  };
  return { api, calls, tracer, job, options };
}

test('batch captures each named preset once and restores the original camera and sun', async () => {
  const { api, calls, options } = fixture();
  const original = { ...api.store.state };
  const results = await renderViews(api, options);
  assert.deepEqual(calls, ['kitchen', 'ch3', 'loggia']);
  assert.equal(results.length, 3);
  assert.equal(results[2].name, 'cassiopee-loggia-3840x2160-raw.png');
  assert.equal(results[0].name, 'cassiopee-kitchen-3840x2160-clean.png');
  assert.deepEqual(api.store.state, original);
  assert.equal(api.camera.position.value, 1);
  assert.equal(api.camera.quaternion.value, 2);
  assert.equal(api.controls.target.value, 3);
  assert.ok(api.controls.enabled);
});

test('cancellation while encoding cancels the next preset and restores the camera', async () => {
  const { api, calls, job, options, tracer } = fixture();
  api.renderer.domElement.toBlob = fn => { job.abort(); fn(new Blob(['PNG'])); };
  await assert.rejects(renderViews(api, options), { name: 'AbortError' });
  assert.deepEqual(calls, ['kitchen']);
  assert.equal(api.store.state.activeView, 'cutaway');
  assert.equal(tracer.photoActive, undefined);
  assert.equal(api.controls.enabled, true);
});

test('an aborted tracing startup cannot launch an export', async () => {
  const { api, calls, job, options } = fixture();
  api.getTracer = () => null;
  api.startTrace = async () => job.abort();
  await assert.rejects(renderViews(api, options), { name: 'AbortError' });
  assert.deepEqual(calls, []);
});

test('a single save uses the existing camera and names the actual output size', async () => {
  const { api, calls, options } = fixture();
  const result = await renderViews(api, { ...options, batch: false, views: ['current'] });
  assert.deepEqual(calls, ['cutaway']);
  assert.equal(result.length, 1);
  const info = { width: 1280, height: 720, denoised: false, denoiseState: 'failed' };
  assert.equal(photoName('current', info), 'cassiopee-current-1280x720-raw.png');
});

test('a blank frame stops the batch before encoding or advancing', async () => {
  const { api, calls, options } = fixture();
  const ctx = { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) }) };
  api.renderer.domElement.ownerDocument = { createElement: () => ({ getContext: () => ctx }) };
  await assert.rejects(renderViews(api, options), /Empty frame/);
  assert.deepEqual(calls, ['kitchen']);
  assert.equal(api.store.state.activeView, 'cutaway');
  assert.ok(api.controls.enabled);
});
