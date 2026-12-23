import type { FurniturePiece, PlacedPiece } from '../contracts.ts';
import { ROOMS, TMA_LIGHT_POINTS } from '../../catalogs/furniture.js';
import { clampAndSnapItemToRoom, getItemFootprint } from '../../core/floorplan.js';
import { inspectPlacement, proposePlacement } from '../../core/placement.js';
import type { Design, Item } from './types.ts';

export const CEILING_Y = 2.5;
type Pieces = Record<string, FurniturePiece>;

/** A placed piece in the shape the floor plan rules understand. */
export function asItem(placed: PlacedPiece, piece: FurniturePiece): Item {
  const [w, h, d] = piece.blueprint.size;
  return { uid: placed.uid, kind: 'customParametric', room: placed.room, x: placed.x, z: placed.z, rotY: placed.rotY,
    w, d, h, spec: { w, d, h } };
}

/** Everything standing on the floor. Hanging pieces take no floor space. */
export function floorItems(design: Design, pieces: Pieces): Item[] {
  return [...design.items, ...design.placed.flatMap(p => {
    const piece = pieces[p.pieceId];
    return piece && piece.blueprint.mount === 'floor' ? [asItem(p, piece)] : [];
  })];
}

export type Problem = 'bounds' | 'collision' | 'door' | 'window' | 'walkway' | 'outlet' | 'room';

export function problemAt(item: Item, items: Item[]): Problem | null {
  if (item.kind === 'rug') return null;
  const result = inspectPlacement(item, items) as { ok: boolean; reason?: Problem };
  return result.ok ? null : result.reason!;
}

const room = (id: string) => ROOMS.find((r: any) => r.id === id) as any;
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Keep a dragged piece inside its own room and out of the kitchen, snapping to walls. */
export function clampToRoom(item: Item, x: number, z: number): { x: number; z: number } {
  const b = room(item.room)?.bounds;
  if (!b) return { x: mm(x), z: mm(z) };
  const inside = (v: number, lo: number, hi: number) => Math.max(lo + .02, Math.min(hi - .02, v));
  const result = clampAndSnapItemToRoom(
    { x: inside(x, b.minX, b.maxX), z: inside(z, b.minZ, b.maxZ), rotY: item.rotY ?? 0, kind: item.kind },
    getItemFootprint(item));
  return { x: result.x, z: result.z };
}

export const ceilingPoints = (roomId: string) =>
  (TMA_LIGHT_POINTS as any[]).filter(p => p.room === roomId && p.kind !== 'sconce');

/** Light points hidden because a hanging piece stands in their place. */
export function replacedPoints(design: Design, pieces: Pieces): Set<string> {
  const hanging = design.placed.filter(p => pieces[p.pieceId]?.blueprint.mount === 'ceiling');
  return new Set((TMA_LIGHT_POINTS as any[])
    .filter(t => t.kind !== 'sconce' && hanging.some(p => p.room === t.room && Math.hypot(p.x - t.x, p.z - t.z) < .35))
    .map(t => t.id as string));
}

const overlaps = (a: any, b: any) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

function box(item: Item) {
  const fp = getItemFootprint(item), c = Math.abs(Math.cos(item.rotY ?? 0)), s = Math.abs(Math.sin(item.rotY ?? 0));
  const hx = (fp.w * c + fp.d * s) / 2, hz = (fp.w * s + fp.d * c) / 2;
  return { minX: item.x - hx, maxX: item.x + hx, minZ: item.z - hz, maxZ: item.z + hz };
}

/** Where a newly added piece first appears: a valid spot if the rules find one,
 * otherwise the freest spot, with the problem left for the user to see. */
