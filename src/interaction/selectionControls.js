import { ROOMS } from '../core/floorplan.js';
import { drawIcon } from '../ui/workspaceIcons.js';

const englishRooms = {
  ch1: 'Bedroom 1', ch2: 'Bedroom 2', ch3: 'Main bedroom', sejour: 'Living room',
  entree: 'Entrance', sdb: 'Bathroom', kitchen: 'Kitchen', wc: 'WC', loggia: 'Loggia'
};

// A native modal keeps the keyboard in the object list. Previewing a different
// set of checkboxes never alters the scene until the user applies it.
export function attachObjectList(toolbar, manipulator, arrange) {
  const button = document.createElement('button');
  button.id = 'btn-object-list';
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'object-picker');
  button.innerHTML = '<span data-icon="list"></span><span data-fr="Objets" data-en="Items">Items</span><strong hidden></strong>';
  drawIcon(button.firstElementChild);
  const caption = button.children[1];
  caption.textContent = document.documentElement.lang === 'fr' ? 'Objets' : 'Items';
  toolbar.append(button);
  const dialog = document.createElement('dialog');
  dialog.id = 'object-picker';
  dialog.setAttribute('aria-labelledby', 'object-picker-title');
  dialog.setAttribute('aria-describedby', 'object-picker-help');
  dialog.innerHTML = `
    <div class="panel-heading">
      <h2 id="object-picker-title" data-fr="Sélectionner des objets">Select items</h2>
      <button type="button" aria-label="Cancel" data-en-label="Cancel" data-fr-label="Annuler"><span data-icon="close"></span></button>
    </div>
    <p id="object-picker-help" data-fr="Cochez plusieurs objets pour les déplacer ensemble. Dans la scène, utilisez Maj + clic pour modifier la sélection et les flèches pour déplacer de 5 cm, ou de 1 cm avec Maj.">Select several items to move them together. In the scene, Shift-click to toggle items. Use arrows to move 5 cm or Shift and arrows for 1 cm.</p>
    <input type="search" aria-label="Filter by item or room" data-en-label="Filter by item or room" data-fr-label="Filtrer par objet ou pièce"
      placeholder="Item or room" data-en-placeholder="Item or room" data-fr-placeholder="Objet ou pièce">
    <div class="selection-list studio-scroll"></div>
    <p class="selection-empty" data-fr="Aucun objet trouvé.">No matching items.</p>
    <footer>
      <button type="button" data-fr="Tout décocher">Clear all</button>
      <button type="button"><span data-fr="Appliquer">Apply</span> <span aria-live="polite"></span></button>
    </footer>`;
  drawIcon(dialog.querySelector('[data-icon]'));
  document.getElementById('app').append(dialog);
  const input = dialog.querySelector('input');
  const list = dialog.querySelector('.selection-list');
  const empty = dialog.querySelector('.selection-empty');
  const [cancel, clear, apply] = dialog.querySelectorAll('button');
  const selected = new Set();
  const refresh = () => {
    apply.lastElementChild.textContent = '(' + selected.size + ')';
    clear.disabled = selected.size === 0;
  };
  const filter = () => {
    const term = input.value.toLocaleLowerCase().trim();
    let matches = 0;
    for (const row of list.children) {
      row.hidden = !row.textContent.toLocaleLowerCase().includes(term);
      if (!row.hidden) matches++;
    }
    empty.hidden = matches > 0;
  };
  button.addEventListener('click', () => {
    if (manipulator.isBlocked()) return;
    const fr = document.documentElement.lang === 'fr';
    // The toolbar may be attached after initial locale setup.
    for (const el of dialog.querySelectorAll('[data-fr]')) {
      el.dataset.en ??= el.textContent;
      el.textContent = fr ? el.dataset.fr : el.dataset.en;
    }
    input.placeholder = fr ? input.dataset.frPlaceholder : input.dataset.enPlaceholder;
    for (const el of [input, cancel]) el.setAttribute('aria-label', fr ? el.dataset.frLabel : el.dataset.enLabel);
    selected.clear();
    for (const uid of manipulator.selectedUids) selected.add(uid);
    list.replaceChildren();
    for (const item of manipulator.getItems()) {
      const row = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = selected.has(item.uid);
      box.value = item.uid;
      const name = document.createElement('span');
      name.textContent = item.label || item.kind;
      const room = document.createElement('small');
      room.textContent = (fr ? ROOMS.find(r => r.id === item.room)?.shortName : englishRooms[item.room]) || item.room || '';
      row.append(box, name, room);
      list.append(row);
    }
    input.value = '';
    refresh();
    filter();
    dialog.showModal();
  });
  input.addEventListener('input', filter);
  list.addEventListener('change', ({ target }) => {
    if (target.checked) selected.add(target.value);
    else selected.delete(target.value);
    refresh();
  });
  clear.addEventListener('click', () => {
    selected.clear();
    for (const box of list.querySelectorAll('input')) box.checked = false;
    refresh();
    apply.focus();
  });
  cancel.addEventListener('click', () => dialog.close());
  apply.addEventListener('click', () => {
    dialog.close();
    if (selected.size && manipulator.getToolMode() !== 'arrange') arrange?.();
    manipulator.selectMany([...selected]);
    manipulator.dom.focus({ preventScroll: true });
  });
  return (mode, count) => {
    const hide = !['navigate', 'arrange'].includes(mode);
    if (button.hidden !== hide) button.hidden = hide;
    if (button.hidden && dialog.open) dialog.close();
    const badge = button.lastElementChild;
    if (badge.hidden !== !count) badge.hidden = !count;
    if (badge.textContent !== String(count)) badge.textContent = String(count);
  };
}
