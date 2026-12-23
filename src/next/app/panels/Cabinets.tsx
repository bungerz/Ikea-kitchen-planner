import { useState } from 'react';
import {
  IKEA_LAYOUT, KINDS, KIND_IDS, ROW_IDS, ROW_NAMES, WALL_HEIGHTS, addBay, allowed, bayOf, changeBay, fits, isTall, layoutOf,
  moveBay, partsOf, removeBay, rowOf, spare, warnings, type Bay, type Kind, type Layout, type RowId, type WallHeight
} from '../../kitchen/layout';
import { label, setLayout } from '../../store/commands';
import type { Command } from '../../store/store';
import type { Kitchen, Label } from '../../store/types';
import { useLang } from '../i18n';
import { Fold, Icon } from '../ui';

type Props = { kitchen: Kitchen; act(command: Command): void; bay: string | null; selectBay(id: string | null): void };

/** The cabinets drawn row by row, and what can be done with the one that is tapped. */
export function Cabinets({ kitchen, act, bay: chosen, selectBay }: Props) {
  const { lang, tr } = useLang();
  const [adding, setAdding] = useState<RowId | null>(null);
  const [parts, setParts] = useState(false);
  const layout = layoutOf(kitchen), bay = chosen ? bayOf(layout, chosen) : undefined;
  const change = (next: Layout, what: Label) => act(setLayout(next, what));
  const add = (row: RowId, kind: Kind) => {
    const made = addBay(layout, row, kind);
    if (!made) return;
    const { name } = KINDS[kind];
    change(made.layout, label(name.fr + ' : ajouté', name.en + ': added'));
    setAdding(null);
    selectBay(made.id);
  };
  const cm = (metres: number) => Math.floor(metres * 100 + .05);
  const list = partsOf(layout);

  return (
    <section className="cabinets">
      {bay && <Editor key={bay.id} layout={layout} bay={bay} change={change} close={() => selectBay(null)} />}
      {chosen === 'corner' && <div className="selected">
        <header>
          <h3>{tr('Meuble d’angle', 'Corner cabinet')}</h3>
          <button className="icon" onClick={() => selectBay(null)} aria-label={tr('Fermer', 'Close')}><Icon name="close" /></button>
        </header>
        <p className="note">{tr('Il relie les deux côtés et reste en place. Seul le meuble haut peut changer.',
          'It joins both sides and stays in place. Only the wall unit can change.')}</p>
        <WallChoice value={layout.cornerWall}
          choose={cornerWall => change({ ...layout, cornerWall }, label('Meuble haut d’angle : modifié', 'Corner wall unit: changed'))} />
      </div>}

      {warnings(layout).map(w => <p className="warning" key={w.key}>{w[lang]}</p>)}

      {ROW_IDS.map(row => {
        const free = cm(spare(layout, row));
        const kinds = KIND_IDS.filter(k => addBay(layout, row, k));
        return (
          <div className="run" key={row}>
            <header>
              <h3>{ROW_NAMES[row][lang]}</h3>
              <span>{free > 0 ? tr(`${free} cm libres`, `${free} cm free`) : tr('complet', 'full')}</span>
            </header>
            <div className="elevation">
              {layout[row].map(b => (
                <button key={b.id} aria-pressed={b.id === chosen} style={{ flexGrow: b.w, flexBasis: 0 }}
                  className={isTall(b) ? 'tall' : undefined}
                  aria-label={`${KINDS[b.kind].name[lang]}, ${b.w} cm`}
                  onClick={() => selectBay(b.id === chosen ? null : b.id)}>
                  {row !== 'peninsula' && !isTall(b) && <i className={b.wall ? 'wall' : 'wall none'} style={{ height: b.wall * .3 }} />}
                  <span className="base"><b>{b.w > 30 ? KINDS[b.kind].short[lang] : ''}</b><small>{b.w}</small></span>
                </button>
              ))}
              {free >= 20 && <span className="gap" style={{ flexGrow: free, flexBasis: 0, order: row === 'north' ? -1 : 1 }} />}
              {row === 'east' && (
                <button aria-pressed={chosen === 'corner'} style={{ flexGrow: 60, flexBasis: 0, order: 2 }}
                  aria-label={tr('Meuble d’angle', 'Corner cabinet')} onClick={() => selectBay(chosen === 'corner' ? null : 'corner')}>
                  <i className={layout.cornerWall ? 'wall' : 'wall none'} style={{ height: layout.cornerWall * .3 }} />
                  <span className="base"><b>{tr('Angle', 'Corner')}</b></span>
                </button>
              )}
            </div>
            {free >= 20 && kinds.length > 0 && (adding === row
              ? <div className="row">
                {kinds.map(k => <button key={k} onClick={() => add(row, k)}>{KINDS[k].name[lang]}</button>)}
                <button className="quiet" onClick={() => setAdding(null)}>{tr('Annuler', 'Cancel')}</button>
              </div>
              : <button onClick={() => setAdding(row)}>{tr('Ajouter un meuble', 'Add a cabinet')}</button>)}
          </div>
        );
      })}
      {!bay && chosen !== 'corner' && <p className="note">{tr('Touchez un meuble, ici ou dans la vue 3D, pour le changer. Le carré derrière la colonne four est la gaine technique de l’immeuble.',
        'Tap a cabinet, here or in the 3D view, to change it. The block behind the oven column is the building’s service duct.')}</p>}

      <Fold title={tr('Liste des meubles', 'Cabinet list')} hint={String(list.reduce((n, p) => n + p.count, 0))} open={parts} onToggle={setParts}>
        <ul className="parts">{list.map(p => <li key={p.fr}><span>{p[lang]}</span><b>× {p.count}</b></li>)}</ul>
        <p className="note">{tr('Pour refaire ce plan chez IKEA. Leur conseiller vérifie les mesures avant la commande.',
          'To rebuild this plan at IKEA. Their adviser checks the measurements before you order.')}</p>
      </Fold>
      {kitchen.layout && <button onClick={() => {
        selectBay(null);
        change(IKEA_LAYOUT, label('Retour au plan IKEA', 'Back to the IKEA plan'));
      }}>{tr('Revenir au plan IKEA', 'Back to the IKEA plan')}</button>}
    </section>
  );
}

