import { bindSheet, watchLayout } from './workspaceLayout.js';
import { drawIcon } from './workspaceIcons.js';

const byId = id => document.getElementById(id);
const modes = {
  navigate: ['orbit', 'Explorer', 'Explore'],
  arrange: ['move', 'Déplacer', 'Move'],
  paint: ['swatch', 'Peindre', 'Paint'],
  measure: ['measure', 'Mesurer', 'Measure'],
  studio: ['camera', 'Photo', 'Photo']
};
const narrow = () => !byId('app').hasAttribute('data-fold') && matchMedia('(max-width: 679px)').matches;
const fr = () => document.documentElement.lang === 'fr';

function refreshDock() {
  for (const button of byId('mode-dock').querySelectorAll('[data-tool-mode]')) {
    const [icon, french, english] = modes[button.dataset.toolMode];
    const label = fr() ? french : english;
    const [glyph, caption] = button.querySelectorAll('span');
    if (glyph) drawIcon(glyph, icon);
    caption?.classList.remove('hidden');
    if (caption && caption.textContent !== label) caption.textContent = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', button.classList.contains('studio-btn-active'));
    const key = button.querySelector('kbd')?.textContent;
    if (key) {
      button.setAttribute('aria-keyshortcuts', key);
      button.title = label + ' (' + key + ')';
    }
  }
  byId('sub-sun-slider')?.setAttribute('aria-label', fr() ? 'Heure locale' : 'Local time');
}

export function setWorkspaceLocale(locale) {
  document.documentElement.lang = locale === 'en' ? 'en' : 'fr';
  byId('locale-select').value = document.documentElement.lang;
  for (const el of document.querySelectorAll('[data-fr]')) {
    el.dataset.en ??= el.textContent;
    const value = fr() ? el.dataset.fr : el.dataset.en;
    if (el.textContent !== value) el.textContent = value;
  }
  for (const [suffix, attribute] of [['label', 'aria-label'], ['placeholder', 'placeholder']]) {
    for (const el of document.querySelectorAll('[data-fr-' + suffix + ']')) {
      const saved = 'data-en-' + suffix;
      if (!el.hasAttribute(saved)) el.setAttribute(saved, el.getAttribute(attribute));
      const value = el.getAttribute((fr() ? 'data-fr-' : 'data-en-') + suffix);
      el.setAttribute(attribute, value);
      if (el.matches('button, summary')) el.title = value;
    }
  }
  const canvas = byId('canvas-host').querySelector('canvas');
  canvas?.setAttribute('aria-label', byId('viewport').getAttribute('aria-label'));
  byId('insp-refine-input')?.setAttribute('aria-label', fr() ? 'Modifier le meuble' : 'Refine the selected item');
  refreshDock();
}

