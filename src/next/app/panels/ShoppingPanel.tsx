import { useState } from 'react';
import { createPortal } from 'react-dom';
import { safeProductUrl } from '../../../core/shopping.js';
import { setBudget, setPurchase } from '../../store/commands';
import { shoppingList, snapshotOf, type Category, type Row, type ShoppingList } from '../../store/shopping';
import type { Command } from '../../store/store';
import type { AppState, Purchase, Status } from '../../store/types';
import { useLang } from '../i18n';

const CATEGORIES: [Category, string, string][] = [
  ['Furniture', 'Meubles', 'Furniture'], ['Kitchen', 'Cuisine', 'Kitchen'], ['Paint', 'Peinture', 'Paint'],
  ['Lighting', 'Luminaires', 'Lights']
];

const amount = (text: string) => {
  const value = Number(text.replace(/\s/g, '').replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(value) || value < 0 ? null : value;
};

function download(data: BlobPart, type: string, extension: string) {
  const link = document.createElement('a'), url = URL.createObjectURL(new Blob([data], { type }));
  link.href = url;
  link.download = `cassiopee-achats-${new Date().toISOString().slice(0, 10)}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Exports({ list }: { list: ShoppingList }) {
  const { lang, tr } = useLang();
  const [failed, setFailed] = useState(false);
  const run = async (kind: 'xlsx' | 'csv') => {
    setFailed(false);
    const budget = { lines: list.rows.map(r => r.full) };
    try {
      if (kind === 'csv') {
        const { exportBudgetCsv } = await import('../../../core/shopping.js');
        // The mark at the start lets Excel read the accents.
        return download('\uFEFF' + exportBudgetCsv(budget, lang, lang === 'fr' ? ';' : ','), 'text/csv;charset=utf-8', 'csv');
      }
      const { exportBudgetXlsx } = await import('../../../core/shoppingWorkbook.js');
      download(exportBudgetXlsx(budget, lang) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
    } catch (error) {
      console.warn('Export failed', error);
      setFailed(true);
    }
  };
  return (
    <section className="group">
      <h3>{tr('Emporter la liste', 'Take the list with you')}</h3>
      <div className="row">
        <button onClick={() => run('xlsx')}>Excel</button>
        <button onClick={() => run('csv')}>CSV</button>
        <button onClick={() => window.print()}>{tr('Imprimer', 'Print')}</button>
      </div>
      {failed && <p className="warning" role="alert">{tr('L’export a échoué. Vérifiez la connexion et réessayez.', 'The export failed. Check the connection and try again.')}</p>}
    </section>
  );
}

/** The list on paper. It replaces the whole page when printing. */
function Printout({ list }: { list: ShoppingList }) {
  const { lang, tr, money } = useLang();
  const status = { 'to-buy': tr('À acheter', 'To buy'), ordered: tr('Commandé', 'Ordered'), bought: tr('Acheté', 'Bought') };
  return createPortal(
    <section className="printout">
      <h1>{tr('Cassiopée : liste d’achats', 'Cassiopée: shopping list')}</h1>
      <p>{new Date().toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'long' })}</p>
      <table>
        <thead><tr>
          <th>{tr('Article', 'Item')}</th><th>{tr('Pièce', 'Room')}</th><th>{tr('Qté', 'Qty')}</th>
          <th>{tr('Où en est', 'Progress')}</th><th>{tr('Prix', 'Price')}</th>
        </tr></thead>
        {CATEGORIES.map(([id, fr, en]) => {
          const rows = list.rows.filter(r => r.category === id);
          return rows.length > 0 && <tbody key={id}>
            <tr><th colSpan={5}>{tr(fr, en)}</th></tr>
            {rows.map(r => <tr key={r.key}>
              <td>{r.name}{r.full.dimensions && <small>{r.full.dimensions} cm</small>}</td><td>{r.room}</td><td>{r.qty}</td><td>{status[r.status]}</td>
              <td>{r.totalEur === null ? tr('à compléter', 'to be filled in') : (r.estimate ? '≈ ' : '') + money(r.totalEur)}</td>
            </tr>)}
          </tbody>;
        })}
        {/* Not a table footer: browsers print those again on every page. */}
        <tbody className="sum"><tr><th colSpan={4}>{tr('Total estimé', 'Estimated total')}</th><th>{money(list.totalEur)}</th></tr></tbody>
      </table>
      {list.unpriced > 0 && <p>{tr(`Sans compter ${list.unpriced} prix à compléter. `, `Not counting ${list.unpriced} prices to be filled in. `)}</p>}
      <p>{tr('≈ : estimation.', '≈: estimate.')}</p>
    </section>, document.body);
}

export function ShoppingPanel({ state, act }: { state: AppState; act(command: Command): void }) {
  const { tr, money } = useLang();
  const list = shoppingList(state);
  const budget = state.project.budgetEur;
  const left = budget === null ? null : Math.round((budget - list.totalEur) * 100) / 100;

  return (
    <>
      <h2>{tr('Les achats', 'Shopping')}</h2>
      <section className="total">
        <span>{tr('Total estimé de ce plan', 'Estimated total of this plan')}</span>
        <strong>{money(list.totalEur)}</strong>
        {list.unpriced > 0 && <small>{tr(`Sans compter ${list.unpriced} prix à compléter`,
          `Not counting ${list.unpriced} prices to be filled in`)}</small>}
        {list.committedEur > 0 && <small>{tr('Déjà commandé ou acheté : ', 'Already ordered or bought: ')}{money(list.committedEur)}</small>}
        <label>
          <span>{tr('Notre budget (€)', 'Our budget (€)')}</span>
          <input key={budget ?? ''} inputMode="decimal" defaultValue={budget ?? ''}
            onBlur={e => act(setBudget(amount(e.target.value)))}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        {left !== null && <small className={left < 0 ? 'warning' : ''}>
          {left < 0 ? tr('Dépassé de ', 'Over by ') + money(-left) : tr('Il reste ', 'Left: ') + money(left)}
        </small>}
      </section>

      {CATEGORIES.map(([id, fr, en]) => {
        const rows = list.rows.filter(r => r.category === id);
        return rows.length > 0 && (
          <section key={id} className="group">
            <h3>{tr(fr, en)}</h3>
            <ul>{rows.map(row => <Line key={row.key} row={row} act={act} />)}</ul>
          </section>
        );
      })}

      {list.elsewhere.length > 0 && (
        <section className="group">
          <h3>{tr('Commandés ou achetés, hors de ce plan', 'Ordered or bought, not in this plan')}</h3>
          <ul>{list.elsewhere.map(row => <Line key={row.key} row={row} act={act} />)}</ul>
        </section>
      )}
      <Exports list={list} />
      <Printout list={list} />
    </>
  );
}

function Line({ row, act }: { row: Row; act(command: Command): void }) {
  const { tr, money } = useLang();
  const save = (patch: Purchase) => act(setPurchase(row.key, row.name, { ...patch, snapshot: snapshotOf(row) }));
  return (
    <li className={'line ' + row.status}>
      <span>
        <b>{row.name}</b>
        <small>{[row.room, row.product !== row.name && row.product].filter(Boolean).join(' · ')}{row.qty > 1 && ` · × ${row.qty}`}</small>
      </span>
      <span className="price">
        {row.totalEur === null ? <em>{tr('prix à compléter', 'price to be filled in')}</em> : money(row.totalEur)}
        {row.estimate && <small>{tr('estimation', 'estimate')}</small>}
      </span>
      <select value={row.status} aria-label={tr('Où en est : ', 'Progress: ') + row.name}
        onChange={e => save({ status: e.target.value as Status })}>
        <option value="to-buy">{tr('À acheter', 'To buy')}</option>
        <option value="ordered">{tr('Commandé', 'Ordered')}</option>
        <option value="bought">{tr('Acheté', 'Bought')}</option>
      </select>
      <details>
        <summary aria-label={tr('Prix et lien : ', 'Price and link: ') + row.name}>{tr('Prix et lien', 'Price and link')}</summary>
        <label>
          <span>{row.qty > 1 ? tr('Prix à l’unité (€)', 'Price each (€)') : tr('Prix (€)', 'Price (€)')}</span>
          <input key={String(row.unitPriceEur)} inputMode="decimal" defaultValue={row.unitPriceEur ?? ''}
            onBlur={e => {
              const value = amount(e.target.value);
              if (value !== row.unitPriceEur) save({ unitPriceEur: value });
            }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        <label>
          <span>{tr('Lien du produit', 'Product link')}</span>
          <input key={row.ownUrl} type="url" defaultValue={row.ownUrl} placeholder="https://"
            onBlur={e => {
              const url = safeProductUrl(e.target.value);
              if ((url || !e.target.value) && url !== row.ownUrl) save({ url });
            }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        {row.url && <a href={row.url} target="_blank" rel="noreferrer">
          {row.ownUrl ? tr('Voir le produit', 'See the product') : tr('Chercher en ligne', 'Search online')}
        </a>}
      </details>
    </li>
  );
}
