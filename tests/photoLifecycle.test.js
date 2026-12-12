import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { KitchenRayTracer } from '../src/raytracer.js';

// CPU state-machine tests. No assertions here depend on GPU timings.
function fixture(t) {
  const oldWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 1.25, matchMedia: () => ({ matches: false }) };
  t.after(() => {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  });
  let w = 800, h = 600, ratio = 1.25, resetting = false;
  const canvas = { width: 1000, height: 750, style: { objectFit: '' } };
  const gl = {
    getExtension() { return null; }, getParameter() { return 8192; }, isContextLost() { return false; },
    get drawingBufferWidth() { return canvas.width; }, get drawingBufferHeight() { return canvas.height; }
  };
  const renderer = {
    domElement: canvas, capabilities: { maxTextureSize: 8192 }, getContext: () => gl,
    getPixelRatio: () => ratio, getSize: size => size.set(w, h),
    setPixelRatio(dpr) { this.setDrawingBufferSize(w, h, dpr); },
    setDrawingBufferSize(width, height, dpr) {
      w = width;
      h = height;
      ratio = dpr;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
  };
  const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 560);
  const scene = new THREE.Scene();
  const tracer = new KitchenRayTracer({ renderer, camera, scene, lightRefs: {} });
  const path = {
    tiles: new THREE.Vector2(), textureSize: new THREE.Vector2(), target: canvas,
    samples: 96, pausePathTracing: true, updateCamera() {}, reset() { resetting = true; },
    renderSample() {
      if (resetting) this.samples = 0;
      resetting = false;
      if (!this.pausePathTracing) this.samples++;
    }
  };
  tracer._pathTracer = path;
  tracer.active = tracer.paused = true;
  tracer.denoiseMode = 'off';
  return { tracer, path, camera, renderer, scene, canvas };
}

test('post-convergence resize consumes the pending reset before deciding to pause', t => {
  const { tracer, path } = fixture(t);
  tracer.notifyResize();
  assert.equal(tracer.paused, false);
  assert.equal(path.pausePathTracing, false);
  assert.equal(tracer.renderFrame().samples, 1);
  assert.equal(tracer.paused, false);
});

test('repeated captures preserve full output size until endPhoto and restore the viewport', async t => {
  const { tracer, path, canvas, camera, renderer } = fixture(t);
  for (const [width, height] of [[2560, 1440], [3840, 2160]]) {
    const task = tracer.renderPhoto({ width, height });
    assert.equal(tracer.renderPhoto(), task);
    tracer.targetSamples = 2;
    tracer.renderFrame();
    tracer.renderFrame();
    const result = await task;
    assert.equal(result.denoiseState, 'off');
    assert.equal(result.denoised, false);
    assert.equal(tracer.photoActive, true);
    assert.equal(camera.aspect, width / height);
    assert.deepEqual([canvas.width, canvas.height], [width, height]);
    tracer.endPhoto();
    assert.equal(tracer.photoActive, false);
    assert.deepEqual([canvas.width, canvas.height], [1000, 750]);
    assert.equal(canvas.style.objectFit, '');
    assert.equal(renderer.getPixelRatio(), 1.25);
    assert.equal(camera.aspect, 4 / 3);
    assert.equal(path.pausePathTracing, false);
  }
});

test('resizing during capture rejects once, restores DPR and preserves the new aspect', async t => {
  const { tracer, camera, renderer } = fixture(t);
  const task = tracer.renderPhoto();
  camera.aspect = 360 / 800;
  tracer.notifyResize();
  await assert.rejects(task, /Viewport changed/);
  tracer.endPhoto();
  assert.equal(camera.aspect, 360 / 800);
  assert.equal(renderer.getPixelRatio(), 1.25);
  assert.equal(tracer.photoActive, false);
});

test('cancellation discards a pending denoise generation and context cleanup is repeatable', async t => {
  const { tracer } = fixture(t);
  tracer.denoiseMode = 'ai';
  const task = tracer.renderPhoto();
  tracer.targetSamples = 1;
  tracer.renderFrame();
  const signal = tracer._denoiseController.signal;
  tracer.cancelPhoto();
  await assert.rejects(task, /cancelled/);
  assert.equal(signal.aborted, true);
  assert.equal(tracer.denoiseState, 'idle');
  const next = tracer.renderPhoto();
  tracer.dispose();
  tracer.dispose();
  await assert.rejects(next, /stopped/);
  assert.equal(tracer.active, false);
});

test('trace and raster guides use a single high-detail LOD, then restore prior visibility', t => {
  const { tracer, scene } = fixture(t);
  const lod = new THREE.LOD();
  const detail = new THREE.Group(), distant = new THREE.Group();
  lod.addLevel(detail, 0).addLevel(distant, 6);
  detail.visible = false;
  scene.add(lod);
  tracer._hideRtIncompatibleMeshes();
  assert.deepEqual([lod.autoUpdate, detail.visible, distant.visible], [false, true, false]);
  tracer._restoreHiddenMeshes();
  assert.deepEqual([lod.autoUpdate, detail.visible, distant.visible], [true, false, true]);
});
