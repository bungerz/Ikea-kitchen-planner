// Relative thumb travel, 6 px dead zone, full speed at 42 px.
export function thumbAxis(dx, dy) {
  const length = Math.hypot(dx, dy);
  if (length <= 6) return { x: 0, y: 0 };
  const strength = Math.min(1, (length - 6) / 36) / length;
  return { x: dx * strength, y: dy * strength };
}

export function acceptsWalkKey(event) {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false;
  return !event.target?.closest?.('input,textarea,select,[contenteditable],[role="textbox"],[role="dialog"],dialog,[role="menu"]')
    && !globalThis.document?.querySelector?.('dialog[open]');
}

export function walkAxes(keys, stick) {
  const held = (...values) => values.some(key => keys.has(key)) ? 1 : 0;
  const x = held('arrowright', 'd') - held('arrowleft', 'a', 'q') + (stick?.x ?? 0);
  const y = held('arrowdown', 's') - held('arrowup', 'w', 'z') + (stick?.y ?? 0);
  const scale = Math.max(1, Math.hypot(x, y));
  return { x: x / scale, y: y / scale };
}

const labels = {
  fr: {
    move: ['Déplacement', 'Avancer', 'Aller à gauche', 'Aller à droite', 'Reculer'],
    look: ['Regard', 'Regarder en haut', 'Tourner à gauche', 'Tourner à droite', 'Regarder en bas']
  },
  en: {
    move: ['Move', 'Step forward', 'Step left', 'Step right', 'Step back'],
    look: ['Look', 'Look up', 'Turn left', 'Turn right', 'Look down']
  }
};
const arrows = [['↑', 0, -1], ['←', -1, 0], ['→', 1, 0], ['↓', 0, 1]];

export function mountWalkControls(root, step) {
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const axes = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 } };
  const pads = [];
  root.replaceChildren();
  for (const kind of Object.keys(axes)) {
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    group.className = 'walk-pad';
    group.innerHTML = `<span class="walk-label"></span>
      ${arrows.map(([arrow]) => '<button type="button">' + arrow + '</button>').join('')}
      <span class="walk-thumb" aria-hidden="true"></span>`;
    root.append(group);
    const thumb = group.querySelector('.walk-thumb');
    const buttons = group.querySelectorAll('button');
    let active = null;
    let dragged = false;
    const update = axis => {
      Object.assign(axes[kind], axis);
      thumb.style.transform = `translate(${axis.x * 36}px, ${axis.y * 36}px)`;
    };
    const reset = event => {
      if (!active || (event && active.id !== event.pointerId)) return;
      const { source, id } = active;
      active = null;
      update({ x: 0, y: 0 });
      if (source.hasPointerCapture?.(id)) source.releasePointerCapture(id);
    };
    group.addEventListener('pointerdown', e => {
      if (active || root.hidden || e.button !== 0) return;
      const source = e.target.closest('button') || group;
      source.setPointerCapture(e.pointerId);
      active = { source, id: e.pointerId, x: e.clientX, y: e.clientY };
      dragged = false;
    }, options);
    group.addEventListener('pointermove', e => {
      if (active?.id !== e.pointerId) return;
      const axis = thumbAxis(e.clientX - active.x, e.clientY - active.y);
      if (axis.x || axis.y) dragged = true;
      update(axis);
    }, options);
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      group.addEventListener(event, reset, options);
    }
    buttons.forEach((button, i) => button.addEventListener('click', event => {
      if (root.hidden || (dragged && event.detail > 0)) return;
      const [, x, y] = arrows[i];
      step(kind, x, y);
    }, options));
    pads.push({ reset, translate(lang) {
      const [name, ...actions] = labels[lang][kind];
      group.setAttribute('aria-label', name);
      group.querySelector('.walk-label').textContent = name;
      buttons.forEach((button, i) => {
        button.setAttribute('aria-label', actions[i]);
        button.title = actions[i];
      });
    } });
  }
  const translate = () => {
    const lang = document.documentElement.lang.startsWith('fr') ? 'fr' : 'en';
    for (const pad of pads) pad.translate(lang);
  };
  translate();
  const language = new MutationObserver(translate);
  language.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const reset = () => pads.forEach(pad => pad.reset());
  const size = new ResizeObserver(reset);
  size.observe(root);
  return {
    ...axes, reset,
    show(active) { root.hidden = !active; if (!active) reset(); },
    dispose() {
      reset();
      abort.abort();
      language.disconnect();
      size.disconnect();
      root.replaceChildren();
      root.hidden = true;
    }
  };
}