function WallChoice({ value, choose }: { value: WallHeight; choose(value: WallHeight): void }) {
  const { tr } = useLang();
  return (
    <div className="field">
      <span>{tr('Meuble haut', 'Wall unit')}</span>
      <div className="row">
        {WALL_HEIGHTS.map(h => (
          <button key={h} aria-pressed={h === value} onClick={() => choose(h)}>{h ? `${h} cm` : tr('Aucun', 'None')}</button>
        ))}
      </div>
    </div>
  );
}

function Editor({ layout, bay, change, close }: {
  layout: Layout; bay: Bay; change(next: Layout, what: Label): void; close(): void;
}) {
  const { lang, tr } = useLang();
  const row = rowOf(layout, bay.id)!, { name, widths } = KINDS[bay.kind];
  const at = layout[row].findIndex(b => b.id === bay.id);
  const said = (fr: string, en: string) => label(`${name.fr} : ${fr}`, `${name.en}: ${en}`);
  const kinds = KIND_IDS.filter(k => allowed(layout, row, k, bay.id));
  const left = moveBay(layout, bay.id, -1), right = moveBay(layout, bay.id, 1);
  // Beside a column or the fridge a cabinet needs a side panel or some air.
  const missing = [left, right].filter((l, i) => !fits(l) && at !== (i ? layout[row].length - 1 : 0))
    .map(l => Math.ceil(-spare(l, row) * 100 - .05));
  const tooWide = widths.some(w => !fits(changeBay(layout, bay.id, { w })));

  return (
    <div className="selected">
      <header>
        <h3>{name[lang]}</h3>
        <button className="icon" onClick={close} aria-label={tr('Fermer', 'Close')}><Icon name="close" /></button>
      </header>
      <label className="field">
        <span>{tr('Type de meuble', 'Cabinet type')}</span>
        <select value={bay.kind} onChange={e => {
          const kind = e.target.value as Kind;
          change(changeBay(layout, bay.id, { kind }), label(`${name.fr} → ${KINDS[kind].name.fr}`, `${name.en} → ${KINDS[kind].name.en}`));
        }}>
          {kinds.map(k => <option key={k} value={k} disabled={!fits(changeBay(layout, bay.id, { kind: k }))}>{KINDS[k].name[lang]}</option>)}
        </select>
      </label>
      {widths.length > 1 && <div className="field">
        <span>{tr('Largeur', 'Width')}</span>
        <div className="row">
          {widths.map(w => {
            const next = changeBay(layout, bay.id, { w });
            return <button key={w} aria-pressed={w === bay.w} disabled={!fits(next)}
              onClick={() => change(next, said(w + ' cm', w + ' cm'))}>{w} cm</button>;
          })}
        </div>
        {tooWide && <small>{tr('Pour un meuble plus large, retirez ou réduisez d’abord un voisin.',
          'For a wider cabinet, first remove or narrow a neighbour.')}</small>}
      </div>}
      {!isTall(bay) && row !== 'peninsula' && <WallChoice value={bay.wall}
        choose={wall => change(changeBay(layout, bay.id, { wall }), wall
          ? said(`meuble haut de ${wall} cm`, `${wall} cm wall unit`) : said('sans meuble haut', 'no wall unit'))} />}
      <div className="row">
        <button disabled={at === 0 || !fits(left)} onClick={() => change(left, said('vers la gauche', 'to the left'))}>← {tr('Gauche', 'Left')}</button>
        <button disabled={at === layout[row].length - 1 || !fits(right)} onClick={() => change(right, said('vers la droite', 'to the right'))}>{tr('Droite', 'Right')} →</button>
        <button onClick={() => { change(removeBay(layout, bay.id), said('retiré', 'removed')); close(); }}>{tr('Retirer', 'Remove')}</button>
      </div>
      {missing.length > 0 && <p className="note">{tr(
        `Pour le déplacer, il manque ${Math.min(...missing)} cm sur ce mur : un panneau ou un espace s’ajoute à côté d’une colonne. Réduisez un voisin.`,
        `Moving it needs ${Math.min(...missing)} cm more on this wall: a panel or gap is added beside a tall unit. Narrow a neighbour.`)}</p>}
    </div>
  );
}
