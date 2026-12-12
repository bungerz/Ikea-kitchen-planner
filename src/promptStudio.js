import { DULUX_PAINTS, DOORS } from './catalogs/materials.js';
import { IKEA_BEDS, IKEA_SOFAS, MOBILIFIVER_TABLES } from './catalogs/furniture.js';
import { loadAiConfig } from './ai/config.js';
import { applyLocalEditPatch, cheaperAlternative, tryEditSelectedPrompt } from './ai/edits.js';
import {
  detectRoomFromPrompt, parseDimensions, parseMaterials, parseAnchor,
  parseStyle, parseShoppingIntent, localRecipe
} from './ai/intent.js';
import { canGenerate, generateModel } from './ai/providers.js';
import { buildRecipeParts, normalizeDimensions } from './ai/recipes.js';
import { validateDesignItem, ModelValidationError } from './ai/schema.js';

export { loadAiConfig, saveAiConfig } from './ai/config.js';
export { applyLocalEditPatch };

function existingCommand(t, targetRoom) {
  // 1. Ambilly Sun & Time commands ("sunset", "winter sun 10am", "morning 9:00", "golden hour")
  if (/(sun|soleil|sunset|coucher|sunrise|lever|golden hour|winter|hiver|summer|[eé]t[eé]|noon|midi|\d{1,2}\s*(?:h|am|pm|:00|:30))/.test(t)
      && !/(\d\s*(cm|mm)|table|sofa|bed|lit|mirror|miroir|sideboard|buffet|chair|fauteuil|lamp)/.test(t)) {
    let season = null;
    if (/winter|hiver|dec/.test(t)) season = 'winter';
    else if (/summer|[eé]t[eé]|jun|juin/.test(t)) season = 'summer';
    else if (/spring|printemps|mar/.test(t)) season = 'spring';
    else if (/autumn|automne|sep/.test(t)) season = 'autumn';

    let hour = null;
    if (/sunset|coucher|golden/.test(t)) hour = season === 'winter' ? 16.5 : 20.25;
    else if (/sunrise|lever/.test(t)) hour = season === 'winter' ? 8.3 : 6.2;
    else if (/noon|midi/.test(t)) hour = 13.0;
    else if (/night|nuit|evening|soir/.test(t)) hour = 21.5;
    else {
      const hm = t.match(/(\d{1,2})\s*(?:[h:](\d{2})?)?\s*(am|pm)?/i);
      if (hm) {
        let h = parseInt(hm[1], 10);
        const m = hm[2] ? parseInt(hm[2], 10) / 60 : 0;
        if (hm[3]?.toLowerCase() === 'pm' && h < 12) h += 12;
        if (hm[3]?.toLowerCase() === 'am' && h === 12) h = 0;
        if (h >= 0 && h <= 23) hour = h + m;
      }
    }
    if (season || hour !== null) {
      return {
        type: 'setSun',
        season,
        hour,
        message: `Updated Ambilly R+4 Solar Simulation${season ? ` (${season})` : ''}${hour !== null ? ` @ ${Math.floor(hour)}h${String(Math.round((hour % 1) * 60)).padStart(2, '0')}` : ''}`
      };
    }
  }

  // 2. Wall Paint command (Dulux Valentine / Original White)
  if (!localRecipe(t) && targetRoom !== 'loggia' && /(paint|peind|peinture|mur|wall|dulux|couleur|color)/.test(t) && !/(selected|this|chair|table|cabinet|sideboard)/.test(t)) {
    const accentOnly = /(accent|headboard|t[eê]te de lit|un mur|one wall)/.test(t);
    let paint = DULUX_PAINTS.find(p =>
      t.includes(p.name.toLowerCase()) || t.includes(p.shortName.toLowerCase()) || t.includes(p.id.replace('dv-', ''))
    );
    if (!paint) {
      if (/original|origine|blanc|white|reset/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'original-white');
      else if (/taupe/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-taupe-clair');
      else if (/lin|linen/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-lin-naturel');
      else if (/beige|sable|cachemire/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-beige-cachemire');
      else if (/sauge|sage|vert|green/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-vert-sauge');
      else if (/terracotta|argile/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-terracotta-douce');
      else if (/bleu|navy|nuit/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-bleu-nuit');
      else if (/anthracite|charbon|noir/.test(t)) paint = DULUX_PAINTS.find(p => p.id === 'dv-anthracite');
    }
    if (paint) {
      return {
        type: 'paintRoom',
        roomId: targetRoom,
        paintId: paint.id,
        accentOnly,
        message: `Painted ${targetRoom.toUpperCase()} (${accentOnly ? 'Accent Wall' : 'All Walls'}) → ${paint.brand} ${paint.name}`
      };
    }
  }

  // 3. Extend / retract Mobili Fiver table
  if (/(extend|rallong|agrandir (la )?table|mobilifiver|mobili fiver|retract|fermer)/.test(t) && !/(add|create|cr[eé]er|ajout|coffee|basse)/.test(t)) {
    const matchedModel = MOBILIFIVER_TABLES.find(tb => t.includes(tb.id));
    let extStep = null;
    if (/240|220|295|full|max|complet/.test(t)) extStep = 2;
    else if (/200|180|mid|half|mi/.test(t)) extStep = 1;
    else if (/160|140|120|close|ferm|retract|compact/.test(t)) extStep = 0;
    else if (/extend|rallong|agrand/.test(t)) extStep = 2;
    if (matchedModel || extStep !== null) {
      return {
        type: 'updateTable',
        modelId: matchedModel?.id || null,
        extensionStep: extStep,
        message: `Updated Mobili Fiver table${matchedModel ? ` to ${matchedModel.name}` : ''}${extStep !== null ? ` (step ${extStep}/2)` : ''}`
      };
    }
  }

  // 4. Swap IKEA Bed / Sofa / Kitchen Door
  const matchedBed = IKEA_BEDS.find(b => t.includes(b.id) || t.includes(b.series.toLowerCase()));
  if (matchedBed) {
    const bedRoom = ['ch3', 'ch1', 'ch2'].includes(targetRoom) ? targetRoom : 'ch3';
    return { type: 'updateBed', roomId: bedRoom, modelId: matchedBed.id, message: `Swapped ${bedRoom.toUpperCase()} Queen Bed → IKEA ${matchedBed.name}` };
  }
  const matchedSofa = IKEA_SOFAS.find(s => t.includes(s.id) || t.includes(s.name.toLowerCase()));
  if (matchedSofa) {
    return { type: 'updateSofa', modelId: matchedSofa.id, message: `Swapped Living Room Sofa → IKEA ${matchedSofa.name}` };
  }
  const matchedDoor = DOORS.find(d => t.includes(d.name.toLowerCase())) ||
    DOORS.find(d => t.includes(d.id.split('-')[0]) && (!t.includes('marron') || d.id.includes('marron')));
  if (matchedDoor && /(kitchen|cuisine|door|porte|fa[cç]ade|metod)/.test(t)) {
    return { type: 'updateKitchenDoor', doorId: matchedDoor.id, message: `Swapped IKEA METOD Kitchen Fronts → ${matchedDoor.name}` };
  }
}

function localModel(recipe, text, en) {
  const size = normalizeDimensions(parseDimensions(text, recipe.defaults));
  const { mainMat, accentMetal, fabricMat } = parseMaterials(text);
  const spec = { recipe: recipe.recipe, ...size, mainMat, accentMetal, fabricMat };
  spec.parts = buildRecipeParts(spec.recipe, spec);
  const name = en ? recipe.en : recipe.fr;
  return { name, ...spec };
}

function proposeEdit(selected, patch, locale) {
  const item = structuredClone(selected);
  applyLocalEditPatch(item, patch);
  if (item.kind === 'customParametric') validateDesignItem(item);
  if (JSON.stringify(item) === JSON.stringify(selected)) {
    return { type: 'noop', message: locale === 'en'
      ? 'This catalogue model does not support that change.'
      : 'Ce modèle du catalogue ne permet pas cette modification.' };
  }
  return { type: 'spawnComponent', edit: true, item, message: item.label };
}

// The returned item is always a draft. Only the placement controller commits
// the draft, its library entry and any user-supplied purchase fields together.
export async function interpretPromptAsync(rawPrompt, {
  activeRoom = 'sejour', selectedItem = null, aiConfig, signal, onProgress,
  timeoutMs, locale = 'fr'
} = {}) {
  signal?.throwIfAborted();
  const en = locale === 'en';
  const prompt = String(rawPrompt || '').trim();
  if (!prompt) return { type: 'noop', message: en ? 'Describe your furniture.' : 'Décrivez votre meuble.' };
  const { text, purchase, brand, budgetEur } = parseShoppingIntent(prompt);
  const t = text.toLowerCase();
  const targetRoom = detectRoomFromPrompt(t, activeRoom);
  const recipe = localRecipe(t);
  const anchor = parseAnchor(t);
  const cheaper = /cheaper|less expensive|moins ch[eè]r|plus [eé]conomique/.test(t);
  const editing = /\b(it|this|selected|refine|modify|edit|modifier|modifier le|celui-ci|cet objet)\b/.test(t);
  const edit = tryEditSelectedPrompt(t, selectedItem);
  if (!selectedItem && !recipe && (cheaper || editing || /wider|narrower|plus large|brass legs|pieds en laiton/.test(t))) {
    return { type: 'clarify', message: en ? 'Which piece should I change?' : 'Quel meuble souhaitez-vous modifier ?' };
  }
  if (selectedItem && cheaper) return cheaperAlternative(selectedItem, budgetEur, locale);
  if (edit && (!recipe || editing) && !purchase) return proposeEdit(selectedItem, edit.patch, locale);

  const command = existingCommand(t, targetRoom);
  if (command && !purchase) return command;
  const cfg = aiConfig || loadAiConfig();
  const previous = editing && selectedItem?.kind === 'customParametric' ? selectedItem : null;
  let model, fallback = '';
  if (canGenerate(cfg)) {
    try {
      model = await generateModel(text, cfg, { selectedItem: previous, signal, onProgress, timeoutMs });
    } catch (error) {
      signal?.throwIfAborted();
      if (error.name === 'AbortError') throw error;
      if (error.name === 'TimeoutError') fallback = en ? 'Request timed out.' : 'Délai dépassé.';
      else if (error instanceof ModelValidationError || error instanceof SyntaxError) {
        fallback = en ? 'Provider returned an invalid design.' : 'Le modèle reçu est invalide.';
      } else {
        fallback = en ? 'Provider unavailable. Check access or CORS.' : 'Service indisponible. Vérifiez l’accès ou les règles CORS.';
      }
      onProgress?.(fallback);
    }
  }
  signal?.throwIfAborted();
  const online = Boolean(model);
  if (!model) {
    if (previous || !recipe) {
      if (fallback) return { type: 'noop', message: fallback };
      return { type: 'clarify', message: en ? 'Which type of furniture should I design?' : 'Quel type de meuble souhaitez-vous créer ?' };
    }
    onProgress?.(en ? 'Offline design' : 'Création hors ligne');
    model = localModel(recipe, t, en);
  }

  const { name, ...spec } = model;
  if (online && !previous) {
    // Explicit user dimensions win over model estimates. The builder fits
    // the whole assembly to these declared bounds before placement.
    const requested = parseDimensions(t, spec);
    if (['w', 'd', 'h'].some(key => requested[key] !== spec[key])) {
      Object.assign(spec, normalizeDimensions(requested));
    }
  }
  const { w, d, h } = spec;
  const label = name || previous?.label || (en ? 'Design' : 'Création');
  const item = validateDesignItem({
    uid: previous?.uid ?? 'prompt-' + (crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(2)).join('-')),
    kind: 'customParametric', room: previous?.room ?? targetRoom,
    label: label + ' (' + Math.round(w * 100) + '×' + Math.round(d * 100) + ')',
    promptSource: text,
    w, d, h, x: previous?.x ?? 0, z: previous?.z ?? 0, rotY: previous?.rotY ?? 0,
    anchor: anchor ?? previous?.anchor ?? 'free', budgetEur: budgetEur ?? previous?.budgetEur ?? null,
    style: parseStyle(t) || previous?.style || '',
    finish: spec.mainMat?.finish || spec.mainMat?.type || spec.parts[0].mat.finish || spec.parts[0].mat.type,
    spec
  });
  // An IKEA request that did not match a priced catalog entry remains a
  // search suggestion, even if a remote model supplied a convincing label.
  if (brand || purchase) item.suggestion = { brand, product: purchase?.product || (recipe ? recipe[en ? 'en' : 'fr'] : label) };
  const provider = online ? cfg.provider : (en ? 'Offline' : 'Hors ligne');
  const verify = item.suggestion ? (en ? ' · Unverified' : ' · À vérifier') : '';
  return {
    type: 'spawnComponent', item, edit: Boolean(previous), ...(purchase ? { purchase } : {}),
    message: [fallback, provider, item.label + verify].filter(Boolean).join(' · ')
  };
}
