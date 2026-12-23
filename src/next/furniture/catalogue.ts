/* Shapes for the original catalogue: beds, storage, tables and chairs of any size.
 * Each is a blueprint, drawn the same way as the pieces described from a photo. */
import { IKEA_BEDS } from '../../catalogs/furniture.js';
import { SOFA_FABRICS, WOOD_FINISHES } from '../../catalogs/materials.js';
import type { Blueprint, Finish, Part, Vec3 } from './types.ts';

export type CatalogueItem = { kind: string; room?: string; modelId?: string; finish?: string; w?: number; d?: number; h?: number };

const cloth = (color: string, weave = .3): Finish => ({ color, roughness: 1, surface: 'linen', weave });
const SHEET = cloth('#f3f0ea'), DUVET = cloth('#e9e3d8', .36), THROW = cloth('#b9a690', .5);
const BLACK: Finish = { color: '#232325', roughness: .42, metalness: .6 };
const BRASS: Finish = { color: '#c0995a', roughness: .3, metalness: .9 };
const GAP: Finish = { color: '#5d564d', roughness: 1 };

function wood(id = 'oak'): Finish {
  const f = (WOOD_FINISHES as Record<string, { hex: string; roughness: number }>)[id] ?? WOOD_FINISHES.oak;
  const surface = id === 'walnut' ? 'walnut' : ['white', 'blackAsh', 'concrete'].includes(id) ? undefined : 'oak';
  return { color: f.hex, roughness: surface ? .8 : f.roughness, ...(surface ? { surface } : {}) };
}

function fabric(id?: string, fallback = 'beige-lin'): Finish {
  const list = SOFA_FABRICS as { id: string; hex: string; roughness: number }[];
  const f = list.find(x => x.id === id) ?? list.find(x => x.id === fallback)!;
  return f.id === 'cognac-cuir' ? { color: f.hex, roughness: .45 } : cloth(f.hex, f.id === 'boucle-creme' ? .6 : .3);
}

const box = (finish: string, size: Vec3, at: Vec3, extra: object = {}) => ({ shape: 'box', finish, size, at, ...extra }) as Part;
const pad = (finish: string, size: Vec3, at: Vec3, extra: object = {}) => ({ shape: 'pad', finish, size, at, ...extra }) as Part;
const legs = (finish: string, x: number, z: number, h: number, splay = .02, radius = .015): Part =>
  ({ shape: 'leg', finish, from: [x, h, z], to: [x + splay, 0, z + splay], radius, tip: radius * .65, mirror: 'xz' });
const plan = (size: Vec3, finishes: Record<string, Finish>, parts: Part[], name = 'Meuble'): Blueprint => ({ name, mount: 'floor', size, finishes, parts });

/** Mattress, duvet, folded sheet, throw and pillows on a frame of height `top`. */
function bedding(top: number, width: number, length: number, headDepth: number): Part[] {
  const soft = { sized: false }, head = -length / 2 + headDepth + .02;
  const cover = Math.min(width - .02, 1.70), up = top + .19;
  return [
    pad('sheet', [1.60, .23, 1.98], [0, top + .075, Math.min(head + .99, length / 2 - 1)], { radius: .05, puff: .008, ...soft }),
    pad('duvet', [cover, .20, 1.36], [0, up - .055, head + 1.30], { radius: .05, puff: .012, folds: .010, seed: 4, ...soft }),
    pad('sheet', [cover + .008, .10, .30], [0, up + .022, head + .70], { radius: .045, puff: .012, folds: .006, seed: 8, ...soft }),
    pad('throw', [cover + .04, .23, .46], [0, up - .034, head + 1.56], { radius: .055, puff: .012, folds: .006, seed: 12, ...soft }),
    ...[-1, 1].flatMap(s => [
      { shape: 'pillow', finish: 'sheet', size: [.68, .46, .19], at: [s * .39, up + .17, head + .17], turn: [-32, s * 2, s * 1.5], pinch: .03, round: .07, slump: .25, folds: .009, seed: 3 + s, ...soft },
      { shape: 'pillow', finish: 'throw', size: [.50, .36, .15], at: [s * .37, up + .15, head + .35], turn: [-38, s * -5, s * -2], pinch: .025, round: .06, slump: .2, folds: .008, seed: 11 + s, ...soft }
    ] as Part[])
  ];
}

