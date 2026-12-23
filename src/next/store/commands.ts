import type { FurniturePiece, PlacedPiece } from '../contracts.ts';
import { COUNTERTOPS, DOORS, DULUX_PAINTS } from '../../catalogs/materials.js';
import { furnitureLine, purchaseRoomName } from '../../core/budget.js';
import type { Command } from './store.ts';
import type { AppState, Design, Item, Kitchen, Label, Paint, Prefs, Purchase } from './types.ts';
import { poseInPlaceOf } from './place.ts';

const label = (fr: string, en: string): Label => ({ fr, en });
const named = (list: { id: string; name: string }[], id: string) => list.find(x => x.id === id)?.name ?? id;
const roomLabel = (fr: string, en: string, room: string) =>
  label(`${fr} (${purchaseRoomName(room, true)})`, `${en} (${purchaseRoomName(room, false)})`);

function design(state: AppState, patch: Partial<Design>): AppState {
  return { ...state, design: { ...state.design, ...patch } };
}

export const KITCHEN_WORDS: Record<string, Label> = {
  black: label('noires', 'black'), brass: label('laiton', 'brass'), steel: label('inox', 'steel'),
  white: label('blanche', 'white'), subway: label('carreaux métro', 'subway tiles'),
  matching: label('assortie au plan', 'matching the worktop'), warmStone: label('pierre claire', 'light stone'),
  off: label('aucune', 'none'), half: label('basse', 'low'), full: label('jusqu’au plafond', 'to the ceiling')
};
const WOOD: Record<string, Label> = {
  oak: label('chêne', 'oak'), walnut: label('noyer', 'walnut'), black: label('noir', 'black'), white: label('blanc', 'white')
};

function kitchenLabel(key: keyof Kitchen, value: string): Label {
  const word = KITCHEN_WORDS[value];
  switch (key) {
    case 'doorId': return label('Façades : ' + named(DOORS, value), 'Fronts: ' + named(DOORS, value));
    case 'countertopId': return label('Plan de travail : ' + named(COUNTERTOPS, value), 'Worktop: ' + named(COUNTERTOPS, value));
    case 'hardware': return label('Poignées ' + word.fr, 'Handles: ' + word.en);
    case 'backsplash': return label('Crédence ' + word.fr, 'Backsplash: ' + word.en);
    case 'claustraHeight': return label('Claustra : ' + word.fr, 'Slat screen: ' + word.en);
    case 'claustraFinish': return label('Claustra en ' + WOOD[value].fr, 'Slat screen in ' + WOOD[value].en);
    default: return label('Cuisine modifiée', 'Kitchen changed');
  }
}

export function setKitchen<K extends keyof Kitchen>(key: K, value: Kitchen[K]): Command {
  return {
    label: kitchenLabel(key, String(value)),
    apply: s => s.design.kitchen[key] === value ? s : design(s, { kitchen: { ...s.design.kitchen, [key]: value } })
  };
}

/** The name shown for any furniture uid, old catalogue or new piece. */
export function nameOf(state: AppState, uid: string, fr: boolean): string {
  const item = state.design.items.find(i => i.uid === uid);
  if (item) return furnitureLine(item, fr).name;
  const placed = state.design.placed.find(p => p.uid === uid);
  return (placed && state.project.pieces[placed.pieceId]?.name) || (fr ? 'Meuble' : 'Furniture');
}

export type Pose = { x: number; z: number; rotY: number };

export function moveThing(state: AppState, uid: string, pose: Pose, { turned = false, merge = false } = {}): Command {
  const fr = nameOf(state, uid, true), en = nameOf(state, uid, false);
  const update = <T extends Item | PlacedPiece>(list: T[]): T[] => {
    const at = list.findIndex(x => x.uid === uid), old = list[at];
    if (!old || (old.x === pose.x && old.z === pose.z && (old.rotY ?? 0) === pose.rotY)) return list;
    return list.map((x, i) => i === at ? { ...x, x: pose.x, z: pose.z, rotY: pose.rotY } : x);
  };
  return {
    label: turned ? label(fr + ' : tourné', en + ': turned') : label(fr + ' : déplacé', en + ': moved'),
    merge: merge ? 'move:' + uid : undefined,
    apply(s) {
      const items = update(s.design.items), placed = update(s.design.placed);
      return items === s.design.items && placed === s.design.placed ? s : design(s, { items, placed });
    }
  };
}

