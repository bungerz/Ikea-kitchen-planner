import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FurniturePiece } from '../contracts';
import { bayOf, layoutOf } from '../kitchen/layout';
import {
  importProject, markVersion, moveThing, openVersion, placePiece, removeThing, setPrefs, takePlaceOf, updatePiece, type Pose
} from '../store/commands';
import { validPiece, type Notice } from '../store/persist';
import { asItem, clampToRoom, poseInPlaceOf, spotFor, type Problem } from '../store/place';
import { defaultState } from '../store/seed';
import type { Command, Store } from '../store/store';
import type { Item, Label } from '../store/types';
import { same } from '../versions/differences';
import { exportProject, readProject, versionOf, type Library, type Version } from '../versions/library';
import { AddDialog } from './AddDialog';
import { DisplayMenu } from './DisplayMenu';
import { LangContext, ROOM_IDS, ROOM_NAMES, type RoomId } from './i18n';
import { KitchenPanel } from './panels/KitchenPanel';
import { RoomsPanel, type RoomActions, type Section } from './panels/RoomsPanel';
import { ShoppingPanel } from './panels/ShoppingPanel';
import { VersionsPanel, type VersionActions } from './panels/VersionsPanel';
import type { Events, FlatView } from './scene/view';
import type { ViewId } from './scene/views';
import { Icon } from './ui';
import { View3D } from './View3D';

const TABS = [['kitchen', 'Cuisine', 'Kitchen'], ['rooms', 'Pièces', 'Rooms'], ['shopping', 'Achats', 'Shopping'],
  ['versions', 'Versions', 'Versions']] as const;
type Tab = typeof TABS[number][0];
const VIEWS: ViewId[] = ['all', 'cuisine', ...ROOM_IDS];

const NOTICES: Record<Exclude<Notice, null>, [string, string]> = {
  imported: ['Votre projet de l’ancienne application a été repris.', 'Your project from the old app has been brought over.'],
  'old-invalid': ['L’ancienne sauvegarde est illisible et n’a pas été touchée. Voici le plan de départ.',
    'The old save could not be read and was left untouched. This is the starting plan.'],
  invalid: ['Une partie de la sauvegarde était abîmée. Une copie de l’originale a été mise de côté.',
    'Part of the save was damaged. A copy of the original has been set aside.'],
  newer: ['Ce projet vient d’une version plus récente. Rien ne sera enregistré ici.',
    'This project comes from a newer version. Nothing will be saved here.'],
  unavailable: ['Ce navigateur ne permet pas d’enregistrer. Vos changements seront perdus en quittant.',
    'This browser cannot save. Your changes will be lost when you leave.']
};

