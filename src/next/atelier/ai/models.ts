import type { Usage } from './provider.ts';

/* Models offered, and their paid prices in US dollars per million tokens, as
 * published on aistudio.google.com on 23 December 2026. */

export const QUICK = 'gemini-helium', BEST = 'gemini-4-carbon';
export type ModelId = typeof QUICK | typeof BEST;

const PRICES: Record<ModelId, { input: number; output: number; cached: number }> = {
  [QUICK]: { input: 1.5, output: 7.5, cached: .075 },
  [BEST]: { input: 4, output: 20, cached: .2 }
};

/** On the free tier nothing is billed. Null when the price of the model is not known. */
export function cost(usage: Usage, model: string) {
  const p = PRICES[model as ModelId];
  return p ? (usage.input * p.input + usage.output * p.output + usage.cached * p.cached) / 1e6 : null;
}

const CHOICE = 'atelier_model';
/** The quick model is the default because it also works with a free key. */
export function loadModel(): ModelId {
  try { return localStorage.getItem(CHOICE) === BEST ? BEST : QUICK; } catch { return QUICK; }
}
export function saveModel(model: ModelId) {
  try { localStorage.setItem(CHOICE, model); } catch { /* kept for this visit only */ }
}
