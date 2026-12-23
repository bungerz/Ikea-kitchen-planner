import { useEffect, useRef, useState } from 'react';
import type { AddFurnitureProps, FurniturePiece } from '../contracts.ts';
import { buildBlueprint, type Blueprint } from '../furniture/blueprint.ts';
import { AtelierError, type ErrorCode } from './ai/errors.ts';
import { forgetSpent, withFallback } from './ai/fallback.ts';
import { geminiProvider } from './ai/gemini.ts';
import { readKey, writeKey } from './ai/key.ts';
import { cost, loadModel, modelName, saveModel, type ModelId } from './ai/models.ts';
import { cleanUrl, createModel, lookupProduct, refineModel, reviewModel, type Candidate, type Product, type Run, type Stage } from './ai/pipeline.ts';
import { EXAMPLES } from './examples.ts';
import { applyLookup, EMPTY, priceOf, sizeInMetres, type Form } from './form.ts';
import { KeyPanel } from './KeyPanel.tsx';
import { ModelStep, Progress, type Job, type Version } from './ModelStep.tsx';
import { ProductStep } from './ProductStep.tsx';
import { STRINGS } from './strings.ts';
import { renderForReview } from './view/render.ts';
import './atelier.css';

/* "Ajouter un meuble": photos and a few figures in, a priced 3D piece out. */

interface History { list: Version[]; index: number }
type Retry = { kind: 'create' } | { kind: 'lookup' } | { kind: 'review' } | { kind: 'refine'; request: string };
interface Failure { code: ErrorCode | 'broken'; detail: string; retry: Retry }

