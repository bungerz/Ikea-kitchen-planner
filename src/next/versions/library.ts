import type { FurniturePiece } from '../contracts.ts';
import { parseDesign, parseSave, serialize } from '../store/persist.ts';
import { SEED_PIECES } from '../store/seed.ts';
import type { AppState, Design } from '../store/types.ts';

/* The saved versions, in this browser's IndexedDB. A version is never changed by
 * later work: opening one copies its design, and saving again adds another. */

export type Version = {
  id: string; parentId: string | null; name: string; createdAt: string; design: Design;
  /** The pieces it uses, so that it can be opened on its own. */ pieces: Record<string, FurniturePiece>;
  /** Small JPEG data URL. */ thumbnail?: string;
};

export type LibrarySnapshot = { versions: Version[]; status: 'loading' | 'ready' | 'unavailable' };

const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

/** Null when it cannot be opened. */
export function parseVersion(v: unknown): Version | null {
  if (!record(v) || typeof v.id !== 'string' || !v.id || typeof v.createdAt !== 'string' || Number.isNaN(Date.parse(v.createdAt))) return null;
  try {
    const { design, pieces } = parseDesign(v.design, v.pieces);
    return {
      id: v.id, parentId: typeof v.parentId === 'string' ? v.parentId : null, createdAt: v.createdAt, design,
      pieces: used(design, pieces), name: String(v.name || 'Version').slice(0, 120),
      ...(typeof v.thumbnail === 'string' && JPEG.test(v.thumbnail) ? { thumbnail: v.thumbnail } : {})
    };
  } catch { return null; }
}

const used = (design: Design, pieces: Record<string, FurniturePiece>) =>
  Object.fromEntries(design.placed.flatMap(p => pieces[p.pieceId] && SEED_PIECES[p.pieceId] !== pieces[p.pieceId]
    ? [[p.pieceId, pieces[p.pieceId]]] : []));

export function versionOf(state: AppState, name: string, parentId: string | null, thumbnail?: string): Version {
  const id = `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id, parentId, name, createdAt: new Date().toISOString(), design: state.design,
    pieces: used(state.design, state.project.pieces), ...(thumbnail ? { thumbnail } : {})
  };
}

const ask = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export function createLibrary(factory: () => IDBFactory = () => indexedDB, name = 'cassiopee_versions') {
  let snapshot: LibrarySnapshot = { versions: [], status: 'loading' };
  const listeners = new Set<() => void>();
  const publish = (next: Partial<LibrarySnapshot>) => {
    snapshot = { ...snapshot, ...next };
    snapshot.versions = [...snapshot.versions].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    for (const f of listeners) f();
  };

  let opened: Promise<IDBDatabase> | undefined;
  const open = () => opened ??= (async () => {
    const request = factory().open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('versions', { keyPath: 'id' });
    const db = await ask(request);
    // Let another tab upgrade; reopen when next needed.
    db.onversionchange = () => { db.close(); opened = undefined; };
    return db;
  })().catch(error => { opened = undefined; throw error; });

  /** Every change of one call is stored, or none. */
  async function write(work: (store: IDBObjectStore) => void) {
    const transaction = (await open()).transaction('versions', 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    work(transaction.objectStore('versions'));
    await done;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    async load() {
      try {
        const all = await ask((await open()).transaction('versions').objectStore('versions').getAll());
        publish({ status: 'ready', versions: all.flatMap(v => parseVersion(v) ?? []) });
      } catch { publish({ status: 'unavailable' }); }
    },
    /** Those already here are left as they are. Returns how many were added. */
    async add(...versions: Version[]) {
      const known = new Set(snapshot.versions.map(v => v.id));
      const fresh = versions.filter(v => !known.has(v.id) && known.add(v.id));
      await write(store => { for (const v of fresh) store.add(v); });
      publish({ versions: [...snapshot.versions, ...fresh] });
      return fresh.length;
    },
    async rename(id: string, name: string) {
      const old = snapshot.versions.find(v => v.id === id);
      if (!old || !name.trim() || old.name === name.trim()) return;
      const next = { ...old, name: name.trim().slice(0, 120) };
      await write(store => { store.put(next); });
      publish({ versions: snapshot.versions.map(v => v.id === id ? next : v) });
    },
    /** Those that continued from it now continue from its own parent. */
    async remove(id: string) {
      const old = snapshot.versions.find(v => v.id === id);
      if (!old) return;
      const children = snapshot.versions.filter(v => v.parentId === id).map(v => ({ ...v, parentId: old.parentId }));
      await write(store => {
        store.delete(id);
        for (const v of children) store.put(v);
      });
      publish({ versions: snapshot.versions.filter(v => v.id !== id).map(v => children.find(c => c.id === v.id) ?? v) });
    }
  };
}
export type Library = ReturnType<typeof createLibrary>;

/* ---- One file with everything, to go from one device to another ---- */

const FORMAT = 'cassiopee-project';

export const exportProject = (state: AppState, versions: Version[]) =>
  JSON.stringify({ format: FORMAT, version: 1, current: JSON.parse(serialize(state)), versions });

/** Throws when the file is not a project. `skipped` counts what could not be read. */
export function readProject(raw: string): { state: AppState; versions: Version[]; skipped: number } {
  const data = JSON.parse(raw);
  if (!record(data) || data.format !== FORMAT || data.version !== 1 || !Array.isArray(data.versions)) throw new Error('Not a project file');
  const { state, dropped } = parseSave(JSON.stringify(data.current));
  const versions = data.versions.flatMap(v => parseVersion(v) ?? []);
  return { state, versions, skipped: dropped + data.versions.length - versions.length };
}
