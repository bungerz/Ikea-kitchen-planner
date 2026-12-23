import { ROOMS, IKEA_BEDS, IKEA_SOFAS, MOBILIFIVER_TABLES, LIGHT_FIXTURES, TMA_LIGHT_POINTS } from '../catalogs/furniture.js';
import { DOORS, COUNTERTOPS, DULUX_PAINTS, SOFA_FABRICS, WOOD_FINISHES } from '../catalogs/materials.js';
import { computeRoomWallAreaM2 } from './floorplan.js';
import { cleanText, purchaseLine, summarizeLines, validPrice } from './shopping.js';
export { exportBudgetCsv } from './shopping.js';

// Existing project assumptions. These are never shown as live retailer prices.
const GENERIC_PRICES_EUR = {
  wardrobe: 690, tvUnit: 349, coffeeTable: 199, desk: 249, nightstand: 89,
  armchair: 279, sideboard: 449, plant: 85, rug: 229, floorLamp: 129, customParametric: 350
};
const FIXTURE_UNIT_PRICE_EUR = {
  'scandi-linen': 79, 'brass-opal': 119, 'matte-black': 95, 'natural-rattan': 69, 'flush-minimal': 49
};
const DOOR_SERIES_ESTIMATE_EUR = {
  'bodbyn-blanc-casse': 4450, 'stensund-beige': 4150, 'havstorp-beige': 3850,
  'upplov-mat-beige-fonce': 4350, 'voxtorp-brillant-gris-brun': 4690, 'havstorp-marron-beige': 3850
};
const SERIES = new Map([['bed', IKEA_BEDS], ['sofa', IKEA_SOFAS], ['diningTable', MOBILIFIVER_TABLES]]);
const definition = item => SERIES.get(item.kind)?.find(model => model.id === item.modelId);
const EN_ROOMS = { sejour: 'Living room', kitchen: 'Kitchen', ch1: 'Bedroom 1', ch2: 'Bedroom 2', ch3: 'Main bedroom',
  sdb: 'Bathroom', entree: 'Entrance', wc: 'WC', loggia: 'Loggia' };
export const purchaseRoomName = (id, fr) => {
  const room = ROOMS.find(room => room.id === id);
  if (!room) return cleanText(id) || '—';
  return fr ? (id === 'ch3' ? 'Chambre 3' : room.shortName) : EN_ROOMS[id] || room.shortName;
};
// Translate only the original display labels. Keep catalog names and custom titles verbatim.
const FR_ITEMS = {
  'Master Bed (Ch. 3)': 'Lit double', 'Nightstand L (Ch. 3)': 'Chevet gauche',
  'Nightstand R (Ch. 3)': 'Chevet droit', 'PAX Dressing (Ch. 3)': 'Dressing PAX',
  'Desk / Vanity (Ch. 3)': 'Bureau / Coiffeuse', 'Queen Bed (Ch. 1)': 'Lit double', 'Queen Bed (Ch. 2)': 'Lit double',
  'Nightstand (Ch. 1)': 'Chevet', 'PAX Wardrobe (Ch. 1)': 'Armoire PAX', 'Wardrobe (Ch. 2)': 'Armoire',
  'IKEA Sofa (Séjour)': 'Canapé IKEA', 'TV Console & OLED TV': 'Meuble TV et téléviseur OLED',
  'Walnut Coffee Table': 'Table basse en noyer', 'Living Area Rug': 'Tapis du séjour',
  'Mobili Fiver Dining Table': 'Table à manger Mobili Fiver', 'Olive Tree': 'Olivier',
  'Loggia Lounge Chair 1': 'Fauteuil de loggia 1', 'Loggia Lounge Chair 2': 'Fauteuil de loggia 2',
  'Loggia Bistro Table': 'Table de bistrot', 'IKEA PAX Wardrobe': 'Armoire IKEA PAX',
  'IKEA BESTÅ TV Bench': 'Meuble TV IKEA BESTÅ', 'Oak Coffee Table': 'Table basse en chêne',
  'Home Office Desk': 'Bureau', 'Bedside Nightstand': 'Chevet', 'IKEA STRANDMON / Lounge Chair': 'Fauteuil IKEA STRANDMON',
  'Walnut Sideboard': 'Buffet en noyer', 'Potted Olive / Ficus Tree': 'Olivier ou ficus en pot',
  'Woven Area Rug': 'Tapis tissé', 'Brass Arc Floor Lamp': 'Lampadaire en laiton'
};
const dimensions = values => values.every(n => Number.isFinite(n) && n > 0)
  ? values.map(n => Math.round(n * 1000) / 10).join(' × ') : '';

