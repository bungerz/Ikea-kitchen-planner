// The same fields, order, provenance and cent-rounded values are used in every export.
export const SHOPPING_FIELDS = [
  'room', 'name', 'brand', 'product', 'reference', 'dimensions', 'finish',
  'qty', 'unitPriceEur', 'totalEur', 'url', 'status', 'notes'
];
export const SHOPPING_STATUS = ['to-buy', 'ordered', 'bought'];
export const shoppingLabels = locale => locale === 'fr' ? {
  headers: ['Pièce', 'Article', 'Marque', 'Produit / Série', 'Référence / N° article', 'Dimensions (L×P×H cm)',
    'Finition / Couleur', 'Qté', 'Prix unitaire €', 'Total €', 'Lien source', 'Statut', 'Notes'],
  statuses: ['À acheter', 'Commandé', 'Acheté'],
  sources: { catalog: 'Catalogue du projet', estimate: 'Estimation', custom: 'Estimation indicative', ai: 'Suggestion à vérifier',
    user: 'Produit saisi', entered: 'Prix saisi', unknown: 'Prix inconnu', link: 'Lien saisi', search: 'Recherche', reference: 'Référence saisie' },
  missing: 'Non renseigné', subtotal: 'Sous-total', total: 'TOTAL', sheet: 'Achats', summary: 'Sous-totaux'
} : {
  headers: ['Room', 'Item', 'Brand', 'Product / Series', 'Reference / Article no.', 'Dimensions (W×D×H cm)',
    'Finish / Color', 'Qty', 'Unit price €', 'Total €', 'Source link', 'Status', 'Notes'],
  statuses: ['To buy', 'Ordered', 'Bought'],
  sources: { catalog: 'Project catalog', estimate: 'Estimate', custom: 'Rough estimate', ai: 'Unverified suggestion',
    user: 'User-supplied product', entered: 'Entered price', unknown: 'Unknown price', link: 'Entered link', search: 'Search', reference: 'Entered reference' },
  missing: 'Unspecified', subtotal: 'Subtotal', total: 'TOTAL', sheet: 'Shopping', summary: 'Subtotals'
};

const editableText = ['name', 'brand', 'product', 'reference', 'dimensions', 'finish', 'notes'];
const limits = { notes: 1000, reference: 100, dimensions: 100 };
export const cleanText = (value, max = 180) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, max).toWellFormed() : '';
export const validPrice = n => Number.isFinite(n) && n >= 0 && n <= 1e7;
const validQuantity = n => Number.isInteger(n) && n > 0 && n <= 9999;
const cents = n => Math.round(n * 100 + 1e-8);

