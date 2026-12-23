import type { Lang } from '../contracts.ts';
import type { Blueprint } from '../furniture/blueprint.ts';
import alara from '../furniture/alara.json' with { type: 'json' };
import armchair from '../furniture/armchair.json' with { type: 'json' };
import celestin from '../furniture/celestin.json' with { type: 'json' };
import table from '../furniture/table.json' with { type: 'json' };

/* Pieces to try the workshop with, without a key. */

export const EXAMPLES: { id: string; label: Record<Lang, string>; blueprint: Blueprint }[] = [
  { id: 'celestin', label: { fr: 'Canapé', en: 'Sofa' }, blueprint: celestin as unknown as Blueprint },
  { id: 'alara', label: { fr: 'Suspension', en: 'Pendant lamp' }, blueprint: alara as unknown as Blueprint },
  { id: 'armchair', label: { fr: 'Fauteuil', en: 'Armchair' }, blueprint: armchair as unknown as Blueprint },
  { id: 'table', label: { fr: 'Table ronde', en: 'Round table' }, blueprint: table as unknown as Blueprint }
];