export function estimateItemPriceEur(item) {
  if (!item || item.suggestion) return null;
  if (validPrice(item.priceEur)) return item.priceEur;
  const price = definition(item)?.priceEur ?? GENERIC_PRICES_EUR[item.kind];
  return validPrice(price) ? price : null;
}

export function furnitureLine(item, fr = false) {
  const model = definition(item);
  let size = [item.w, item.d, item.h];
  if (item.kind === 'customGlb') size = size.map(metres => metres * (item.scaleFactor ?? 1));
  if (model) {
    if (item.kind === 'bed') size = [model.outerW, model.outerL, model.headboardH];
    if (item.kind === 'sofa') {
      const chaise = model.supportsChaise && ['left', 'right'].includes(item.chaise ?? model.defaultChaise);
      size = [model.w, chaise ? model.chaiseD : model.d, model.h];
    }
    if (item.kind === 'diningTable') size = [model.lengths[item.extensionStep ?? 0], model.width, model.height];
  }
  const label = cleanText(item.label) || cleanText(item.kind);
  const custom = item.kind === 'customParametric' || item.kind === 'customGlb';
  const suggestion = item.suggestion;
  const brand = suggestion ? cleanText(suggestion.brand)
    : custom ? 'Custom / to be made'
    : item.kind === 'diningTable' && model ? 'Mobili Fiver'
    : model || /^(IKEA |PAX |BESTÅ )/.test(label) ? 'IKEA' : '';
  const materials = custom && Array.isArray(item.spec?.parts)
    ? [...new Set([item.spec.mainMat, ...item.spec.parts.map(part => part.mat)]
      .map(mat => cleanText(mat?.finish || mat?.color || mat?.type)).filter(Boolean))].slice(0, 4)
    : [];
  const finish = model?.finishes?.find(f => f.id === item.finish)?.label ||
    SOFA_FABRICS.find(f => f.id === item.fabric)?.name || item.fabric ||
    (fr && Object.hasOwn(WOOD_FINISHES, item.finish) ? WOOD_FINISHES[item.finish].name : item.finish) ||
    materials.join(' · ');
  const product = suggestion ? cleanText(suggestion.product) : model?.name || '';
  const priceType = validPrice(item.priceEur) ? 'entered' : custom ? 'custom' : model ? 'catalog' : 'estimate';
  const detail = item.kind === 'sofa' && ['left', 'right'].includes(item.chaise)
    ? (fr ? 'Méridienne ' + (item.chaise === 'left' ? 'gauche' : 'droite') : 'Chaise ' + item.chaise)
    : item.kind === 'customParametric' && !suggestion && !validPrice(item.priceEur)
      ? (fr ? 'Forfait provisoire à confirmer par devis' : 'Provisional allowance pending a quote') : '';
  return {
    id: 'item:' + item.uid, itemUid: item.uid, category: 'Furniture', roomIds: [item.room], room: purchaseRoomName(item.room, fr),
    variant: JSON.stringify([item.kind, item.modelId, item.glbId, product, item.finish, item.fabric, item.chaise]),
    name: fr && !custom && Object.hasOwn(FR_ITEMS, label) ? FR_ITEMS[label] : label,
    brand, product, dimensions: dimensions(size), finish, detail, custom,
    suggestion: Boolean(suggestion), unitPriceEur: estimateItemPriceEur(item), priceType
  };
}

function kitchenLines(k, fr) {
  const doors = DOORS.find(d => d.id === k.doorId) || DOORS[2];
  const top = COUNTERTOPS.find(c => c.id === k.countertopId) || COUNTERTOPS[4];
  const perMeter = top.id.startsWith('karlby-') ? 165
    : top.id.startsWith('saljan-') || top.id.includes('quartz') ? 135 : 85;
  const common = { category: 'Kitchen', room: purchaseRoomName('kitchen', fr), roomIds: ['kitchen'], priceType: 'estimate' };
  const lines = [{
    ...common, id: 'kitchen:doors', variant: doors.id + '/' + k.hardware, brand: 'IKEA',
    name: fr ? 'Cuisine en U' : 'U-shaped kitchen', product: 'METOD · ' + doors.name, finish: doors.name,
    detail: (fr ? 'Caissons, tiroirs, façades, plinthes et quincaillerie, hors électroménager'
      : 'Frames, drawers, fronts, plinths and hardware, excluding appliances')
      + (!k.layout ? '' : fr ? '. Estimation du plan IKEA de départ : vos changements de meubles ne sont pas comptés'
        : '. Estimate for the original IKEA plan: your cabinet changes are not counted'),
    unitPriceEur: DOOR_SERIES_ESTIMATE_EUR[doors.id]
  }, {
    ...common, id: 'kitchen:worktop', variant: top.id, brand: 'IKEA', name: fr ? 'Plan de travail' : 'Worktop',
    product: top.name, finish: top.finish, detail: '≈ 5.2 m × ' + perMeter + ' €/m · ' + top.thicknessCm + ' cm',
    unitPriceEur: 5.2 * perMeter
  }];
  if (k.claustraHeight !== 'off') {
    const full = k.claustraHeight === 'full';
    lines.push({
      ...common, id: 'kitchen:claustra', variant: k.claustraHeight + '/' + k.claustraFinish,
      name: full ? (fr ? 'Claustra pleine hauteur' : 'Full-height slats') : (fr ? 'Claustra bas' : 'Half-height slats'),
      finish: k.claustraFinish, detail: fr ? 'Sur le muret de 120 cm' : 'Above the 120 cm half-wall',
      unitPriceEur: full ? 490 : 320
    });
  }
  return lines;
}

