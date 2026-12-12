import { IKEA_BEDS, IKEA_SOFAS } from '../catalogs/furniture.js';
import { WOOD_FINISHES, SOFA_FABRICS } from '../catalogs/materials.js';
import { buildRecipeParts, normalizeDimensions } from './recipes.js';

export function tryEditSelectedPrompt(t, selectedItem) {
  if (!selectedItem) return null;
  const isModifyIntent = /^(make|change|set|switch|turn|scale|resize|wider|narrower|taller|shorter|bigger|smaller|plus grand|plus large|modifier|changer|agrandir|r[eé]duire)/.test(t)
    || /\b(selected|this one|this|it|celui-ci|cet objet)\b/.test(t);
  const delta = /(?:\d+\s*(?:mm|cm|m)\s*(?:de\s+)?(?:wider|narrower|taller|shorter|deeper|(?:plus|moins)\s+(?:large|haut|profond))|legs?|pieds?)/.test(t);
  if (!isModifyIntent && !delta) return null;

  // Don't hijack room paint / bed / sofa global commands if user named another room
  if (/(paint|peind|mur|wall)/.test(t)) return null;

  const patch = {};
  const changes = [];

  // Scale percentage ("scale 120%", "bigger", "smaller")
  const pct = t.match(/(\d+)\s*%/);
  if (pct) {
    const f = Math.max(0.4, Math.min(2.2, parseInt(pct[1], 10) / 100));
    patch.scaleMult = f;
    changes.push(`scale ${pct[1]}%`);
  } else if (/\b(bigger|larger|plus grand)\b/.test(t)) {
    patch.scaleMult = 1.15; changes.push('+15% size');
  } else if (/\b(smaller|plus petit)\b/.test(t)) {
    patch.scaleMult = 0.85; changes.push('-15% size');
  }

  // Delta width / height ("30cm wider", "wider", "taller 95cm")
  const translated = t.replace(/(?:de\s+)?plus large/g, 'wider').replace(/(?:de\s+)?moins large/g, 'narrower')
    .replace(/(?:de\s+)?plus haut/g, 'taller').replace(/(?:de\s+)?moins haut/g, 'shorter').replace(/(?:de\s+)?plus profond/g, 'deeper');
  const deltaMatch = translated.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\s*(wider|narrower|taller|shorter|deeper)/i);
  if (deltaMatch) {
    let val = parseFloat(deltaMatch[1].replace(',', '.'));
    val /= ({ mm: 1000, cm: 100, m: 1 }[deltaMatch[2]]);
    const dir = deltaMatch[3].toLowerCase();
    if (dir === 'wider') { patch.dw = val; changes.push(`+${Math.round(val * 100)}cm wide`); }
    if (dir === 'narrower') { patch.dw = -val; changes.push(`-${Math.round(val * 100)}cm wide`); }
    if (dir === 'taller') { patch.dh = val; changes.push(`+${Math.round(val * 100)}cm tall`); }
    if (dir === 'shorter') { patch.dh = -val; changes.push(`-${Math.round(val * 100)}cm tall`); }
    if (dir === 'deeper') { patch.dd = val; changes.push(`+${Math.round(val * 100)}cm deep`); }
  } else if (/\b(wider|plus large)\b/.test(t)) {
    patch.dw = 0.20; changes.push('+20cm wide');
  } else if (/\b(narrower|moins large)\b/.test(t)) {
    patch.dw = -0.20; changes.push('-20cm wide');
  } else if (/\b(taller|plus haut)\b/.test(t)) {
    patch.dh = 0.15; changes.push('+15cm tall');
  }

  // Material / Finish change on selected component
  if (/noyer|walnut/.test(t)) { patch.woodFinish = 'walnut'; changes.push('Walnut'); }
  else if (/ch[eê]ne|oak/.test(t)) { patch.woodFinish = 'oak'; changes.push('Oak'); }
  else if (/bouleau|birch/.test(t)) { patch.woodFinish = 'birch'; changes.push('Birch'); }
  else if (/blanc|white/.test(t)) { patch.woodFinish = 'white'; changes.push('White'); }
  else if (/marbre|marble/.test(t)) { patch.isMarble = true; changes.push('Marble'); }
  else if (/laiton|brass/.test(t)) { patch.metalColor = '#C8A156'; changes.push('Brass'); }
  else if (/noir|black/.test(t)) { patch.woodFinish = 'blackAsh'; patch.metalColor = '#1F2023'; changes.push('Black'); }

  if (/sauge|sage|vert|green/.test(t)) { patch.fabricHex = '#7D9280'; patch.sofaFabric = 'vert-sauge'; changes.push('Sage Green'); }
  else if (/terracotta/.test(t)) { patch.fabricHex = '#BA765B'; patch.sofaFabric = 'terracotta'; changes.push('Terracotta'); }
  else if (/boucl[eé]|cr[eè]me/.test(t)) { patch.fabricHex = '#EAE3D6'; patch.sofaFabric = 'boucle-creme'; changes.push('Bouclé Cream'); }
  else if (/\blin\b|beige/.test(t)) { patch.fabricHex = '#DDD4C6'; patch.sofaFabric = 'beige-lin'; changes.push('Linen Beige'); }

  if (/laiton|brass/.test(t)) patch.metalColor = '#C8A156';
  if (/legs?|pieds?/.test(t) && patch.metalColor) patch.legs = true;
  if (changes.length === 0) return null;
  return {
    type: 'editSelected',
    uid: selectedItem.uid,
    patch,
    message: `Updated "${selectedItem.label}" → ${changes.join(', ')}`
  };
}

/**
 * Helper to apply an iterative local `editSelected` patch onto any furniture item.
 */