function bed(item: CatalogueItem): Blueprint {
  const beds = IKEA_BEDS as any[], def = beds.find(b => b.id === item.modelId) ?? beds[0];
  const colour = def.finishes.find((f: any) => f.id === item.finish) ?? def.finishes[0];
  const { outerW: W, outerL: L, headboardH: H, frameH: top, style } = def as Record<string, any>;
  const upholstered = /upholstered|soft-rounded/.test(style), metal = style === 'metal-spindle';
  const grain = ({ oak: 'oak', birch: 'oak', walnut: 'walnut', brown: 'walnut' } as Record<string, 'oak' | 'walnut'>)[colour.id];
  const frame: Finish = upholstered ? cloth(colour.hex)
    : metal ? { color: colour.hex, roughness: .4, metalness: .5 }
    : { color: colour.hex, roughness: grain ? .8 : .6, ...(grain ? { surface: grain } : {}) };
  const back = -L / 2, parts: Part[] = [];
  let depth = .05;

  // Low, closed bases have drawers; the others stand on legs.
  const drawers = ['modular-drawers', 'shelf-headboard', 'architectural-plinth'].includes(style);
  const lift = drawers ? .05 : .13, side = top - lift;
  if (upholstered) {
    parts.push(pad('frame', [W, side, L - .06], [0, lift + side / 2, .03], { radius: .035, puff: .004 }));
  } else {
    parts.push(
      box('frame', [.035, side, L - .05], [W / 2 - .0175, lift + side / 2, .025], { mirror: 'x', bevel: .004 }),
      box('frame', [W, side, .035], [0, lift + side / 2, L / 2 - .0175], { bevel: .004 }),
      box('frame', [W - .05, .02, L - .06], [0, top - .025, 0], { sized: false }));
  }
  if (drawers) {
    parts.push(box('dark', [W - .10, side + lift - .08, L - .12], [0, (side + lift - .08) / 2, 0]));
    // Joints between the drawer fronts.
    parts.push(box('gap', [.003, side - .03, .004], [W / 2 - .0005, lift + side / 2, -.33], { mirror: 'x', repeat: { count: 3, step: [0, 0, .58] }, sized: false }));
  } else {
    parts.push(legs(grain && !upholstered ? 'frame' : 'dark', W / 2 - .07, L / 2 - .1, lift + .03, 0, .024));
  }

  const panel = (d: number) => { depth = d; parts.push(box('frame', [W, H - .1, d], [0, .1 + (H - .1) / 2, back + d / 2], { bevel: .006 })); };
  if (style === 'curved-upholstered') {
    // A shell that wraps around the pillows.
    depth = .12;
    parts.push({ shape: 'arc', finish: 'frame', at: [0, .12 + (H - .12) / 2, back + .40], radii: [W / 2 - .05, .35], angles: [172, 368], thickness: .10, height: H - .12, ends: H - .30, round: .045, puff: .008 });
  } else if (style === 'tufted-upholstered') {
    depth = .13;
    parts.push(pad('frame', [W, .13, H - .12], [0, .12 + (H - .12) / 2, back + .065], { turn: [90, 0, 0], radius: .035, puff: .012, quilt: { nx: 6, nz: 4, depth: .02 } }));
  } else if (upholstered) {
    depth = .11;
    parts.push(pad('frame', [W, .11, H - .12], [0, .12 + (H - .12) / 2, back + .055], { turn: [90, 0, 0], radius: .045, puff: .01, corner: style === 'soft-rounded' ? .16 : 0, trims: [{ y: .55, radius: .004 }] }));
  } else if (style === 'birch-pillows') {
    panel(.04);
    depth = .15;
    parts.push(
      pad('pillow', [.76, .11, .42], [.42, H - .30, back + .10], { turn: [90, 0, 0], radius: .05, puff: .016, folds: .004, seed: 2, mirror: 'x' }),
      box('leather', [.032, .20, .006], [.22, H - .085, back + .045], { mirror: 'x' }),
      box('leather', [.032, .20, .006], [.62, H - .085, back + .045], { mirror: 'x' }));
  } else if (style === 'shelf-headboard') {
    depth = .28;
    parts.push(
      box('frame', [W, H - .02, .02], [0, H / 2 - .01, back + .27]), box('frame', [W, .02, .28], [0, H - .01, back + .14]),
      box('frame', [W, H - .02, .015], [0, H / 2 - .01, back + .0075]),
      box('frame', [.02, H - .02, .25], [0, H / 2 - .01, back + .1375], { sized: false }),
      box('frame', [.12, .02, .25], [W / 2 - .06, .25, back + .1375], { mirror: 'x', repeat: { count: 3, step: [0, .27, 0] } }));
  } else if (style === 'classic-posts') {
    depth = .07;
    const rails = (h: number, z: number, low: number): Part[] => [
      box('frame', [.07, h, .07], [W / 2 - .035, h / 2, z], { mirror: 'x', bevel: .008 }),
      box('frame', [W - .12, .10, .04], [0, h - .10, z]), box('frame', [W - .12, .08, .035], [0, low, z]),
      { shape: 'panel', finish: 'frame', size: [W - .14, h - .15 - low, .018], at: [0, (h - .15 + low) / 2, z], count: 9, gap: .003 }];
    parts.push(...rails(H, back + .035, .40), ...rails(.62, L / 2 - .035, .26));
  } else if (metal) {
    depth = .05;
    parts.push(
      { shape: 'tube', finish: 'frame', path: [[-W / 2 + .02, 0, back + .02], [-W / 2 + .02, H - .02, back + .02], [W / 2 - .02, H - .02, back + .02], [W / 2 - .02, 0, back + .02]], radius: .02, corner: .12 },
      { shape: 'tube', finish: 'frame', path: [[-W / 2 + .03, .58, back + .02], [W / 2 - .03, .58, back + .02]], radius: .011 },
      { shape: 'leg', finish: 'frame', from: [-.72, .58, back + .02], to: [-.72, H - .03, back + .02], radius: .007, repeat: { count: 9, step: [.18, 0, 0] } });
  } else panel(.06);

  return plan([W, H, L], {
    frame, sheet: SHEET, duvet: DUVET, throw: THROW, dark: { color: '#2b2622', roughness: .55 }, gap: GAP,
    pillow: cloth('#ddd3c3'), leather: { color: '#7d4e2d', roughness: .55 }
  }, [...parts, ...bedding(top, W, L, depth)], def.name);
}

