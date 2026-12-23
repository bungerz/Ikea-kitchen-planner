import { useMemo, useRef, useState } from 'react';
import { takeChoice } from '../../store/commands';
import { shoppingList } from '../../store/shopping';
import type { Command } from '../../store/store';
import type { AppState, Label } from '../../store/types';
import { differences, same, suggestName } from '../../versions/differences';
import type { LibrarySnapshot, Version } from '../../versions/library';
import { useLang } from '../i18n';

export type VersionActions = {
  act(command: Command): void;
  save(name: string): Promise<boolean>;
  open(version: Version): void;
  rename(id: string, name: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  download(): void;
  load(file: File): Promise<void>;
};

/** The project as it would be with this version open. */
const seenAs = (state: AppState, v: Version): AppState =>
  ({ ...state, design: v.design, project: { ...state.project, pieces: { ...v.pieces, ...state.project.pieces } } });

export function VersionsPanel({ state, versions, status, past, actions }: {
  state: AppState; versions: Version[]; status: LibrarySnapshot['status']; past: Label[]; actions: VersionActions;
}) {
  const { lang, tr, money } = useLang();
  const file = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const { design, openVersion, project } = state;

  const current = versions.find(v => v.id === openVersion);
  const total = useMemo(() => shoppingList(state).totalEur, [design, project, lang]);
  const totals = useMemo(() => new Map(versions.map(v => [v.id, shoppingList(seenAs(state, v)).totalEur])), [versions, project, lang]);
  const changes = useMemo(() => current ? differences(current.design, design, seenAs(state, current)) : [], [current, design, project]);
  const changed = !current || !same(current.design, design);
  const suggestion = suggestName(changes, versions.length)[lang];

  const save = async () => {
    if (busy) return false;
    setBusy(true);
    const done = await actions.save(typed.trim() || suggestion);
    setBusy(false);
    if (done) setTyped('');
    return done;
  };

  return (
    <>
      <h2>Versions</h2>
      {status === 'unavailable' && <p className="warning">{tr('Ce navigateur ne permet pas de garder des versions, par exemple en navigation privée.',
        'This browser cannot keep versions, for example in private browsing.')}</p>}

      <section className="draft">
        <h3>{tr('Le plan actuel', 'The current plan')} <span>{money(total)}</span></h3>
        {current && <p>{changed ? tr('Repart de « ', 'Continues from “') : tr('Identique à « ', 'Same as “')}{current.name}{tr(' »', '”')}</p>}
        {!versions.length && <p>{tr('Enregistrez une version quand une idée vous plaît. Vous pourrez continuer à changer le plan, puis revenir à celle que vous préférez.',
          'Save a version when you like an idea. You can keep changing the plan, then go back to the one you prefer.')}</p>}
        {changed && changes.length > 0 && (
          <ul className="changes">
            {changes.slice(0, 6).map(c => <li key={c.key}>{c.label[lang]}</li>)}
            {changes.length > 6 && <li>{tr(`et ${changes.length - 6} autres changements`, `and ${changes.length - 6} more changes`)}</li>}
          </ul>
        )}
        {changed && status === 'ready' && (
          <form onSubmit={e => { e.preventDefault(); void save(); }}>
            <label className="field">
              <span>{tr('Nom de la version', 'Version name')}</span>
              <input value={typed} maxLength={120} placeholder={suggestion} onChange={e => setTyped(e.target.value)} />
            </label>
            <button className="primary wide" disabled={busy}>{tr('Enregistrer cette version', 'Save this version')}</button>
          </form>
        )}
      </section>

      {versions.length > 0 && (
        <section className="group">
          <h3>{tr('Vos versions', 'Your versions')}</h3>
          <ol className="versions">
            {versions.map((v, i) => (
              <Card key={v.id} version={v} state={state} total={totals.get(v.id) ?? 0} gap={(totals.get(v.id) ?? 0) - total}
                open={v === current} changed={changed} save={save} actions={actions}
                // Said only when it does not simply follow the one listed below it.
                from={v.parentId && v.parentId !== versions[i + 1]?.id ? versions.find(p => p.id === v.parentId)?.name : undefined} />
            ))}
          </ol>
        </section>
      )}

      {past.length > 0 && (
        <details className="fold">
          <summary><h3>{tr('Derniers changements', 'Latest changes')}</h3></summary>
          <div><ol className="history" reversed>
            {past.slice(-12).reverse().map((label, i) => <li key={past.length - i}>{label[lang]}</li>)}
          </ol></div>
        </details>
      )}

      <section className="group">
        <h3>{tr('Sur un autre appareil', 'On another device')}</h3>
        <p className="note">{tr('Tout reste dans ce navigateur. Pour continuer ailleurs, enregistrez le projet dans un fichier et ouvrez-le là-bas.',
          'Everything stays in this browser. To continue elsewhere, save the project to a file and open it there.')}</p>
        <div className="row">
          <button onClick={actions.download} disabled={status === 'loading'}>{tr('Enregistrer un fichier', 'Save a file')}</button>
          <button onClick={() => file.current?.click()} disabled={status !== 'ready'}>{tr('Ouvrir un fichier', 'Open a file')}</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) void actions.load(chosen);
          }} />
        </div>
      </section>
    </>
  );
}

