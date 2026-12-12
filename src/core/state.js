import {
  SCHEMA_VERSION, applyDesignPayload, createDefaultState, designFields, isRecord,
  mergeAndValidateState, serializeDesignPayload
} from './designSchema.js';

export { SCHEMA_VERSION, applyDesignPayload, createDefaultState, mergeAndValidateState, serializeDesignPayload };

export const STORAGE_KEY = 'cassiopee_ambilly_lot17_v3';
export const SCENARIOS_KEY = 'cassiopee_ambilly_scenarios_v3';
// v2 still used the unversioned app's autosave key.
export const LEGACY_STORAGE_KEY = 'cassiopee_ambilly_lot17_v1';
export const LEGACY_SCENARIOS_KEY = 'cassiopee_ambilly_scenarios_v2';
const slots = ['A', 'B', 'C'];

function getStorage(storage) {
  // Even reading the localStorage property can throw in private browsing.
  const target = storage === undefined ? globalThis.localStorage : storage;
  if (!target) throw new Error('Local storage unavailable');
  return target;
}

// Re-check unfamiliar bytes before replacing them. A newer app in another
// tab may have written a version this build cannot understand.
const lastAutosave = new WeakMap();

export function loadSavedState(storage, onError) {
  try {
    const db = getStorage(storage);
    const current = db.getItem(STORAGE_KEY);
    const raw = current ?? db.getItem(LEGACY_STORAGE_KEY);
    if (raw == null) return createDefaultState();
    const parsed = JSON.parse(raw);
    const state = mergeAndValidateState(parsed);
    if (current == null || parsed.schemaVersion !== SCHEMA_VERSION) {
      // A quota failure must still return the recovered layout. Never delete
      // the original key, even when the upgraded copy was written successfully.
      saveState(state, db, onError);
    } else {
      lastAutosave.set(db, raw);
    }
    return state;
  } catch (error) {
    onError?.(error);
    return createDefaultState();
  }
}

export function saveState(state, storage, onError) {
  try {
    const db = getStorage(storage);
    const previous = db.getItem(STORAGE_KEY) ?? db.getItem(LEGACY_STORAGE_KEY);
    if (previous != null && previous !== lastAutosave.get(db)) {
      mergeAndValidateState(JSON.parse(previous));
    }
    const raw = JSON.stringify(serializeDesignPayload(state));
    db.setItem(STORAGE_KEY, raw);
    lastAutosave.set(db, raw);
    return true;
  } catch (error) {
    onError?.(error);
    return false;
  }
}

function readSlots(db, onInvalid) {
  const current = db.getItem(SCENARIOS_KEY);
  const raw = current ?? db.getItem(LEGACY_SCENARIOS_KEY);
  const saved = raw == null ? {} : JSON.parse(raw);
  if (!isRecord(saved)) throw new Error('Invalid scenario collection');
  const all = {};
  let invalid = false;
  for (const [slot, entry] of Object.entries(saved)) {
    try {
      if (!slots.includes(slot) || !isRecord(entry)) throw new Error('Invalid scenario slot');
      const payload = serializeDesignPayload(entry.payload);
      if (typeof entry.payload.exportedAt === 'string') payload.exportedAt = entry.payload.exportedAt;
      all[slot] = { savedAt: entry.savedAt ?? payload.exportedAt, payload };
    } catch (error) {
      if (!onInvalid) throw error;
      // Surviving slots remain readable. A partial set must never be written.
      invalid = true;
      onInvalid(error);
    }
  }
  return { all, migrate: !invalid && current == null && raw != null };
}

export function loadScenarios(storage, onError) {
  try {
    const db = getStorage(storage);
    const { all, migrate } = readSlots(db, error => onError?.(error));
    if (migrate) {
      try { db.setItem(SCENARIOS_KEY, JSON.stringify(all)); }
      catch (error) { onError?.(error); }
    }
    return all;
  } catch (error) {
    onError?.(error);
    return {};
  }
}

export function saveScenarioSlot(slotId, state, storage, onError) {
  try {
    if (!slots.includes(slotId)) throw new Error('Invalid scenario slot');
    const db = getStorage(storage);
    const { all } = readSlots(db);
    const payload = serializeDesignPayload(state);
    all[slotId] = { savedAt: payload.exportedAt, payload };
    db.setItem(SCENARIOS_KEY, JSON.stringify(all));
    return true;
  } catch (error) {
    onError?.(error);
    return false;
  }
}

export function createUndoManager(maxSize = 40) {
  const records = [];
  let cursor = -1;
  function jump(index) {
    if (!Number.isInteger(index) || index < 0 || index >= records.length || index === cursor) return null;
    cursor = index;
    return JSON.parse(records[index].json);
  }
  return {
    snapshot(state, label = 'Modification') {
      // No timestamps or transient panel state in equality checks.
      const json = JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...designFields(state) });
      if (records[cursor]?.json === json) return false;
      records.splice(cursor + 1);
      records.push({ label, json });
      if (records.length > maxSize) records.shift();
      cursor = records.length - 1;
      return true;
    },
    entries() {
      return records.map(({ label }, index) => ({ index, label, current: cursor === index }));
    },
    canUndo: () => cursor > 0,
    canRedo: () => cursor < records.length - 1,
    undo: () => jump(cursor - 1),
    redo: () => jump(cursor + 1),
    jump,
    clear() {
      records.length = 0;
      cursor = -1;
    }
  };
}

/** Keep one state object for scene and UI. Failed persistence leaves edits
 * available in memory for undo and JSON export, and reports via onError. */
export function createDesignStore({ storage, onError, historyLimit = 40 } = {}) {
  const state = loadSavedState(storage, onError);
  const history = createUndoManager(historyLimit);
  history.snapshot(state, 'État initial');

  const save = () => saveState(state, storage, onError);
  function commit(label) {
    history.snapshot(state, label);
    return save();
  }
  function move(payload) {
    if (!payload) return false;
    applyDesignPayload(state, payload);
    save();
    return true;
  }

  return {
    state, history, save, commit,
    undo: () => move(history.undo()),
    redo: () => move(history.redo()),
    jump: index => move(history.jump(index)),
    restore(parsed, label = 'Import') {
      applyDesignPayload(state, parsed);
      return commit(label);
    },
    scenarios: () => loadScenarios(storage, onError),
    saveScenario: slot => saveScenarioSlot(slot, state, storage, onError),
    exportJSON: () => JSON.stringify(serializeDesignPayload(state), null, 2)
  };
}
