import alara from '../furniture/alara.json' with { type: 'json' };
import celestin from '../furniture/celestin.json' with { type: 'json' };
import type { FurniturePiece } from '../contracts.ts';
import type { Blueprint } from '../furniture/blueprint.ts';
import { createDefaultState } from '../../core/designSchema.js';
import type { AppState, Design } from './types.ts';

/** Library pieces that come with the app. They are offered, not placed. */
export const SEED_PIECES: Record<string, FurniturePiece> = {
  'seed-celestin': {
    id: 'seed-celestin', name: 'Canapé Célestin', price: 1199,
    blueprint: celestin as unknown as Blueprint, createdAt: '2026-12-01T00:00:00.000Z'
  },
  'seed-alara': {
    id: 'seed-alara', name: 'Suspension Alara', price: 69.9,
    blueprint: alara as unknown as Blueprint, createdAt: '2026-12-01T00:00:00.000Z'
  }
};

export function designFrom(old: any): Design {
  return { kitchen: old.kitchen, items: old.items, placed: [], paints: old.roomPaints, fixtures: old.roomFixtures };
}

export function defaultState(): AppState {
  const old = createDefaultState() as any;
  return {
    design: designFrom(old),
    project: { pieces: { ...SEED_PIECES }, purchases: {}, budgetEur: null },
    openVersion: null,
    prefs: { lang: 'fr', theme: 'light', sunHour: 16, sunSeason: 'summer', ceilings: true }
  };
}
