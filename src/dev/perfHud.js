import { OrbitRun, WARMUP_MS } from './benchmark.js';
import { estimateSceneBytes } from './estimateSceneBytes.js';

const number = n => Math.round(n).toLocaleString('en-US');
const mib = n => (n / 1048576).toFixed(1);

function downloadReport(report) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  link.download = 'cassiopee-orbit-' + Date.now() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Opt-in only. Reset once per full frame so shadow, scene and composer passes
// accumulate in the same counters. Never schedule a second render loop.
export function createPerfHud({ renderer, scene, camera, cutaway, settings, requestRender, autoRun, thermal }) {
  const { info, domElement: canvas } = renderer;
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'WebGL2';
  const panel = document.createElement('aside');
  panel.id = 'perf-hud';
  panel.setAttribute('aria-label', 'Developer performance monitor');
  panel.innerHTML = `
    <details open>
      <summary>Performance <span data-rate>Starting…</span></summary>
      <div data-stats></div>
      <div data-state role="status">Realtime</div>
      <div class="perf-controls">
        <button type="button" data-run>Run orbit</button>
        <button type="button" data-export disabled>Save JSON</button>
      </div>
    </details>`;
  document.body.appendChild(panel);
  const el = key => panel.querySelector('[data-' + key + ']');
  const runButton = el('run'), saveButton = el('export');
  const rate = el('rate'), stats = el('stats'), status = el('state');
  let run, saved, report, stage, traceStart, compileStart;
  let lastFrame, firstSubmitMs, lastUpdate = -Infinity, lastScan = -Infinity;
  let intervals = [], bytes, idleTimer;
  panel.dataset.status = 'idle';

  function snapshot() {
    return {
      ...settings(), width: canvas.width, height: canvas.height,
      cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight,
      dpr: renderer.getPixelRatio()
    };
  }

  function start() {
    const setup = snapshot();
    if (setup.blocked || document.hidden || gl.isContextLost()) {
      status.textContent = setup.blocked || 'A visible, working WebGL canvas is required.';
      panel.dataset.status = 'blocked';
      return;
    }
    bytes = estimateSceneBytes(scene);
    saved = { position: camera.position.clone(), rotation: camera.quaternion.clone(), setup };
    run = new OrbitRun(cutaway, performance.now(), thermal);
    report = null;
    saveButton.disabled = true;
    runButton.textContent = 'Stop orbit';
    panel.dataset.status = 'running';
    status.textContent = 'Warm-up';
    requestRender();
  }

  function stop(message, summary) {
    if (!run) return;
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.rotation);
    if (summary) {
      report = {
        path: 'cutaway-orbit-v1', warmupMs: WARMUP_MS, durationMs: run.durationMs,
        timestamp: new Date().toISOString(), gpu, browser: navigator.userAgent,
        ...saved.setup, firstSubmitMs, estimatedSceneBytes: bytes,
        summary, samples: run.samples
      };
      saveButton.disabled = false;
      status.textContent = summary.fps.toFixed(1) + ' fps  ·  p95 ' + summary.p95Ms.toFixed(1) + ' ms';
      panel.dataset.status = 'complete';
    } else {
      status.textContent = message;
      panel.dataset.status = 'cancelled';
    }
    run = saved = null;
    runButton.textContent = 'Run orbit';
    requestRender();
  }

  runButton.onclick = () => run ? stop('Orbit cancelled') : start();
  saveButton.onclick = () => downloadReport(report);
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') stop('Orbit cancelled');
    e.stopPropagation();
  });
  const interrupt = e => {
    if (run && !panel.contains(e.target)) stop('Orbit interrupted');
  };
  for (const type of ['pointerdown', 'keydown', 'wheel']) {
    window.addEventListener(type, interrupt, { capture: true, passive: true });
  }
  window.addEventListener('resize', () => stop('Viewport changed'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop('Tab hidden');
  });
  canvas.addEventListener('webglcontextlost', () => {
    stop('WebGL context lost');
    status.textContent = 'WebGL context lost';
  });

  function advance(now) {
    if (!run) return false;
    const config = settings();
    if (canvas.width !== saved.setup.width || canvas.height !== saved.setup.height ||
        config.blocked || config.quality !== saved.setup.quality) {
      stop('Scene or display changed');
      return false;
    }
    const step = run.advance(now);
    if (!step.position) {
      stop('No measured frames', step.summary);
      return false;
    }
    camera.position.set(...step.position);
    camera.lookAt(...cutaway.target);
    if (stage !== step.stage) status.textContent = stage = step.stage;
    return true;
  }

  function measure(now, draw) {
    const autoReset = info.autoReset;
    info.autoReset = false;
    let trace;
    try {
      info.reset();
      trace = draw();
    } catch (error) {
      stop('Render failed');
      throw error;
    } finally {
      info.autoReset = autoReset;
    }
    endFrame(now, trace);
    return trace;
  }

  function endFrame(now, trace) {
    firstSubmitMs ??= performance.now();
    run?.record(now, info);
    if (trace && traceStart !== undefined) {
      if (trace.isCompiling) compileStart ??= performance.now();
      if (trace.samples >= 1 && !trace.isCompiling) {
        const t = performance.now();
        const observed = compileStart === undefined ? '' : ' · compile observed ' + number(t - compileStart) + ' ms';
        status.textContent = 'First sample ' + number(t - traceStart) + ' ms' + observed;
        traceStart = undefined;
      }
    }
    if (lastFrame !== undefined && now > lastFrame) intervals.push(now - lastFrame);
    lastFrame = now;
    if (now - lastUpdate < 300) return;
    lastUpdate = now;
    if (!run && now - lastScan > 2500) {
      bytes = estimateSceneBytes(scene);
      lastScan = now;
    }
    const ms = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    intervals = [];
    rate.textContent = ms > 0 ? (1000 / ms).toFixed(1) + ' fps · ' + ms.toFixed(1) + ' ms' : 'Single frame';
    const { calls, triangles } = info.render;
    stats.textContent = [
      canvas.width + ' × ' + canvas.height + '  ·  ' + (trace ? 'Path tracing' : settings().quality),
      number(calls) + ' calls  ·  ' + number(triangles) + ' triangles',
      number(info.memory.textures) + ' textures  ·  ' + info.programs.length + ' programs',
      'Scene GPU ≈ ' + mib(bytes.geometryBytes + bytes.textureBytes) + ' MiB',
      'Maps ≈ ' + mib(bytes.textureBytes) + ' MiB · targets excluded'
    ].join('\n');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      lastFrame = undefined;
      lastUpdate = -Infinity;
      intervals = [];
      rate.textContent = 'Idle';
    }, 850);
  }

  if (autoRun) start();
  return {
    advance, measure,
    traceRequested() {
      panel.dataset.tracing = 'true';
      traceStart = performance.now();
      compileStart = undefined;
      status.textContent = 'Waiting for first sample…';
    },
    traceStopped() {
      delete panel.dataset.tracing;
      traceStart = undefined;
      status.textContent = 'Realtime';
    }
  };
}

