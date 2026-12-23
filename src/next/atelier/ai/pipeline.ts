import type { Lang } from '../../contracts.ts';
import { buildBlueprint, type Blueprint, type Vec3 } from '../../furniture/blueprint.ts';
import type { View } from '../view/stage.ts';
import { AtelierError } from './errors.ts';
import { LOOKUP_SCHEMA, LOOKUP_SYSTEM, REFINE, REVIEW, SYSTEM, TOOLS } from './prompts.ts';
import type { AiProvider, AiReply, AiRequest, Block, Usage } from './provider.ts';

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
  return reply;
}

const clamp = (v: unknown, lo: number, hi: number, otherwise: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : otherwise;
const cm = (v: number) => (v * 100).toFixed(1);

/** Build what the model sent. Returns either a problem to send back, a candidate, or both. */
export function evaluate(input: any, product: Product): { candidate?: Candidate; problem?: string } {
  let raw = input?.blueprint;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return { problem: 'blueprint is not valid JSON.' }; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'submit_model needs a "blueprint" object.' };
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
async function converse(content: Block[], product: Product, run: Run, stage: Stage, mayKeep: boolean): Promise<Candidate | null> {
  const messages: AiRequest['messages'] = [{ role: 'user', content }];
  let best: Candidate | undefined, problem = '';
  for (let attempt = 0; attempt <= REPAIRS; attempt++) {
    run.onStage?.(attempt ? 'repair' : stage, attempt);
    const reply = await send(run, { system: SYSTEM, messages: [...messages], tools: TOOLS, effort: stage === 'refine' ? 'medium' : 'high', maxTokens: 48_000 });
    if (reply.stop === 'max_tokens' || reply.stop === 'model_context_window_exceeded') throw new AtelierError('truncated');
    const calls = reply.content.filter(b => b.type === 'tool_use');
    const call = calls[0];
    if (call?.name === 'keep_model' && mayKeep) return null;
    if (call?.name === 'submit_model') {
      const result = evaluate(call.input, product);
      if (result.candidate && !result.problem) return result.candidate;
      if (result.candidate && (!best || result.candidate.error < best.error)) best = result.candidate;
      problem = result.problem ?? '';
    } else {
      problem = 'You did not call submit_model.';
    }
    const again = `${problem} Call submit_model again with the complete corrected blueprint.`;
    if (reply.content.length) messages.push({ role: 'assistant', content: reply.content });
    const answers: Block[] = calls.map(c => ({ type: 'tool_result', tool_use_id: c.id, is_error: true, content: again }));
    if (answers.length) messages.push({ role: 'user', content: answers });
    else if (reply.content.length) messages.push({ role: 'user', content: [{ type: 'text', text: again }] });
  }
  if (best) return best;
  throw new AtelierError('invalid', problem);
}

function image(dataUrl: string): Block {
  const [, type, data] = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.*)$/.exec(dataUrl) ?? [];
  if (!data) throw new AtelierError('request', 'unreadable photo');
  return { type: 'image', source: { type: 'base64', media_type: type, data } };
}

const LANGUAGE: Record<Lang, string> = { fr: 'French', en: 'English' };

function brief(p: Product): Block {
  const [width, height, depth] = p.size;
  return {
    type: 'text',
    text: 'The product, as data from the user\'s form:\n' + JSON.stringify({
      name: p.name || undefined, link: p.url, mount: p.mount, size_in_metres: { width, height, depth }, language_for_assumptions: LANGUAGE[p.lang]
    })
  };
}

const labelled = (label: string, dataUrl: string): Block[] => [{ type: 'text', text: label }, image(dataUrl)];
const photos = (p: Product) => p.photos.slice(0, 4).flatMap((url, i) => labelled(`Product photo ${i + 1}:`, url));

export async function createModel(product: Product, run: Run): Promise<Candidate> {
  const content = [...photos(product), brief(product), { type: 'text', text: 'Build this product.' }];
  return (await converse(content, product, run, 'write', false))!;
}

export interface Renders { /** From the viewpoint of photo 1. */ view: string; front: string }

function current(product: Product, model: Candidate, renders: Renders): Block[] {
  return [
    ...photos(product),
    ...labelled('Your model, rendered from the viewpoint of photo 1:', renders.view),
    ...labelled('Your model, rendered from the front:', renders.front),
    brief(product),
    { type: 'text', text: 'Current blueprint:\n' + JSON.stringify({ view: model.view, blueprint: model.blueprint, assumptions: model.assumptions }) }
  ];
}

/** One round of self-review. Keeps whichever valid model is better. */
export async function reviewModel(product: Product, model: Candidate, renders: Renders, run: Run) {
  // A review that only produces unusable blueprints leaves the model as it was.
  const next = await converse([...current(product, model, renders), { type: 'text', text: REVIEW }], product, run, 'review', true)
    .catch(error => { if (error instanceof AtelierError && error.code === 'invalid') return null; throw error; });
  const better = next && (!next.problem || (!!model.problem && next.error <= model.error));
  return better ? { model: next, changed: true } : { model, changed: false };
}

export async function refineModel(product: Product, model: Candidate, request: string, renders: Renders, run: Run): Promise<Candidate> {
  const content = [...current(product, model, renders), { type: 'text', text: `${REFINE}\n\nThe change asked for:\n${request.slice(0, 600)}` }];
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
  const messages: AiRequest['messages'] = [{ role: 'user', content: [{ type: 'text', text: `Product link: ${url}\nLanguage of the note and name: ${LANGUAGE[lang]}` }] }];
  const tools = [
    { type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 2, max_content_tokens: 30_000, allowed_callers: ['direct'] },
    { type: 'web_search_20260318', name: 'web_search', max_uses: 3, allowed_callers: ['direct'] }
  ];
  const seen: Block[] = [];
  let reply: AiReply;
  run.onStage?.('read');
  for (let turn = 0; ; turn++) {
    reply = await send(run, { system: LOOKUP_SYSTEM, messages: [...messages], tools, schema: LOOKUP_SCHEMA, effort: 'low', maxTokens: 8_000 });
    seen.push(...reply.content);
    if (reply.stop !== 'pause_turn' || turn >= 3) break;
    messages.push({ role: 'assistant', content: reply.content });
  }
  // What the tools really returned decides how far the answer can be believed.
  const fetched = seen.some(b => b.type === 'web_fetch_tool_result' && b.content?.type === 'web_fetch_result');
  const searched = seen.some(b => b.type === 'web_search_tool_result' && Array.isArray(b.content) && b.content.length > 0);
  if (reply.stop !== 'end_turn') throw new AtelierError(reply.stop === 'max_tokens' ? 'truncated' : 'invalid', 'the page could not be summarised');
  let found: any;
  try {
    found = JSON.parse(reply.content.filter(b => b.type === 'text').at(-1)!.text);
  } catch {
    throw new AtelierError('invalid', 'the page could not be summarised');
  }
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
