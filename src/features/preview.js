import * as THREE from 'three';
import { buildFurnitureItemMesh } from '../builders/furniture3d.js';
import { disposeObject3D } from '../core/dispose.js';
import { computeApartmentBudget } from '../core/budget.js';
import { shoppingLabels } from '../core/shopping.js';
import { inspectPlacement, proposePlacement } from '../core/placement.js';
import { validateDesignItem } from '../ai/schema.js';
import { commitDesign } from '../ai/transaction.js';

const reasons = {
  bounds: ['Le meuble sort de la pièce.', 'Outside the room.'],
  collision: ['Un meuble ou un équipement occupe cet espace.', 'Furniture or a fixture occupies this space.'],
  door: ['Laissez la porte s’ouvrir.', 'Keep the door swing clear.'],
  window: ['La fenêtre ou le passage vers la loggia serait obstrué.', 'This blocks a window or the loggia opening.'],
  outlet: ['Une prise doit rester accessible.', 'Keep access to the outlet.'],
  walkway: ['Aucun passage de 80 cm trouvé. Libérez le trajet depuis les portes.', 'No 80 cm route found. Clear a path from the doors.'],
  room: ['Choisissez une pièce accessible.', 'Choose an accessible room.'],
  model: ['Dimensions ou modèle invalides.', 'Invalid model or dimensions.'],
  stale: ['Le meuble a changé. Recommencez avec la nouvelle sélection.', 'The item changed. Try again with the current selection.'],
  purchase: ['Vérifiez les données du produit.', 'Check the product details.']
};

export function fromTemplate(template, room) {
  const item = validateDesignItem({
    ...structuredClone(template), room, uid: 'copy-' + crypto.getRandomValues(new Uint32Array(2)).join('-'),
    kind: 'customParametric', anchor: 'free', x: 0, z: 0, rotY: 0
  });
  return { type: 'spawnComponent', edit: false, item, message: item.label };
}