export function App({ store, library, notice: loadNotice }: { store: Store; library: Library; notice: Notice }) {
  const { state, canUndo, canRedo, past, saved } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { versions, status: libraryStatus } = useSyncExternalStore(library.subscribe, library.getSnapshot);
  const { prefs, design, project } = state;
  const { lang } = prefs;
  const tr = (fr: string, en: string) => lang === 'fr' ? fr : en;

  const [tab, setTab] = useState<Tab>('kitchen');
  const [open, setOpen] = useState(true);
  const [room, setRoom] = useState<RoomId>('sejour');
  const [shown, setShown] = useState<ViewId>('cuisine');
  const [chosen, select] = useState<string | null>(null);
  const [chosenBay, selectBay] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [section, setSection] = useState<Section | null>('list');
  const [dialog, setDialog] = useState<{ piece?: FurniturePiece } | null>(null);
  const [toast, setToast] = useState<{ text: string; undo: boolean; id: number } | null>(null);
  const [notice, setNotice] = useState(loadNotice);
  const view = useRef<FlatView | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  // A piece removed by undo is no longer selected.
  const selected = chosen && (design.items.some(i => i.uid === chosen) || design.placed.some(p => p.uid === chosen))
    ? chosen : null;

  const layout = layoutOf(design.kitchen);
  const bay = tab === 'kitchen' && chosenBay && (chosenBay === 'corner' || bayOf(layout, chosenBay)) ? chosenBay : null;
  const latest = useRef({ selected, bay });
  latest.current = { selected, bay };
  useEffect(() => { view.current?.selectBay(bay); }, [bay, state]);
  useEffect(() => { if (bay) view.current?.revealBay(bay); }, [bay]);
  useEffect(() => { if (bay) panel.current?.scrollTo({ top: 0 }); }, [bay]);
  useEffect(() => { view.current?.select(selected); }, [selected, state]);
  useEffect(() => { if (selected) panel.current?.scrollTo({ top: 0 }); }, [selected]);
  useEffect(() => { panel.current?.scrollTo({ top: 0 }); }, [tab]);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.lang = lang;
  }, [prefs.theme, lang]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  const say = (label: Label | string, undo = false) =>
    setToast({ text: typeof label === 'string' ? label : label[store.getState().prefs.lang], undo, id: Date.now() });
  const act = (command: Command) => { if (store.dispatch(command)) say(command.label, true); };
  const undo = () => { const label = store.undo(); if (label) say(tr('Annulé : ', 'Undone: ') + label[lang]); };
  const redo = () => { const label = store.redo(); if (label) say(tr('Rétabli : ', 'Redone: ') + label[lang]); };

  const look = (next: ViewId) => {
    setShown(next);
    view.current?.goTo(next);
  };
  const chooseRoom = (next: RoomId) => {
    setRoom(next);
    select(null);
    look(next);
  };
  const chooseTab = (next: Tab) => {
    // On a phone, tapping the current tab folds the panel to show more of the flat.
    if (next === tab) return setOpen(!open);
    setTab(next);
    setOpen(true);
    if (next === 'kitchen') { select(null); look('cuisine'); }
    if (next === 'rooms') look(room);
  };

  const shapeOf = (uid: string): Item | undefined => {
    const placed = store.getState().design.placed.find(p => p.uid === uid);
    if (!placed) return store.getState().design.items.find(i => i.uid === uid);
    const piece = store.getState().project.pieces[placed.pieceId];
    return piece && asItem(placed, piece);
  };
  const hanging = (uid: string) => {
    const placed = design.placed.find(p => p.uid === uid);
    return !!placed && project.pieces[placed.pieceId]?.blueprint.mount === 'ceiling';
  };

  const turn = (uid: string) => {
    const item = shapeOf(uid);
    if (!item || hanging(uid)) return;
    let rotY = (item.rotY ?? 0) + Math.PI / 2;
    if (rotY > Math.PI + 1e-6) rotY -= Math.PI * 2;
    const at = clampToRoom({ ...item, rotY }, item.x, item.z);
    act(moveThing(store.getState(), uid, { ...at, rotY }, { turned: true }));
  };
  const nudge = (uid: string, key: string, step: number) => {
    const item = shapeOf(uid), axis = view.current?.screenAxis(key);
    if (!item || !axis) return;
    let at = { x: item.x + axis.x * step, z: item.z + axis.z * step };
    // Fine steps must not be pulled back by wall snapping, only kept in the room.
    const held = clampToRoom(item, at.x, at.z);
    if (Math.hypot(held.x - at.x, held.z - at.z) > .2) at = held;
    act(moveThing(store.getState(), uid, { x: Math.round(at.x * 1000) / 1000, z: Math.round(at.z * 1000) / 1000, rotY: item.rotY ?? 0 },
      { merge: true }));
  };
  const remove = (uid: string) => {
    act(removeThing(store.getState(), uid));
    select(null);
  };

  /** Select a piece and bring it into view. */
  const show = (uid: string | null) => {
    select(uid);
    if (uid) view.current?.reveal(uid);
  };

  const place = (piece: FurniturePiece, replaces?: string) => {
    const { design, project } = store.getState();
    const old = replaces ? shapeOf(replaces) : undefined;
    const uid = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const target = (old?.room ?? room) as RoomId;
    const spot = old ? poseInPlaceOf(piece, target, old)
      : spotFor(piece, target, design, { ...project.pieces, [piece.id]: piece });
    act(placePiece(piece, { uid, pieceId: piece.id, room: target, x: spot.x, z: spot.z, rotY: spot.rotY }, replaces));
    setRoom(target);
    setShown(now => now === 'all' ? now : target);
    setTab('rooms');
    setOpen(true);
    show(uid);
  };
  const swap = (uid: string, oldUid: string) => {
    act(takePlaceOf(store.getState(), uid, oldUid));
    show(uid);
  };

  const added = (piece: FurniturePiece) => {
    const correcting = dialog?.piece?.id === piece.id;
    setDialog(null);
    if (!validPiece(piece)) return say(tr('Ce meuble est incomplet et n’a pas été ajouté.', 'This piece is incomplete and was not added.'));
    if (!correcting) return place(piece);
    // The library is not part of the undo history, so no undo is offered here.
    const command = updatePiece(piece);
    if (store.dispatch(command)) say(command.label);
  };

  const actions: RoomActions = {
    act, turn, remove, place, swap, setRoom: chooseRoom,
    select: show,
    create: piece => setDialog({ piece })
  };

  /** False, with a message, when the browser refuses to store it. */
  const attempt = async (work: () => Promise<unknown>) => {
    try { await work(); return true; }
    catch {
      say(tr('Ce navigateur n’a pas pu enregistrer cette version.', 'This browser could not store this version.'));
      return false;
    }
  };
  const saveVersion = async (name: string) => {
    const now = store.getState(), parent = library.getSnapshot().versions.find(v => v.id === now.openVersion);
    let picture: string | undefined;
    try { picture = view.current?.snapshot(); } catch { /* a version without a picture is still a version */ }
    const version = versionOf(now, name, parent?.id ?? null, picture);
    if (!await attempt(() => library.add(version))) return false;
    store.dispatch(markVersion(version.id));
    // Ask the browser not to clear the versions when it runs short of space.
    void navigator.storage?.persist?.().catch(() => {});
    say(tr('Version enregistrée : ', 'Version saved: ') + name);
    return true;
  };
  const versionActions: VersionActions = {
    act,
    save: saveVersion,
    open: (version: Version) => act(openVersion(version.id, version.design, version.pieces, version.name)),
    rename: (id, name) => attempt(() => library.rename(id, name)),
    remove: (id: string) => attempt(async () => {
      const parent = library.getSnapshot().versions.find(v => v.id === id)?.parentId ?? null;
      await library.remove(id);
      if (store.getState().openVersion === id) store.dispatch(markVersion(parent));
    }),
    download() {
      const url = URL.createObjectURL(new Blob([exportProject(store.getState(), library.getSnapshot().versions)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `cassiopee-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    async load(file: File) {
      let read: ReturnType<typeof readProject>;
      try { read = readProject(await file.text()); }
      catch { return say(tr('Ce fichier n’est pas un projet Cassiopée lisible.', 'This file is not a readable Cassiopée project.')); }
      const now = store.getState(), open = library.getSnapshot().versions.find(v => v.id === now.openVersion);
      // Work not yet in a version is kept as one before anything replaces it.
      if (!same(open?.design ?? defaultState().design, now.design)) {
        if (!await saveVersion(tr('Avant l’import', 'Before the import'))) return;
      }
      if (!await attempt(() => library.add(...read.versions))) return;
      act(importProject(read.state, read.state.openVersion));
      if (read.skipped) say(tr(`Projet importé, sauf ${read.skipped} éléments illisibles.`, `Project imported, except ${read.skipped} unreadable entries.`), true);
    }
  };

  const events = useRef<Events>(null!);
  events.current = {
    pick(pick) {
      if (!pick) { selectBay(null); return select(null); }
      setOpen(true);
      if (pick.kind === 'kitchen') {
        select(null);
        selectBay(pick.bay);
        return setTab('kitchen');
      }
      setTab('rooms');
      if (ROOM_IDS.includes(pick.room as RoomId)) setRoom(pick.room as RoomId);
      show(pick.kind === 'furniture' ? pick.uid : null);
      if (pick.kind === 'wall') setSection('paint');
      if (pick.kind === 'light') setSection('light');
    },
    move(uid: string, pose: Pose) { act(moveThing(store.getState(), uid, pose)); },
    problem: setProblem,
    status() {}
  };

  const keys = useRef<(e: KeyboardEvent) => void>(null!);
  keys.current = e => {
    const target = e.target as HTMLElement;
    if (dialog || target.closest('input, textarea, select')) return;
    const command = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (command && key === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (command && key === 'y') { e.preventDefault(); return redo(); }
    if (bay && e.key === 'Escape') return selectBay(null);
    if (command || e.altKey || !selected) return;
    if (e.key === 'Escape') select(null);
    else if (e.key === 'Delete') remove(selected);
    else if (key === 'r') turn(selected);
    else if (e.key.startsWith('Arrow') && (target === document.body || target.closest('.canvas, .selected, .list'))) {
      e.preventDefault();
      nudge(selected, e.key, e.shiftKey ? .01 : .05);
    }
  };
  useEffect(() => {
    // Capture, so that the camera controls do not also act on the arrows.
    const listen = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);

  return (
    <LangContext.Provider value={lang}>
      <div className={open ? 'app' : 'app folded'}>
        <header className="head">
          <h1>Cassiopée</h1>
          <button className="icon" onClick={undo} disabled={!canUndo} aria-label={tr('Annuler', 'Undo')} title={tr('Annuler', 'Undo')}>
            <Icon name="undo" />
          </button>
          <button className="icon" onClick={redo} disabled={!canRedo} aria-label={tr('Rétablir', 'Redo')} title={tr('Rétablir', 'Redo')}>
            <Icon name="redo" />
          </button>
          <DisplayMenu prefs={prefs} change={patch => store.dispatch(setPrefs(patch))} />
        </header>

        <main className="view">
          <View3D store={store} view={view} events={events} onReady={() => {
            view.current?.select(latest.current.selected);
            view.current?.selectBay(latest.current.bay);
          }} />
          <select className="where" aria-label={tr('Vue', 'View')} value={shown} onChange={e => {
            const next = e.target.value as ViewId;
            if (tab === 'rooms' && ROOM_IDS.includes(next as RoomId)) chooseRoom(next as RoomId);
            else look(next);
          }}>
            {VIEWS.map(id => <option key={id} value={id}>{tr(...ROOM_NAMES[id])}</option>)}
          </select>
          <div className="messages" aria-live="polite">
            {(notice || !saved) && (
              <p className="notice">
                <span>{notice ? tr(...NOTICES[notice])
                  : tr('Impossible d’enregistrer : la mémoire du navigateur est pleine.', 'Cannot save: browser storage is full.')}</span>
                {notice && <button onClick={() => setNotice(null)}>OK</button>}
              </p>
            )}
            {toast && (
              <p className="toast" key={toast.id}>
                <span>{toast.text}</span>
                {toast.undo && <button onClick={undo}>{tr('Annuler', 'Undo')}</button>}
              </p>
            )}
          </div>
        </main>

        <nav className="tabs" aria-label={tr('Sections', 'Sections')}>
          {TABS.map(([id, fr, en]) => (
            <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => chooseTab(id)}>
              <Icon name={id} />{tr(fr, en)}
            </button>
          ))}
        </nav>

        <div className="panel" ref={panel}>
          {tab === 'kitchen' && <KitchenPanel kitchen={design.kitchen} act={act} bay={bay} selectBay={selectBay} />}
          {tab === 'rooms' && <RoomsPanel state={state} room={room} selected={selected} problem={problem}
            section={section} setSection={setSection} actions={actions} />}
          {tab === 'shopping' && <ShoppingPanel state={state} act={act} />}
          {tab === 'versions' && <VersionsPanel state={state} versions={versions} status={libraryStatus} past={past} actions={versionActions} />}
        </div>
      </div>
      {dialog && <AddDialog piece={dialog.piece} onAdd={added} onClose={() => setDialog(null)} />}
    </LangContext.Provider>
  );
}
