/* The kitchen as rows of cabinets. Sizes and positions come from the IKEA plan of 18/05/2026
 * and the building plans; nothing here draws anything. */

export type Kind = 'drawers' | 'pans' | 'doors' | 'pullout' | 'sink' | 'dishwasher' | 'hob' | 'oven' | 'larder' | 'fridge';
export type WallHeight = 0 | 60 | 80 | 100;
/** One cabinet with whatever hangs above it. Widths and heights in cm. */
export type Bay = { id: string; kind: Kind; w: number; wall: WallHeight };
export type RowId = 'north' | 'east' | 'peninsula';
/** Each row is listed from left to right as seen when facing it. */
export type Layout = Record<RowId, Bay[]> & { cornerWall: WallHeight };
type Words = { fr: string; en: string };

export const ROW_IDS: RowId[] = ['north', 'east', 'peninsula'];
export const WALL_HEIGHTS: WallHeight[] = [0, 60, 80, 100];

export const KINDS: Record<Kind, { name: Words; short: Words; widths: number[]; rows: RowId[]; tall?: true; once?: true }> = {
  drawers: { name: { fr: 'Meuble à 3 tiroirs', en: '3-drawer cabinet' }, short: { fr: 'Tiroirs', en: 'Drawers' }, widths: [40, 60, 80], rows: ROW_IDS },
  pans: { name: { fr: 'Meuble à 2 grands tiroirs', en: '2 deep drawers' }, short: { fr: 'Casseroles', en: 'Pans' }, widths: [40, 60, 80], rows: ROW_IDS },
  doors: { name: { fr: 'Meuble à porte', en: 'Cabinet with door' }, short: { fr: 'Porte', en: 'Door' }, widths: [20, 30, 40, 60, 80], rows: ROW_IDS },
  pullout: { name: { fr: 'Rangement coulissant', en: 'Pull-out storage' }, short: { fr: 'Épices', en: 'Pull-out' }, widths: [20], rows: ROW_IDS },
  sink: { name: { fr: 'Meuble évier', en: 'Sink cabinet' }, short: { fr: 'Évier', en: 'Sink' }, widths: [60, 80], rows: ['north'], once: true },
  dishwasher: { name: { fr: 'Lave-vaisselle', en: 'Dishwasher' }, short: { fr: 'Lave-v.', en: 'Dishw.' }, widths: [60], rows: ['north'], once: true },
  hob: { name: { fr: 'Meuble de la plaque', en: 'Hob cabinet' }, short: { fr: 'Plaque', en: 'Hob' }, widths: [60, 80], rows: ['north', 'east'], once: true },
  oven: { name: { fr: 'Colonne four', en: 'Oven column' }, short: { fr: 'Four', en: 'Oven' }, widths: [60], rows: ['north'], tall: true, once: true },
  larder: { name: { fr: 'Armoire haute', en: 'Tall cupboard' }, short: { fr: 'Armoire', en: 'Larder' }, widths: [40, 60], rows: ['north'], tall: true },
  fridge: { name: { fr: 'Réfrigérateur', en: 'Fridge' }, short: { fr: 'Frigo', en: 'Fridge' }, widths: [60], rows: ['north'], tall: true, once: true }
};
export const KIND_IDS = Object.keys(KINDS) as Kind[];

export const ROW_NAMES: Record<RowId, Words> = {
  north: { fr: 'Mur de l’évier', en: 'Sink wall' },
  east: { fr: 'Mur de la plaque', en: 'Hob wall' },
  peninsula: { fr: 'Côté muret', en: 'Half-wall side' }
};

/* Positions along a row, in metres: x on the north wall, z on the east wall, -x along the
 * half wall, so that they always grow to the right of someone facing the row. */
export const EAST_WALL = 5.49;
export const NORTH_WALL = 3.12;
/** The boxed service duct in the corner behind the oven column, 68 × 75 cm. */
export const SHAFT = { minX: EAST_WALL - .68, maxX: EAST_WALL, minZ: NORTH_WALL, maxZ: NORTH_WALL + .75 };
export const ROWS: Record<RowId, { from: number; to: number; hold: 'from' | 'to' }> = {
  // The 63 mm beside the duct stay closed so that the oven column clears the hob side.
  north: { from: 1.698, to: SHAFT.minX - .063, hold: 'to' },
  east: { from: SHAFT.maxZ + .025, to: NORTH_WALL + 1.575, hold: 'from' },
  peninsula: { from: 1.275 - EAST_WALL, to: 2.475 - EAST_WALL, hold: 'from' }
};
/** Water and drain wait behind the sink, the 32 A outlet behind the hob. */
export const WATER = { row: 'north' as RowId, at: 3.23 };
export const HOB_OUTLET = { row: 'east' as RowId, at: 4.37 };