export function createPreview(api) {
  const { scene, movableGroup, store, requestRender } = api;
  const { state } = store;
  const t = (fr, en) => state.locale === 'fr' ? fr : en;
  const root = document.getElementById('ai-preview');
  let draft, group, hiddenMesh;
  function clearMesh() {
    if (hiddenMesh) hiddenMesh.visible = true;
    hiddenMesh = null;
    if (group) {
      group.removeFromParent();
      disposeObject3D(group);
      group = null;
    }
    requestRender();
  }
  function clear() {
    clearMesh();
    draft = null;
    root.replaceChildren();
  }
  function draw(item) {
    clearMesh();
    const mesh = buildFurnitureItemMesh(item);
    group = new THREE.Group();
    group.userData.hideInRT = true;
    group.add(mesh, new THREE.BoxHelper(mesh, 0x008d74));
    scene.add(group);
    const original = movableGroup.children.find(node => node.userData.uid === item.uid);
    if (original?.visible) {
      hiddenMesh = original;
      original.visible = false;
    }
    requestRender();
  }

  function refresh() {
    if (!draft) return;
    const { result, placement, candidate } = draft;
    const uid = candidate.uid;
    const entry = computeApartmentBudget({
      items: [candidate], locale: state.locale, purchases: state.purchases
    }).lines.find(row => row.itemUid === uid);
    const price = result.purchase ? result.purchase.unitPriceEur : entry.unitPriceEur;
    const money = n => new Intl.NumberFormat(state.locale, { style: 'currency', currency: 'EUR' }).format(n);
    const labels = shoppingLabels(state.locale).sources;
    const source = price == null ? labels.unknown : result.purchase ? labels.entered : labels[entry.priceType];
    const budget = candidate.budgetEur;
    const details = [
      entry.room, entry.dimensions, entry.finish, result.purchase?.brand || entry.brand,
      result.purchase?.reference, candidate.suggestion && !result.purchase ? labels.ai : '',
      price != null ? source + ' ' + money(price) : source,
      budget == null ? '' : t('Plafond ', 'Limit ') + money(budget),
      budget != null && price != null && price > budget ? t('Au-dessus du budget', 'Over budget') : ''
    ];
    root.querySelector('.draft-summary').textContent = details.filter(Boolean).join(' · ');
    const clearance = root.querySelector('.draft-status');
    if (placement.ok) {
      const { west, east, north, south } = placement.gapsCm;
      clearance.textContent = t('Passage de 80 cm dans la pièce. Écarts aux murs du plan en cm',
        '80 cm route inside the room. Plan wall gaps in cm') +
        ' · ← ' + west + '   ↑ ' + north + '   → ' + east + '   ↓ ' + south;
    } else {
      clearance.textContent = t(...(reasons[placement.reason] || reasons.model));
    }
    clearance.classList.toggle('blocked', !placement.ok);
    for (const button of root.querySelectorAll('button')) {
      const title = t(button.dataset.frText, button.dataset.enText);
      button.textContent = button.dataset.symbol || title;
      button.title = title;
      button.setAttribute('aria-label', title);
      button.disabled = button.dataset.control === 'place' ? !placement.ok :
        button.dataset.control === 'move' && !draft.positioned;
    }
  }

  function update(placement, focus = false) {
    draft.placement = placement;
    if (placement.ok) {
      draft.candidate = placement.item;
      draft.positioned = true;
      draw(placement.item);
      if (focus) api.frame(placement.item);
    } else {
      clearMesh();
    }
    refresh();
  }
  function propose(anchor, variant = 0) {
    const item = { ...draft.result.item, anchor };
    draft.anchor = anchor;
    draft.variant = variant;
    draft.positioned = false;
    draft.candidate = item;
    update(proposePlacement(item, state.items, variant), true);
  }
  function move(dx, dz, angle = 0) {
    const item = draft.candidate;
    draft.candidate = {
      ...item, x: item.x + dx, z: item.z + dz, rotY: (item.rotY || 0) + angle, anchor: 'free'
    };
    update(inspectPlacement(draft.candidate, state.items));
  }
  function accept() {
    if (!draft.placement.ok) return;
    const { result, candidate, before } = draft;
    if (result.edit && JSON.stringify(state.items.find(item => item.uid === candidate.uid)) !== before) {
      return update({ ok: false, reason: 'stale' });
    }
    const change = commitDesign(store, result, candidate);
    if (!change.ok) return update(change);
    clear();
    api.accepted(change.item);
  }

  function show(result, before, template) {
    clear();
    draft = { result, before };
    const field = (tag, cls) => {
      const element = document.createElement(tag);
      element.className = cls;
      root.append(element);
      return element;
    };
    field('p', 'draft-summary');
    field('p', 'draft-status').setAttribute('role', 'status');
    const buttons = field('div', 'draft-actions');
    function action(fr, en, handler, control = '', symbol = '') {
      const button = document.createElement('button');
      button.type = 'button';
      Object.assign(button.dataset, { frText: fr, enText: en, control, symbol });
      button.addEventListener('click', handler);
      buttons.append(button);
    }
    action('À gauche de 5 cm', 'Left 5 cm', () => move(-.05, 0), 'move', '←');
    action('En haut de 5 cm', 'Up 5 cm', () => move(0, -.05), 'move', '↑');
    action('En bas de 5 cm', 'Down 5 cm', () => move(0, .05), 'move', '↓');
    action('À droite de 5 cm', 'Right 5 cm', () => move(.05, 0), 'move', '→');
    action('Tourner de 90°', 'Rotate 90°', () => move(0, 0, Math.PI / 2), 'move', '↻');
    action('Autre position', 'Next position', () => propose(draft.anchor, draft.variant + 1));
    action('Essayer un mur', 'Try a wall', () => propose('wall'));
    if (!template) action('Régénérer', 'Regenerate', () => api.execute(document.getElementById('prompt-input').value));
    action('Annuler', 'Cancel', () => { api.cancel(); document.getElementById('prompt-input').focus(); });
    action(result.edit ? 'Appliquer la modification' : 'Placer et ajouter aux achats',
      result.edit ? 'Apply edit' : 'Place and add to shopping', accept, 'place');
    propose(result.item.anchor || 'free');
    root.dispatchEvent(new Event('design-preview'));
    root.scrollIntoView({ block: 'nearest' });
  }
  return { show, refresh, clear };
}
