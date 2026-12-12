// All symbols use the same 24-unit view box and inherit their button's colour.
const paths = {
  logo: 'M5 18V8L12 4L19 8V18L12 14L5 18M12 4V14',
  undo: 'M9 5 3 11 9 17 M4 11H14Q21 11 21 20',
  redo: 'M15 5 21 11 15 17 M20 11H10Q3 11 3 20',
  history: 'M3 4V10H9 M3 10 A9 9 0 1 1 4 16 M12 7V12L16 14',
  settings: 'M3 6H8 M12 6H21 M3 12H14 M18 12H21 M3 18H6 M10 18H21 M8 4H12V8H8Z M14 10H18V14H14Z M6 16H10V20H6Z',
  search: 'M18 10A7.5 7.5 0 1 1 3 10A7.5 7.5 0 1 1 18 10 M16 16L22 22',
  add: 'M12 3V21M3 12H21',
  kitchen: 'M3 3H21V21H3Z M3 12H21 M12 3V12M9 8V10M15 8V10 M9 15H15',
  swatch: 'M4 3H10V18A3 3 0 1 1 4 18Z M10 9L15 4L20 9L9 20M15 14H21V21H7M7 17.5V18',
  sun: 'M17 12 A5 5 0 1 1 7 12 A5 5 0 1 1 17 12M12 1V4M12 20V23M1 12H4M20 12H23M4 4L6.2 6.2M17.8 17.8L20 20M20 4L17.8 6.2M6.2 17.8L4 20',
  ai: 'M10 4Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4Z M19 1V7M16 4H22',
  list: 'M10 5H21M10 12H21M10 19H21M2 5L4 7 7 3M2 12L4 14 7 10M2 19L4 21 7 17',
  camera: 'M2 7H7L9 4H15L17 7H22V20H2Z M16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13',
  close: 'M5 5 19 19 M5 19 19 5',
  move: 'M2 12H22M6 8 2 12 6 16M18 8 22 12 18 16M12 2V22M8 6 12 2 16 6M8 18 12 22 16 18',
  measure: 'M2 15L15 2L22 9L9 22Z M6 11L9 14M10 7L13 10M14 3L17 6',
  fit: 'M2 9V3H8M16 3H22V9M2 15V21H8M16 21H22V15',
  layers: 'M2 7L12 2 22 7 12 12Z M2 12L12 17 22 12M2 17L12 22 22 17',
  orbit: 'M12 3A9 9 0 1 1 4 8 M2 3L4 8 9 6 M8 12H16 M12 8V16',
  home: 'M2 10L12 2 22 10 M5 8V21H19V8 M10 21V14H14V21',
  more: 'M3 6H21M3 12H21M3 18H21',
  mic: 'M9 5A3 3 0 0 1 15 5V11A3 3 0 0 1 9 11Z M5 10V11A7 7 0 0 0 19 11V10M12 18V22M8 22H16'
};

export function drawIcon(el, name = el.dataset.icon) {
  if (!Object.hasOwn(paths, name) || (el.dataset.icon === name && el.firstElementChild)) return;
  el.dataset.icon = name;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="${name === 'logo' ? 1.25 : 1.8}" stroke-linecap="round" stroke-linejoin="round">
    <path d="${paths[name]}"/></svg>`;
}
