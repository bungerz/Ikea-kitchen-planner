import test from 'node:test';
import assert from 'node:assert/strict';
import { createDisplayManager, hingeBounds } from '../src/render/displayManager.js';
import { AdaptiveResolution, detectTier, QUALITY_TIERS, renderRatio } from '../src/render/quality.js';

test('auto combines renderer capabilities and device hints without requiring an unmasked name', () => {
  const caps = { gpu: 'NVIDIA GeForce RTX 3070', maxSide: 16384, floatTargets: true };
  assert.equal(detectTier(caps), 'ultra');
  assert.equal(detectTier({ ...caps, gpu: '' }), 'high');
  assert.equal(detectTier({ ...caps, gpu: 'Adreno (TM) 840' }), 'mobile');
  assert.equal(detectTier({ ...caps, mobile: true }), 'mobile');
  for (const limit of [{ memory: 2 }, { saveData: true }, { gpu: 'SwiftShader' }, { floatTargets: false }]) {
    assert.equal(detectTier({ ...caps, ...limit }), 'battery');
  }
});

test('drawing ratios respect native DPR, total pixel budget and the renderbuffer limit', () => {
  const ratio = (width, height, dpr, limit = 8192) => renderRatio(QUALITY_TIERS.high, width, height, dpr, limit, 1);
  assert.equal(ratio(2560, 1440, 2), 1);
  assert.equal(ratio(800, 600, 1.25), 1.25);
  assert.equal(ratio(800, 600, 3), 1.5);
  assert.equal(ratio(8000, 100, 1, 4096), 4096 / 8000);
});

test('adaptive resolution ignores idle and short spikes, bounds slowdowns and recovers gradually', () => {
  const adaptive = new AdaptiveResolution();
  let time = 0;
  const frames = (n, interval) => {
    for (let i = 0; i < n; i++) adaptive.sample(time += interval, 60);
  };
  frames(1, 0);
  frames(1, 75);
  frames(43, 16);
  frames(3, 1000);
  assert.equal(adaptive.scale, 1);
  frames(25, 30);
  assert.equal(adaptive.scale, 0.9);
  frames(200, 30);
  assert.equal(adaptive.scale, 0.6);
  frames(94, 16);
  assert.equal(adaptive.scale, 0.6);
  frames(47, 16);
  assert.equal(adaptive.scale, 0.65);
  frames(1200, 16);
  assert.equal(adaptive.scale, 1);
});

function fixture() {
  const host = Object.assign(new EventTarget(), {
    navigator: { userAgent: 'Android', devicePosture: new EventTarget() },
    screen: { orientation: new EventTarget() }, visualViewport: new EventTarget(),
    devicePixelRatio: 2, document: { hidden: false },
    requestAnimationFrame(fn) { this.pending = fn; return 1; },
    cancelAnimationFrame() { this.pending = null; },
    ResizeObserver: class {
      constructor(fn) { host.observer = this; this.notify = fn; }
      observe(target) { this.target = target; }
      disconnect() { this.target = null; }
    }
  });
  const viewport = {
    clientWidth: 360, clientHeight: 800, dataset: {},
    style: { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } }
  };
  const log = [];
  const gl = { MAX_RENDERBUFFER_SIZE: 1, getParameter: () => 8192, getExtension: key => key === 'EXT_color_buffer_float' };
  const renderer = {
    domElement: new EventTarget(), getContext: () => gl, capabilities: { maxTextureSize: 16384 },
    getPixelRatio() { return this.ratio; },
    setDrawingBufferSize(w, h, ratio) { this.ratio = ratio; log.push(['buffer', w, h, ratio]); },
    setSize(w, h) { log.push(['trace-size', w, h]); }
  };
  const postPipeline = {
    setTier(tier) { this.tier = tier; },
    setQuality(q) { this.quality = q; },
    setSize(...args) { log.push(['post', ...args]); },
    restore() { log.push('post-restore'); }
  };
  const shadow = {
    mapSize: { x: 2048, set(size) { this.x = size; } },
    map: { dispose() { log.push('freed'); } }
  };
  const manager = createDisplayManager({
    renderer, host, viewport, postPipeline, sunLight: { shadow },
    getTracer: () => host.tracer,
    setAspect: (w, h) => log.push(['aspect', w, h]),
    requestRender: () => log.push('render'),
    onLost: () => log.push('lost'), onRestored: () => log.push('restored')
  });
  return { manager, viewport, host, renderer, shadow, postPipeline, log };
}