export function removeThing(state: AppState, uid: string): Command {
  return {
    label: label(nameOf(state, uid, true) + ' : retiré', nameOf(state, uid, false) + ': removed'),
    apply(s) {
      const items = s.design.items.filter(i => i.uid !== uid), placed = s.design.placed.filter(p => p.uid !== uid);
      return items.length === s.design.items.length && placed.length === s.design.placed.length
        ? s : design(s, { items, placed });
    }
  };
}

const withPiece = (s: AppState, piece: FurniturePiece): AppState => s.project.pieces[piece.id] === piece ? s
  : { ...s, project: { ...s.project, pieces: { ...s.project.pieces, [piece.id]: piece } } };

/** Keeps the piece in the library for good; only the placement can be undone. */
export function placePiece(piece: FurniturePiece, placement: PlacedPiece, replaces?: string): Command {
  return {
    label: roomLabel(piece.name + (replaces ? ' : remplace un meuble' : ' : ajouté'),
      piece.name + (replaces ? ': replaces a piece' : ': added'), placement.room),
    apply(s) {
      const next = withPiece(s, piece);
      return design(next, {
        items: replaces ? next.design.items.filter(i => i.uid !== replaces) : next.design.items,
        placed: [...next.design.placed.filter(p => p.uid !== replaces), placement]
      });
    }
  };
}

/** A placed piece moves to where another thing stands, and that thing goes. One step. */
export function takePlaceOf(state: AppState, uid: string, oldUid: string): Command {
  const fr = nameOf(state, uid, true), oldFr = nameOf(state, oldUid, true);
  const en = nameOf(state, uid, false), oldEn = nameOf(state, oldUid, false);
  return {
    label: label(`${fr} remplace ${oldFr}`, `${en} replaces ${oldEn}`),
    apply(s) {
      const mine = s.design.placed.find(p => p.uid === uid), piece = mine && s.project.pieces[mine.pieceId];
      const old = s.design.items.find(i => i.uid === oldUid) ?? s.design.placed.find(p => p.uid === oldUid);
      if (!mine || !piece || !old || uid === oldUid) return s;
      const moved = { ...mine, ...poseInPlaceOf(piece, mine.room, old) };
      return design(s, {
        items: s.design.items.filter(i => i.uid !== oldUid),
        placed: s.design.placed.filter(p => p.uid !== oldUid).map(p => p.uid === uid ? moved : p)
      });
    }
  };
}

export function updatePiece(piece: FurniturePiece): Command {
  return { label: label(piece.name + ' : corrigé', piece.name + ': corrected'), apply: s => withPiece(s, piece) };
}

export function setPaint(room: string, paint: Paint): Command {
  const colour = named(DULUX_PAINTS, paint.paintId);
  return {
    label: roomLabel('Murs : ' + colour, 'Walls: ' + colour, room),
    apply(s) {
      const old = s.design.paints[room];
      return old?.paintId === paint.paintId && old.coverage === paint.coverage
        ? s : design(s, { paints: { ...s.design.paints, [room]: paint } });
    }
  };
}

export function setFixture(room: string, style: string, name: Label): Command {
  return {
    label: roomLabel('Lumières : ' + name.fr, 'Lights: ' + name.en, room),
    apply: s => s.design.fixtures[room] === style ? s : design(s, { fixtures: { ...s.design.fixtures, [room]: style } })
  };
}

export function setPurchase(key: string, name: string, patch: Purchase): Command {
  return {
    label: label(name + ' : achat mis à jour', name + ': purchase updated'),
    apply(s) {
      const old = s.project.purchases[key], next = { ...old, ...patch };
      const same = old && (Object.keys(patch) as (keyof Purchase)[])
        .every(k => k === 'snapshot' || old[k] === next[k]);
      return same ? s : { ...s, project: { ...s.project, purchases: { ...s.project.purchases, [key]: next } } };
    }
  };
}

export function setBudget(budgetEur: number | null): Command {
  return {
    label: label('Budget mis à jour', 'Budget updated'), merge: 'budget',
    apply: s => s.project.budgetEur === budgetEur ? s : { ...s, project: { ...s.project, budgetEur } }
  };
}

export function setPrefs(patch: Partial<Prefs>): Command {
  return {
    label: label('Affichage modifié', 'Display changed'),
    apply: s => (Object.keys(patch) as (keyof Prefs)[]).every(k => s.prefs[k] === patch[k])
      ? s : { ...s, prefs: { ...s.prefs, ...patch } }
  };
}

/** Put a whole design in place, keeping pieces and purchases. Used to switch versions. */
export function replaceDesign(next: Design, name: Label): Command {
  return { label: name, apply: s => s.design === next ? s : design(s, next) };
}
