import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { commandList, historyLabel, searchCommands } from '../src/ui/commands.js';
import { translateLabel } from '../src/ui/localize.js';
import { bindSheet, readSplit } from '../src/ui/workspaceLayout.js';
import { ROOMS } from '../src/catalogs/furniture.js';
import { TOOL_MODES } from '../src/core/toolModes.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('workspace keeps a single matching target for every static accessible reference', () => {
  const html = read('index.html');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, target] of html.matchAll(/\s(?:aria-controls|aria-labelledby|for)="([^"]+)"/g)) {
    assert.ok(ids.includes(target), target);
  }
  const generated = read('src/ui/panels.js') + read('src/ui/inspector.js');
  for (const file of ['workspace.js', 'commands.js']) {
    for (const [, id] of read('src/ui/' + file).matchAll(/byId\('([^']+)'\)/g)) {
      assert.ok(ids.includes(id) || generated.includes('id="' + id + '"'), id);
    }
  }
  assert.match(html, /<html lang="fr"/);
  assert.ok(html.includes('id="rt-status-text" role="status"'));
});

test('verified folds reserve exactly the gap, regardless of segment order', () => {
  const first = { left: 0, top: 0, width: 431, height: 800 };
  const second = { ...first, left: 449 };
  assert.deepEqual(readSplit([second, first]), { axis: 'vertical', start: 431, gap: 18 });
  assert.deepEqual(readSplit([first, { ...first, top: 800 }]), { axis: 'horizontal', start: 800, gap: 0 });
  assert.equal(readSplit([first]), null);
  assert.equal(readSplit([first, { ...second, left: 420 }]), null);
  const css = { '--segment-axis': 'horizontal', '--segment-size': '350px', '--segment-end': '362px' };
  assert.deepEqual(readSplit(null, { getPropertyValue: key => css[key] || '' }),
    { axis: 'horizontal', start: 350, gap: 12 });
});

test('sheet handle supports keyboard, click and swipe without a second synthetic click', () => {
  const events = {};
  const panel = { dataset: { sheet: 'half' } };
  const handle = { addEventListener(name, fn) { events[name] = fn; }, setPointerCapture() {} };
  bindSheet(panel, handle, () => {});
  events.keydown({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(panel.dataset.sheet, 'collapsed');
  events.click({ detail: 0 });
  assert.equal(panel.dataset.sheet, 'half');
  events.pointerdown({ clientY: 220 });
  events.pointerup({ clientY: 120 });
  events.click({ detail: 1 });
  assert.equal(panel.dataset.sheet, 'full');
  events.click({ detail: 0 });
  assert.equal(panel.dataset.sheet, 'collapsed');
});

test('generated labels translate without altering product names or variable text', () => {
  assert.equal(translateLabel('Pin Combo A'), 'Épingler la référence A');
  assert.equal(translateLabel('Pin Combo A', 'en'), 'Pin Combo A');
  assert.equal(translateLabel('Ch. 3 Master (14.5 m²)', 'en'), 'Main bedroom (14.5 m²)');
  assert.equal(translateLabel('Cuisine Walls'), 'Murs · Cuisine');
  assert.equal(translateLabel('→ Séjour', 'en'), '→ Living room');
  assert.equal(translateLabel('Clear (2)'), 'Effacer (2)');
  assert.equal(translateLabel('Duplicated A <desk> & B'), 'Copie de A <desk> & B');
  assert.equal(translateLabel('BODBYN Blanc cassé'), 'BODBYN Blanc cassé');
  assert.equal(translateLabel('Custom sofa from Alice'), 'Custom sofa from Alice');
  for (const { icon, label, hint } of Object.values(TOOL_MODES)) {
    const text = icon + ' ' + label + ' — ' + hint;
    assert.notEqual(translateLabel(text), text);
  }
});

test('commands search both languages and target the right view without toggling an open drawer', t => {
  const prior = globalThis.document;
  t.after(() => {
    if (prior === undefined) delete globalThis.document;
    else globalThis.document = prior;
  });
  globalThis.document = { getElementById: () => ({ focus() {}, querySelector: () => null }) };
  const store = { state: { locale: 'fr' }, scenarios: () => ({ A: {} }) };
  const actions = [];
  const commands = commandList({ store, openDrawer: id => actions.push(id), flyToView: id => actions.push(id) });
  assert.equal(searchCommands(commands, 'sejour')[0].label, 'Séjour');
  assert.equal(searchCommands(commands, 'living room')[0].label, 'Séjour');
  assert.equal(searchCommands(commands, 'FACADES METOD')[0].label, 'Façades et plans de travail');
  assert.equal(searchCommands(commands, 'PDF')[0].label, 'Liste d’achats');
  assert.equal(searchCommands(commands, 'absent query').length, 0);
  assert.equal(commands.filter(cmd => cmd.group === 'Pièce').length, ROOMS.length);
  assert.ok(commands.some(cmd => cmd.label === 'Charger le scénario A'));
  assert.ok(commands.some(cmd => cmd.label === 'Enregistrer le scénario B'));
  assert.equal(actions.length, 0);
  searchCommands(commands, 'sejour')[0].run();
  searchCommands(commands, 'facades')[0].run();
  store.state.openDrawer = 'kitchen';
  searchCommands(commands, 'facades')[0].run();
  assert.deepEqual(actions, ['sejour', 'kitchen']);
  store.state.locale = 'en';
  const en = commandList({ store });
  assert.equal(searchCommands(en, 'séjour')[0].label, 'Living room');
  assert.equal(historyLabel('Façades', 'en'), 'Fronts');
  assert.equal(historyLabel('Scénario C', 'en'), 'Scenario C');
  assert.equal(historyLabel('Place piece', 'fr'), 'Placer le meuble');
  assert.equal(historyLabel('My custom name', 'en'), 'My custom name');
});

test('both themes meet text and focus contrast thresholds on controls', () => {
  const css = read('src/styles/main.css');
  function luminance(hex) {
    if (hex === 'white') return 1;
    if (hex.length === 4) hex = '#' + [...hex.slice(1)].map(ch => ch + ch).join('');
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  for (const selector of [':root', '[data-theme="dark"]']) {
    const block = css.split(selector + ' {')[1].split('}')[0];
    const color = key => luminance(block.split('--ui-' + key + ': ')[1].split(';')[0]);
    const contrast = (a, b) => (Math.max(color(a), color(b)) + .05) / (Math.min(color(a), color(b)) + .05);
    for (const bg of ['surface', 'subtle', 'accent-soft']) {
      for (const fg of ['ink', 'muted', 'accent']) {
        assert.ok(contrast(bg, fg) >= 4.5, [selector, bg, fg].join(' '));
      }
      assert.ok(contrast(bg, 'focus') >= 3);
    }
    assert.ok(contrast('active-bg', 'active-ink') >= 4.5);
    assert.ok(contrast('surface', 'border-strong') >= 3);
  }
});
