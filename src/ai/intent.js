import { safeProductUrl, validPrice } from '../core/shopping.js';

export function detectRoomFromPrompt(text, fallbackRoom = 'sejour') {
  const t = text.toLowerCase();
  if (/\b(?:chambre|bedroom|ch\.?)\s*3\b|master|parental|suite/.test(t)) return 'ch3';
  if (/\b(?:chambre|bedroom|ch\.?)\s*2\b|guest/.test(t)) return 'ch2';
  if (/\b(?:chambre|bedroom|ch\.?)\s*1\b/.test(t)) return 'ch1';
  if (/\bwc\b|toilet/.test(t)) return 'wc';
  if (/sdb|bath|salle de bain/.test(t)) return 'sdb';
  if (/entr[eé]e|entrance|entryway|hall|couloir|dgt/.test(t)) return 'entree';
  if (/loggia|balcon|terrasse/.test(t)) return 'loggia';
  if (/s[eé]jour|living|salon|dining|cuisine|kitchen/.test(t)) return 'sejour';
  return fallbackRoom === 'kitchen' ? 'sejour' : fallbackRoom;
}

export function parseDimensions(text, defaults) {
  const tri = text.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m\b)?(?:\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m\b)?)?/i);
  const toM = (valStr, unit) => {
    const v = parseFloat(valStr.replace(',', '.'));
    if (unit) return v / ({ mm: 1000, cm: 100, m: 1 }[unit.toLowerCase()]);
    return v > 6 ? v / 100 : v;
  };
  if (tri) {
    const u = tri[6] || tri[4] || tri[2];
    const w = toM(tri[1], tri[2] || u);
    const d = toM(tri[3], tri[4] || u);
    const h = tri[5] ? toM(tri[5], tri[6] || u) : defaults.h;
    return { w, d, h };
  }
  const dims = { w: defaults.w, d: defaults.d, h: defaults.h };
  const axes = { w: /^(?:wide|width|large|largeur)$/i, d: /^(?:deep|depth|profond|profondeur)$/i };
  const measure = /(?:(width|largeur|depth|profondeur|height|hauteur)\s*[:=]?\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b(?:\s+(?:de\s+)?(wide|large|deep|profond|high|tall|haut)\b)?/gi;
  for (const [, before, n, unit, after] of text.matchAll(measure)) {
    const label = before || after || 'wide';
    const axis = axes.w.test(label) ? 'w' : axes.d.test(label) ? 'd' : 'h';
    dims[axis] = toM(n, unit);
    if (axis === 'w' && defaults.round) dims.d = dims.w;
  }
  return dims;
}

export function parseMaterials(text) {
  const t = text.toLowerCase();
  let mainMat = { type: 'wood', finish: 'walnut' };
  let label = 'Walnut';
  let fabricMat = { type: 'fabric', color: '#E5DDD0' };
  let accentMetal = { type: 'metal', color: '#C8A156' };

  if (/noir|black/.test(t) && /laiton|brass/.test(t) === false) {
    accentMetal = { type: 'metal', color: '#1F2023' };
  }
  if (/laiton|brass|gold|dor[eé]/.test(t)) accentMetal = { type: 'metal', color: '#C8A156' };
  if (/chrome|acier|steel|inox/.test(t)) accentMetal = { type: 'metal', color: '#C9CDD2' };

  if (/marbre|marble|travertin/.test(t)) {
    mainMat = { type: 'marble', color: /noir|black/.test(t) ? '#222427' : '#F3F1EC' };
    label = 'Marble';
  } else if (/noyer|walnut/.test(t)) {
    mainMat = { type: 'wood', finish: 'walnut' }; label = 'Walnut';
  } else if (/ch[eê]ne|oak/.test(t)) {
    mainMat = { type: 'wood', finish: 'oak' }; label = 'Oak';
  } else if (/bouleau|birch/.test(t)) {
    mainMat = { type: 'wood', finish: 'birch' }; label = 'Birch';
  } else if (/blanc|white/.test(t)) {
    mainMat = { type: 'wood', finish: 'white' }; label = 'White';
  } else if (/fr[eê]ne noir|black ash|anthracite/.test(t)) {
    mainMat = { type: 'wood', finish: 'blackAsh' }; label = 'Black Ash';
  } else if (/laiton|brass/.test(t)) {
    mainMat = { type: 'metal', color: '#C8A156' }; label = 'Brass';
  }

  if (/sauge|sage|eucalyptus|vert|green/.test(t)) {
    fabricMat = { type: 'fabric', color: '#7D9280' };
    if (!/noyer|walnut|oak|ch[eê]ne|marble|marbre/.test(t)) { mainMat = fabricMat; label = 'Sage'; }
  } else if (/terracotta|argile|cognac/.test(t)) {
    fabricMat = { type: 'fabric', color: '#BA765B' };
    if (!/noyer|walnut|oak|ch[eê]ne|marble|marbre/.test(t)) { mainMat = fabricMat; label = 'Terracotta'; }
  } else if (/taupe/.test(t)) {
    fabricMat = { type: 'fabric', color: '#B8ACA0' };
    if (!/noyer|walnut|oak|ch[eê]ne|marble|marbre/.test(t)) { mainMat = fabricMat; label = 'Taupe'; }
  } else if (/bleu|navy|nuit/.test(t)) {
    fabricMat = { type: 'fabric', color: '#3E5568' };
    if (!/noyer|walnut|oak|ch[eê]ne|marble|marbre/.test(t)) { mainMat = fabricMat; label = 'Navy'; }
  } else if (/boucl[eé]|cr[eè]me|cream|\blin\b|linen|beige/.test(t)) {
    fabricMat = { type: 'fabric', color: '#E8E1D5' };
    if (!/noyer|walnut|oak|ch[eê]ne|marble|marbre/.test(t)) { mainMat = fabricMat; label = 'Bouclé'; }
  }

  return { mainMat, accentMetal, fabricMat, label };
}

