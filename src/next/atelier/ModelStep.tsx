import { useState } from 'react';
import { TOLERANCE, type Candidate, type Stage } from './ai/pipeline.ts';
import type { Form } from './form.ts';
import { sizeInMetres } from './form.ts';
import type { Strings } from './strings.ts';
import { Viewer } from './Viewer.tsx';

export interface Version { candidate: Candidate; label: string }
export interface Job { stage: Stage; repair: number; characters: number; seconds: number; model?: string }

interface Props {
  t: Strings; locale: string; form: Form; versions: Version[]; index: number; job: Job | null;
  hasKey: boolean; example: boolean; editing: boolean; notice: string;
  onCancel(): void;
  onSelect(index: number): void;
  onCorrect(request: string): Promise<boolean>;
  onEdit(): void;
  onAdd(): void;
}

export function Progress({ t, locale, job, onCancel }: { t: Strings; locale: string; job: Job; onCancel(): void }) {
  return (
    <div className="atelier-progress">
      <span className="atelier-spinner" aria-hidden="true" />
      <div role="status">
        <p>{t.stage[job.stage]}</p>
        <p className="atelier-hint" aria-live="off">
          {job.model && `${t.using} ${job.model} · `}{job.seconds} s{job.characters > 0 && ` · ${t.received(job.characters.toLocaleString(locale))}`}. {t.long}
        </p>
      </div>
      <button type="button" className="atelier-button atelier-quiet" onClick={onCancel}>{t.cancel}</button>
    </div>
  );
}

export function ModelStep({ t, locale, form, versions, index, job, hasKey, example, editing, notice, onCancel, onSelect, onCorrect, onEdit, onAdd }: Props) {
  const [request, setRequest] = useState('');
  const [shown, setShown] = useState(0);
  const candidate = versions[index]?.candidate;
  const photo = form.photos[Math.min(shown, form.photos.length - 1)];
  const size = sizeInMetres(form) ?? candidate?.blueprint.size;
  const off = !!candidate && !!size && candidate.measured.some((v, i) => Math.abs(v - size[i]) > TOLERANCE);
  const dims = (v: readonly number[]) => v.map(n => (Math.round(n * 1000) / 10).toLocaleString(locale)).join(' × ') + ' cm';

  const correct = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = request.trim();
    if (!text || job || !hasKey) return;
    if (await onCorrect(text)) setRequest('');
  };

  return (
    <div className="atelier-model">
      {job && <Progress t={t} locale={locale} job={job} onCancel={onCancel} />}
      <p className="atelier-note" role="status">{notice}</p>

      <div className="atelier-compare">
        {photo && <figure className="atelier-card">
          <figcaption>{t.yourPhoto}</figcaption>
          <img className="atelier-photo" src={photo.full} alt={t.yourPhoto} />
          {form.photos.length > 1 && (
            <div className="atelier-row">
              {form.photos.map((p, i) => (
                <button key={p.id} type="button" className="atelier-pick" aria-pressed={p === photo} aria-label={`${t.photo} ${i + 1}`} onClick={() => setShown(i)}>
                  <img src={p.thumb} alt="" />
                </button>
              ))}
            </div>
          )}
        </figure>}
        <figure className="atelier-card">
          <figcaption>{t.yourModel} {example && <em className="atelier-badge">{t.example}</em>}</figcaption>
          {candidate ? <Viewer blueprint={candidate.blueprint} view={candidate.view} t={t} />
            : <div className="atelier-photo atelier-empty">{job ? <span className="atelier-spinner" aria-hidden="true" /> : "—"}</div>}
        </figure>
      </div>

      {candidate && size && (
        <>
          {candidate.problem && <p className="atelier-warning">{t.problem}</p>}
          <p className={off ? 'atelier-warning' : 'atelier-ok'}>
            {off ? `${t.sizeOff}. ${t.modelSize}${t.colon}${dims(candidate.measured)} · ${t.sheetSize}${t.colon}${dims(size)}` : `✓ ${t.sizeOk}${t.colon}${dims(size)}`}
          </p>

          {versions.length > 1 && (
            <section className="atelier-versions" aria-label={t.versions}>
              <div className="atelier-row">
                {versions.map((v, i) => (
                  <button key={i} type="button" className="atelier-chip" aria-pressed={i === index} disabled={!!job} onClick={() => onSelect(i)}>
                    {i + 1}. {v.label}
                  </button>
                ))}
              </div>
              <button type="button" className="atelier-button atelier-quiet" disabled={!!job || index === 0} onClick={() => onSelect(index - 1)}>↶ {t.undo}</button>
            </section>
          )}

          <form className="atelier-card" onSubmit={correct}>
            <label className="atelier-field">
              <span>{t.ask}</span>
              <span className="atelier-ask">
                <input value={request} maxLength={600} onChange={e => setRequest(e.target.value)} placeholder={t.askPlaceholder} disabled={!hasKey} />
                <button type="submit" className="atelier-button" disabled={!hasKey || !!job || !request.trim()}>{t.send}</button>
              </span>
            </label>
            {hasKey ? (
              <div className="atelier-row">
                {t.ideas.map(idea => <button key={idea} type="button" className="atelier-chip" onClick={() => setRequest(idea)}>{idea}</button>)}
              </div>
            ) : <p className="atelier-hint">{t.askNeedsKey}</p>}
          </form>

          {candidate.assumptions.length > 0 && (
            <section className="atelier-card">
              <h3>{t.assumptions}</h3>
              <ul className="atelier-assumptions">{candidate.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
            </section>
          )}
        </>
      )}

      <div className="atelier-actions">
        <button type="button" className="atelier-button atelier-quiet" onClick={onEdit}>{t.edit}</button>
        <button type="button" className="atelier-button atelier-primary" disabled={!candidate} onClick={onAdd}>{editing ? t.save : t.add}</button>
      </div>
    </div>
  );
}
