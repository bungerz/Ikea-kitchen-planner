import type { Usage } from './provider.ts';

/* Models used, and their paid prices in US dollars per million tokens, as
 * published on ai.google.dev on 23 December 2026 (3.6 and 3.8 Flash: the price
 * from 1 January 2027). */

export const QUICK = 'gemini-helium', BEST = 'gemini-4-carbon', LIGHT = 'gemini-3.5-flash-lite';
export type ModelId = typeof QUICK | typeof BEST;

const MODELS: Record<string, { name: string; input: number; output: number; cached: number }> = {
  [BEST]: { name: 'Gemini Carbon', input: 4, output: 20, cached: .2 },
  [QUICK]: { name: 'Gemini Helium', input: 1.5, output: 7.5, cached: .075 },
  'gemini-4-hydrogen': { name: 'Gemini Hydrogen', input: 1.5, output: 7.5, cached: .075 },
  'gemini-3.8-flash': { name: 'Gemini 3.8 Flash', input: 1.5, output: 7.5, cached: .15 },
  'gemini-3.6-flash': { name: 'Gemini 3.6 Flash', input: 1.5, output: 7.5, cached: .15 },
  'gemini-3-flash-preview': { name: 'Gemini 3 Flash', input: .5, output: 3, cached: .05 },
  [LIGHT]: { name: 'Gemini 3.5 Flash-Lite', input: .3, output: 2.5, cached: .03 },
  'gemini-3.1-flash-lite': { name: 'Gemini 3.1 Flash-Lite', input: .25, output: 1.5, cached: .025 }
};

/** Most capable first. Each has a free daily allowance of its own. */
const FREE = Object.keys(MODELS).filter(id => id !== BEST);
const LIGHTS = FREE.slice(FREE.indexOf(LIGHT));

/** The models to try, in order. */
export function chain(first: string, reading = false): string[] {
  // Reading a page is easy: it need not use up the best models.
  const order = reading ? [...LIGHTS, ...FREE] : [first, ...FREE];
  return [...new Set(order)];
}

export const modelName = (id: string) => MODELS[id]?.name ?? id;

/** On the free tier nothing is billed. Null when the price of the model is not known. */
export function cost(usage: Usage, model: string) {
  const p = MODELS[model];
  return p ? (usage.input * p.input + usage.output * p.output + usage.cached * p.cached) / 1e6 : null;
}

const CHOICE = 'atelier_model';
/** The free models are the default because they also work without billing. */
export function loadModel(): ModelId {
  try { return localStorage.getItem(CHOICE) === BEST ? BEST : QUICK; } catch { return QUICK; }
}
export function saveModel(model: ModelId) {
  try { localStorage.setItem(CHOICE, model); } catch { /* kept for this visit only */ }
}