function Card({ version, state, total, gap, open, changed, from, save, actions }: {
  version: Version; state: AppState; total: number; gap: number; open: boolean; changed: boolean; from?: string;
  save(): Promise<boolean>; actions: VersionActions;
}) {
  const { lang, tr, money } = useLang();
  const [mode, setMode] = useState<'ask' | 'compare' | 'rename' | 'delete' | null>(null);
  const [name, setName] = useState(version.name);
  const toggle = (next: typeof mode) => setMode(mode === next ? null : next);
  const go = () => { setMode(null); actions.open(version); };
  const list = mode === 'compare' ? differences(state.design, version.design, seenAs(state, version)) : [];
  const date = new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    .format(new Date(version.createdAt));
  const same = open && !changed;

  return (
    <li className={open ? 'version open' : 'version'}>
      {version.thumbnail ? <img src={version.thumbnail} alt="" /> : <span className="blank" />}
      <div>
        <b>{version.name}</b>
        <small>{date} · {money(total)}</small>
        {from && <small>{tr('À partir de « ', 'From “')}{from}{tr(' »', '”')}</small>}
        {open && <em>{changed ? tr('Point de départ du plan actuel', 'Where the current plan started') : tr('Version ouverte', 'Open version')}</em>}
      </div>

      <div className="row">
        {!same && <button className="primary" onClick={() => changed ? toggle('ask') : go()}>
          {open ? tr('Revenir à cette version', 'Go back to this version') : tr('Continuer avec celle-ci', 'Continue with this one')}
        </button>}
        {!same && <button aria-expanded={mode === 'compare'} onClick={() => toggle('compare')}>{tr('Comparer', 'Compare')}</button>}
        <button className="quiet" aria-expanded={mode === 'rename'} onClick={() => { setName(version.name); toggle('rename'); }}>{tr('Renommer', 'Rename')}</button>
        <button className="quiet danger" aria-expanded={mode === 'delete'} onClick={() => toggle('delete')}>{tr('Supprimer', 'Delete')}</button>
      </div>

      {mode === 'ask' && (
        <div className="ask" role="group" aria-label={tr('Changements non enregistrés', 'Unsaved changes')}>
          <p>{tr('Le plan actuel n’est dans aucune version. L’enregistrer d’abord ?', 'The current plan is not in any version. Save it first?')}</p>
          <div className="row">
            <button className="primary" onClick={async () => { if (await save()) go(); }}>{tr('Enregistrer puis ouvrir', 'Save, then open')}</button>
            <button onClick={go}>{tr('Ouvrir sans enregistrer', 'Open without saving')}</button>
          </div>
        </div>
      )}
      {mode === 'compare' && (
        <div className="ask">
          <p>{Math.abs(gap) < .005 ? tr('Même total que le plan actuel.', 'Same total as the current plan.')
            : gap > 0 ? tr(`${money(gap)} de plus que le plan actuel.`, `${money(gap)} more than the current plan.`)
            : tr(`${money(-gap)} de moins que le plan actuel.`, `${money(-gap)} less than the current plan.`)}</p>
          {list.length ? <>
            <p className="note">{tr('Ce qui change si vous l’ouvrez. Vous pouvez aussi prendre un seul choix.', 'What changes if you open it. You can also take a single choice.')}</p>
            <ul className="choices-diff">
              {list.map(d => <li key={d.key}>
                <span>{d.label[lang]}</span>
                <button onClick={() => actions.act(takeChoice(d, version.pieces))}
                  aria-label={tr('Prendre : ', 'Take: ') + d.label[lang]}>{tr('Prendre', 'Take')}</button>
              </li>)}
            </ul>
          </> : <p className="note">{tr('Aucune différence avec le plan actuel.', 'No difference from the current plan.')}</p>}
        </div>
      )}
      {mode === 'rename' && (
        <form className="ask" onSubmit={async e => { e.preventDefault(); if (await actions.rename(version.id, name)) setMode(null); }}>
          <label className="field"><span>{tr('Nom de la version', 'Version name')}</span>
            <input value={name} maxLength={120} autoFocus onChange={e => setName(e.target.value)} /></label>
          <button className="primary" disabled={!name.trim()}>{tr('Renommer', 'Rename')}</button>
        </form>
      )}
      {mode === 'delete' && (
        <div className="ask">
          <p>{tr('Supprimer cette version ? Cela ne peut pas être annulé. Le plan actuel ne change pas.',
            'Delete this version? This cannot be undone. The current plan does not change.')}</p>
          <div className="row">
            <button className="danger" onClick={() => void actions.remove(version.id)}>{tr('Supprimer la version', 'Delete the version')}</button>
            <button onClick={() => setMode(null)}>{tr('Garder', 'Keep')}</button>
          </div>
        </div>
      )}
    </li>
  );
}