export function applyLocalEditPatch(item, patch) {
  if (item.kind === 'customGlb') {
    if (patch.scaleMult) item.scaleFactor = (item.scaleFactor || 1) * patch.scaleMult;
    return;
  }
  if (item.kind === 'sofa') {
    if (patch.sofaFabric) item.fabric = patch.sofaFabric;
    return;
  }
  if (item.kind === 'diningTable' || item.kind === 'bed') {
    if (patch.woodFinish) item.finish = patch.woodFinish;
    return;
  }
  if (item.kind === 'customParametric' && item.spec) {
    const s = item.spec;
    const mult = patch.scaleMult || 1;
    const next = normalizeDimensions({
      w: s.w * mult + (patch.dw || 0),
      d: s.d * mult + (patch.dd || 0),
      h: s.h * mult + (patch.dh || 0)
    });
    const { w: nw, d: nd, h: nh } = next;
    const factors = [nw / s.w, nh / s.h, nd / s.d];
    item.w = s.w = nw;
    item.d = s.d = nd;
    item.h = s.h = nh;

    if (patch.woodFinish) s.mainMat = { type: 'wood', finish: patch.woodFinish };
    if (patch.isMarble) s.mainMat = { type: 'marble', color: '#F3F1EC' };
    if (patch.metalColor) s.accentMetal = { type: 'metal', color: patch.metalColor };
    if (patch.fabricHex) s.fabricMat = { type: 'fabric', color: patch.fabricHex };

    // Regenerate multi-part recipe geometry cleanly with new dims & materials!
    if (s.recipe) {
      s.parts = buildRecipeParts(s.recipe, {
        w: nw, d: nd, h: nh,
        mainMat: s.mainMat,
        accentMetal: s.accentMetal,
        fabricMat: s.fabricMat
      });
    } else if (Array.isArray(s.parts)) {
      // Compute ratios from the previous dimensions before any replacement.
      s.parts.forEach(p => {
        p.size = p.size.map((value, i) => value * factors[i]);
        p.pos = p.pos.map((value, i) => value * factors[i]);
        if (p.radiusBottom) p.radiusBottom *= factors[0];
        const leg = p.role === 'leg' || (!p.role && ['box', 'cylinder'].includes(p.shape)
          && p.pos[1] <= p.size[1] / 2 + 0.02 && p.size[0] < nw * 0.3 && p.size[2] < nd * 0.5);
        if (patch.legs && leg) p.mat = { type: 'metal', color: patch.metalColor };
        if (patch.woodFinish && p.mat?.type === 'wood') p.mat.finish = patch.woodFinish;
        if (!patch.legs && patch.metalColor && p.mat?.type === 'metal') p.mat.color = patch.metalColor;
        if (patch.fabricHex && p.mat?.type === 'fabric') p.mat.color = patch.fabricHex;
      });
    }
    if (patch.woodFinish) item.finish = patch.woodFinish;
    if (patch.metalColor) item.accentMetal = patch.metalColor;
    item.label = (item.label || 'Design').replace(/\(\d+×\d+\)/, `(${Math.round(nw * 100)}×${Math.round(nd * 100)})`);
    return;
  }
  // Standard quick-add furniture (wardrobe, tvUnit, sideboard, desk, coffeeTable, etc.)
  const mult = patch.scaleMult || 1;
  item.w = Math.max(0.25, Math.min(3.5, (item.w || 1) * mult + (patch.dw || 0)));
  item.d = Math.max(0.25, Math.min(3.0, (item.d || 0.5) * mult + (patch.dd || 0)));
  item.h = Math.max(0.18, Math.min(2.45, (item.h || 0.75) * mult + (patch.dh || 0)));
  if (patch.woodFinish && WOOD_FINISHES[patch.woodFinish]) item.finish = patch.woodFinish;
  if (patch.sofaFabric && SOFA_FABRICS.find(f => f.id === patch.sofaFabric)) item.finish = patch.sofaFabric;
}

// Project catalogue prices are estimates. For kinds without a priced series
// return search terms only, retaining the dimensions of the proposed object.
export function cheaperAlternative(selected, budgetEur, locale) {
  const item = structuredClone(selected);
  const catalog = item.kind === 'bed' ? IKEA_BEDS : item.kind === 'sofa' ? IKEA_SOFAS : null;
  const current = catalog?.find(row => row.id === item.modelId);
  delete item.priceEur;
  const target = current && catalog.filter(row => row.priceEur < current.priceEur && row.priceEur <= (budgetEur ?? Infinity))
    .sort((a, b) => a.priceEur - b.priceEur)[0];
  if (target) {
    item.modelId = target.id;
    item.label = 'IKEA ' + target.name;
    delete item.suggestion;
    Object.assign(item, item.kind === 'bed'
      ? { finish: target.defaultFinish, w: target.outerW, d: target.outerL, h: target.headboardH }
      : { fabric: target.defaultFabric, chaise: target.defaultChaise, w: target.w,
          d: target.supportsChaise && ['left', 'right'].includes(target.defaultChaise) ? target.chaiseD : target.d, h: target.h });
    return { type: 'spawnComponent', edit: true, item, message: item.label + ' · ' + target.priceEur + ' € (catalogue)' };
  }
  if (catalog) return { type: 'noop', message: locale === 'en' ? 'No cheaper match in this catalogue.' : 'Aucun modèle moins cher dans ce catalogue.' };
  item.suggestion = { brand: 'IKEA', product: item.label || item.kind };
  return { type: 'spawnComponent', edit: true, item, message: locale === 'en'
    ? 'IKEA search only. Price and availability unverified.'
    : 'Recherche IKEA uniquement. Prix et disponibilité à vérifier.' };
}
