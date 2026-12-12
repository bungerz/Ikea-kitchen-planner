import { ROOMS } from '../catalogs/furniture.js';
import { TOOL_MODES } from '../core/toolModes.js';
import { translateLabel } from './localize.js';
import { drawIcon } from './workspaceIcons.js';

const byId = id => document.getElementById(id);
const normalize = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('œ', 'oe')
  .replace(/[^a-z0-9]+/g, ' ').trim();

export function searchCommands(commands, query) {
  const words = normalize(query).split(' ');
  return commands.filter(({ terms }) => words.every(word => terms.includes(word)));
}

export function commandList({ store, openDrawer, flyToView, setToolMode }) {
  const fr = store.state.locale !== 'en';
  const actions = [];
  const add = ([groupFr, groupEn], french, english, run, extra = '', key = '') => {
    const terms = normalize([groupFr, groupEn, french, english, extra, key].join(' '));
    actions.push({ group: fr ? groupFr : groupEn, label: fr ? french : english, terms, run, key });
  };
  const views = ['Vue', 'View'];
  const rooms = ['Pièce', 'Room'];
  const tools = ['Outil', 'Tool'];
  const panels = ['Studio', 'Studio'];
  const project = ['Projet', 'Project'];

  const focusScene = () => {
    if (byId('viewport').inert) byId('sheet-handle').click();
    byId('canvas-host').querySelector('canvas')?.focus({ preventScroll: true });
  };
  const click = id => () => byId(id).click();
  const view = id => () => {
    flyToView(id);
    focusScene();
  };
  for (const [id, french, english, terms] of [
    ['kitchen', 'Façades et plans de travail', 'Fronts and worktops', 'cuisine kitchen doors METOD Combo A B'],
    ['catalog', 'Ajouter un meuble', 'Add furniture', 'catalogue catalog IKEA bureau canapé lit table sofa bed'],
    ['paint', 'Finitions et peintures', 'Finishes and paint', 'Dulux walls murs'],
    ['lights', 'Lumière et soleil', 'Lighting and sun', 'éclairage luminaires D65'],
    ['prompt', 'Créer avec l’IA', 'Design with AI', 'prompt importer GLB GLTF import'],
    ['budget', 'Liste d’achats', 'Shopping list', 'budget exporter export devis quote CSV XLSX PDF'],
    ['storage', 'Scénarios et fichiers', 'Scenarios and files', 'sauvegarder restaurer save restore JSON']
  ]) {
    add(panels, french, english, () => {
      // The app's drawer handler toggles. A search result should always open.
      if (store.state.openDrawer !== id) openDrawer(id);
      else if (store.state.toolMode === 'studio') setToolMode('navigate', { silent: true });
      byId('drawer-title').focus({ preventScroll: true });
    }, terms);
  }
  for (const [id, french, english, terms] of [
    ['navigate', 'Explorer', 'Explore', 'navigation orbit'],
    ['arrange', 'Déplacer', 'Move', 'arrange rotation'],
    ['paint', 'Peindre un mur', 'Paint a wall', 'pinceau brush'],
    ['measure', 'Mesurer', 'Measure', 'distance'],
    ['studio', 'Studio photo', 'Photo studio', 'rendu render PNG']
  ]) {
    add(tools, french, english, () => {
      if (store.state.cameraMode === 'walk') document.querySelector('[data-cam-mode="orbit"]').click();
      setToolMode(id);
      if (id !== 'studio') focusScene();
    }, terms, TOOL_MODES[id].key);
  }
  add(views, 'Vue d’ensemble 3D', '3D overview', view('cutaway'), 'appartement cutaway apartment');
  add(views, 'Plan 2D', '2D floor plan', view('plan2d'), 'blueprint');
  add(views, 'Visite', 'Walk', () => {
    document.querySelector('[data-cam-mode="walk"]').click();
    focusScene();
  }, 'visiter walkthrough');
  for (const room of ROOMS) {
    add(rooms, translateLabel(room.shortName, 'fr'), translateLabel(room.shortName, 'en'),
      view(room.id), room.name + ' ' + room.id);
  }
  add(project, 'Historique', 'History', click('btn-history'));
  add(project, 'Annuler', 'Undo', click('btn-undo'), '', 'Ctrl Z');
  add(project, 'Rétablir', 'Redo', click('btn-redo'), '', 'Ctrl ⇧ Z');
  const scenarios = store.scenarios();
  for (const slot of ['A', 'B', 'C']) {
    const saved = !!scenarios[slot];
    add(project, (saved ? 'Charger' : 'Enregistrer') + ' le scénario ' + slot,
      (saved ? 'Load' : 'Save') + ' scenario ' + slot,
      () => document.querySelector('[data-scenario="' + slot + '"]').click());
  }
  add(project, 'Exporter en JSON', 'Export JSON', click('btn-export-json'), 'sauvegarde backup');
  add(project, 'Importer un JSON', 'Import JSON', click('json-import-input'), 'restaurer restore');
  add(project, 'Changer de thème', 'Switch theme', click('btn-theme'), 'clair sombre light dark');
  add(['Aide', 'Help'], 'Raccourcis clavier', 'Keyboard shortcuts', click('btn-shortcuts'), '', '?');
  return actions;
}

