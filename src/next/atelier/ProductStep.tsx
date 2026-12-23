import { useEffect, useRef, useState } from 'react';
import { EXAMPLES } from './examples.ts';
import { parseCm, parsePrice } from './fields.ts';
import { type Field, type Form, missing } from './form.ts';
import type { Lang } from '../contracts.ts';
import { readPhoto } from './images.ts';
import type { Strings } from './strings.ts';

interface Props {
  t: Strings; lang: Lang; form: Form; hasKey: boolean; busy: boolean; hasModel: boolean;
  /** What the last reading of a link found. */ linkNote: string;
  onChange(update: (form: Form) => Form): void;
  onReadLink(): void;
  onCreate(): void;
  onShowModel(): void;
  onExample(id: string): void;
  onAddKey(): void;
}

export function ProductStep({ t, lang, form, hasKey, busy, hasModel, linkNote, onChange, onReadLink, onCreate, onShowModel, onExample, onAddKey }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLFormElement>(null);
  const [photoError, setPhotoError] = useState('');
  const [over, setOver] = useState(false);
  const [asked, setAsked] = useState(false);

  const count = useRef(form.photos.length);
  count.current = form.photos.length;
  const addFiles = useRef((_files: Iterable<Blob>) => {});
  addFiles.current = async files => {
    setPhotoError('');
    for (const blob of files) {
      if (count.current >= 4) { setPhotoError(t.tooMany); return; }
      try {
        const photo = await readPhoto(blob);
        count.current++;
        onChange(f => f.photos.length >= 4 ? f : { ...f, photos: [...f.photos, photo] });
      } catch {
        setPhotoError(t.unreadable);
      }
    }
  };

  useEffect(() => {
    // A pasted screenshot goes to the photos wherever the focus is.
    const paste = (event: ClipboardEvent) => {
      const images = [...event.clipboardData?.items ?? []].filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile()!);
      if (!images.length) return;
      event.preventDefault();
      addFiles.current(images);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, []);

  const set = (key: 'name' | 'url' | 'price' | 'width' | 'height' | 'depth' | 'mount', value: string) =>
    onChange(f => ({ ...f, [key]: value, unchecked: f.unchecked.filter(u => u !== key) }));
  const toCheck = (field: Field) => form.unchecked.includes(field) && <em className="atelier-badge">{t.toCheck}</em>;
  const lacking = missing(form);
  const priceBad = !!form.price.trim() && parsePrice(form.price) === null;
  const labels = { photo: t.missingPhoto, width: t.width.toLowerCase(), height: t.height.toLowerCase(), depth: t.depth.toLowerCase() };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setAsked(true);
    if (!hasKey) { onAddKey(); return; }
    if (lacking.length || priceBad) {
      const first = lacking[0] ?? 'price';
      root.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    onCreate();
  };

  return (
    <form ref={root} className="atelier-product" onSubmit={submit} noValidate>
      {!hasKey && (
        <div className="atelier-banner">
          <p>{t.needKey}</p>
          <button type="button" className="atelier-button" onClick={onAddKey}>{t.addKey}</button>
          <p>{t.tryExample}</p>
          <div className="atelier-row">
            {EXAMPLES.map(e => (
              <button key={e.id} type="button" className="atelier-chip" onClick={() => onExample(e.id)}>
                {e.label[lang]} <em className="atelier-badge">{t.example}</em>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="atelier-columns">
        <section className="atelier-card">
          <h3>{t.photos}</h3>
          <div className="atelier-drop" data-over={over || undefined}
            onDragOver={e => { e.preventDefault(); setOver(true); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
            onDrop={e => { e.preventDefault(); setOver(false); addFiles.current([...e.dataTransfer.files]); }}>
            {form.photos.length > 0 && (
              <ul className="atelier-thumbs">
                {form.photos.map((p, i) => (
                  <li key={p.id}>
                    <img src={p.thumb} alt={`${t.photo} ${i + 1}`} />
                    <button type="button" aria-label={`${t.removePhoto} ${i + 1}`}
                      onClick={() => { setPhotoError(''); onChange(f => ({ ...f, photos: f.photos.filter(q => q.id !== p.id) })); }}>×</button>
                  </li>
                ))}
              </ul>
            )}
            <p className="atelier-hint">{over ? t.dropHere : t.photosHelp}</p>
            {form.photos.length < 4 && (
              <button type="button" className="atelier-button atelier-quiet" data-field="photo" onClick={() => file.current?.click()}>{t.choose}</button>
            )}
            <input ref={file} type="file" accept="image/*" multiple hidden
              onChange={e => { addFiles.current([...e.target.files ?? []]); e.target.value = ''; }} />
          </div>
          <p className="atelier-error-text" role="alert">{photoError}</p>

          <label className="atelier-field">
            <span>{t.link}</span>
            <input type="url" inputMode="url" value={form.url} onChange={e => set('url', e.target.value)} placeholder="https://" />
          </label>
          <button type="button" className="atelier-button atelier-quiet" disabled={!hasKey || busy || !form.url.trim()} onClick={onReadLink}>{t.readLink}</button>
          <p className="atelier-note" role="status">{linkNote}</p>
        </section>

        <section className="atelier-card">
          <label className="atelier-field">
            <span>{t.name} {toCheck('name')}</span>
            <input value={form.name} maxLength={120} onChange={e => set('name', e.target.value)} placeholder={t.namePlaceholder} />
          </label>
          <label className="atelier-field">
            <span>{t.price} {toCheck('price')}</span>
            <input data-field="price" inputMode="decimal" value={form.price} onChange={e => set('price', e.target.value)} aria-invalid={priceBad} />
            <small className={priceBad ? 'atelier-error-text' : 'atelier-hint'}>{priceBad ? t.badNumber : t.priceHelp}</small>
          </label>
          <fieldset className="atelier-size">
            <legend>{t.sizeHelp}</legend>
            {(['width', 'height', 'depth'] as const).map(key => (
              <label className="atelier-field" key={key}>
                <span>{t[key]}</span>
                <span className="atelier-unit">
                  <input data-field={key} inputMode="decimal" value={form[key]} onChange={e => set(key, e.target.value)}
                    data-unchecked={form.unchecked.includes(key) || undefined}
                    aria-invalid={(!!form[key].trim() || asked) && parseCm(form[key]) === null} aria-required="true" />
                  <i>cm</i>
                </span>
                {toCheck(key)}
              </label>
            ))}
          </fieldset>
          <fieldset className="atelier-segment">
            <legend>{t.mount} {toCheck('mount')}</legend>
            {(['floor', 'ceiling'] as const).map(mount => (
              <label key={mount}>
                <input type="radio" name="atelier-mount" checked={form.mount === mount} onChange={() => set('mount', mount)} />
                <span>{t[mount]}</span>
              </label>
            ))}
          </fieldset>
        </section>
      </div>
      <div className="atelier-actions">
        {asked && hasKey && lacking.length > 0 && <p className="atelier-error-text" role="alert">{t.missing} {lacking.map(k => labels[k]).join(', ')}.</p>}
        {hasModel && <button type="button" className="atelier-button atelier-quiet" onClick={onShowModel}>{t.backToModel}</button>}
        <button type="submit" className="atelier-button atelier-primary" disabled={busy}>{hasModel ? t.recreate : t.create}</button>
      </div>
    </form>
  );
}