export const IKEA_LAYOUT: Layout = {
  north: [
    { id: 'fridge', kind: 'fridge', w: 60, wall: 0 },
    { id: 'dishwasher', kind: 'dishwasher', w: 60, wall: 100 },
    { id: 'sink', kind: 'sink', w: 60, wall: 100 },
    { id: 'north-drawers', kind: 'drawers', w: 60, wall: 100 },
    { id: 'oven', kind: 'oven', w: 60, wall: 0 }
  ],
  east: [
    { id: 'pullout', kind: 'pullout', w: 20, wall: 80 },
    { id: 'hob', kind: 'hob', w: 60, wall: 100 }
  ],
  peninsula: [
    { id: 'pen-1', kind: 'drawers', w: 60, wall: 0 },
    { id: 'pen-2', kind: 'drawers', w: 60, wall: 0 }
  ],
  cornerWall: 100
};
export const layoutOf = (kitchen: { layout?: Layout }): Layout => kitchen.layout ?? IKEA_LAYOUT;

export const isTall = (bay: Bay) => !!KINDS[bay.kind].tall;

/** The cover panel between two neighbours: a tall side is covered, a fridge needs air. */
const between = (a: Bay | undefined, b: Bay | undefined) => !a || !b ? 0
  : a.kind === 'fridge' || b.kind === 'fridge' ? .035 : isTall(a) !== isTall(b) ? .012 : 0;

const mm = (v: number) => Math.round(v * 1000) / 1000;
export const lengthOf = (bays: Bay[]) => mm(bays.reduce((sum, b, i) => sum + b.w / 100 + between(bays[i - 1], b), 0));
/** What is left in a row, in metres. Negative when it no longer fits. */
export const spare = (layout: Layout, row: RowId) => mm(ROWS[row].to - ROWS[row].from - lengthOf(layout[row]));

export type Spot = Bay & { row: RowId; a: number; b: number };

/** Where each cabinet stands. */
export function spotsOf(layout: Layout, row: RowId): Spot[] {
  const bays = layout[row], { from, to, hold } = ROWS[row];
  let v = hold === 'from' ? from : to - lengthOf(bays);
  return bays.map((bay, i) => {
    v += between(bays[i - 1], bay);
    const a = mm(v);
    v += bay.w / 100;
    return { ...bay, row, a, b: mm(v) };
  });
}

export function rowOf(layout: Layout, id: string): RowId | undefined {
  return ROW_IDS.find(row => layout[row].some(b => b.id === id));
}
export const bayOf = (layout: Layout, id: string) => ROW_IDS.flatMap(row => layout[row]).find(b => b.id === id);

/* ---- Changes. Each returns a new layout; `fits` says whether it can be used. ---- */

export const fits = (layout: Layout) => ROW_IDS.every(row => spare(layout, row) >= -.0005);

const closest = (widths: number[], w: number) => widths.reduce((best, x) => Math.abs(x - w) < Math.abs(best - w) ? x : best);

/** Whether this row can take a cabinet of this kind, leaving `except` out of the count. */
export const allowed = (layout: Layout, row: RowId, kind: Kind, except?: string) => KINDS[kind].rows.includes(row)
  && !(KINDS[kind].once && ROW_IDS.some(r => layout[r].some(b => b.kind === kind && b.id !== except)));

export function changeBay(layout: Layout, id: string, patch: Partial<Omit<Bay, 'id'>>): Layout {
  const row = rowOf(layout, id);
  if (!row) return layout;
  return {
    ...layout, [row]: layout[row].map(old => {
      if (old.id !== id) return old;
      const bay = { ...old, ...patch };
      bay.w = closest(KINDS[bay.kind].widths, bay.w);
      if (isTall(bay) || row === 'peninsula') bay.wall = 0;
      return bay;
    })
  };
}

export function removeBay(layout: Layout, id: string): Layout {
  const row = rowOf(layout, id);
  return row ? { ...layout, [row]: layout[row].filter(b => b.id !== id) } : layout;
}

export function moveBay(layout: Layout, id: string, by: -1 | 1): Layout {
  const row = rowOf(layout, id);
  if (!row) return layout;
  const bays = [...layout[row]], at = bays.findIndex(b => b.id === id), to = at + by;
  if (to < 0 || to >= bays.length) return layout;
  [bays[at], bays[to]] = [bays[to], bays[at]];
  return { ...layout, [row]: bays };
}

