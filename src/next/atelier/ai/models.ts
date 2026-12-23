import type { Usage } from './provider.ts';

/* Models offered, and their list prices in US dollars per million tokens,
 * as published on platform.claude.com on 22 December 2026. */

interface Price { input: number; output: number; cacheWrite: number; cacheRead: number }
const PRICES: Record<string, Price> = {
  'claude-opus-5-6': { input: 4, output: 20, cacheWrite: 5, cacheRead: .2 },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: .1 },
  // Models a refused request may be passed on to.
  'claude-opus-4-8': { input: 5, output: 25, cacheWrite: 6.25, cacheRead: .5 },
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: .2 }
};
const SEARCH = .01;

export const BEST = 'claude-opus-5-6', CHEAPER = 'claude-sonnet-5-6';
export type ModelId = typeof BEST | typeof CHEAPER;

/** Null when the price of the model that answered is not known. */
export function cost(usage: Usage, model: string) {
  const p = PRICES[model];
  if (!p) return null;
  return (usage.input * p.input + usage.output * p.output + usage.cacheWrite * p.cacheWrite + usage.cacheRead * p.cacheRead) / 1e6
    + usage.searches * SEARCH;
}

const CHOICE = 'atelier_model';
export function loadModel(): ModelId {
  try { return localStorage.getItem(CHOICE) === CHEAPER ? CHEAPER : BEST; } catch { return BEST; }
}
export function saveModel(model: ModelId) {
  try { localStorage.setItem(CHOICE, model); } catch { /* kept for this visit only */ }
}
