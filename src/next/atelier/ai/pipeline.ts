import type { Lang } from '../../contracts.ts';
import { buildBlueprint, type Blueprint, type Vec3 } from '../../furniture/blueprint.ts';
import type { View } from '../view/stage.ts';
import { AtelierError } from './errors.ts';
import { LOOKUP_SCHEMA, LOOKUP_SYSTEM, REFINE, REVIEW, SYSTEM } from './prompts.ts';
import type { AiProvider, AiReply, AiRequest, Part, Turn, Usage } from './provider.ts';

/* The loop the workshop runs: write a blueprint, check it, send problems back,
 * then compare it with the photo. */

export const TOLERANCE = .015;
export const REPAIRS = 2;
const CENTRE = .03;

/** What the user told us. These figures are the reference, never the model's. */
export interface Product {
  name: string; url?: string; mount: 'floor' | 'ceiling';
  /** Width, height and depth in metres. */ size: Vec3;
  lang: Lang;
  /** JPEG data URLs. */ photos: string[];
}
export interface Candidate {
  blueprint: Blueprint; assumptions: string[]; view: View; measured: Vec3; error: number;
  /** What is still wrong after the repairs, if anything. */ problem?: string;
}
export type Stage = 'write' | 'repair' | 'render' | 'review' | 'refine' | 'read';
export interface Run {
  provider: AiProvider; model: string; signal?: AbortSignal;
  onStage?(stage: Stage, repair?: number): void;
  onProgress?(characters: number): void;
  onUsage?(usage: Usage, model: string): void;
}

async function send(run: Run, request: Omit<AiRequest, 'model'>): Promise<AiReply> {
  run.signal?.throwIfAborted();
  const reply = await run.provider.send({ ...request, model: run.model }, { signal: run.signal, onProgress: run.onProgress });
  run.onUsage?.(reply.usage, reply.model || run.model);
  run.signal?.throwIfAborted();
  if (reply.stop === 'refusal') throw new AtelierError('refusal');
  if (reply.stop === 'truncated') throw new AtelierError('truncated');
  return reply;
}

const clamp = (v: unknown, lo: number, hi: number, otherwise: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : otherwise;
/** The JSON object in an answer, even if something was written around it. */
function parse(text: string): any {
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === 'object' ? value : null;
  } catch { return null; }
}

const cm = (v: number) => (v * 100).toFixed(1);

/** Build what the model sent. Returns either a problem to send back, a candidate, or both. */
export function evaluate(input: any, product: Product): { candidate?: Candidate; problem?: string } {
  let raw = input?.blueprint;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return { problem: 'blueprint is not valid JSON.' }; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'The answer needs a "blueprint" object.' };
  const blueprint = { ...raw, name: (product.name || String(raw.name ?? '')).slice(0, 120), mount: product.mount, size: product.size } as Blueprint;
  let built;
  try {
    built = buildBlueprint(blueprint, {}, { occlusion: false });
  } catch (error) {
    return { problem: error instanceof Error ? error.message.slice(0, 400) : 'The blueprint could not be built.' };
  }
  const { measured, error, origin } = built;
  built.group.traverse(o => (o as { geometry?: { dispose(): void } }).geometry?.dispose());
  const problems: string[] = [];
  if (error > TOLERANCE) {
    problems.push(`Wrong size. The model measures width ${cm(measured[0])}, height ${cm(measured[1])}, depth ${cm(measured[2])} cm, ` +
      `but the product is ${product.size.map(cm).join(' x ')} cm. Difference: ${measured.map((v, i) => `${v >= product.size[i] ? '+' : ''}${cm(v - product.size[i])}`).join(', ')} cm. ` +
      'Parts that the product sheet does not measure need "sized": false.');
  }
  if (Math.abs(origin[0]) > CENTRE || Math.abs(origin[2]) > CENTRE) {
    problems.push(`Off centre: the middle of the model is at x = ${origin[0].toFixed(3)}, z = ${origin[2].toFixed(3)}; both must be 0.`);
  }
  if (Math.abs(origin[1]) > TOLERANCE) {
    problems.push(product.mount === 'floor'
      ? `The lowest point is at y = ${origin[1].toFixed(3)}; a floor piece must rest on y = 0.`
      : `The highest point is at y = ${origin[1].toFixed(3)}; a ceiling piece must reach y = 0.`);
  }
  const problem = problems.join(' ') || undefined;
  return {
    problem,
    candidate: {
      blueprint, measured, error, problem,
      view: { azimuth: clamp(input.view?.azimuth, -80, 80, 0), elevation: clamp(input.view?.elevation, -25, 60, 12) },
      assumptions: (Array.isArray(input.assumptions) ? input.assumptions : [])
        .filter((a: unknown): a is string => typeof a === 'string' && !!a.trim()).slice(0, 8).map((a: string) => a.slice(0, 300))
    }
  };
}