test('manual tier, effects ceiling, inactive frames and auto reset', () => {
  const { manager, renderer, shadow, log, postPipeline } = fixture();
  assert.equal(manager.mode, 'auto');
  assert.equal(manager.tier, 'mobile');
  assert.equal(postPipeline.tier, 'mobile');
  assert.equal(manager.preferredTraceProfile, 'fast');
  assert.equal(postPipeline.quality, 'fast');
  assert.equal(shadow.mapSize.x, 1024);
  assert.ok(log.includes('freed'));
  manager.setTier('ultra');
  assert.equal(postPipeline.tier, 'ultra');
  assert.equal(renderer.ratio, 2);
  assert.equal(postPipeline.quality, 'high');
  for (let i = 0; i <= 30; i++) manager.frame(i * 35, false);
  assert.equal(manager.scale, 1);
  for (let i = 31; i <= 61; i++) manager.frame(i * 35, true);
  assert.equal(renderer.ratio, 1.8);
  manager.setEffects('fast');
  assert.equal(postPipeline.quality, 'fast');
  manager.setTier('battery');
  assert.equal(postPipeline.quality, 'off');
  assert.equal(manager.scale, 1);
  manager.setTier('auto');
  assert.equal(manager.tier, 'mobile');
  manager.dispose();
});

test('fold, rotation, resize and disposal coalesce and clear segment hints', () => {
  const { manager, viewport, host, log } = fixture();
  viewport.clientWidth = 884;
  host.visualViewport.segments = [{ left: 452, right: 884 }, { left: 0, right: 432 }];
  host.observer.notify();
  const queued = host.pending;
  host.navigator.devicePosture.dispatchEvent(new Event('change'));
  host.screen.orientation.dispatchEvent(new Event('change'));
  host.dispatchEvent(new Event('resize'));
  assert.equal(host.pending, queued);
  queued();
  assert.equal(viewport.dataset.hinge, 'vertical');
  assert.equal(viewport.style['--hinge-start'], '432px');
  assert.equal(viewport.style['--hinge-end'], '452px');
  assert.deepEqual(log.at(-3), ['buffer', 884, 800, 1.25]);
  assert.deepEqual(hingeBounds([{ top: 0, bottom: 375 }, { top: 400, bottom: 800 }]),
    { axis: 'horizontal', start: 375, end: 400 });
  host.visualViewport.segments = [];
  manager.sync();
  assert.equal(viewport.dataset.hinge, 'none');
  host.visualViewport.dispatchEvent(new Event('resize'));
  manager.dispose();
  host.dispatchEvent(new Event('resize'));
  assert.equal(host.pending, null);
  assert.equal(host.observer.target, null);
  assert.equal(viewport.dataset.hinge, undefined);
});

test('photo size survives redundant notifications and a real resize updates aspect before cancelling', () => {
  const { manager, host, log, viewport } = fixture();
  log.length = 0;
  host.tracer = { photoActive: true, notifyResize() { log.push('cancel'); } };
  manager.sync();
  manager.setTier('ultra');
  assert.deepEqual(log, []);
  viewport.clientWidth = 884;
  manager.sync();
  assert.deepEqual(log, [['aspect', 884, 800], 'cancel', ['trace-size', 884, 800], 'render']);
  host.tracer = null;
  manager.sync();
  assert.deepEqual(log.at(-2), ['post', 884, 800, 2]);
});

test('loss suspends draws and restoration reinitializes effects and uses the latest size', () => {
  const { manager, renderer, viewport, log } = fixture();
  log.length = 0;
  const loss = new Event('webglcontextlost', { cancelable: true });
  renderer.domElement.dispatchEvent(loss);
  assert.ok(manager.lost && loss.defaultPrevented);
  viewport.clientWidth = 884;
  manager.sync();
  manager.setTier('battery');
  assert.deepEqual(log, ['lost']);
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(manager.lost, false);
  assert.deepEqual(log.slice(1), [
    'post-restore', ['aspect', 884, 800], ['buffer', 884, 800, 1], ['post', 884, 800, 1], 'render', 'restored'
  ]);
  manager.dispose();
  renderer.domElement.dispatchEvent(loss);
  assert.equal(manager.lost, false);
});