/** A cabinet of this kind, as close to 60 cm as fits, in the free end of the row. The fridge stays outermost. */
export function addBay(layout: Layout, row: RowId, kind: Kind): { layout: Layout; id: string } | null {
  if (!allowed(layout, row, kind)) return null;
  const used = new Set(ROW_IDS.flatMap(r => layout[r].map(b => b.id)));
  let n = 1;
  while (used.has('m' + n)) n++;
  const id = 'm' + n;
  const start = layout[row][0]?.kind === 'fridge' ? 1 : 0;
  const widths = [...KINDS[kind].widths].sort((a, b) => Math.abs(a - 60) - Math.abs(b - 60) || b - a);
  for (const w of widths) {
    const bay: Bay = { id, kind, w, wall: KINDS[kind].tall || row === 'peninsula' ? 0 : 100 };
    const next = { ...layout, [row]: ROWS[row].hold === 'to' ? [...layout[row].slice(0, start), bay, ...layout[row].slice(start)] : [...layout[row], bay] };
    if (fits(next)) return { layout: next, id };
  }
  return null;
}

/* ---- What deserves a second look. These do not stop anyone. ---- */

export function warnings(layout: Layout): (Words & { key: string })[] {
  const found: (Words & { key: string })[] = [];
  const add = (key: string, fr: string, en: string) => found.push({ key, fr, en });
  const spots = ROW_IDS.flatMap(row => spotsOf(layout, row));
  const get = (kind: Kind) => spots.find(s => s.kind === kind);
  const sink = get('sink'), hob = get('hob'), washer = get('dishwasher');
  const away = (s: Spot, point: { at: number }) => Math.round(Math.abs((s.a + s.b) / 2 - point.at) * 100);
  if (!sink) add('no-sink', 'Il n’y a plus d’évier.', 'There is no sink any more.');
  else if (away(sink, WATER) > 45) {
    add('water', `L’évier est à ${away(sink, WATER)} cm des arrivées d’eau. À voir avec le plombier.`,
      `The sink is ${away(sink, WATER)} cm from the water pipes. Check with the plumber.`);
  }
  if (!hob) add('no-hob', 'Il n’y a plus de plaque de cuisson.', 'There is no hob any more.');
  else {
    if (hob.row !== HOB_OUTLET.row) {
      add('outlet', 'La prise de la plaque (32 A) est sur l’autre mur. À voir avec l’électricien.',
        'The hob outlet (32 A) is on the other wall. Check with the electrician.');
    }
    const row = layout[hob.row], at = row.findIndex(b => b.id === hob.id);
    if ([row[at - 1], row[at + 1]].some(b => b && isTall(b))) {
      add('hob-tall', 'La plaque touche une colonne. Laissez un meuble bas entre les deux.',
        'The hob touches a tall unit. Leave a base cabinet between them.');
    }
  }
  if (washer && sink) {
    const row = layout.north;
    if (Math.abs(row.findIndex(b => b.id === washer.id) - row.findIndex(b => b.id === sink.id)) > 1) {
      add('washer', 'Le lave-vaisselle n’est plus à côté de l’évier, où se trouvent l’eau et sa prise.',
        'The dishwasher is no longer beside the sink, where its water and outlet are.');
    }
  }
  return found;
}

/** The cabinets to order, equal ones counted together. */
export function partsOf(layout: Layout): (Words & { count: number })[] {
  const parts = new Map<string, Words & { count: number }>();
  const add = (fr: string, en: string) => {
    const old = parts.get(fr);
    parts.set(fr, { fr, en, count: (old?.count ?? 0) + 1 });
  };
  const wall = (w: number, h: number) => add(`Meuble haut ${w} × ${h} cm`, `Wall unit ${w} × ${h} cm`);
  for (const row of ROW_IDS) for (const bay of layout[row]) {
    const { name } = KINDS[bay.kind];
    add(`${name.fr} ${bay.w} cm`, `${name.en} ${bay.w} cm`);
    if (bay.wall && bay.kind === 'hob') add(`Meuble haut avec hotte ${bay.w} × ${bay.wall} cm`, `Wall unit with hood ${bay.w} × ${bay.wall} cm`);
    else if (bay.wall) wall(bay.w, bay.wall);
  }
  add('Meuble d’angle 128 cm', 'Corner cabinet 128 cm');
  if (layout.cornerWall) wall(60, layout.cornerWall);
  return [...parts.values()];
}

/** Whether saved data describes a kitchen that can be drawn. */
export function validLayout(value: any): value is Layout {
  if (!value || typeof value !== 'object' || !WALL_HEIGHTS.includes(value.cornerWall)) return false;
  const ids = new Set<string>();
  const good = ROW_IDS.every(row => Array.isArray(value[row]) && value[row].every((b: any) => {
    const ok = b && typeof b.id === 'string' && b.id && b.id !== 'corner' && !ids.has(b.id)
      && Object.hasOwn(KINDS, b.kind) && KINDS[b.kind as Kind].widths.includes(b.w)
      && WALL_HEIGHTS.includes(b.wall) && !(b.wall && (isTall(b) || row === 'peninsula'));
    if (ok) ids.add(b.id);
    return ok;
  }));
  return good && ROW_IDS.every(row => value[row].every((b: Bay) => allowed(value, row, b.kind, b.id))) && fits(value);
}