const id = () => globalThis.crypto?.randomUUID?.() ?? `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** A blueprint that is already made, as the only version. */
function ready(blueprint: Blueprint, label: string): History {
  const { measured, error } = buildBlueprint(blueprint, {}, { occlusion: false });
  const view = { azimuth: 24, elevation: blueprint.mount === 'ceiling' ? 4 : 16 };
  return { list: [{ label, candidate: { blueprint, assumptions: [], view, measured, error } }], index: 0 };
}

const figure = (v: number, locale: string) => v.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 1 });

function formFor(piece: FurniturePiece, locale: string): Form {
  const [width, height, depth] = piece.blueprint.size.map(v => figure(v * 100, locale));
  return {
    ...EMPTY, name: piece.name, url: piece.url ?? '', price: piece.price === null ? '' : piece.price.toLocaleString(locale, { useGrouping: false }),
    width, height, depth, mount: piece.blueprint.mount, photos: piece.photo ? [{ id: 0, full: piece.photo, thumb: piece.photo }] : []
  };
}

export default function AddFurniture({ lang, piece, onAdd, onClose }: AddFurnitureProps) {
  const t = STRINGS[lang], locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const [form, setForm] = useState<Form>(() => piece ? formFor(piece, locale) : EMPTY);
  const [history, setHistory] = useState<History>(() => piece ? safeReady(piece.blueprint, t.first) : { list: [], index: 0 });
  const [step, setStep] = useState<'product' | 'model'>(piece ? 'model' : 'product');
  const [example, setExample] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState('');
  const [linkNote, setLinkNote] = useState('');
  const [key, setKey] = useState(readKey);
  const [keyOpen, setKeyOpen] = useState(false);
  const [model, setModel] = useState<ModelId>(loadModel);
  const [spent, setSpent] = useState({ tokens: 0, cost: 0, unknown: false });

  const controller = useRef<AbortController | null>(null);
  const latest = useRef(form);
  latest.current = form;
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => { heading.current?.focus(); }, [step]);
  useEffect(() => { if (keyOpen) root.current?.querySelector<HTMLInputElement>('#atelier-key input')?.focus(); }, [keyOpen]);

  /** Run one cancellable piece of work with progress and errors. True when it finished. */
  async function work(first: Stage, retry: Retry, task: (run: Run) => Promise<void>) {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setFailure(null);
    setNotice('');
    const started = Date.now();
    setJob({ stage: first, repair: 0, characters: 0, seconds: 0 });
    const timer = setInterval(() => setJob(j => j && { ...j, seconds: Math.round((Date.now() - started) / 1000) }), 1000);
    let painted = 0;
    const run: Run = {
      provider: withFallback(geminiProvider(key), used => setJob(j => j && { ...j, model: modelName(used), characters: 0 })), model, signal: mine.signal,
      onStage: (stage, repair = 0) => setJob(j => j && { ...j, stage, repair, characters: 0 }),
      onProgress: characters => {
        if (Date.now() - painted < 300) return;
        painted = Date.now();
        setJob(j => j && { ...j, characters });
      },
      onUsage: (usage, served) => setSpent(s => {
        const price = cost(usage, served);
        return {
          tokens: s.tokens + usage.input + usage.output + usage.cached,
          cost: s.cost + (price ?? 0), unknown: s.unknown || price === null
        };
      })
    };
    try {
      await task(run);
      return true;
    } catch (error) {
      if (controller.current !== mine) return false;
      if (mine.signal.aborted) setNotice(t.cancelled);
      else setFailure(error instanceof AtelierError ? { code: error.code, detail: error.detail, retry } : { code: 'broken', detail: '', retry });
      return false;
    } finally {
      clearInterval(timer);
      if (controller.current === mine) {
        controller.current = null;
        setJob(null);
      }
    }
  }

  const keep = (candidate: Candidate, label: string) => setHistory(h => ({ list: [...h.list, { candidate, label }], index: h.list.length }));

  function product(fallback?: Blueprint): Product {
    const f = latest.current;
    return {
      name: f.name.trim() || fallback?.name || '', url: cleanUrl(f.url) ?? undefined, mount: f.mount,
      size: sizeInMetres(f) ?? fallback!.size, lang,
      // A stored piece may carry a link rather than the picture itself.
      photos: f.photos.map(p => p.full).filter(url => url.startsWith('data:image/'))
    };
  }

  async function review(subject: Product, candidate: Candidate, run: Run) {
    run.onStage?.('render');
    const renders = await renderForReview(candidate.blueprint, candidate.view);
    run.signal?.throwIfAborted();
    const result = await reviewModel(subject, candidate, renders, run);
    if (result.changed) keep(result.model, t.reviewed);
    else setNotice(t.kept);
  }

  async function create() {
    const subject = product();
    setStep('model');
    setExample(false);
    setHistory({ list: [], index: 0 });
    let first: Candidate | undefined;
    const done = await work('write', { kind: 'create' }, async run => {
      first = await createModel(subject, run);
      keep(first, t.first);
    });
    // A failed comparison must not lose the model already made.
    const made = first;
    if (done && made) await work('render', { kind: 'review' }, run => review(subject, made, run));
  }

  function reviewAgain() {
    const candidate = history.list[history.index]?.candidate;
    if (candidate) void work('render', { kind: 'review' }, run => review(product(candidate.blueprint), candidate, run));
  }

  async function correct(request: string) {
    const base = history.list[history.index]?.candidate;
    if (!base) return false;
    return work('render', { kind: 'refine', request }, async run => {
      const renders = await renderForReview(base.blueprint, base.view);
      run.signal?.throwIfAborted();
      const next = await refineModel(product(base.blueprint), base, request, renders, run);
      keep(next, `${t.correction}${t.colon}${request.length > 28 ? request.slice(0, 27) + '…' : request}`);
    });
  }

  function readLink() {
    const url = cleanUrl(form.url);
    if (!url) { setLinkNote(t.badLink); return; }
    setLinkNote('');
    void work('read', { kind: 'lookup' }, async run => {
      const found = await lookupProduct(url, lang, run);
      const format = (v: number) => figure(v, locale);
      const { count } = applyLookup(latest.current, found, format);
      setForm(f => applyLookup(f, found, format).form);
      const main = found.from === 'search' ? t.fromSearch : found.blocked ? t.blocked : count ? t.found(count) : t.foundNothing;
      setLinkNote([main, found.note].filter(Boolean).join(' '));
    });
  }

  function retry(what: Retry) {
    if (what.kind === 'create') void create();
    else if (what.kind === 'lookup') readLink();
    else if (what.kind === 'review') reviewAgain();
    else void correct(what.request);
  }

  const cancel = () => {
    const nothing = step === 'model' && !history.list.length;
    controller.current?.abort();
    if (nothing) setStep('product');
  };
  const show = (next: 'product' | 'model') => {
    controller.current?.abort();
    setFailure(null);
    setStep(next);
  };

  function loadExample(exampleId: string) {
    const found = EXAMPLES.find(e => e.id === exampleId)!;
    const name = `${t.examplePrefix}${t.colon}${found.label[lang]}`;
    const blueprint = { ...found.blueprint, name };
    setForm(formFor({ id: '', name, price: null, blueprint, createdAt: '' }, locale));
    setHistory(ready(blueprint, t.first));
    setExample(true);
    setNotice('');
    setFailure(null);
    setStep('model');
  }

  function add() {
    const candidate = history.list[history.index]?.candidate;
    if (!candidate) return;
    const typed = (form.name.trim() || candidate.blueprint.name).slice(0, 120);
    const name = typed.charAt(0).toUpperCase() + typed.slice(1);
    controller.current?.abort();
    onAdd({
      id: piece?.id ?? id(), name, brand: piece?.brand, url: cleanUrl(form.url) ?? undefined, price: priceOf(form),
      blueprint: { ...candidate.blueprint, name }, photo: form.photos[0]?.thumb, createdAt: piece?.createdAt ?? new Date().toISOString()
    });
  }

  const money = spent.unknown ? null : new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(spent.cost);

  // A photo dropped beside its target must not make the browser open it and leave the planner.
  const keepHere = (event: React.DragEvent) => {
    const { types } = event.dataTransfer;
    if (types.includes('Files') || (types.includes('text/uri-list') && !(event.target instanceof HTMLInputElement))) event.preventDefault();
  };

  return (
    <section ref={root} className="atelier" lang={lang} aria-labelledby="atelier-title" onDragOver={keepHere} onDrop={keepHere}>
      <header className="atelier-head">
        <h2 id="atelier-title" ref={heading} tabIndex={-1}>{piece ? t.editTitle : t.title}</h2>
        <div className="atelier-head-actions">
          <button type="button" className="atelier-button atelier-quiet" aria-expanded={keyOpen} aria-controls="atelier-key" onClick={() => setKeyOpen(o => !o)}>{t.settings}</button>
          <button type="button" className="atelier-close" aria-label={t.close} onClick={() => { controller.current?.abort(); onClose(); }}>×</button>
        </div>
      </header>
      <ol className="atelier-steps" aria-label={t.steps}>
        <li aria-current={step === 'product' ? 'step' : undefined}>1. {t.product}</li>
        <li aria-current={step === 'model' ? 'step' : undefined}>2. {t.model}</li>
      </ol>

      {keyOpen && (
        <KeyPanel t={t} onSaved={() => setKeyOpen(false)} hasKey={!!key} model={model}
          onKey={value => { const ok = writeKey(value); if (ok) { forgetSpent(); setKey(readKey()); setFailure(null); } return ok; }}
          onModel={m => { setModel(m); saveModel(m); forgetSpent(); }} />
      )}

      {failure && (
        <div className="atelier-failure" role="alert">
          <p>{failure.retry.kind === 'review' ? `${t.reviewFailed} ` : ''}{failure.code === 'broken' ? t.broken : t.errors[failure.code]}</p>
          {failure.detail && <p className="atelier-hint">{t.detail}{t.colon}{failure.detail}</p>}
          <button type="button" className="atelier-button" disabled={!!job || !key} onClick={() => retry(failure.retry)}>{t.retry}</button>
        </div>
      )}

      {step === 'product' ? (
        <>
          {job && <Progress t={t} locale={locale} job={job} onCancel={cancel} />}
          <p className="atelier-note" role="status">{notice}</p>
          <ProductStep t={t} lang={lang} form={form} hasKey={!!key} busy={!!job} hasModel={!!history.list.length} linkNote={linkNote}
            onChange={setForm} onReadLink={readLink} onCreate={create} onShowModel={() => show('model')}
            onExample={loadExample} onAddKey={() => setKeyOpen(true)} />
        </>
      ) : (
        <ModelStep t={t} locale={locale} form={form} versions={history.list} index={history.index} job={job} notice={notice}
          hasKey={!!key} example={example} editing={!!piece}
          onCancel={cancel} onSelect={index => { setNotice(''); setHistory(h => ({ ...h, index })); }} onCorrect={correct}
          onEdit={() => show('product')} onAdd={add} />
      )}

      {spent.tokens > 0 && <p className="atelier-usage">{t.usage(money, spent.tokens.toLocaleString(locale))}</p>}
    </section>
  );
}

/** A stored piece that no longer builds opens on the form, so it can be made again. */
function safeReady(blueprint: Blueprint, label: string): History {
  try { return ready(blueprint, label); } catch { return { list: [], index: 0 }; }
}