/** One request, then repairs while the answer cannot be built. Null means "keep the current model". */
async function converse(parts: Part[], product: Product, run: Run, stage: Stage, mayKeep: boolean): Promise<Candidate | null> {
  const turns: Turn[] = [{ role: 'user', parts }];
  let best: Candidate | undefined, problem = '';
  for (let attempt = 0; attempt <= REPAIRS; attempt++) {
    run.onStage?.(attempt ? 'repair' : stage, attempt);
    const reply = await send(run, { system: SYSTEM, turns: [...turns], effort: stage === 'refine' ? 'medium' : 'high' });
    const answer = parse(reply.text);
    if (mayKeep && answer && 'keep' in answer && !answer.blueprint) return null;
    if (answer) {
      const result = evaluate(answer, product);
      if (result.candidate && !result.problem) return result.candidate;
      if (result.candidate && (!best || result.candidate.error < best.error)) best = result.candidate;
      problem = result.problem ?? '';
    } else {
      problem = 'The answer was not one valid JSON object.';
    }
    if (reply.text) turns.push(reply.turn, { role: 'user', parts: [{ text: `${problem} Answer again with the complete corrected JSON object.` }] });
  }
  if (best) return best;
  throw new AtelierError('invalid', problem);
}

const LANGUAGE: Record<Lang, string> = { fr: 'French', en: 'English' };

function brief(p: Product): Part {
  const [width, height, depth] = p.size;
  return {
    text: 'The product, as data from the user\'s form:\n' + JSON.stringify({
      name: p.name || undefined, link: p.url, mount: p.mount, size_in_metres: { width, height, depth }, language_for_assumptions: LANGUAGE[p.lang]
    })
  };
}

const labelled = (label: string, image: string): Part[] => [{ text: label }, { image }];
const photos = (p: Product) => p.photos.slice(0, 4).flatMap((url, i) => labelled(`Product photo ${i + 1}:`, url));

export async function createModel(product: Product, run: Run): Promise<Candidate> {
  return (await converse([...photos(product), brief(product), { text: 'Build this product.' }], product, run, 'write', false))!;
}

export interface Renders { /** From the viewpoint of photo 1. */ view: string; front: string }

function current(product: Product, model: Candidate, renders: Renders): Part[] {
  return [
    ...photos(product),
    ...labelled('Your model, rendered from the viewpoint of photo 1:', renders.view),
    ...labelled('Your model, rendered from the front:', renders.front),
    brief(product),
    { text: 'Current blueprint:\n' + JSON.stringify({ view: model.view, blueprint: model.blueprint, assumptions: model.assumptions }) }
  ];
}

/** One round of self-review. Keeps whichever valid model is better. */
export async function reviewModel(product: Product, model: Candidate, renders: Renders, run: Run) {
  // A review that only produces unusable blueprints leaves the model as it was.
  const next = await converse([...current(product, model, renders), { text: REVIEW }], product, run, 'review', true)
    .catch(error => { if (error instanceof AtelierError && error.code === 'invalid') return null; throw error; });
  const better = next && (!next.problem || (!!model.problem && next.error <= model.error));
  return better ? { model: next, changed: true } : { model, changed: false };
}

export async function refineModel(product: Product, model: Candidate, request: string, renders: Renders, run: Run): Promise<Candidate> {
  const content = [...current(product, model, renders), { text: `${REFINE}\n\nThe change asked for:\n${request.slice(0, 600)}` }];
  return (await converse(content, product, run, 'refine', false))!;
}

export interface Lookup {
  /** The page at the link could not be read. */ blocked: boolean;
  from: 'page' | 'search' | 'nothing';
  name: string | null; price: number | null;
  /** Centimetres. */ width: number | null; height: number | null; depth: number | null;
  mount: 'floor' | 'ceiling' | null;
  note: string;
}

/** An http(s) link short enough for the web tools, without tracking. Null otherwise. */
export function cleanUrl(text: string) {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return null; }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|gclid|fbclid|mc_|gad_)/i.test(key)) url.searchParams.delete(key);
  url.hash = '';
  if (url.href.length > 250) url.search = '';
  return url.href;
}

const within = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 100) / 100 : null;

export async function lookupProduct(url: string, lang: Lang, run: Run): Promise<Lookup> {
  const turns: Turn[] = [{ role: 'user', parts: [{ text: `Product link: ${url}\nLanguage of the note and name: ${LANGUAGE[lang]}` }] }];
  const ask = (search: boolean) => send(run, { system: LOOKUP_SYSTEM, turns, web: { search }, schema: LOOKUP_SCHEMA, effort: 'low' });
  run.onStage?.('read');
  // Search is not part of the free tier: without it, the link itself can still be read.
  const reply = await ask(true).catch(error => {
    if (error instanceof AtelierError && ['plan', 'rate', 'daily', 'request', 'permission'].includes(error.code)) return ask(false);
    throw error;
  });
  const found = parse(reply.text);
  if (!found) throw new AtelierError('invalid', 'the page could not be summarised');
  // What was really read decides how far the answer can be believed.
  const { read: fetched, searched } = reply;
  const claimed = found?.values_from;
  const from = claimed === 'page' && fetched ? 'page' : claimed !== 'nothing' && searched ? 'search' : 'nothing';
  const believed = from !== 'nothing';
  const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  return {
    blocked: !fetched,
    from,
    name: believed ? text(found.name, 120) || null : null,
    price: believed ? within(found.price_eur, .5, 100_000) : null,
    width: believed ? within(found.width_cm, 1, 400) : null,
    height: believed ? within(found.height_cm, 1, 400) : null,
    depth: believed ? within(found.depth_cm, 1, 400) : null,
    mount: believed && (found.mount === 'floor' || found.mount === 'ceiling') ? found.mount : null,
    note: believed ? text(found.note, 300) : ''
  };
}
