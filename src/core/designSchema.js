import { createDefaultMovableItems, ROOMS, LIGHT_FIXTURES } from '../catalogs/furniture.js';
import { COUNTERTOPS, DOORS, DULUX_PAINTS } from '../catalogs/materials.js';
import { validateDesignItem } from '../ai/schema.js';

export const SCHEMA_VERSION = 3;

export function createDefaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    qualityTier: 'auto',
    locale: 'fr',
    purchases: {},
    toolMode: 'navigate',    // 'navigate' | 'arrange' | 'paint' | 'measure' | 'studio'
    theme: 'light',          // 'light' (Warm Alabaster) | 'dark' (ArchViz Obsidian)
    openDrawer: null,        // null | 'catalog' | 'kitchen' | 'paint' | 'lights' | 'prompt' | 'budget' | 'storage'
    activeBrushPaintId: 'dv-taupe-clair',
    activeBrushCoverage: 'accent',
    showPhotoGrid: false,

    activeView: 'cutaway',
    cameraMode: 'orbit',     // 'orbit' | 'plan2d' | 'walk'
    activeBedRoom: 'ch3',
    activePaintRoom: 'ch3',
    showCeilings: false,
    showBuilding: true,
    showCurtains: true,
    autoHideWalls: false,
    showDoorSwings: false,
    showTmaOverlay: false,
    postFxQuality: 'high',
    sunSeason: 'summer',
    sunHour: 16.0,
    d65Override: false,
    lightingMode: 'morning',
    activeScenario: 'A',

    roomPaints: {
      ch3:    { paintId: 'original-white', coverage: 'all' },
      ch1:    { paintId: 'original-white', coverage: 'all' },
      ch2:    { paintId: 'original-white', coverage: 'all' },
      sejour: { paintId: 'original-white', coverage: 'all' },
      wc:     { paintId: 'original-white', coverage: 'all' },
      sdb:    { paintId: 'original-white', coverage: 'all' },
      entree: { paintId: 'original-white', coverage: 'all' }
    },

    roomFixtures: {
      sejour: 'scandi-linen',
      ch3:    'brass-opal',
      ch1:    'scandi-linen',
      ch2:    'natural-rattan',
      wc:     'brass-opal',
      sdb:    'flush-minimal',
      entree: 'flush-minimal'
    },

    kitchen: {
      doorId: 'havstorp-beige',
      countertopId: 'ekbacken-blanc',
      backsplash: 'white',
      hardware: 'black',
      claustraHeight: 'half',
      claustraFinish: 'oak',
      comboA: null
    },

    items: createDefaultMovableItems(),
    customLibrary: []
  };
}

// The same allow-list backs autosave, scenarios, JSON and history. Keep transient
// controls, runtime quality adjustments and provider credentials out of designs.
const fields = [
  'roomPaints', 'roomFixtures', 'kitchen', 'items', 'customLibrary', 'purchases',
  'lightingMode', 'sunSeason', 'sunHour', 'd65Override', 'showBuilding',
  'showCurtains', 'theme', 'qualityTier', 'locale'
];

export function designFields(state) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(state, key)).map(key => [key, state[key]]));
}

export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.trim().length > 0;
const includesId = (catalog, id) => catalog.some(entry => entry.id === id);

function check(valid, field) {
  if (!valid) throw new Error('Invalid JSON layout field: ' + field);
}

function validateItems(items) {
  check(Array.isArray(items), 'items');
  const ids = new Set();
  for (const [i, item] of items.entries()) {
    const key = 'items[' + i + ']';
    check(isRecord(item) && isText(item.kind) && isText(item.uid) && !ids.has(item.uid), key);
    ids.add(item.uid);
    check(Number.isFinite(item.x) && Number.isFinite(item.z), key + '.position');
    if (item.room !== undefined) check(includesId(ROOMS, item.room), key + '.room');
    if (item.rotY !== undefined) check(Number.isFinite(item.rotY), key + '.rotY');
    if (item.extensionStep !== undefined) check([0, 1, 2].includes(item.extensionStep), key + '.extensionStep');
    for (const dim of ['w', 'd', 'h', 'scaleFactor']) {
      if (item[dim] !== undefined) check(Number.isFinite(item[dim]) && item[dim] > 0, key + '.' + dim);
    }
    if (item.kind === 'customGlb') check(isText(item.glbId), key + '.glbId');
    if (item.kind === 'customParametric') items[i] = validateDesignItem(item);
  }
}