/** Drawer or door fronts side by side, with a shadow gap around each. */
function fronts(finish: string, count: number, [w, h]: [number, number], at: Vec3, vertical = false): Part {
  const gap = .004, size: Vec3 = vertical ? [w, (h - gap * (count - 1)) / count, .018] : [(w - gap * (count - 1)) / count, h, .018];
  const step: Vec3 = vertical ? [0, size[1] + gap, 0] : [size[0] + gap, 0, 0];
  const first: Vec3 = vertical ? [at[0], at[1] - h / 2 + size[1] / 2, at[2]] : [at[0] - w / 2 + size[0] / 2, at[1], at[2]];
  return box(finish, size, first, { bevel: .002, ...(count > 1 ? { repeat: { count, step } } : {}) });
}

/** An open-fronted box: sides, top, bottom and a dark inside. */
function carcass(w: number, h: number, d: number, low: number): Part[] {
  const t = .018, mid = low + (h - low) / 2, inside = h - low;
  return [
    box('wood', [t, inside, d], [w / 2 - t / 2, mid, 0], { mirror: 'x', bevel: .002 }),
    box('wood', [w, t, d], [0, h - t / 2, 0], { bevel: .002 }), box('wood', [w - .002, t, d - .002], [0, low + t / 2, 0]),
    box('gap', [w - .03, inside - .03, d - .045], [0, mid, -.018], { sized: false })
  ];
}

