import { AdaptiveResolution, detectTier, QUALITY_TIERS, readCapabilities, renderRatio } from './quality.js';

function resizeShadow(shadow, size) {
  if (!shadow || shadow.mapSize.x === size) return;
  shadow.map?.dispose();
  shadow.map = null;
  shadow.mapSize.set(size, size);
  shadow.needsUpdate = true;
}

// The segment rectangles use viewport coordinates. Never infer a hinge from
// aspect ratio alone. On older implementations the media query gives only an axis.
export function hingeBounds(segments) {
  if (segments?.length !== 2) return null;
  const [a, b] = segments;
  if (a.right <= b.left || b.right <= a.left) {
    return { axis: 'vertical', start: Math.min(a.right, b.right), end: Math.max(a.left, b.left) };
  }
  if (a.bottom <= b.top || b.bottom <= a.top) {
    return { axis: 'horizontal', start: Math.min(a.bottom, b.bottom), end: Math.max(a.top, b.top) };
  }
  return null;
}

export function createDisplayManager({
  renderer, viewport, postPipeline, sunLight, setAspect, getTracer, requestRender,
  tier = 'auto', effects = 'high', onLost, onRestored, host = window
}) {
  const canvas = renderer.domElement;
  const vertical = host.matchMedia?.('(horizontal-viewport-segments: 2), (spanning: single-fold-vertical)');
  const horizontal = host.matchMedia?.('(vertical-viewport-segments: 2), (spanning: single-fold-horizontal)');
  const cleanup = [];
  let device = readCapabilities(renderer, host);
  let mode, resolved, preset, adaptive;
  let lost = false, disposed = false, pending = null, last = {};

  function setTier(value) {
    mode = Object.hasOwn(QUALITY_TIERS, value) ? value : 'auto';
    resolved = mode === 'auto' ? detectTier(device) : mode;
    preset = QUALITY_TIERS[resolved];
    adaptive = new AdaptiveResolution();
    sync();
  }

  function updateHinge() {
    const gap = hingeBounds(host.viewport?.segments ?? host.visualViewport?.segments);
    viewport.dataset.hinge = gap?.axis ?? (vertical?.matches ? 'vertical' : horizontal?.matches ? 'horizontal' : 'none');
    viewport.style.setProperty('--hinge-start', (gap?.start ?? 0) + 'px');
    viewport.style.setProperty('--hinge-end', (gap?.end ?? 0) + 'px');
  }

  function sync() {
    if (disposed || lost) return;
    updateHinge();
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return; // transient zero size during a posture change
    const dpr = host.devicePixelRatio || 1;
    const resized = width !== last.width || height !== last.height || dpr !== last.dpr;
    const tracer = getTracer();
    if (resized) {
      adaptive.reset();
      setAspect(width, height);
    }

    if (tracer) {
      // Only a physical resize may cancel the tracer's temporary export size.
      if (!resized) return;
      tracer.notifyResize();
      renderer.setSize(width, height, false);
    } else {
      const ratio = renderRatio(preset, width, height, dpr, device.maxSide, adaptive.scale);
      const quality = !device.floatTargets || effects === 'off' || preset.effects === 'off'
        ? 'off' : effects === 'fast' ? 'fast' : preset.effects;
      resizeShadow(sunLight.shadow, Math.min(preset.shadow, device.maxSide));
      postPipeline.setTier?.(resolved);
      if (postPipeline.quality !== quality) postPipeline.setQuality(quality);
      if (resized || last.tracing || renderer.getPixelRatio() !== ratio) {
        // One allocation, with the canvas CSS size still controlled by the viewport.
        renderer.setDrawingBufferSize(width, height, ratio);
        postPipeline.setSize(width, height, ratio);
      }
    }
    last = { width, height, dpr, tracing: Boolean(tracer) };
    requestRender();
  }

  function schedule() {
    if (lost || disposed || pending !== null) return;
    pending = host.requestAnimationFrame(() => {
      pending = null;
      sync();
    });
  }

  function listen(target, event, fn) {
    if (!target?.addEventListener) return;
    target.addEventListener(event, fn);
    cleanup.push(() => target.removeEventListener(event, fn));
  }

  listen(host, 'resize', schedule);
  listen(host, 'orientationchange', schedule);
  listen(host.screen?.orientation, 'change', schedule);
  listen(host.visualViewport, 'resize', schedule);
  listen(host.navigator.devicePosture, 'change', schedule);
  listen(vertical, 'change', schedule);
  listen(horizontal, 'change', schedule);
  const observer = host.ResizeObserver && new host.ResizeObserver(schedule);
  observer?.observe(viewport);

  listen(canvas, 'webglcontextlost', event => {
    event.preventDefault();
    if (lost) return;
    lost = true;
    adaptive.reset();
    onLost?.();
  });
  listen(canvas, 'webglcontextrestored', () => {
    if (!lost) return;
    // Three registered its own restore listener before this manager.
    device = readCapabilities(renderer, host);
    postPipeline.restore();
    lost = false;
    last = {};
    setTier(mode);
    onRestored?.();
  });

  setTier(tier);
  return {
    get lost() { return lost; },
    get tier() { return resolved; },
    get mode() { return mode; },
    get scale() { return adaptive.scale; },
    get preferredTraceProfile() { return preset.trace; },
    setTier,
    setEffects(value) {
      effects = value;
      adaptive.reset();
      sync();
    },
    sync,
    frame(now, active) {
      if (!active || disposed || lost || getTracer() || host.document.hidden) adaptive.reset();
      else if (adaptive.sample(now, preset.fps)) sync();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (pending !== null) host.cancelAnimationFrame(pending);
      observer?.disconnect();
      for (const unsubscribe of cleanup) unsubscribe();
      delete viewport.dataset.hinge;
      viewport.style.removeProperty('--hinge-start');
      viewport.style.removeProperty('--hinge-end');
    }
  };
}
