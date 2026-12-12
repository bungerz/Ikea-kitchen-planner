import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { createPerfHud } from '../src/dev/perfHud.js';
import { WARMUP_MS, ORBIT_MS } from '../src/dev/benchmark.js';

function setup(t, autoReset = true) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const fields = {};
  const panel = Object.assign(new EventTarget(), {
    dataset: {}, setAttribute() {},
    querySelector(selector) { return fields[selector] ??= {}; }
  });
  const link = { click() { this.blob = resolveObjectURL(this.href); } };
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    body: { appendChild() {} },
    createElement: tag => tag === 'a' ? link : panel
  });
  t.after(() => { delete globalThis.window; delete globalThis.document; });

  const vector = (...values) => ({
    values, set(...v) { this.values = v; },
    clone() { return vector(...this.values); },
    copy(v) { this.set(...v.values); }
  });
  const camera = {
    position: vector(1, 2, 3), quaternion: vector(0, 0, 0, 1),
    lookAt() { this.quaternion.set(0, 1, 0, 0); }
  };
  const info = {
    autoReset, programs: [], memory: { textures: 8 },
    reset() { this.render = { calls: 0, triangles: 0 }; }
  };
  const renderer = {
    info, domElement: Object.assign(new EventTarget(), { width: 800, height: 600 }),
    getPixelRatio: () => 1,
    getContext: () => ({ getExtension: () => null, isContextLost: () => false })
  };
  const hud = createPerfHud({
    renderer, scene: { traverse() {} }, camera, autoRun: true,
    cutaway: { pos: [4, 5, 6], target: [0, 0, 0] },
    settings: () => ({ quality: 'high' }), requestRender() {}
  });
  function draw(at, trace) {
    now = at;
    hud.advance(now);
    assert.equal(hud.measure(now, () => {
      assert.equal(info.autoReset, false);
      info.render.calls += 7;
      info.render.triangles += 80;
      return trace;
    }), trace);
    assert.equal(info.autoReset, autoReset);
  }
  return { hud, camera, draw, link, panel, fields, info };
}

test('a failed draw restores counters and cancels the run', t => {
  const { hud, camera, panel, info } = setup(t);
  hud.advance(WARMUP_MS);
  assert.throws(() => hud.measure(WARMUP_MS, () => { throw Error('failed frame'); }), /failed frame/);
  assert.equal(info.autoReset, true);
  assert.equal(panel.dataset.status, 'cancelled');
  assert.deepEqual(camera.position.values, [1, 2, 3]);
});

test('completed HUD orbit restores camera and exports only measured frame counters', async t => {
  const { draw, camera, link, fields, panel } = setup(t);
  draw(0);
  assert.deepEqual(camera.position.values, [4, 5, 6]);
  for (let ms = 0; ms <= ORBIT_MS; ms += 20) draw(WARMUP_MS + ms);
  assert.equal(panel.dataset.status, 'complete');
  assert.deepEqual(camera.position.values, [1, 2, 3]);
  assert.deepEqual(camera.quaternion.values, [0, 0, 0, 1]);
  assert.equal(fields['[data-export]'].disabled, false);
  fields['[data-export]'].onclick();
  const { summary, samples } = JSON.parse(await link.blob.text());
  assert.equal(samples.length, ORBIT_MS / 20);
  assert.equal(summary.fps, 50);
  assert.equal(summary.meanCalls, 7);
  assert.equal(summary.meanTriangles, 80);
  assert.equal(summary.peakTextures, 8);
});

test('resize cancels orbit, then tracing reports the first finished sample once', t => {
  const { hud, draw, fields, camera, panel } = setup(t, false);
  draw(WARMUP_MS);
  window.dispatchEvent(new Event('resize'));
  assert.equal(panel.dataset.status, 'cancelled');
  assert.deepEqual(camera.position.values, [1, 2, 3]);
  assert.deepEqual(camera.quaternion.values, [0, 0, 0, 1]);
  assert.equal(fields['[data-export]'].disabled, true);
  hud.traceRequested();
  draw(WARMUP_MS + 10, { isCompiling: true, samples: 0 });
  draw(WARMUP_MS + 50, { isCompiling: false, samples: 1 });
  draw(WARMUP_MS + 70, { isCompiling: false, samples: 2 });
  assert.match(fields['[data-state]'].textContent, /First sample 50 ms.*compile observed 40 ms/);
  hud.traceStopped();
  assert.equal(fields['[data-state]'].textContent, 'Realtime');
});