export function safeProductUrl(input) {
  if (typeof input !== 'string' || input.length > 2000) return '';
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    if (Array.from(url.searchParams.keys()).some(k => /key|token|password|signature|secret|auth/i.test(k))) return '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}

function searchUrl(row) {
  const title = [row.product || row.name, row.finish].filter(Boolean).join(' ');
  if (row.brand === 'IKEA') return 'https://www.ikea.com/fr/fr/search/?q=' + encodeURIComponent(title);
  return 'https://www.google.com/search?q=' + encodeURIComponent([row.custom ? '' : row.brand, title].filter(Boolean).join(' '));
}

// Store only deliberate overrides. Calculated defaults can change with the design.
// A different model on the same scene object must not inherit a purchased reference.
export function purchaseLine(base, purchases) {
  const saved = purchases?.[base.id];
  const edit = saved && (!saved.variant || saved.variant === base.variant) ? saved : {};
  const row = { ...base };
  for (const key of editableText) {
    row[key] = cleanText(typeof edit[key] === 'string' ? edit[key] : base[key], limits[key]);
  }
  row.name ||= cleanText(base.name);
  row.qty = validQuantity(edit.qty) ? edit.qty : base.qty ?? 1;
  row.status = SHOPPING_STATUS.includes(edit.status) ? edit.status : 'to-buy';
  const override = Object.hasOwn(edit, 'unitPriceEur') && (edit.unitPriceEur === null || validPrice(edit.unitPriceEur));
  const price = override ? edit.unitPriceEur : base.unitPriceEur;
  row.unitPriceEur = validPrice(price) ? cents(price) / 100 : null;
  row.totalEur = row.unitPriceEur === null ? null : cents(row.unitPriceEur) * row.qty / 100;
  row.priceType = row.unitPriceEur === null ? 'unknown' : override ? 'entered' : base.priceType;
  row.userProduct = edit.origin === 'user' || Boolean(edit.product || edit.brand);
  row.enteredUrl = safeProductUrl(edit.url);
  row.url = row.enteredUrl || searchUrl(row);
  return row;
}

export function editPurchase(state, line, changes) {
  const previous = state.purchases?.[line.id];
  const edit = previous && (!previous.variant || previous.variant === line.variant) ? { ...previous } : {};
  if (changes !== null) {
    for (const [field, value] of Object.entries(changes)) {
      if (editableText.includes(field)) {
        const text = cleanText(value, limits[field]);
        if (field === 'name' && !text) throw new RangeError(field);
        if (text !== line[field]) edit[field] = text;
      } else if (field === 'url') {
        if (value && !safeProductUrl(value)) throw new RangeError(field);
        edit.url = safeProductUrl(value);
      } else if (field === 'status') {
        if (!SHOPPING_STATUS.includes(value)) throw new RangeError(field);
        edit.status = value;
      } else if (field === 'unitPriceEur') {
        if (value !== null && !validPrice(value)) throw new RangeError(field);
        if (value !== line.unitPriceEur) edit.unitPriceEur = value === null ? null : cents(value) / 100;
      } else if (field === 'qty') {
        if (!validQuantity(value)) throw new RangeError(field);
        if (value !== line.qty) edit.qty = value;
      }
    }
    edit.variant = line.variant;
  }
  state.purchases ??= {};
  if (changes === null) delete state.purchases[line.id];
  else state.purchases[line.id] = edit;
}

// Sum complete purchase lines once. Shared paint belongs to its joint room group.
export function summarizeLines(lines) {
  let total = 0, unpriced = 0;
  for (const row of lines) {
    if (row.totalEur === null) unpriced++;
    else total += cents(row.totalEur);
  }
  return { totalEur: total / 100, unpriced };
}

export function groupLines(lines, field) {
  const groups = new Map();
  for (const line of lines) {
    const key = line[field] || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  return Array.from(groups, ([key, rows]) => ({ key, lines: rows, ...summarizeLines(rows) }));
}

export function shoppingView(lines, filter = {}, locale = 'en') {
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const search = normalize(filter.search).trim();
  const result = lines.filter(row =>
    (!filter.room || row.roomIds.includes(filter.room)) &&
    (!filter.brand || row.brand === filter.brand) &&
    (!filter.status || row.status === filter.status) &&
    (!search || SHOPPING_FIELDS.some(field => normalize(row[field]).includes(search)))
  );
  if (SHOPPING_FIELDS.includes(filter.sort)) {
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
    result.sort((a, b) => {
      const x = a[filter.sort], y = b[filter.sort];
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      const cmp = typeof x === 'number' ? x - y : filter.sort === 'status'
        ? SHOPPING_STATUS.indexOf(x) - SHOPPING_STATUS.indexOf(y) : collator.compare(x, y);
      return filter.desc ? -cmp : cmp;
    });
  }
  return { lines: result, ...summarizeLines(result) };
}

export function lineSource(row, sources) {
  const product = row.userProduct ? sources.user : row.suggestion ? sources.ai : '';
  return [product, sources[row.priceType]].filter(Boolean).join(' · ');
}

export function lineNotes(row, locale) {
  const { sources } = shoppingLabels(locale);
  return [lineSource(row, sources), row.reference && sources.reference,
    row.enteredUrl ? sources.link : sources.search, row.detail, row.notes].filter(Boolean).join(' · ');
}

export function exportRows(lines, locale = 'en') {
  const { headers, statuses, total } = shoppingLabels(locale);
  const rows = lines.map(row => SHOPPING_FIELDS.map(field => {
    if (field === 'status') return statuses[SHOPPING_STATUS.indexOf(row.status)];
    if (field === 'notes') return lineNotes(row, locale);
    return row[field];
  }));
  const footer = Array(headers.length).fill('');
  footer[0] = total;
  footer[SHOPPING_FIELDS.indexOf('totalEur')] = summarizeLines(lines).totalEur;
  return [headers, ...rows, footer];
}

function csvCell(value, separator) {
  let text = String(value ?? '');
  if (typeof value === 'number' && separator === ';') text = text.replace('.', ',');
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/.test(text)) text = "'" + text;
  return new RegExp(`["\\r\\n${separator}]`).test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

/** French spreadsheets read semicolons and decimal commas. */
export function exportBudgetCsv(budget, locale = 'en', separator = ',') {
  return exportRows(budget.lines, locale).map(row => row.map(v => csvCell(v, separator)).join(separator)).join('\r\n');
}