function nightstand({ w = .42, d = .38, h = .5, finish }: CatalogueItem): Blueprint {
  const low = .15, mid = low + (h - low) / 2;
  return plan([w, h, d], {
    wood: wood(finish), gap: GAP, metal: BLACK, ceramic: { color: '#d8cfc2', roughness: .45 },
    shade: { ...cloth('#f3ead9', .2), glow: undefined }, book: cloth('#8a9a8c'), page: { color: '#efe9dc', roughness: .9 }
  } as Record<string, Finish>, [
    ...carcass(w, h, d, low), fronts('wood', 2, [w - .042, h - low - .042], [0, mid, d / 2 - .011], true),
    { shape: 'leg', finish: 'metal', from: [-.05, mid + .095, d / 2 + .002], to: [.05, mid + .095, d / 2 + .002], radius: .004, repeat: { count: 2, step: [0, -(h - low) / 2, 0] }, sized: false },
    legs('wood', w / 2 - .05, d / 2 - .05, low + .01, .018, .014),
    // A small lamp and a book.
    { shape: 'lathe', finish: 'ceramic', at: [-.05, h, -.04], sized: false, profile: [[0, 0], [.042, 0], [.05, .012], [.056, .045], [.05, .08], [.028, .105], [.013, .118], [.011, .14], [0, .14]] },
    { shape: 'lathe', finish: 'shade', at: [-.05, h, -.04], sized: false, profile: [[.098, .128], [.1, .13], [.072, .262], [.069, .262], [.096, .13]] },
    box('page', [.11, .016, .155], [.10, h + .01, .06], { turn: [0, 14, 0], sized: false }),
    box('book', [.118, .003, .162], [.10, h + .0015, .06], { turn: [0, 14, 0], sized: false }),
    box('book', [.118, .003, .162], [.10, h + .0195, .06], { turn: [0, 14, 0], sized: false })
  ], 'Chevet');
}

function wardrobe({ w = 1.5, d = .6, h = 2.36, finish = 'white' }: CatalogueItem): Blueprint {
  const doors = Math.max(2, Math.round(w / .5)), low = .07, each = w / doors, parts = carcass(w, h, d - .002, low);
  parts.push(box('wood', [w - .01, low, d - .06], [0, low / 2, -.02]), fronts('wood', doors, [w - .004, h - low - .006], [0, low + (h - low) / 2, d / 2 - .009]));
  for (let i = 0; i < doors; i++) {
    // Pairs open from the middle.
    const x = -w / 2 + each * (i + .5) + (i % 2 || i === doors - 1 && doors % 2 ? -1 : 1) * (each / 2 - .035);
    parts.push(box('metal', [.012, .32, .012], [x, 1.08, d / 2 + .018], { sized: false, bevel: .003 }),
      box('metal', [.008, .008, .016], [x, .96, d / 2 + .006], { sized: false, repeat: { count: 2, step: [0, .24, 0] } }));
  }
  return plan([w, h, d], { wood: wood(finish), gap: GAP, metal: BLACK }, parts, 'Armoire');
}

function sideboard({ w = 1.6, d = .42, h = .78, finish }: CatalogueItem): Blueprint {
  const low = .16, mid = low + (h - low) / 2, doors = Math.max(2, Math.round(w / .5));
  return plan([w, h, d], { wood: wood(finish), gap: GAP }, [
    ...carcass(w, h, d, low),
    { shape: 'panel', finish: 'wood', size: [w - .044, h - low - .044, .016], at: [0, mid, d / 2 - .012], count: Math.min(78, Math.round(w / .026)), gap: .002, profile: 'round' },
    ...Array.from({ length: doors - 1 }, (_, i) => box('gap', [.004, h - low - .044, .004], [-w / 2 + w * (i + 1) / doors, mid, d / 2 - .001], { sized: false })),
    legs('wood', w / 2 - .12, d / 2 - .07, low + .01, .02, .018)
  ], 'Buffet');
}

