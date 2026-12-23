import type { FurniturePiece } from '../contracts.ts';
import type { AppState, Label } from './types.ts';

export type Command = {
  label: Label;
  /** Return the same object when nothing changes. */
  apply(state: AppState): AppState;
  /** Quick repeats with the same key, such as arrow key moves, count as one step. */
  merge?: string;
  /** Leave the undo history alone. */ silent?: boolean;
  /** Changes to the library of pieces can be undone too. */ library?: boolean;
};

/* Only these parts can be undone, not the view settings. Pieces added to the library
 * along the way stay; only a correction or a removal can be taken back. */
const slices = {
  design: (s: AppState) => s.design,
  purchases: (s: AppState) => s.project.purchases,
  budgetEur: (s: AppState) => s.project.budgetEur,
  openVersion: (s: AppState) => s.openVersion
};
type Slice = keyof typeof slices;
/** Null for a piece that is not in the library. */
type Pieces = Record<string, FurniturePiece | null>;
type Values = Partial<Record<Slice, unknown>> & { pieces?: Pieces };
export type Step = { label: Label; merge?: string; at: number; before: Values; after: Values };
export type History = { past: Step[]; future: Step[] };

function pieceChanges(from: AppState, to: AppState): { before: Pieces; after: Pieces } | null {
  const a = from.project.pieces, b = to.project.pieces;
  const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(id => a[id] !== b[id]);
  const pick = (list: Record<string, FurniturePiece>) => Object.fromEntries(changed.map(id => [id, list[id] ?? null]));
  return changed.length ? { before: pick(a), after: pick(b) } : null;
}

function restore(state: AppState, values: Step['before']): AppState {
  const project = { ...state.project };
  if ('purchases' in values) project.purchases = values.purchases as AppState['project']['purchases'];
  if ('budgetEur' in values) project.budgetEur = values.budgetEur as number | null;
  if (values.pieces) {
    project.pieces = { ...project.pieces };
    for (const [id, piece] of Object.entries(values.pieces)) {
      if (piece) project.pieces[id] = piece;
      else delete project.pieces[id];
    }
  }
  return {
    ...state, project, design: (values.design as AppState['design']) ?? state.design,
    openVersion: 'openVersion' in values ? values.openVersion as string | null : state.openVersion
  };
}

export type Snapshot = {
  state: AppState; canUndo: boolean; canRedo: boolean;
  /** Changes that can be undone, oldest first. */ past: Label[];
  saved: boolean;
};

export function createStore(initial: AppState, {
  save = (_state: AppState, _history: History): boolean => true, now = Date.now, limit = 100,
  history = { past: [], future: [] } as History
} = {}) {
  let state = initial, saved = true;
  let { past, future } = history;
  const listeners = new Set<() => void>();
  let snapshot: Snapshot;
  const publish = () => {
    snapshot = { state, saved, canUndo: past.length > 0, canRedo: future.length > 0, past: past.map(p => p.label) };
    for (const f of listeners) f();
  };
  const commit = (next: AppState) => { state = next; saved = save(state, { past, future }); publish(); };
  publish();

  return {
    getState: () => state,
    getSnapshot: () => snapshot,
    subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    /** True when something changed. */
    dispatch(command: Command): boolean {
      const next = command.apply(state);
      if (next === state) return false;
      if (command.silent) {
        commit(next);
        return true;
      }
      const step: Step = { label: command.label, merge: command.merge, at: now(), before: {}, after: {} };
      for (const [name, read] of Object.entries(slices)) {
        if (read(state) === read(next)) continue;
        step.before[name as Slice] = read(state);
        step.after[name as Slice] = read(next);
      }
      const pieces = command.library && pieceChanges(state, next);
      if (pieces) {
        step.before.pieces = pieces.before;
        step.after.pieces = pieces.after;
      }
      if (Object.keys(step.after).length) {
        const last = past.at(-1);
        if (step.merge && last?.merge === step.merge && step.at - last.at < 1500 && !future.length) {
          past[past.length - 1] = { ...step, before: { ...step.before, ...last.before }, after: { ...last.after, ...step.after } };
        } else past = [...past, step].slice(-limit);
        future = [];
      }
      commit(next);
      return true;
    },
    undo(): Label | null {
      const step = past.at(-1);
      if (!step) return null;
      past = past.slice(0, -1);
      future = [...future, step];
      commit(restore(state, step.before));
      return step.label;
    },
    redo(): Label | null {
      const step = future.at(-1);
      if (!step) return null;
      future = future.slice(0, -1);
      past = [...past, { ...step, merge: undefined }];
      commit(restore(state, step.after));
      return step.label;
    }
  };
}
export type Store = ReturnType<typeof createStore>;
