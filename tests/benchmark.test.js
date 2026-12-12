import test from 'node:test';
import assert from 'node:assert/strict';
import { ORBIT_MS, THERMAL_MS, WARMUP_MS, OrbitRun, orbitPosition, summarizeOrbit } from '../src/dev/benchmark.js';
import { OVERVIEW_CAMERAS } from '../src/catalogs/furniture.js';

const view = OVERVIEW_CAMERAS.cutaway;
const stats = { render: { calls: 900, triangles: 42000 }, memory: { textures: 42 } };

test('the five-minute orbit compares equal first and last windows without pausing', () => {
  const run = new OrbitRun(view, 0, true);
  assert.equal(THERMAL_MS, 25 * ORBIT_MS);
  for (let ms = 0; ms < THERMAL_MS; ms += ms < 60000 ? 20 : 40) {
    const now = WARMUP_MS + ms;
    const step = run.advance(now);
    if (ms % ORBIT_MS === 0) assert.deepEqual(step.position, orbitPosition(view, 0));
    run.record(now, stats);
  }
  const { summary } = run.advance(WARMUP_MS + THERMAL_MS);
  assert.equal(summary.elapsedMs, 300000);
  assert.equal(summary.firstMinute.fps, 50);
  assert.equal(summary.lastMinute.fps, 25);
  assert.equal(summary.frames, 9000);
});

test('the orbit is closed, elapsed-time based and centred on the catalog target', () => {
  const radius = p => Math.hypot(p[0] - view.target[0], p[2] - view.target[2]);
  const start = orbitPosition(view, 0);
  assert.deepEqual(start, orbitPosition(view, ORBIT_MS));
  for (let t = 0; t < ORBIT_MS; t += 79) {
    const pos = orbitPosition(view, t);
    assert.equal(pos[1], view.pos[1]);
    assert.ok(Math.abs(radius(pos) - radius(view.pos)) < 1e-10);
  }
  assert.ok(Math.abs(orbitPosition(view, ORBIT_MS / 2)[2] + start[2] - 2 * view.target[2]) < 1e-10);
});

test('warm-up frames are excluded and each interval owns the prior draw counters', () => {
  const run = new OrbitRun(view, 300);
  const t = 300 + WARMUP_MS;
  run.advance(t - 1);
  run.record(t - 1, stats);
  const info = structuredClone(stats);
  for (let i = 0; i < ORBIT_MS / 20; i++) {
    run.advance(t + i * 20);
    run.record(t + i * 20, info);
    info.render.calls++;
  }
  const { summary } = run.advance(t + ORBIT_MS);
  assert.equal(summary.frames, ORBIT_MS / 20);
  assert.equal(summary.fps, 50);
  assert.equal(summary.p95Ms, 20);
  assert.equal(summary.meanCalls, 900 + (summary.frames - 1) / 2);
  assert.equal(summary.peakTextures, 42);
  assert.equal(run.samples[0].calls, 900);
  assert.equal(summary.meanTriangles, 42000);
});

test('slow frames and a final partial interval count without movement clamping', () => {
  const run = new OrbitRun(view, 0);
  for (const t of [0, 10, 30, 200, 400]) {
    run.advance(t + WARMUP_MS);
    run.record(t + WARMUP_MS, stats);
  }
  const { summary } = run.advance(WARMUP_MS + ORBIT_MS + 5);
  assert.equal(summary.elapsedMs, ORBIT_MS + 5);
  assert.equal(summary.p50Ms, 170);
  assert.equal(summary.p95Ms, ORBIT_MS + 5 - 400);
  assert.equal(summary.fps, 5000 / (ORBIT_MS + 5));
  assert.equal(summarizeOrbit([]), null);
});