function coffeeTable({ w = 1.1, d = .6, h = .4, finish, room }: CatalogueItem): Blueprint {
  const round = Math.abs(w - d) < .02, corner = round ? w / 2 : .05;
  return plan([w, h, d], { wood: wood(finish), metal: BLACK }, [
    { shape: 'slab', finish: 'wood', size: [w, .032, d], at: [0, h - .016, 0], ...(round ? { outline: 'oval' } : { corner }), edge: .006, under: .012 },
    round && room === 'loggia'
      ? { shape: 'lathe', finish: 'metal', profile: [[0, 0], [w * .3, 0], [w * .3, .012], [.03, .02], [.022, .05], [.022, h - .034], [.09, h - .032], [0, h - .032]] }
      : legs('wood', round ? w * .27 : w / 2 - .12, round ? w * .27 : d / 2 - .1, h - .03, .03, .02),
    ...(round ? [] : [box('wood', [w - .22, .05, .018], [0, h - .06, d / 2 - .1], { mirror: 'z' }), box('wood', [.018, .05, d - .2], [w / 2 - .12, h - .06, 0], { mirror: 'x' })] as Part[])
  ], 'Table basse');
}

/** A dining chair: 44 × 43 cm, front towards +Z. */
function chairParts([x, z]: [number, number], turned = false, sized = false): Part[] {
  const f = turned ? -1 : 1, turn: Vec3 = [0, turned ? 180 : 0, 0];
  const leg = (dx: number, dz: number, top: number, out: number): Part[] => [-1, 1].map(s =>
    ({ shape: 'leg', finish: 'chair', from: [x + s * dx, top, z + f * dz], to: [x + s * (dx + .012), 0, z + f * (dz + out)], radius: .016, tip: .011, sized }) as Part);
  return [
    ...leg(.175, .155, .43, .02), ...leg(.175, -.15, .76, -.03),
    box('chair', [.36, .045, .34], [x, .42, z], { sized }),
    pad('seat', [.44, .05, .42], [x, .462, z + f * .005], { radius: .022, puff: .01, corner: .06, sized }),
    { shape: 'arc', finish: 'chair', at: [x, .715, z + f * -.02], turn, radii: [.215, .165], angles: [205, 335], thickness: .022, height: .15, ends: .11, round: .009, sized }
  ];
}

export function chair(finish = 'walnut'): Blueprint {
  return plan([.44, .79, .43], { chair: wood(finish === 'concrete' ? 'oak' : finish), seat: cloth('#ddd3c4') }, chairParts([0, 0], false, true), 'Chaise');
}

function desk({ w = 1.4, d = .65, h = .75, finish }: CatalogueItem): Blueprint {
  return plan([w, h, d], { wood: wood(finish), gap: GAP, metal: BLACK, chair: wood(finish), seat: cloth('#cfc5b6') }, [
    { shape: 'slab', finish: 'wood', size: [w, .028, d], at: [0, h - .014, 0], corner: .02, edge: .005 },
    box('wood', [w - .14, .10, .018], [0, h - .078, -d / 2 + .06]),
    box('wood', [.018, .10, d - .12], [w / 2 - .07, h - .078, 0], { mirror: 'x' }),
    fronts('wood', 2, [w - .16, .092], [0, h - .078, d / 2 - .07]),
    box('metal', [.07, .008, .012], [-w / 4 + .04, h - .078, d / 2 - .055], { sized: false, repeat: { count: 2, step: [w / 2 - .08, 0, 0] } }),
    legs('wood', w / 2 - .07, d / 2 - .07, h - .03, .02, .02),
    // Pushed in, with its back to the room.
    ...chairParts([0, .30], true)
  ], 'Bureau');
}

