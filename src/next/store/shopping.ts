import { computeApartmentBudget, purchaseRoomName } from '../../core/budget.js';
import { purchaseLine, safeProductUrl, validPrice } from '../../core/shopping.js';
import { capital } from './commands.ts';
import { replacedPoints } from './place.ts';
import type { AppState, Purchase, Status } from './types.ts';

export type Category = 'Furniture' | 'Kitchen' | 'Paint' | 'Lighting';

export type Row = {
  /** Where the purchase record is kept. The variant is part of it, so another finish never takes it over. */
  key: string;
  name: string; product: string; room: string; category: Category;
  qty: number; unitPriceEur: number | null; totalEur: number | null;
  status: Status; estimate: boolean; url: string; ownUrl: string;
  /** False for something ordered or bought that the current design no longer holds. */
  inDesign: boolean;
  /** Everything known about it, for the exports. */ full: any;
};

export type ShoppingList = {
  rows: Row[]; elsewhere: Row[];
  totalEur: number; unpriced: number;
  /** Ordered or bought, whether or not the design still holds it. */ committedEur: number;
};

const cents = (n: number) => Math.round(n * 100);

function baseLines(state: AppState): any[] {
  const { design, project, prefs } = state, fr = prefs.lang === 'fr';
  const hidden = replacedPoints(design, project.pieces);
  const { lines } = computeApartmentBudget({
    locale: prefs.lang, items: design.items, kitchen: design.kitchen, roomPaints: design.paints,
    roomFixtures: design.fixtures, purchases: {}
  }) as { lines: any[] };
  const own = lines.filter(l => !hidden.has(l.id.replace(/^light:/, '')));
  const counts = new Map<string, { rooms: string[] }>();
  for (const p of design.placed) {
    if (!project.pieces[p.pieceId]) continue;
    if (!counts.has(p.pieceId)) counts.set(p.pieceId, { rooms: [] });
    counts.get(p.pieceId)!.rooms.push(p.room);
  }
  for (const [id, { rooms }] of counts) {
    const piece = project.pieces[id];
    const price = piece.price !== null && validPrice(piece.price) ? piece.price : null;
    own.push({
      id: 'piece:' + id, variant: '', name: capital(piece.name), product: '', brand: piece.brand ?? '',
      // Width, depth and height, like every other line.
      dimensions: [0, 2, 1].map(i => Math.round(piece.blueprint.size[i] * 1000) / 10).join(' × '),
      room: [...new Set(rooms)].map(r => purchaseRoomName(r, fr)).join(' + '),
      category: piece.blueprint.mount === 'ceiling' ? 'Lighting' : 'Furniture',
      qty: rooms.length, unitPriceEur: price, priceType: 'entered', url: piece.url, roomIds: rooms
    });
  }
  return own;
}

export function shoppingList(state: AppState): ShoppingList {
  const used = new Set<string>();
  const { purchases } = state.project;
  const rows = baseLines(state).map((line): Row => {
    const exact = line.id + '|' + (line.variant ?? '');
    // Old saves did not always record a variant.
    const key = !purchases[exact] && purchases[line.id] ? line.id : exact;
    used.add(key);
    const saved: Purchase = purchases[key] ?? {};
    const { variant: _, snapshot: __, ...edit } = saved;
    // The original catalogue only carries search links, which purchaseLine makes again.
    const link = line.id.startsWith('piece:') ? safeProductUrl(line.url) : '';
    const row = purchaseLine({ ...line, url: undefined }, { [line.id]: edit }) as any;
    const price: number | null = row.unitPriceEur;
    return {
      key, name: row.name, product: row.product || (line.id.startsWith('piece:') ? row.brand : ''), room: row.room ?? '', category: line.category,
      qty: row.qty, unitPriceEur: price, totalEur: row.totalEur, status: row.status,
      estimate: row.priceType === 'estimate' || row.priceType === 'custom',
      ownUrl: row.enteredUrl || link, url: row.enteredUrl || link || row.url, inDesign: true,
      full: { ...row, enteredUrl: row.enteredUrl || link, url: row.enteredUrl || link || row.url }
    };
  });

  const elsewhere = Object.entries(purchases).flatMap(([key, p]): Row[] => {
    if (used.has(key) || !p.snapshot || (p.status !== 'ordered' && p.status !== 'bought')) return [];
    const { name, room, category, qty, unitPriceEur } = p.snapshot;
    const price = p.unitPriceEur !== undefined ? p.unitPriceEur : unitPriceEur;
    const url = safeProductUrl(p.url);
    return [{ key, name, product: '', room, category: category as Category, qty, unitPriceEur: price,
      totalEur: price === null ? null : cents(price) * qty / 100, status: p.status, estimate: false,
      url, ownUrl: url, inDesign: false, full: null }];
  });

  let total = 0, unpriced = 0, committed = 0;
  for (const row of rows) {
    if (row.totalEur === null) unpriced++;
    else total += cents(row.totalEur);
  }
  for (const row of [...rows, ...elsewhere]) if (row.status !== 'to-buy') committed += cents(row.totalEur ?? 0);
  return { rows, elsewhere, totalEur: total / 100, unpriced, committedEur: committed / 100 };
}

export const snapshotOf = (row: Row): Purchase['snapshot'] =>
  ({ name: row.name, room: row.room, category: row.category, unitPriceEur: row.unitPriceEur, qty: row.qty });
