import { LAMPS, kitchenLabel, label, nameOf, roomLabel } from '../store/commands.ts';
import type { AppState, Design, Item, Kitchen, Label } from '../store/types.ts';
import type { PlacedPiece } from '../contracts.ts';
import { DULUX_PAINTS } from '../../catalogs/materials.js';

/* What changes between two designs, one entry per choice, in words a person would use. */

export type Difference = {
  key: string; label: Label;
  /** The same change made to any design. Returns it untouched when it is already so. */
  apply(design: Design): Design;
};

/** Equal content, whatever the order of the fields. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => same(x[k], y[k]));
}

type Thing = { list: 'items'; value: Item } | { list: 'placed'; value: PlacedPiece };
const things = (d: Design) => new Map<string, Thing>([
  ...d.items.map((value): [string, Thing] => [value.uid, { list: 'items', value }]),
  ...d.placed.map((value): [string, Thing] => [value.uid, { list: 'placed', value }])
]);

function put(design: Design, uid: string, thing: Thing | undefined): Design {
  const swap = <T extends { uid: string }>(list: T[], value: T | undefined): T[] => {
    const at = list.findIndex(x => x.uid === uid);
    if (at < 0) return value ? [...list, value] : list;
    return value ? list.map((x, i) => i === at ? value : x) : list.filter(x => x.uid !== uid);
  };
  return {
    ...design,
    items: swap(design.items, thing?.list === 'items' ? thing.value : undefined),
    placed: swap(design.placed, thing?.list === 'placed' ? thing.value : undefined)
  };
}

const still = ({ x, z, rotY, room, ...rest }: any) => rest;

/** `state` gives the names of the pieces. */
export function differences(from: Design, to: Design, state: AppState): Difference[] {
  const found: Difference[] = [];
  const add = (key: string, label: Label, apply: Difference['apply']) =>
    found.push({ key, label, apply: d => { const next = apply(d); return same(next, d) ? d : next; } });

  for (const key of new Set([...Object.keys(from.kitchen), ...Object.keys(to.kitchen)]) as Set<keyof Kitchen>) {
    const value = to.kitchen[key];
    if (!same(from.kitchen[key], value)) {
      add('kitchen:' + key, kitchenLabel(key, String(value)), d => {
        const { [key]: _, ...kitchen } = d.kitchen;
        return { ...d, kitchen: (value === undefined ? kitchen : { ...kitchen, [key]: value }) as Kitchen };
      });
    }
  }

  const before = things(from), after = things(to);
  for (const uid of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(uid), now = after.get(uid);
    if (old && now && old.list === now.list && same(old.value, now.value)) continue;
    const design = now ? to : from, { room } = (now ?? old)!.value;
    const fr = nameOf({ ...state, design }, uid, true), en = nameOf({ ...state, design }, uid, false);
    const [wordFr, wordEn] = !old ? ['ajouté', 'added'] : !now ? ['retiré', 'removed']
      : same(still(old.value), still(now.value)) ? ['déplacé', 'moved'] : ['modifié', 'changed'];
    add('thing:' + uid, roomLabel(`${fr} : ${wordFr}`, `${en}: ${wordEn}`, room), d => put(d, uid, now));
  }

  for (const room of new Set([...Object.keys(from.paints), ...Object.keys(to.paints)])) {
    const paint = to.paints[room];
    if (same(from.paints[room], paint)) continue;
    const colour = DULUX_PAINTS.find(p => p.id === paint?.paintId)?.name ?? '';
    add('paint:' + room, colour ? roomLabel('Murs : ' + colour, 'Walls: ' + colour, room) : roomLabel('Murs', 'Walls', room),
      d => ({ ...d, paints: { ...d.paints, [room]: paint } }));
  }
  for (const room of new Set([...Object.keys(from.fixtures), ...Object.keys(to.fixtures)])) {
    const style = to.fixtures[room], name = LAMPS[style];
    if (from.fixtures[room] === style) continue;
    add('light:' + room, name ? roomLabel('Lumières : ' + name[0], 'Lights: ' + name[1], room) : roomLabel('Lumières', 'Lights', room),
      d => ({ ...d, fixtures: { ...d.fixtures, [room]: style } }));
  }
  return found;
}

/** A name for a new version, from what changed. */
export function suggestName(changes: Difference[], count: number): Label {
  const words = (lang: 'fr' | 'en') => {
    const all = [...new Set(changes.map(c => c.label[lang]))];
    const [first, second] = all;
    if (!first) return 'Version ' + (count + 1);
    const both = second ? first + ', ' + second : first, rest = all.length - (both.length > 60 ? 1 : 2);
    return (both.length > 60 ? first : both) + (rest > 0 ? ` + ${rest}` : '');
  };
  return label(words('fr'), words('en'));
}