export function spotFor(piece: FurniturePiece, roomId: string, design: Design, pieces: Pieces):
  { x: number; z: number; rotY: number; problem: Problem | null } {
  const b = room(roomId).bounds, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  if (piece.blueprint.mount === 'ceiling') {
    const taken = design.placed.filter(p => p.room === roomId && pieces[p.pieceId]?.blueprint.mount === 'ceiling');
    const point = ceilingPoints(roomId).find(t => !taken.some(p => Math.hypot(p.x - t.x, p.z - t.z) < .35));
    return { x: point?.x ?? mm(cx), z: point?.z ?? mm(cz), rotY: 0, problem: null };
  }
  const items = floorItems(design, pieces);
  const draft = asItem({ uid: 'draft', pieceId: piece.id, room: roomId, x: cx, z: cz, rotY: 0 }, piece);
  const proposal = proposePlacement(draft, items) as { ok: boolean; item?: Item };
  if (proposal.ok) return { x: proposal.item!.x, z: proposal.item!.z, rotY: proposal.item!.rotY ?? 0, problem: null };

  const others = items.filter(i => i.room === roomId && i.kind !== 'rug').map(box);
  let best: { item: Item; score: number } | undefined;
  for (const rotY of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    for (let x = b.minX + .2; x < b.maxX; x += .2) for (let z = b.minZ + .2; z < b.maxZ; z += .2) {
      const at = clampToRoom({ ...draft, rotY }, x, z);
      const item = { ...draft, ...at, rotY };
      const mine = box(item);
      const problem = problemAt(item, items);
      const hits = others.filter(o => overlaps(mine, o)).length;
      // A blocked passage is better than standing inside another piece.
      const score = hits * 100 + (problem === 'bounds' ? 1000 : problem && problem !== 'walkway' ? 10 : 0)
        + Math.hypot(item.x - cx, item.z - cz);
      if (!best || score < best.score) best = { item, score };
    }
  }
  const item = best!.item;
  return { x: item.x, z: item.z, rotY: item.rotY ?? 0, problem: problemAt(item, items) };
}

// A described piece carries no category, so its name says what it is.
const KINDS: [string, RegExp][] = [
  ['sofa', /canap|sofa|banquette/i], ['armchair', /fauteuil|armchair/i], ['coffeeTable', /table basse|coffee table/i],
  ['nightstand', /chevet|nightstand|bedside/i], ['tvUnit', /meuble t[ée]l[ée]|meuble tv|\btv (unit|stand|console)/i],
  ['desk', /\bbureau\b|\bdesk\b/i], ['diningTable', /\btable\b/i], ['bed', /\blit\b|\bbed\b/i],
  ['wardrobe', /armoire|dressing|penderie|wardrobe/i], ['sideboard', /buffet|sideboard|enfilade/i],
  ['rug', /\btapis\b|\brug\b/i], ['plant', /\bplante\b|\bplant\b|olivier/i]
];
export const kindOfName = (name: string) => KINDS.find(([, words]) => words.test(name))?.[0];

/** What already stands in the room and serves the same purpose as `piece`. Other copies
 * of the piece itself do not count. */
export function sameKind(piece: FurniturePiece, roomId: string, design: Design, pieces: Pieces): string[] {
  const hanging = piece.blueprint.mount === 'ceiling';
  const kind = kindOfName(piece.name);
  if (!hanging && !kind) return [];
  const others = design.placed.filter(p => {
    const other = pieces[p.pieceId];
    if (!other || p.room !== roomId || p.pieceId === piece.id) return false;
    return hanging ? other.blueprint.mount === 'ceiling'
      : other.blueprint.mount === 'floor' && kindOfName(other.name) === kind;
  }).map(p => p.uid);
  if (hanging) return others;
  return [...design.items.filter(i => i.room === roomId && i.kind === kind).map(i => i.uid), ...others];
}

/** Where `piece` goes when it takes the place of something: same position and heading,
 * pushed back inside the room if it is too big for that spot. */
export function poseInPlaceOf(piece: FurniturePiece, roomId: string, old: { x: number; z: number; rotY?: number }) {
  const rotY = old.rotY ?? 0;
  if (piece.blueprint.mount === 'ceiling') return { x: old.x, z: old.z, rotY };
  const item = asItem({ uid: 'draft', pieceId: piece.id, room: roomId, x: old.x, z: old.z, rotY }, piece);
  const at = problemAt(item, [item]) === 'bounds' ? clampToRoom(item, old.x, old.z) : { x: old.x, z: old.z };
  return { ...at, rotY };
}
