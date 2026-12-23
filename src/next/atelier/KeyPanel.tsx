import { useState } from 'react';
import { BEST, QUICK, type ModelId } from './ai/models.ts';
import type { Strings } from './strings.ts';

interface Props {
  t: Strings; hasKey: boolean; model: ModelId;
  /** False when the browser would not keep the key. */ onKey(key: string): boolean;
  onModel(model: ModelId): void;
  onSaved(): void;
}

export function KeyPanel({ t, hasKey, model, onKey, onModel, onSaved }: Props) {
  const [typed, setTyped] = useState('');
  const [failed, setFailed] = useState(false);
  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!typed.trim()) return;
    const ok = onKey(typed.trim());
    setFailed(!ok);
    if (!ok) return;
    setTyped('');
    onSaved();
  };
  return (
    <form className="atelier-card atelier-key" id="atelier-key" onSubmit={save} autoComplete="off">
      <h3>{t.settings}</h3>
      <label className="atelier-field">
        <span>{t.keyLabel}</span>
        <input type="password" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" spellCheck={false}
          placeholder={hasKey ? '••••••••' : ''} />
      </label>
      <p className="atelier-hint">{t.keyWhere} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a></p>
      <p className="atelier-hint">{t.keyHelp}</p>
      <div className="atelier-row">
        <button type="submit" className="atelier-button" disabled={!typed.trim()}>{t.saveKey}</button>
        {hasKey && <button type="button" className="atelier-button atelier-quiet" onClick={() => { setFailed(!onKey('')); setTyped(''); }}>{t.removeKey}</button>}
      </div>
      <p className="atelier-hint" role="status">{failed ? t.keyFailed : hasKey ? t.keySaved : ''}</p>
      <fieldset className="atelier-segment">
        <legend>{t.quality}</legend>
        {([[QUICK, t.quick], [BEST, t.best]] as const).map(([id, label]) => (
          <label key={id}>
            <input type="radio" name="atelier-model" checked={model === id} onChange={() => onModel(id)} />
            <span title={id}>{label}</span>
          </label>
        ))}
      </fieldset>
      <p className="atelier-hint">{t.qualityHelp}</p>
    </form>
  );
}
