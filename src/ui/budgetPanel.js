import { ROOMS } from '../catalogs/furniture.js';
import { computeApartmentBudget, exportBudgetCsv, purchaseRoomName } from '../core/budget.js';
import {
  SHOPPING_FIELDS as fields, SHOPPING_STATUS as statuses, editPurchase, groupLines, lineNotes,
  safeProductUrl, shoppingLabels, shoppingView, summarizeLines
} from '../core/shopping.js';

const preferences = new WeakMap();
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const option = (value, label, selected) =>
  `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
const col = key => fields.indexOf(key);

function strings(locale) {
  const euro = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });
  return {
    ...shoppingLabels(locale),
    money: amount => amount == null ? '—' : euro.format(amount),
    t: (fr, en) => locale === 'fr' ? fr : en,
    locale
  };
}

function totalsHtml(lines, ui) {
  const { headers, money, missing, subtotal } = ui;
  return ['room', 'brand'].map(field => `
    <section><h4>${subtotal} · ${headers[col(field)]}</h4>
    <dl>${groupLines(lines, field).map(group => `<div><dt>${esc(group.key || missing)}</dt>
    <dd>${money(group.totalEur)}${group.unpriced ? ' *' : ''}</dd></div>`).join('')}</dl></section>`).join('');
}

function download(data, type, extension) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = 'cassiopee-ambilly-lot17.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function cell(row, field, ui, printing = false) {
  if (field === 'notes') return esc(lineNotes(row, ui.locale));
  if (field === 'unitPriceEur' || field === 'totalEur') return ui.money(row[field]);
  if (field === 'status') return ui.statuses[statuses.indexOf(row.status)];
  if (field === 'url') {
    const link = safeProductUrl(row.url);
    if (!link) return '';
    const label = row.enteredUrl ? ui.sources.link : ui.sources.search;
    return `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${label}${printing ? ' · ' + esc(new URL(link).hostname) : ''}</a>`;
  }
  return esc(row[field]);
}

export function printQuoteHtml(lines, locale) {
  const ui = strings(locale);
  const { headers, t, money } = ui;
  const { totalEur, unpriced } = summarizeLines(lines);
  return `<h1>CASSIOPÉE · Ambilly · Lot 17</h1>
    <p>${t('Devis estimatif', 'Estimated quote')} · ${new Date().toLocaleDateString(locale)} · ${lines.length} ${t('lignes', 'lines')}</p>
    <table><colgroup>${[7,10,7,10,7,7,8,4,6,6,8,6,14].map(w => '<col style="width:' + w + '%">').join('')}</colgroup>
    <thead><tr>${headers.map(h => '<th>' + h + '</th>').join('')}</tr></thead>
    <tbody>${lines.map(row => '<tr>' + fields.map(key => '<td>' + cell(row, key, ui, true) + '</td>').join('') + '</tr>').join('')}</tbody></table>
    <h2>Total · ${money(totalEur)}</h2>
    <p>${t('Prix manquants exclus', 'Unpriced lines excluded')} · ${unpriced}${unpriced ? ' *' : ''}</p>
    <div class="shop-totals">${totalsHtml(lines, ui)}</div>`;
}

function printQuote(lines, locale) {
  document.querySelector('.shop-print')?.remove();
  const view = document.createElement('section');
  view.className = 'shop-print';
  view.innerHTML = printQuoteHtml(lines, locale);
  document.body.append(view);
  const cleanup = () => view.remove();
  window.addEventListener('afterprint', cleanup, { once: true });
  try { window.print(); } catch (error) { cleanup(); throw error; }
}

function editRow(row, index, ui, draft) {
  const { headers, t } = ui;
  const values = draft?.id === row.id && draft.variant === row.variant ? draft.values : {};
  const input = (key, attrs = '') => `<label>${headers[col(key)]}
    <input name="${key}" value="${esc(values[key] ?? (key === 'url' ? row.enteredUrl : row[key]))}" ${attrs}></label>`;
  return `<tr class="shop-editor" id="shop-editor"><td colspan="${fields.length}">
    <form data-index="${index}">
      <p>${esc(row.room)} · ${esc(lineNotes(row, ui.locale))}</p>
      ${input('name', 'required maxlength="180"')}${input('brand')}${input('product')}
      ${input('reference', 'maxlength="100"')}${input('dimensions', 'maxlength="100"')}${input('finish')}
      ${input('qty', 'type="number" step="1" min="1" max="9999" required')}
      ${input('unitPriceEur', 'type="number" min="0" max="10000000" step="0.01"')}
      <label>${headers[col('status')]}<select name="status">${statuses.map((status, i) => option(status, ui.statuses[i], values.status ?? row.status)).join('')}</select></label>
      ${input('url', 'type="url" maxlength="2000" placeholder="https://"')}${input('notes', 'maxlength="1000"')}
      <p>${t('Ces modifications concernent la liste uniquement.', 'These edits affect only the shopping list.')}</p>
      <p role="alert"></p>
      <div>
        <button type="submit" class="shop-primary">${t('Enregistrer', 'Save')}</button>
        <button type="button" data-action="cancel">${t('Annuler', 'Cancel')}</button>
        <button type="button" data-action="reset">${t('Annuler mes modifications', 'Reset my edits')}</button>
      </div>
    </form></td></tr>`;
}

function renderTable(lines, p, ui) {
  const { headers, money, t } = ui;
  const header = fields.map((key, index) => {
    const dir = key === p.sort ? (p.desc ? 'descending' : 'ascending') : 'none';
    return `<th scope="col" aria-sort="${dir}"><button type="button" data-sort="${key}">${headers[index]}${key === p.sort ? (p.desc ? ' ↓' : ' ↑') : ''}</button></th>`;
  });
  const body = lines.map((row, i) => {
    const opened = p.edit === row.id;
    const cells = fields.map(key => {
      let content = cell(row, key, ui);
      if (key === 'name') {
        content = `<button type="button" data-edit="${i}" aria-expanded="${opened}">
          ${content} <span>${opened ? '−' : '+'} ${t('Modifier', 'Edit')}</span></button>
          <small>${row.suggestion ? ui.sources.ai + ' · ' : ''}${ui.sources[row.priceType]}</small>`;
      }
      return `<td class="shop-${key}">${content}</td>`;
    });
    return `<tr>${cells.join('')}</tr>${opened ? editRow(row, i, ui, p.draft) : ''}`;
  });
  const summary = summarizeLines(lines);
  return `<p class="shop-count" role="status">${lines.length} ${t('lignes', 'lines')} · ${money(summary.totalEur)}
    ${summary.unpriced ? ' · * ' + summary.unpriced + ' ' + t('sans prix', 'unpriced') : ''}</p>
    <div class="shop-scroll" tabindex="0" role="region" aria-label="${ui.sheet}">
      <table><thead><tr>${header.join('')}</tr></thead><tbody>${body.join('')}</tbody></table>
      ${lines.length ? '' : '<p>' + t('Aucun article avec ces filtres.', 'No items match these filters.') + '</p>'}
    </div>
    <details${p.totals ? ' open' : ''}><summary>${ui.summary} · ${headers[0]} / ${headers[2]}</summary>
      <div class="shop-totals">${totalsHtml(lines, ui)}</div>
      <p>${t('La peinture commune est comptée une seule fois dans un groupe partagé.', 'Shared paint is counted once in a joint room group.')}</p>
    </details>`;
}

export function renderBudgetPanel(state, diagnostics = null) {
  const host = document.getElementById('budget-content');
  if (!host || (state.openDrawer !== 'budget' && host.closest?.('#panel-budget')?.classList.contains('hidden'))) return;
  const ui = strings(state.locale === 'fr' ? 'fr' : 'en');
  const { headers, t, money, locale } = ui;
  const p = preferences.get(host) || { search: '', sort: 'room', desc: false, scope: 'visible' };
  preferences.set(host, p);
  const { lines, totals } = computeApartmentBudget(state);
  const rooms = ROOMS.filter(room => lines.some(row => row.roomIds.includes(room.id)));
  const brands = [...new Set(lines.map(row => row.brand).filter(Boolean))].sort();
  if (!brands.includes(p.brand)) p.brand = '';
  if (!rooms.some(room => room.id === p.room)) p.room = '';
  const alerts = [
    ...(diagnostics?.collisions || []).map(c => c.doorLabel + ' · ' + c.itemLabel),
    ...(diagnostics?.warnings || []).map(w => w.message),
    ...(diagnostics?.occludedOutlets || []).map(o => o.pointLabel + ' · ' + o.itemLabel)
  ];
  const filter = (key, choices) => `<label>${headers[col(key)]}<select data-filter="${key}">
    ${option('', t('Tous', 'All'), p[key])}${choices.map(([value, name]) => option(value, name, p[key])).join('')}</select></label>`;
  const visible = () => shoppingView(lines, p, locale).lines;
  host.innerHTML = `<div class="shop">
    <div class="shop-overview"><div>${t('Estimation · appartement', 'Apartment estimate')}
      <strong>${money(totals.grandTotalEur)}</strong></div>
      <span>${totals.unpriced} ${t('sans prix, hors total', 'unpriced, excluded')}</span>
    </div>
    ${alerts.length ? `<details class="shop-alerts"><summary>${t('Points à vérifier', 'Clearance alerts')} · ${alerts.length}</summary>
      ${alerts.map(msg => '<p>' + esc(msg) + '</p>').join('')}</details>` : ''}
    <div class="shop-filters">
      <label>${t('Rechercher', 'Search')}<input type="search" value="${esc(p.search)}" data-filter="search"></label>
      ${filter('room', rooms.map(room => [room.id, purchaseRoomName(room.id, locale === 'fr')]))}
      ${filter('brand', brands.map(brand => [brand, brand]))}
      ${filter('status', statuses.map((s, i) => [s, ui.statuses[i]]))}
      <label>${t('Trier par', 'Sort by')}<select data-filter="sort">${fields.map((key, i) => option(key, headers[i], p.sort)).join('')}</select></label>
      <button type="button" data-action="direction">${p.desc ? t('↓ Décroissant', '↓ Descending') : t('↑ Croissant', '↑ Ascending')}</button>
    </div>
    <div class="shop-export">
      <label>${t('Exporter', 'Export')}<select data-filter="scope">
        ${option('visible', t('Lignes visibles', 'Visible lines'), p.scope)}${option('all', t('Tout', 'All'), p.scope)}</select></label>
      <button type="button" data-action="csv" id="btn-export-csv">CSV</button>
      <button type="button" data-action="xlsx">XLSX</button>
      <button type="button" data-action="pdf">${t('Imprimer / PDF', 'Print / PDF')}</button>
    </div>
    <p role="alert" data-export-error></p>
    <div data-results>${renderTable(visible(), p, ui)}</div>
  </div>`;

  const refresh = (focus, full = false) => {
    const results = host.querySelector('[data-results]');
    const { scrollTop, scrollLeft } = results.querySelector('.shop-scroll');
    p.totals = results.querySelector('details').open;
    if (full) renderBudgetPanel(state, diagnostics);
    else results.innerHTML = renderTable(visible(), p, ui);
    const next = host.querySelector('.shop-scroll');
    next.scrollTop = scrollTop;
    next.scrollLeft = p.edit ? 0 : scrollLeft;
    if (focus) (host.querySelector(focus) || host.querySelector('[data-filter="search"]')).focus();
  };
  const save = (row, changes) => {
    editPurchase(state, row, changes);
    p.edit = null;
    p.draft = null;
    host.dispatchEvent(new CustomEvent('shopping-change', { bubbles: true }));
    const updated = shoppingView(computeApartmentBudget(state).lines, p, locale).lines;
    refresh('[data-edit="' + updated.findIndex(item => item.id === row.id) + '"]', true);
  };
  host.oninput = ({ target }) => {
    if (target.form && target.form.matches('.shop-editor form')) {
      const { id, variant } = visible()[target.form.dataset.index];
      p.draft = { id, variant, values: Object.fromEntries(new FormData(target.form)) };
      return;
    }
    if (target.dataset.filter !== 'search') return;
    p.search = target.value;
    p.edit = null;
    refresh();
  };
  host.onchange = ({ target }) => {
    const key = target.dataset.filter;
    if (!key || key === 'search') return;
    p[key] = target.value;
    if (key === 'scope') return;
    p.edit = null;
    refresh();
  };
  host.onsubmit = event => {
    event.preventDefault();
    const form = event.target;
    const data = Object.fromEntries(new FormData(form));
    data.qty = Number(data.qty);
    data.unitPriceEur = data.unitPriceEur === '' ? null : Number(data.unitPriceEur);
    try { save(visible()[form.dataset.index], data); }
    catch (error) {
      form.querySelector('[role="alert"]').textContent = error.message === 'url'
        ? t('Indiquez un lien HTTP(S) sans clé ni identifiants.', 'Use an HTTP(S) link without credentials or keys.')
        : t('Vérifiez les valeurs saisies.', 'Check the entered values.');
      form.elements.namedItem(error.message)?.focus();
    }
  };
  host.onclick = async event => {
    const button = event.target.closest('button');
    if (!button || button.type === 'submit') return;
    const { action, sort, edit } = button.dataset;
    if (sort || action === 'direction') {
      p.desc = sort && p.sort !== sort ? false : !p.desc;
      if (sort) p.sort = sort;
      p.edit = null;
      refresh(sort ? '[data-sort="' + sort + '"]' : '[data-action="direction"]', true);
    } else if (edit != null || action === 'cancel') {
      const index = edit ?? button.form.dataset.index;
      const id = visible()[index].id;
      p.edit = p.edit === id ? null : id;
      if (!p.edit || p.draft?.id !== id) p.draft = null;
      refresh(p.edit ? 'form [name="name"]' : '[data-edit="' + index + '"]');
    } else if (action === 'reset') {
      save(visible()[button.form.dataset.index], null);
    } else if (['csv', 'xlsx', 'pdf'].includes(action)) {
      const error = host.querySelector('[data-export-error]');
      error.textContent = '';
      const scope = p.scope === 'all' ? shoppingView(lines, { sort: p.sort, desc: p.desc }, locale).lines : visible();
      if (!scope.length) { error.textContent = t('Aucune ligne à exporter.', 'No lines to export.'); return; }
      try {
        if (action === 'pdf') printQuote(scope, locale);
        if (action === 'csv') download('\uFEFF' + exportBudgetCsv({ lines: scope }, locale), 'text/csv;charset=utf-8', 'csv');
        if (action === 'xlsx') {
          button.disabled = true;
          const { exportBudgetXlsx } = await import('../core/shoppingWorkbook.js');
          download(exportBudgetXlsx({ lines: scope }, locale), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx');
        }
      } catch {
        error.textContent = t('Échec de l’export. Réessayez ou utilisez le CSV.', 'Export failed. Try again or use CSV.');
      } finally { button.disabled = false; }
    }
  };
}
