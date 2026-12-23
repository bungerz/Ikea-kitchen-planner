import type { FurniturePiece, PlacedPiece } from '../contracts.ts';
import { ROOMS } from '../../catalogs/furniture.js';
import { mergeAndValidateState } from '../../core/designSchema.js';
import { LEGACY_STORAGE_KEY, STORAGE_KEY } from '../../core/state.js';
import { validLayout } from '../kitchen/layout.ts';
import { SEED_PIECES, defaultState, designFrom } from './seed.ts';
import { shoppingList, snapshotOf } from './shopping.ts';
import type { AppState, Design, Purchase } from './types.ts';

export const NEXT_KEY = 'cassiopee_next_v1';
/** Where an unreadable save is copied before anything replaces it. */
export const BACKUP_KEY = NEXT_KEY + '_backup';
const FORMAT = 'cassiopee-next', VERSION = 1;

export type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
export type Notice = 'imported' | 'old-invalid' | 'invalid' | 'newer' | 'unavailable' | null;
export type Loaded = { state: AppState; notice: Notice; writable: boolean };

class Newer extends Error {}
const record = (v: unknown): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** A shape check only. The 3D builder checks the whole description before drawing it. */
export function validPiece(p: unknown): p is FurniturePiece {
  if (!record(p) || !text(p.id) || !text(p.name) || !record(p.blueprint)) return false;
  const b = p.blueprint;
  return (p.price === null || (finite(p.price) && p.price >= 0))
    && (b.mount === 'floor' || b.mount === 'ceiling')
    && Array.isArray(b.size) && b.size.length === 3 && b.size.every((n: unknown) => finite(n) && n > 0)
    && Array.isArray(b.parts) && record(b.finishes);
}

function validPlacement(p: unknown): p is PlacedPiece {
  return record(p) && text(p.uid) && text(p.pieceId) && ROOMS.some((r: any) => r.id === p.room)
    && finite(p.x) && finite(p.z) && finite(p.rotY);
}

function purchasesFrom(input: unknown): AppState['project']['purchases'] {
  if (!record(input)) return {};
  return Object.fromEntries(Object.entries(input).filter(([, v]) => record(v))) as Record<string, Purchase>;
}

/** Checks a design with the pieces it uses. Throws when it cannot be trusted as a whole. */
export function parseDesign(design: unknown, library: unknown, prefs: AppState['prefs'] = defaultState().prefs) {
  if (!record(design) || !Array.isArray(design.items) || !Array.isArray(design.placed) || !record(library)) {
    throw new Error('Invalid save');
  }
  const checked = mergeAndValidateState({
    schemaVersion: 3, kitchen: design.kitchen, items: design.items, roomPaints: design.paints,
    roomFixtures: design.fixtures, locale: prefs.lang, theme: prefs.theme,
    sunSeason: prefs.sunSeason, sunHour: prefs.sunHour
  }) as any;
  let dropped = 0;
  if (checked.kitchen.layout !== undefined && !validLayout(checked.kitchen.layout)) {
    delete checked.kitchen.layout;
    dropped++;
  }
  const pieces: Record<string, FurniturePiece> = { ...SEED_PIECES };
  for (const [id, piece] of Object.entries(library)) {
    if (validPiece(piece) && piece.id === id) pieces[id] = piece;
    else dropped++;
  }
  const uids = new Set<string>(checked.items.map((i: any) => i.uid));
  const placed = design.placed.filter((p: unknown): p is PlacedPiece => {
    const ok = validPlacement(p) && !uids.has(p.uid) && Object.hasOwn(pieces, p.pieceId);
    if (ok) uids.add(p.uid);
    else dropped++;
    return ok;
  });
  return { design: { ...designFrom(checked), placed } as Design, pieces, dropped };
}

/** Throws when the save cannot be trusted as a whole. `dropped` counts skipped entries. */
export function parseSave(raw: string): { state: AppState; dropped: number } {
  const data = JSON.parse(raw);
  if (!record(data) || data.format !== FORMAT) throw new Error('Not a planner save');
  if (data.version > VERSION) throw new Newer();
  if (data.version !== VERSION || !record(data.project)) throw new Error('Invalid save');
  const base = defaultState(), { project } = data;
  const prefs = { ...base.prefs, ...(record(data.prefs) ? data.prefs : {}) };
  const { design, pieces, dropped } = parseDesign(data.design, project.pieces, prefs);
  const budget = project.budgetEur;
  return {
    dropped,
    state: {
      design, openVersion: text(data.openVersion) ? data.openVersion : null,
      project: { pieces, purchases: purchasesFrom(project.purchases), budgetEur: finite(budget) && budget >= 0 ? budget : null },
      prefs: { ...prefs, ceilings: prefs.ceilings !== false }
    }
  };
}

/** The old app's autosave, upgraded in memory. Its keys are only read. */
export function importOld(raw: string): AppState {
  const old = mergeAndValidateState(JSON.parse(raw)) as any;
  const base = defaultState();
  const state: AppState = {
    design: designFrom(old),
    project: base.project, openVersion: null,
    prefs: { ...base.prefs, lang: old.locale, theme: old.theme, sunHour: old.sunHour, sunSeason: old.sunSeason }
  };
  // Old records are keyed by line and hold the variant they were made for.
  const purchases = Object.fromEntries(Object.entries(purchasesFrom(old.purchases)).map(([id, p]) =>
    [typeof p.variant === 'string' ? id + '|' + p.variant : id, p]));
  state.project = { ...state.project, purchases };
  for (const row of shoppingList(state).rows) {
    if (purchases[row.key]) purchases[row.key] = { ...purchases[row.key], snapshot: snapshotOf(row) };
  }
  return state;
}

function firstRun(storage: Storage): Loaded {
  let notice: Notice = null;
  for (const key of [STORAGE_KEY, LEGACY_STORAGE_KEY]) {
    const raw = storage.getItem(key);
    if (raw == null) continue;
    try { return { state: importOld(raw), notice: 'imported', writable: true }; }
    catch { notice = 'old-invalid'; }
  }
  return { state: defaultState(), notice, writable: true };
}

export function loadState(storage: Storage): Loaded {
  try {
    const raw = storage.getItem(NEXT_KEY);
    if (raw == null) return firstRun(storage);
    let parsed: ReturnType<typeof parseSave> | undefined;
    try { parsed = parseSave(raw); }
    catch (error) {
      if (error instanceof Newer) return { state: defaultState(), notice: 'newer', writable: false };
    }
    if (parsed && !parsed.dropped) return { state: parsed.state, notice: null, writable: true };
    let writable = true;
    try { storage.setItem(BACKUP_KEY, raw); } catch { writable = false; }
    const fallback = parsed ? { state: parsed.state } : firstRun(storage);
    return { state: fallback.state, notice: 'invalid', writable };
  } catch {
    return { state: defaultState(), notice: 'unavailable', writable: false };
  }
}

export function serialize({ design, project, prefs, openVersion }: AppState): string {
  // Untouched built-in pieces come from the app, so their updates reach old saves.
  const pieces = Object.fromEntries(Object.entries(project.pieces).filter(([id, p]) => SEED_PIECES[id] !== p));
  return JSON.stringify({ format: FORMAT, version: VERSION, openVersion, design, project: { ...project, pieces }, prefs });
}

export function saveState(storage: Storage, state: AppState): boolean {
  try {
    storage.setItem(NEXT_KEY, serialize(state));
    return true;
  } catch { return false; }
}