function bindMenus() {
  const menus = Array.from(document.querySelectorAll('.workspace-menu'));
  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      for (const other of menus) if (other !== menu) other.open = false;
    });
  }
  const dismiss = event => {
    for (const menu of menus) if (!menu.contains(event.target)) menu.open = false;
  };
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('focusin', dismiss);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.target.closest('dialog')) return;
    const open = menus.find(menu => menu.open);
    if (open) {
      event.preventDefault();
      open.open = false;
      open.querySelector('summary').focus();
    } else if (!event.target.closest('input, textarea, select, [contenteditable]')) {
      const close = document.querySelector('#task-panel > aside:not([hidden]) .panel-heading button');
      if (close) {
        event.preventDefault();
        close.click();
      }
    }
  });

  // Shortcuts are toggled by existing menu and keyboard handlers. A native
  // dialog traps focus, makes the scene inert and restores the opener.
  const shortcuts = byId('shortcuts-modal');
  byId('btn-shortcuts').addEventListener('click', () => {
    const menu = byId('settings-menu');
    if (menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  const dialogState = new MutationObserver(() => {
    if (shortcuts.classList.contains('hidden')) shortcuts.close();
    else if (!shortcuts.open) shortcuts.showModal();
  });
  dialogState.observe(shortcuts, { attributes: true, attributeFilter: ['class'] });
  shortcuts.addEventListener('close', () => shortcuts.classList.add('hidden'));
  for (const button of document.querySelectorAll('[data-launch]')) {
    button.addEventListener('click', () => {
      const target = button.dataset.launch;
      const menu = button.closest('details');
      if (menu) {
        menu.open = false;
        menu.querySelector('summary').focus();
      }
      const trigger = byId('btn-' + target) ?? document.querySelector('#left-rail [data-drawer="' + target + '"]');
      trigger?.click();
    });
  }
}

// Re-rendering a generated list can remove the focused button. Restore the
// same logical choice, unless the action already moved focus somewhere else.
function preserveButtonFocus(event) {
  const button = event.target.closest('button');
  if (!button || document.activeElement !== button) return;
  const host = button.closest('#mode-dock, #mode-subbar, #insp-body, #library-scroll');
  if (!host) return;
  const attrs = [...button.attributes].filter(attr => attr.name.startsWith('data-'));
  if (!button.id && !attrs.length) return;
  requestAnimationFrame(() => {
    if (button.isConnected || document.activeElement !== document.body) return;
    const replacement = button.id ? byId(button.id) : [...host.querySelectorAll('button')].find(
      el => attrs.every(({ name, value }) => el.getAttribute(name) === value)
    );
    replacement?.focus({ preventScroll: true });
  });
}

function syncControls(root) {
  const choices = [
    '.cam-mode-btn', '.scenario-btn', '.ext-btn', '.chaise-btn', '.bed-room-btn', '.bs-btn', '.cl-h-btn',
    '.cl-f-btn', '[data-cl-h]', '[data-hw]', '.cov-btn', '[data-door-id]', '[data-ct-id]', '[data-paint-id]', '[data-paint-room]',
    '[data-insp-paint]', '[data-insp-cov]', '[data-insp-bed-model]', '[data-insp-bed-fin]', '[data-bed-model]',
    '[data-bed-fin]', '[data-sofa-model]', '[data-sofa-fab]', '[data-tb-model]', '[data-tb-fin]', '[data-sun-season]',
    '[data-fix-style]', '[data-rt-prof]', '[data-brush-cov]', '[data-brush-paint]', '#sub-photo-grid', '#btn-d65-toggle'
  ].join(',');
  for (const el of root.querySelectorAll(choices)) {
    const pressed = el.matches('.studio-btn-active, .studio-card-active, [data-rt-prof].bg-amber-400, [data-brush-paint].scale-125');
    if (el.getAttribute('aria-pressed') !== String(pressed)) el.setAttribute('aria-pressed', pressed);
    if (el.title && !el.textContent.trim()) el.setAttribute('aria-label', el.title);
  }
  const theme = byId('btn-theme');
  theme.setAttribute('aria-pressed', document.documentElement.dataset.theme === 'dark');
  theme.title = theme.getAttribute('aria-label');
  byId('insp-refine-input')?.setAttribute('aria-label', fr() ? 'Modifier le meuble' : 'Refine the selected item');
}

export function initWorkspace() {
  const app = byId('app');
  if (app.dataset.workspaceReady) return;
  app.dataset.workspaceReady = '1';
  const canvas = byId('canvas-host').querySelector('canvas');
  const task = byId('task-panel');
  const drawer = byId('library-drawer');
  const inspector = byId('contextual-inspector');
  const photo = byId('photo-panel');
  const preview = byId('ai-preview');
  const subbar = byId('mode-subbar');
  const rail = byId('left-rail');
  const handle = byId('sheet-handle');
  for (const el of app.querySelectorAll('[data-icon]')) drawIcon(el);
  setWorkspaceLocale(document.documentElement.lang);
  bindMenus();

  if (canvas) {
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-describedby', 'top-mode-hint');
    canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
    canvas.addEventListener('click', () => {
      if (!preview.matches(':empty')) return;
      if (!drawer.hidden && !inspector.classList.contains('inspector-closed')) byId('btn-close-drawer').click();
    });
  }
  document.addEventListener('click', preserveButtonFocus, true);
  byId('btn-fit-scene').addEventListener('click', () => {
    byId('room-jump-select').dispatchEvent(new Event('change', { bubbles: true }));
  });
  const switchMode = id => byId('mode-dock').querySelector('[data-tool-mode="' + id + '"]')?.click();
  byId('btn-studio').addEventListener('click', () => switchMode(app.classList.contains('studio-mode') ? 'navigate' : 'studio'));
  byId('btn-close-photo').addEventListener('click', () => switchMode('navigate'));

  function applySheet() {
    const mobile = narrow() && !!app.dataset.task;
    // Keep an export's framebuffer stable. Half and full have identical
    // canvas dimensions, while collapsing would resize and cancel the job.
    if (mobile && app.dataset.task === 'photo' && task.dataset.sheet === 'collapsed' && byId('btn-rt-photo').disabled) {
      task.dataset.sheet = 'half';
    }
    const expanded = mobile && task.dataset.sheet === 'full';
    byId('viewport').inert = expanded;
    byId('camera-modes').inert = expanded;
    handle.setAttribute('aria-expanded', task.dataset.sheet !== 'collapsed');
  }

  let previousTrigger;
  function refreshPanel() {
    const studio = app.classList.contains('studio-mode');
    const section = !studio && !drawer.classList.contains('drawer-closed') &&
      drawer.querySelector('section[id^="panel-"]:not(.hidden)');
    const selecting = !studio && !section && !inspector.classList.contains('inspector-closed');
    const active = studio ? 'photo' : section ? section.id.slice(6) : selecting ? 'selection' : '';
    const changed = active !== (app.dataset.task ?? '');
    if (active) app.dataset.task = active;
    else delete app.dataset.task;
    photo.hidden = !studio;
    drawer.hidden = !section;
    inspector.hidden = !selecting;
    byId('pane-home').hidden = !!active || !app.dataset.fold;
    byId('btn-studio').setAttribute('aria-expanded', studio);
    for (const btn of rail.querySelectorAll('[data-drawer]')) {
      btn.setAttribute('aria-expanded', active === btn.dataset.drawer);
    }
    const subbarHost = byId(studio ? 'studio-actions' : 'scene-tools');
    if (subbar.parentElement !== subbarHost) subbarHost.prepend(subbar);
    if (changed) {
      task.dataset.sheet = active === 'budget' ? 'full' : 'half';
      const visible = studio ? photo : section ? drawer : selecting ? inspector : null;
      if (visible) {
        visible.querySelector('.panel-content').scrollTop = 0;
        const trigger = studio ? byId('btn-studio') : section ? rail.querySelector('[aria-expanded="true"]') : canvas;
        previousTrigger = trigger?.getClientRects().length ? trigger : byId('settings-menu').querySelector('summary');
        if (document.activeElement !== canvas) visible.querySelector('h2').focus({ preventScroll: true });
      } else if (document.activeElement === document.body || task.contains(document.activeElement)) {
        previousTrigger?.focus({ preventScroll: true });
      }
    }
    applySheet();
  }
  bindSheet(task, handle, applySheet);
  preview.addEventListener('design-preview', () => {
    if (!narrow()) return;
    task.dataset.sheet = 'half';
    applySheet();
    const status = preview.querySelector('.draft-status');
    if (!status) return;
    // Dismiss the software keyboard and announce the placement result. Keep
    // the move controls immediately after it in both the viewport and tab order.
    status.tabIndex = -1;
    status.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (!status.isConnected || app.dataset.task !== 'prompt') return;
      const scroller = byId('library-scroll');
      scroller.scrollTop += status.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
    });
  });
  task.addEventListener('focusin', event => {
    if (!narrow() || !event.target.matches('textarea, input:is([type="text"], [type="search"], [type="password"], [type="url"], [type="number"])')) return;
    task.dataset.sheet = 'full';
    applySheet();
  });
  watchLayout(app, refreshPanel);

  // Observe only the existing visibility switches. Ray tracing counters, scene
  // transforms and the performance HUD never participate in panel layout.
  const panels = new MutationObserver(refreshPanel);
  for (const el of [app, drawer, inspector, ...drawer.querySelectorAll('section[id^="panel-"]')]) {
    panels.observe(el, { attributes: true, attributeFilter: ['class'] });
  }
  const dock = new MutationObserver(refreshDock);
  for (const el of [byId('mode-dock'), subbar]) dock.observe(el, { childList: true });
  const choices = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes' || [...record.addedNodes].some(node => node.nodeType === 1))) syncControls(app);
  });
  for (const el of [byId('camera-modes'), byId('mode-subbar'), byId('insp-body'), ...drawer.querySelectorAll('section:not(#panel-budget)')]) {
    choices.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  choices.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  for (const button of photo.querySelectorAll('[data-rt-prof]')) {
    choices.observe(button, { attributes: true, attributeFilter: ['class'] });
  }
  syncControls(app);
}