const historyEnglish = new Map(Object.entries({
  'État initial': 'Initial design', Modification: 'Change', Réinitialisation: 'Reset',
  Déplacement: 'Move', Rotation: 'Rotate', Copie: 'Copy', Suppression: 'Delete',
  Création: 'Create', Mobilier: 'Furniture', Façades: 'Fronts', 'Plan de travail': 'Worktop',
  Poignées: 'Handles', Claustra: 'Screen', Crédence: 'Backsplash', Canapé: 'Sofa',
  Peinture: 'Paint', Éclairage: 'Lighting', 'Comparaison A/B': 'Compare A/B', 'Repère A': 'Reference A',
  Achats: 'Shopping', 'Modifier le meuble': 'Edit piece', 'Placer le meuble': 'Place piece'
}));
const historyFrench = new Map([...historyEnglish].map(([fr, en]) => [en, fr]));

export function historyLabel(label, locale) {
  if (locale !== 'en') return historyFrench.get(label) ?? label;
  return historyEnglish.get(label) ?? label.replace(/^Scénario ([ABC])$/, 'Scenario $1');
}

function element(tag, value) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  return el;
}

function heading(dialog, title, closeLabel) {
  const header = element('div');
  header.className = 'panel-heading';
  const h2 = element('h2', title);
  const close = element('button');
  close.setAttribute('aria-label', closeLabel);
  const icon = element('span');
  drawIcon(icon, 'close');
  close.append(icon);
  close.onclick = () => dialog.close();
  header.append(h2, close);
  dialog.replaceChildren(header);
}

export function initCommands(api) {
  const { store, refreshDesign } = api;
  const palette = byId('command-palette');
  const history = byId('history-panel');
  const text = (fr, en) => store.state.locale !== 'en' ? fr : en;
  for (const dialog of [palette, history]) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
  }

  function showHistory() {
    heading(history, text('Historique', 'History'), text('Fermer', 'Close'));
    const list = element('ol');
    list.className = 'studio-scroll';
    for (const { index, label, current } of store.history.entries().reverse()) {
      const row = element('li');
      const button = element('button');
      button.append(element('small', String(index + 1).padStart(2, '0')), element('span', historyLabel(label, store.state.locale)));
      if (current) {
        button.setAttribute('aria-current', 'step');
        button.append(element('strong', text('Actuel', 'Current')));
      }
      button.onclick = () => {
        history.close();
        if (!current && store.jump(index)) refreshDesign();
      };
      row.append(button);
      list.append(row);
    }
    history.append(list);
    history.showModal();
    list.querySelector('[aria-current]')?.focus();
  }

  function showCommands() {
    const commands = commandList(api);
    heading(palette, text('Commandes', 'Commands'), text('Fermer', 'Close'));
    const input = element('input');
    input.type = 'search';
    input.autocomplete = 'off';
    input.autofocus = true;
    input.placeholder = text('Pièce, outil, action…', 'Room, tool, action…');
    input.setAttribute('aria-label', text('Rechercher une commande', 'Find a command'));
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'true');
    const list = element('div');
    list.id = 'command-results';
    list.className = 'studio-scroll';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', text('Résultats', 'Results'));
    input.setAttribute('aria-controls', list.id);
    const feedback = element('p');
    feedback.setAttribute('role', 'status');
    palette.append(input, list, feedback);

    let results;
    let selected;
    function select(index) {
      if (!results.length) return;
      list.children[selected]?.setAttribute('aria-selected', 'false');
      selected = (index + results.length) % results.length;
      const row = list.children[selected];
      row.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    }
    function run(action) {
      palette.close();
      action.run();
    }
    function filter() {
      results = searchCommands(commands, input.value);
      list.replaceChildren();
      input.removeAttribute('aria-activedescendant');
      feedback.hidden = results.length > 0;
      feedback.textContent = results.length ? '' : text('Aucune commande trouvée.', 'No commands found.');
      results.forEach((action, index) => {
        const row = element('div');
        row.id = 'command-result-' + index;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', 'false');
        row.append(element('small', action.group), element('span', action.label));
        if (action.key) row.append(element('kbd', action.key));
        row.onclick = () => run(action);
        list.append(row);
      });
      list.scrollTop = 0;
      select(0);
    }
    input.oninput = filter;
    input.onkeydown = event => {
      if (event.isComposing || !results.length) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        run(results[selected]);
      } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        select(selected + (event.key === 'ArrowDown' ? 1 : -1));
      }
    };
    filter();
    palette.showModal();
    input.focus();
  }

  byId('btn-commands').addEventListener('click', showCommands);
  byId('btn-history').addEventListener('click', showHistory);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && (palette.open || history.open)) {
      event.preventDefault();
      (palette.open ? palette : history).close();
      return;
    }
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    if (document.querySelector('dialog[open]:not(#command-palette)')) return;
    event.preventDefault();
    if (event.repeat) return;
    if (palette.open) palette.close();
    else showCommands();
  });
}