function armchair({ w = .8, d = .84, h = .86, finish, room }: CatalogueItem): Blueprint {
  const cover = fabric(finish, 'boucle-creme');
  if (room === 'loggia') {
    // Outdoors: an oak frame with loose cushions.
    const arm = .56;
    return plan([w, h, d], { cover, wood: wood('oak') }, [
      { shape: 'slab', finish: 'wood', size: [.07, .026, d - .08], at: [w / 2 - .035, arm, .04], corner: .03, edge: .006, mirror: 'x' },
      { shape: 'leg', finish: 'wood', from: [w / 2 - .04, arm - .01, d / 2 - .06], to: [w / 2 - .04, 0, d / 2 - .02], radius: .02, tip: .014, mirror: 'x' },
      { shape: 'leg', finish: 'wood', from: [w / 2 - .04, arm - .01, -d / 2 + .16], to: [w / 2 - .04, 0, -d / 2 + .02], radius: .02, tip: .014, mirror: 'x' },
      box('wood', [w - .08, .05, .022], [0, .27, d / 2 - .06]), box('wood', [w - .08, .05, .022], [0, .25, -d / 2 + .13]),
      box('wood', [.022, .05, d - .18], [w / 2 - .06, .26, .02], { mirror: 'x' }),
      { shape: 'panel', finish: 'wood', size: [w - .16, .50, .016], at: [0, .52, -d / 2 + .10], turn: [-14, 0, 0], count: 7, gap: .035 },
      pad('cover', [w - .13, .13, d - .16], [0, .36, .05], { radius: .05, puff: .02, folds: .004, corner: .06, seed: 3, trims: [{ y: .5, radius: .004, wave: .002 }] }),
      pad('cover', [w - .15, .13, h - .43], [0, .43 + (h - .43) / 2 - .005, -d / 2 + .19], { turn: [76, 0, 0], radius: .05, puff: .025, folds: .004, corner: .07, seed: 6, trims: [{ y: .5, radius: .004, wave: .002 }] })
    ], 'Fauteuil');
  }
  return plan([w, h, d], { cover, wood: wood('oak'), cushion: cloth('#b9a690') }, [
    { shape: 'arc', finish: 'cover', at: [0, .16 + (h - .17) / 2, -.0], radii: [w / 2 - .07, d / 2 - .07], angles: [140, 400], thickness: .13, height: h - .17, ends: .40, round: .06, puff: .008 },
    pad('cover', [w - .16, .17, d - .10], [0, .25, .05], { radius: .04, corner: .22, puff: .004 }),
    pad('cover', [w - .25, .14, d - .23], [0, .40, .085], { radius: .06, corner: .2, puff: .02, folds: .003, seed: 5, trims: [{ y: .5, radius: .004, wave: .002 }] }),
    { shape: 'pillow', finish: 'cushion', size: [.44, .32, .13], at: [.02, .60, -.13], turn: [-20, 4, 3], pinch: .025, round: .05, slump: .2, folds: .007, seed: 9, sized: false },
    legs('wood', w / 2 - .2, d / 2 - .17, .19, .035, .018)
  ], 'Fauteuil');
}

function floorLamp({ w = .45, d = .45, h = 1.75 }: CatalogueItem): Blueprint {
  const r = Math.min(w, d) / 2;
  return plan([r * 2, h, r * 2], { metal: BRASS, shade: cloth('#efe6d6', .2) }, [
    { shape: 'lathe', finish: 'metal', profile: [[0, 0], [.14, 0], [.145, .008], [.14, .018], [.02, .024], [.01, .04], [.01, h - .06], [0, h - .06]] },
    { shape: 'lathe', finish: 'shade', profile: [[r - .001, h - .34], [r, h - .34], [r * .74, h], [r * .73, h], [r - .003, h - .335]] }
  ], 'Lampadaire');
}

const MAKERS: Record<string, (item: CatalogueItem) => Blueprint> = {
  bed, nightstand, wardrobe, sideboard, coffeeTable, desk, armchair, floorLamp
};

/** Null for the kinds that have another model. */
export const catalogueBlueprint = (item: CatalogueItem): Blueprint | null =>
  Object.hasOwn(MAKERS, item.kind) ? MAKERS[item.kind](item) : null;