function paintLines(paints, fr) {
  const groups = new Map();
  for (const [id, cfg] of Object.entries(paints)) {
    if (!cfg || cfg.paintId === 'original-white' || !ROOMS.some(room => room.id === id)) continue;
    const paint = DULUX_PAINTS.find(p => p.id === cfg.paintId);
    if (!paint) continue;
    const area = computeRoomWallAreaM2(id, cfg.coverage);
    if (area <= 0) continue;
    if (!groups.has(paint.id)) groups.set(paint.id, { paint, roomIds: [], areaHundredths: 0 });
    const group = groups.get(paint.id);
    group.areaHundredths += Math.round(area * 100);
    group.roomIds.push(id);
  }

  return Array.from(groups.values(), ({ paint, roomIds, areaHundredths }) => {
    // At 10 m²/L, 2 coats plus 10% require exactly 22/10000 L per hundredth of a m².
    // Count complete 2.5 L pots before rounding for display (45.46 m² needs 10.0012 L).
    const volume = areaHundredths * 22;
    const liters = volume / 10000;
    const pots = Math.ceil(volume / 25000);
    const areaM2 = areaHundredths / 100;
    const rooms = roomIds.map(id => purchaseRoomName(id, fr));
    return {
      id: 'paint:' + paint.id, variant: paint.id, roomIds, room: rooms.join(' + '),
      name: fr ? 'Peinture murale' : 'Wall paint', product: paint.name, brand: paint.brand,
      finish: paint.finish + ' · ' + paint.hex, category: 'Paint', qty: pots, priceType: 'estimate', unitPriceEur: 42,
      detail: areaM2 + ' m² · ' + (fr ? '2 couches' : '2 coats') + ' + 10% · ' + liters + ' L → ' + pots + ' × 2.5 L',
      paint: { paintId: paint.id, name: paint.name, hex: paint.hex, areaM2, liters, pots, rooms }
    };
  });
}

function fixtureLines(fixtures, fr) {
  return TMA_LIGHT_POINTS.map(point => {
    const styleId = fixtures[point.room] || point.defaultStyle;
    const model = LIGHT_FIXTURES.find(f => f.id === styleId);
    return {
      id: 'light:' + point.id, variant: styleId, category: 'Lighting', room: purchaseRoomName(point.room, fr), roomIds: [point.room],
      name: fr ? ({ pendant: 'Suspension', 'dining-pendant': 'Suspension de table', flush: 'Plafonnier', sconce: 'Applique' })[point.kind]
        : point.kind, product: model?.name, detail: 'TMA · ' + point.id,
      unitPriceEur: FIXTURE_UNIT_PRICE_EUR[styleId], priceType: 'estimate'
    };
  });
}

export function computeApartmentBudget(state) {
  const fr = state.locale === 'fr';
  const lines = [
    ...(state.items ?? []).map(item => furnitureLine(item, fr)),
    ...kitchenLines(state.kitchen ?? {}, fr),
    ...paintLines(state.roomPaints ?? {}, fr),
    ...fixtureLines(state.roomFixtures ?? {}, fr)
  ].map(line => purchaseLine(line, state.purchases));
  const paintSummary = lines.filter(l => l.paint).map(l => ({ ...l.paint, costEur: l.totalEur }));
  const category = name => summarizeLines(lines.filter(l => l.category === name)).totalEur;
  const { totalEur, unpriced } = summarizeLines(lines);
  return {
    lines, paintSummary,
    totals: {
      furnitureEur: category('Furniture'), kitchenEur: category('Kitchen'), paintEur: category('Paint'),
      lightingEur: category('Lighting'), grandTotalEur: totalEur, unpriced
    }
  };
}