function validateCombo(combo) {
  check(isRecord(combo) && includesId(DOORS, combo.doorId), 'kitchen.doorId');
  check(includesId(COUNTERTOPS, combo.countertopId), 'kitchen.countertopId');
}

/** The unversioned v1 layout and v2 exports share the same design fields.
 * Derive D65 for older saves since only the lighting mode was recorded. */
export function mergeAndValidateState(parsed) {
  if (!isRecord(parsed)) throw new Error('Invalid JSON layout object');
  const version = Object.hasOwn(parsed, 'schemaVersion') ? parsed.schemaVersion : 1;
  if (![1, 2, SCHEMA_VERSION].includes(version)) {
    throw new Error('Unsupported layout schema version: ' + version);
  }
  const input = designFields(parsed);
  check(Object.keys(input).length > 0, 'design');
  const defaults = createDefaultState();
  const next = { ...defaults, ...structuredClone(input) };
  if (version < 3) {
    next.d65Override = input.d65Override ?? input.lightingMode === 'daylight';
    // v2 library templates shared their spec object with placed copies.
    // Edits changed the geometry but left some cached dimensions stale.
    const placed = Array.isArray(next.items) ? next.items.filter(i => i?.kind === 'customParametric') : [];
    for (const item of placed.concat(Array.isArray(next.customLibrary) ? next.customLibrary : [])) {
      if (!isRecord(item?.spec)) continue;
      for (const axis of ['w', 'd', 'h']) {
        if (Number.isFinite(item.spec[axis])) item[axis] = item.spec[axis];
      }
    }
  }
  for (const key of ['roomPaints', 'roomFixtures', 'kitchen']) {
    check(isRecord(next[key]), key);
    next[key] = { ...defaults[key], ...next[key] };
  }
  for (const [id, paint] of Object.entries(next.roomPaints)) {
    check(Object.hasOwn(defaults.roomPaints, id) && isRecord(paint)
      && includesId(DULUX_PAINTS, paint.paintId), 'roomPaints.' + id);
    paint.coverage ??= 'all';
    check(['accent', 'all'].includes(paint.coverage), 'roomPaints.' + id + '.coverage');
  }
  for (const [id, style] of Object.entries(next.roomFixtures)) {
    check(Object.hasOwn(defaults.roomFixtures, id) && includesId(LIGHT_FIXTURES, style), 'roomFixtures.' + id);
  }
  validateCombo(next.kitchen);
  if (next.kitchen.comboA !== null) validateCombo(next.kitchen.comboA);
  check(['half', 'full', 'off'].includes(next.kitchen.claustraHeight), 'kitchen.claustraHeight');
  check(['white', 'black', 'oak', 'walnut'].includes(next.kitchen.claustraFinish), 'kitchen.claustraFinish');
  check(['white', 'subway', 'matching', 'warmStone'].includes(next.kitchen.backsplash), 'kitchen.backsplash');
  check(['black', 'brass', 'steel'].includes(next.kitchen.hardware), 'kitchen.hardware');
  check(['spring', 'summer', 'autumn', 'winter'].includes(next.sunSeason), 'sunSeason');
  check(Number.isFinite(next.sunHour) && next.sunHour >= 0 && next.sunHour <= 24, 'sunHour');
  check(['morning', 'daylight', 'evening'].includes(next.lightingMode), 'lightingMode');
  check(['auto', 'ultra', 'high', 'mobile', 'battery'].includes(next.qualityTier), 'qualityTier');
  check(['light', 'dark'].includes(next.theme), 'theme');
  check(['fr', 'en'].includes(next.locale), 'locale');
  for (const flag of ['d65Override', 'showBuilding', 'showCurtains']) check(typeof next[flag] === 'boolean', flag);
  validateItems(next.items);
  check(Array.isArray(next.customLibrary) && next.customLibrary.every(isRecord), 'customLibrary');
  next.customLibrary = next.customLibrary.map(validateDesignItem);
  check(isRecord(next.purchases) && Object.values(next.purchases).every(isRecord), 'purchases');
  return next;
}

export function applyDesignPayload(state, parsed) {
  // Validate completely before mutating the live object held by scene controllers.
  return Object.assign(state, designFields(mergeAndValidateState(parsed)));
}

export function serializeDesignPayload(state) {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    ...designFields(mergeAndValidateState(state))
  };
}
