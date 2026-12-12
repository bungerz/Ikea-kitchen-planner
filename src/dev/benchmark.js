// One circuit around the catalog cutaway, independent of frame rate.
export const WARMUP_MS = 2000;
export const ORBIT_MS = 12000;
export const THERMAL_MS = 5 * 60 * 1000;

export function orbitPosition({ pos, target }, elapsedMs) {
  const angle = 2 * Math.PI * (elapsedMs % ORBIT_MS) / ORBIT_MS;
  const x = pos[0] - target[0], z = pos[2] - target[2];
  return [
    target[0] + x * Math.cos(angle) + z * Math.sin(angle),
    pos[1],
    target[2] + z * Math.cos(angle) - x * Math.sin(angle)
  ];
}

// Each sample describes a draw and the interval to the NEXT animation frame.
// Keep long frames. In particular, do not use the movement loop's capped dt.
export function summarizeOrbit(samples) {
  if (!samples.length) return null;
  const times = samples.map(s => s.ms).sort((a, b) => a - b);
  const elapsedMs = times.reduce((a, b) => a + b, 0);
  const mean = key => samples.reduce((sum, s) => sum + s[key], 0) / samples.length;
  const percentile = p => times[Math.ceil(p * times.length) - 1];
  return {
    frames: times.length,
    elapsedMs,
    fps: times.length * 1000 / elapsedMs,
    meanMs: elapsedMs / times.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: times.at(-1),
    meanCalls: mean('calls'),
    meanTriangles: mean('triangles'),
    peakTextures: samples.reduce((max, s) => Math.max(max, s.textures), 0)
  };
}

export class OrbitRun {
  constructor(view, start, thermal = false) {
    this.view = view;
    this.start = start;
    this.durationMs = thermal ? THERMAL_MS : ORBIT_MS;
    this.measureStart = null;
    this.previous = null;
    this.samples = [];
  }

  advance(now) {
    if (now - this.start < WARMUP_MS) return { position: this.view.pos, stage: 'Warm-up' };
    this.measureStart ??= now;
    if (this.previous && now > this.previous.at) {
      this.samples.push({ ...this.previous, ms: now - this.previous.at });
      this.previous = null;
    }
    const elapsed = now - this.measureStart;
    if (elapsed >= this.durationMs) {
      const summary = summarizeOrbit(this.samples);
      if (summary && this.durationMs === THERMAL_MS) {
        const offset = s => s.at - this.measureStart;
        summary.firstMinute = summarizeOrbit(this.samples.filter(s => offset(s) < 60000));
        summary.lastMinute = summarizeOrbit(this.samples.filter(s => offset(s) >= THERMAL_MS - 60000));
      }
      return { summary };
    }
    return {
      position: orbitPosition(this.view, elapsed),
      stage: 'Orbit · ' + Math.ceil((this.durationMs - elapsed) / 1000) + ' s'
    };
  }

  record(at, { render, memory }) {
    if (this.measureStart === null) return;
    this.previous = { at, calls: render.calls, triangles: render.triangles, textures: memory.textures };
  }
}

