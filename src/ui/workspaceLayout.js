// Only a confirmed split reserves a hinge. A wide continuous screen uses the
// normal two-column layout, even on a foldable device.
export function readSplit(segments, style) {
  if (segments?.length === 2) {
    const [a, b] = segments;
    const axis = Math.abs(b.left - a.left) > Math.abs(b.top - a.top) ? 'vertical' : 'horizontal';
    const offset = axis === 'vertical' ? 'left' : 'top';
    const size = axis === 'vertical' ? 'width' : 'height';
    const [first, second] = a[offset] < b[offset] ? [a, b] : [b, a];
    const start = first[offset] + first[size];
    if (start > 0 && second[offset] >= start) {
      return { axis, start, gap: second[offset] - start };
    }
  }
  const value = name => style?.getPropertyValue('--segment-' + name).trim();
  const axis = value('axis');
  const start = parseFloat(value('size'));
  if (!['horizontal', 'vertical'].includes(axis) || !(start > 0)) return null;
  const end = parseFloat(value('end'));
  return { axis, start, gap: end > start ? end - start : parseFloat(value('gap')) || 0 };
}

export function watchLayout(app, onChange) {
  const visual = window.visualViewport;
  function refresh() {
    // Viewport Segments API, then older Chromium APIs, then CSS env() in readSplit.
    const segments = window.viewport?.segments ?? visual?.segments ?? window.getWindowSegments?.();
    const style = getComputedStyle(app);
    const split = readSplit(segments, style);
    app.toggleAttribute('data-compact', !!split || style.getPropertyValue('--compact').trim() === '1');
    if (split) {
      app.dataset.fold = split.axis;
      app.style.setProperty('--pane-width', split.axis === 'vertical' ? split.start + 'px' : '100vw');
      app.style.setProperty('--pane-height', split.axis === 'horizontal' ? split.start + 'px' : '100dvh');
      app.style.setProperty('--hinge', split.gap + 'px');
    } else {
      delete app.dataset.fold;
    }
    const typing = document.activeElement?.matches('textarea, input:not([type="range"])');
    // Keep browser zoom independent of software keyboard detection.
    if (typing && visual?.scale === 1 && visual.height + 80 < window.innerHeight) {
      app.style.setProperty('--keyboard-height', Math.round(visual.height) + 'px');
    } else {
      app.style.removeProperty('--keyboard-height');
    }
    onChange();
  }

  window.addEventListener('resize', refresh);
  window.addEventListener('orientationchange', refresh);
  visual?.addEventListener('resize', refresh);
  navigator.devicePosture?.addEventListener('change', refresh);
  for (const axis of ['horizontal', 'vertical']) {
    matchMedia('(' + axis + '-viewport-segments: 2)').addEventListener?.('change', refresh);
  }
  refresh();
}

// The handle supports a single press, keyboard arrows and a vertical swipe.
// End the gesture at a detent so a drag never reallocates the canvas each frame.
export function bindSheet(panel, handle, onChange) {
  const levels = ['collapsed', 'half', 'full'];
  const move = direction => {
    const index = levels.indexOf(panel.dataset.sheet);
    panel.dataset.sheet = levels[Math.min(2, Math.max(0, index + direction))];
    onChange();
  };
  let startY;
  let swiped = false;
  handle.addEventListener('pointerdown', event => {
    startY = event.clientY;
    swiped = false;
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointerup', event => {
    const delta = startY - event.clientY;
    if (Math.abs(delta) > 24) {
      swiped = true;
      move(Math.sign(delta));
    }
  });
  handle.addEventListener('click', event => {
    if (swiped && event.detail) return;
    if (panel.dataset.sheet === 'full') move(-2);
    else move(1);
  });
  handle.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    move(event.key === 'ArrowUp' ? 1 : -1);
  });
}