export function parseAnchor(text) {
  if (/window|fen[eê]tre|baie vitr/.test(text)) return 'window';
  if (/cent(?:re|er)|milieu/.test(text)) return 'center';
  if (/north|nord/.test(text)) return 'north';
  if (/south|sud/.test(text)) return 'south';
  if (/west|ouest/.test(text)) return 'west';
  if (/\beast\b|mur est\b/.test(text)) return 'east';
  if (/left|gauche/.test(text)) return 'left';
  if (/right|droite/.test(text)) return 'right';
  if (/wall|mur/.test(text)) return 'wall';
  return null;
}

function euros(value) {
  const n = Number(value?.replace(',', '.'));
  return validPrice(n) ? n : null;
}

// Commercial metadata comes exclusively from the user's text. A budget
// constrains search and is never a unit price.
export function parseShoppingIntent(prompt) {
  const link = prompt.match(/https?:\/\/[^\s<>"]+/i)?.[0]?.replace(/[.,;)]+$/, '');
  const url = safeProductUrl(link);
  const text = link ? prompt.replace(link, '') : prompt;
  const brand = text.match(/(?:brand|marque)\s*[:=]\s*([^,;\n]+)/i)?.[1]?.trim() ||
    (/\bikea\b/i.test(text) || (url && /(^|\.)ikea\.com$/i.test(new URL(url).hostname)) ? 'IKEA' : '');
  const product = text.match(/(?:product|produit|série|series)\s*[:=]\s*([^,;\n]+)/i)?.[1]?.trim();
  const reference = text.match(/(?:r[eé]f(?:[eé]rence|erence)?\.?|article(?:\s*(?:no\.?|n°))?|sku)\s*[:#=]?\s*([\w.-]*\d[\w.-]*)/i)?.[1]?.replace(/\.$/, '');
  const entered = text.match(/(?:prix|price)\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)/i);
  const budget = text.match(/(?:budget|max(?:imum)?|moins de|jusqu'à|under|up to|≤)\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur)/i);
  const amount = text.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b)/i);
  const pasted = Boolean(url || reference || product || entered);
  const budgetEur = euros(budget?.[1] ?? (!pasted ? amount?.[1] : undefined));
  const price = euros(entered?.[1] ?? (!budget && pasted ? amount?.[1] : undefined));
  const purchase = pasted ? {
    ...(brand ? { brand } : {}), ...(reference ? { reference } : {}),
    ...(url ? { url } : {}), ...(product ? { product } : {}),
    unitPriceEur: price
  } : undefined;
  return { text: text.trim(), brand, budgetEur, purchase };
}

export function parseStyle(text) {
  return text.match(/scandinavian|scandinave?|minimalist[e]?|japandi|industri(?:el|al)|vintage|modern[e]?|art déco|fluted|cannel[ée]e?|boucl[eé]/i)?.[0] ?? '';
}

export function localRecipe(text) {
  const round = /round|rond|circul|oval/.test(text);
  // Match furniture names before room hints or decorative accessories.
  const options = [
    [/vanity|coiffeuse|makeup|maquillage/, 'vanity-desk', 'Coiffeuse', 'Vanity', 1.10, 0.48, 0.78],
    [/mirror|miroir|psych[eé]/, 'arched-mirror', 'Miroir cintré', 'Arched mirror', 0.72, 0.35, 1.8],
    [/wine|\bvin\b|cave|bar cabinet/, 'wine-cabinet', 'Cave à vin', 'Wine cabinet', 0.9, 0.45, 1.65],
    [/stool|tabouret|\bbar\b/, 'bar-stools', 'Tabourets de bar', 'Bar stools', 1.15, 0.42, 0.85],
    [/lamp|luminaire|floor light/, 'arc-floor-lamp', 'Lampadaire', 'Floor lamp', 0.45, 0.65, 1.85],
    [/armchair|fauteuil|lounge chair|chair|chaise/, 'curved-armchair', 'Fauteuil', 'Armchair', 0.82, 0.82, 0.80],
    [/\btv\b|media|console/, 'tv-slatted-console', 'Meuble TV', 'TV console', 1.80, 0.42, 0.52],
    [/bench|banc/, 'entry-bench', 'Banc', 'Bench', 1.2, 0.40, 0.48],
    [/bookcase|biblioth|[eé]tag[eè]re|shelf|shelving|billy/, 'designer-bookcase', 'Bibliothèque', 'Bookcase', 1.2, 0.35, 2.02],
    [/coffee|basse|table/, 'marble-coffee-table', 'Table basse', 'Coffee table', round ? 0.9 : 1.15, round ? 0.9 : 0.62, 0.39],
    [/desk|bureau/, 'desk', 'Bureau', 'Desk', 1.4, 0.65, 0.75],
    [/buffet|commode|sideboard|enfilade|cabinet|storage unit/, 'fluted-sideboard', 'Buffet', 'Sideboard', 1.6, 0.45, 0.78]
  ];
  const found = options.find(([pattern]) => pattern.test(text));
  if (!found) return null;
  const [, recipe, fr, en, w, d, standardHeight] = found;
  // Leave 3 cm below the 45 cm sill. An explicit height always takes priority.
  const h = recipe === 'fluted-sideboard' && parseAnchor(text) === 'window' ? 0.42 : standardHeight;
  return { recipe, fr, en, defaults: { w, d, h, round: round || recipe === 'curved-armchair' } };
}
