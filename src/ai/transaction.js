import { validateDesignItem } from './schema.js';
import { inspectPlacement } from '../core/placement.js';
import { furnitureLine } from '../core/budget.js';
import { cleanText, safeProductUrl, validPrice } from '../core/shopping.js';
import { mergeAndValidateState } from '../core/designSchema.js';

// Only parseShoppingIntent supplies commercial terms. The model's spec and
// the position preview are never used as sources of price, reference or URL.
function purchaseRecord(state, item, previous, entered) {
  const line = furnitureLine(item, state.locale === 'fr');
  const saved = state.purchases[line.id];
  const samePiece = previous && (saved?.variant === line.variant ||
    (item.kind === 'customParametric' && previous.suggestion?.brand === item.suggestion?.brand &&
      previous.suggestion?.product === item.suggestion?.product));
  const next = { status: 'to-buy', ...(samePiece && !entered ? saved : {}), variant: line.variant };
  if (entered) {
    for (const field of ['brand', 'product', 'reference']) {
      if (entered[field]) next[field] = cleanText(entered[field], field === 'reference' ? 100 : 180);
    }
    if (entered.url) {
      next.url = safeProductUrl(entered.url);
      if (!next.url) return null;
    }
    if (entered.unitPriceEur != null && !validPrice(entered.unitPriceEur)) return null;
    next.unitPriceEur = entered.unitPriceEur ?? null;
    next.origin = 'user';
  }
  return next;
}

function upsertTemplate(library, item, previous) {
  if (item.kind !== 'customParametric') return library;
  const { uid, label, promptSource, w, d, h, spec } = item;
  const template = { uid, label, promptSource, w, d, h, spec: structuredClone(spec) };
  if (item.finish) template.finish = item.finish;
  // A copy should still offer a search, without transferring the original order.
  if (item.suggestion) {
    const { brand, product } = item.suggestion;
    template.suggestion = { brand: cleanText(brand), product: cleanText(product) };
  }
  // v2 templates lacked a uid. Claim one only if the previous model matches.
  let index = library.findIndex(t => t.uid === uid);
  if (index < 0 && previous) {
    index = library.findIndex(t => !t.uid && t.label === previous.label &&
      t.promptSource === previous.promptSource && JSON.stringify(t.spec) === JSON.stringify(previous.spec));
  }
  if (index < 0) return [template, ...library];
  return library.map((entry, i) => i === index ? template : entry);
}

export function commitDesign(store, result, candidate) {
  const { state } = store;
  if (result?.type !== 'spawnComponent' || !candidate?.uid || candidate.uid !== result.item?.uid ||
      candidate.kind !== result.item.kind) return { ok: false, reason: 'model' };
  const index = state.items.findIndex(item => item.uid === candidate.uid);
  const previous = state.items[index];
  if (result.edit ? previous?.kind !== candidate.kind : Boolean(previous)) {
    return { ok: false, reason: 'stale' };
  }

  let item, change;
  try {
    item = structuredClone(candidate);
    if (item.kind === 'customParametric') {
      item = validateDesignItem(item);
      if (!item.suggestion && previous?.suggestion && !result.purchase) item.suggestion = previous.suggestion;
    }
    if (!previous || previous.priceEur !== item.priceEur) delete item.priceEur;
    const placement = inspectPlacement(item, state.items);
    if (!placement.ok) return { ok: false, reason: placement.reason };
    const purchase = purchaseRecord(state, item, previous, result.purchase);
    if (!purchase) return { ok: false, reason: 'purchase' };

    // Stage all three changes before touching the live design. The editor may
    // have moved furniture, switched scenarios or deleted the target since preview.
    const items = state.items.slice();
    if (previous) items[index] = item;
    else items.push(item);
    change = {
      items,
      customLibrary: upsertTemplate(state.customLibrary, item, previous),
      purchases: { ...state.purchases, ['item:' + item.uid]: purchase }
    };
    mergeAndValidateState({ ...state, ...change });
  } catch {
    return { ok: false, reason: 'model' };
  }

  Object.assign(state, change);
  const action = state.locale === 'fr'
    ? (previous ? 'Modifier le meuble' : 'Placer le meuble')
    : (previous ? 'Edit piece' : 'Place piece');
  // A quota failure keeps the accepted design available in memory and triggers
  // the store's error handler. History and JSON export still include this edit.
  store.commit(action);
  return { ok: true, item };
}
