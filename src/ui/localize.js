import { TOOL_MODES } from '../core/toolModes.js';

// Older renderers replace whole lists with English markup. Restrict this
// bridge to those generated labels. New features receive their own locale.
const labels = new Map(Object.entries({
  '🏠 3D Cutaway (All)': 'Vue d’ensemble 3D',
  '📐 2D Blueprint Plan': 'Plan 2D',
  'Catalog & Furniture': 'Ajouter un meuble',
  'IKEA METOD Kitchen': 'Cuisine IKEA METOD',
  'Dulux Wall Paints': 'Peintures Dulux',
  'Ambilly Sun & Lights': 'Soleil et éclairage',
  '✨ Prompt 3D & .GLB': 'Créer avec l’IA',
  'Budget & Shopping BOM': 'Liste d’achats',
  'Scenarios & JSON Storage': 'Projet et fichiers',
  'Original Promoteur White & Chalk': 'Blanc promoteur et craie',
  'Dulux · Light Beige & Linen (Ch. 1 & 2)': 'Dulux · Beige clair et lin (ch. 1 et 2)',
  'Dulux · Light Taupe (Ch. 3 Master)': 'Dulux · Taupe clair (ch. 3)',
  'Dulux · WC & Statement Accents': 'Dulux · WC et murs d’accent',
  'U-Kitchen · Doors, Worktop & Claustra': 'Cuisine en U · Façades, plan de travail et claustra',
  'Beige Doors (6)': 'Façades beiges (6)',
  'Countertop': 'Plan de travail',
  'Claustra & Hardware': 'Claustra et poignées',
  'Full': 'Plein', 'Half': 'Partiel', 'Off': 'Aucun',
  'Black': 'Noir', 'Brass': 'Laiton', 'Steel': 'Acier',
  'Open Full Kitchen Studio →': 'Tous les réglages de la cuisine →',
  'Pin Combo A': 'Épingler la référence A',
  'Unpin A': 'Détacher la référence A',
  'All Walls': 'Tous les murs', 'Accent Only': 'Mur d’accent',
  'Click any wall': 'Choisir un mur', 'All': 'Tous', 'Accent': 'Accent',
  '📏 Click 2 points in 3D to measure distance': 'Sélectionnez deux points à mesurer',
  '✥ Moving Mode Active': 'Déplacement actif',
  '✥ Move in 3D (2)': 'Déplacer (2)',
  'Selected furniture': 'Meuble sélectionné',
  'Height Y': 'Hauteur', 'Duplicate': 'Dupliquer', 'Delete (Del)': 'Supprimer (Suppr)',
  'Rotate 90° (R)': 'Pivoter de 90° (R)', 'Rotate 15° (Shift+R)': 'Pivoter de 15° (Maj+R)',
  '3-Seat': '3 places', 'Chaise L': 'Méridienne G', 'Chaise R': 'Méridienne D',
  '✨ Quick AI Refine': 'Modifier avec l’IA', 'Apply': 'Appliquer',
  'e.g. "30cm wider", "walnut", "brass legs"': 'Ex. « 30 cm plus large », « pieds en laiton »',
  'Summer (21 Jun)': 'Été (21 juin)', 'Equinox (21 Mar)': 'Équinoxe (21 mars)',
  'Autumn (22 Sep)': 'Automne (22 sept.)', 'Winter (21 Dec)': 'Hiver (21 déc.)',
  '▶ Play': '▶ Lire', '☁️ Neutral D65: OFF': 'D65 neutre désactivé', '☁️ Neutral D65: ON': 'D65 neutre activé',
  'Séjour (Dining #9 & Lounge #8)': 'Séjour (repas nº 9 et salon nº 8)',
  'Chambre 3 (DCL #1 + 2 Sconces #2)': 'Chambre 3 (DCL nº 1 et deux appliques nº 2)',
  'WC / Toilets': 'WC', 'Linen Dome': 'Dôme en lin', 'Brass Opal': 'Laiton et opale',
  'Matte Black': 'Noir mat', 'Rattan': 'Rotin', 'Flush Opal': 'Plafonnier opale',
  '+ IKEA PAX Wardrobe': '+ Armoire IKEA PAX', '+ IKEA BESTÅ TV Bench': '+ Meuble TV IKEA BESTÅ',
  '+ Oak Coffee Table': '+ Table basse en chêne', '+ Home Office Desk': '+ Bureau',
  '+ Bedside Nightstand': '+ Table de chevet', '+ IKEA STRANDMON / Lounge Chair': '+ Fauteuil IKEA STRANDMON',
  '+ Walnut Sideboard': '+ Buffet en noyer', '+ Potted Olive / Ficus Tree': '+ Olivier ou ficus en pot',
  '+ Woven Area Rug': '+ Tapis tissé', '+ Brass Arc Floor Lamp': '+ Lampadaire arqué en laiton',
  'No prompted components yet — try a recipe above or drop a .glb file!': 'Aucune création enregistrée. Essayez un exemple.',
  '+ Spawn': '+ Placer',
  'ON': 'Oui', 'OFF': 'Non', 'Cutaway': 'Coupe', 'Plinth': 'Socle',
  'ULTRA': 'Ultra', 'HIGH': 'Élevée', 'FAST': 'Rapide', 'MOBILE': 'Mobile', 'BATTERY': 'Économie',
  '⊞ Grid': 'Grille', '⏹ Exit Path Tracing': 'Quitter le rendu', '✨ Photo Render (RT)': 'Lancer le rendu',
  '📷 Save PNG': 'Enregistrer en PNG', '⏳ Building BVH…': 'Préparation de la scène…',
  'Denoise: AI': 'Débruitage IA', 'Denoise: Off': 'Sans débruitage',
  'Lamps: Auto': 'Lampes auto', 'Lamps: ON': 'Lampes allumées', 'Lamps: OFF': 'Lampes éteintes',
  'Render & Save Photo': 'Calculer et enregistrer', '📸 Render & Save Photo': 'Calculer et enregistrer',
  '⏳ Rendering photo…': 'Calcul en cours…', 'Compiling…': 'Compilation…',
  'AI Denoising…': 'Débruitage IA…', 'Ready (AI denoise failed, raw)': 'Rendu brut · échec du débruitage',
  'Render Ready ✓': 'Rendu terminé', 'Compiling GPU Shader…': 'Compilation du shader…',
  'Rendering Photo…': 'Calcul de la photo…', 'Path Tracing…': 'Tracé de rayons…',
  'Nothing to undo': 'Aucune action à annuler', 'Nothing to redo': 'Aucune action à rétablir',
  'Undone': 'Action annulée', 'Redone': 'Action rétablie',
  'Rendering high-res photo… keep the camera still': 'Calcul en cours. Gardez la caméra immobile.',
  'Saved high-res PNG render!': 'Image PNG enregistrée', 'Realtime': 'Temps réel',
  'True 2D Orthographic Blueprint mode': 'Plan orthographique 2D',
  'Eye-Level Walkthrough (1.65 m) — use WASD + drag to look': 'Visite à 1,65 m · Glissez pour regarder autour de vous',
  '3D Orbit mode': 'Exploration 3D',
  '🌙 Dark ArchViz Obsidian Studio': 'Thème sombre', '☀️ Warm Alabaster Light Studio': 'Thème clair',
  '4th Floor (R+4) Ambilly view ON': 'Vue depuis le R+4', 'Studio Plinth mode': 'Vue sur socle',
  'Auto-Hide exterior walls ON': 'Masquage automatique activé', 'Auto-Hide exterior walls OFF': 'Masquage automatique désactivé',
  'Door & Appliance Swing Overlay ON': 'Débattements affichés', 'Door Swings OFF': 'Débattements masqués',
  'TMA Electrical & Plumbing Plan ON': 'Plan TMA affiché', 'TMA Overlay OFF': 'Plan TMA masqué',
  '5 cm Grid & Magnetic Wall Snap ON': 'Grille de 5 cm et aimantation aux murs', 'Free Dragging ON': 'Déplacement libre',
  'Cleared measurements': 'Mesures effacées', 'First point set — click second point to measure': 'Premier point placé. Choisissez le second.',
  'Could not parse .glb/.gltf file': 'Impossible de lire le fichier GLB ou GLTF',
  'Using Built-in Designer Modeliser': 'Création hors ligne',
  'Unpinned Kitchen Combo A': 'Référence A détachée', 'Pinned Combo A — press Space to compare!': 'Référence A épinglée. Espace dans la scène pour comparer.',
  'All rooms reset to Original Promoteur White': 'Blanc promoteur appliqué dans toutes les pièces',
  'Applied Curated Dulux Mix': 'Palette Dulux appliquée'
}));

const modeLabels = {
  navigate: 'Explorer · Faites glisser la scène ou sélectionnez un élément',
  arrange: 'Déplacer · Faites glisser un meuble ou sa poignée de rotation',
  paint: 'Peindre · Sélectionnez un mur intérieur',
  measure: 'Mesurer · Sélectionnez deux points dans la scène',
  studio: 'Photo · Cadrez et réglez la lumière avant le rendu'
};
for (const mode of Object.values(TOOL_MODES)) {
  labels.set(`${mode.icon} ${mode.label} — ${mode.hint}`, modeLabels[mode.id]);
}

const finishDetails = {
  'Satin-Gloss (G55) · Bevelled Shaker Frame': 'Satiné brillant (G55) · Cadre biseauté',
  'Satin (G25) · Shaker + Beadboard': 'Satiné (G25) · Cadre rainuré',
  'Matte (G10) · Smooth Flat Slab (16 mm)': 'Mat (G10) · Façade lisse (16 mm)',
  'Ultra-Matte (G5) · Bevelled Edge + Grip': 'Ultramat (G5) · Chant biseauté avec prise',
  'High-Gloss (G88) · 3D Recessed J-Pull': 'Brillant (G88) · Prise intégrée'
};
const rooms = new Map([
  ['Séjour', 'Living room'], ['Cuisine', 'Kitchen'], ['Ch. 3 Master', 'Main bedroom'],
  ['Chambre 1', 'Bedroom 1'], ['Chambre 2', 'Bedroom 2'], ['SdB', 'Bathroom'],
  ['Entrée', 'Entrance'], ['WC', 'WC'], ['Loggia', 'Loggia']
]);
const roomName = (name, locale) => locale === 'fr' ? name.replace('Ch. 3 Master', 'Chambre 3') : rooms.get(name) || name;

const bilingual = new Map([
  ['WebGL interrompu · WebGL interrupted', ['WebGL interrompu', 'WebGL interrupted']],
  ['Vue restaurée · View restored', ['Vue restaurée', 'View restored']],
  ['Extérieur indisponible · Exterior unavailable', ['Extérieur indisponible', 'Exterior unavailable']],
  ['GLB en mémoire seulement · GLB only available in this tab', ['GLB en mémoire seulement', 'GLB only available in this tab']]
]);

const english = new Map(Object.entries({
  'Séjour (Dining #9 & Lounge #8)': 'Living room (dining #9 and lounge #8)',
  'Chambre 3 (DCL #1 + 2 Sconces #2)': 'Main bedroom (DCL #1 and two sconces #2)',
  'Salle de Bains': 'Bathroom', 'Entrée & Dégagement': 'Entry and hall',
  'Blanc': 'White', 'Noir': 'Black', 'Chêne': 'Oak', 'Brun': 'Brown', 'Noyer': 'Walnut',
  'Bouleau': 'Birch', 'Frêne': 'Ash', 'Effet': 'Concrete', 'Lin': 'Linen', 'Velours': 'Velvet',
  'Cuir': 'Leather', 'Anthracite': 'Charcoal', 'Chêne blanchi': 'Whitewashed oak',
  'Noyer brun': 'Brown walnut', 'Brun-noir': 'Black-brown', 'Blanc boisé': 'White wood',
  'Bouleau massif': 'Solid birch', 'Chêne clair': 'Light oak', 'Placage Chêne': 'Oak veneer',
  'Blanc cassé': 'Off-white', 'Chêne brun': 'Brown oak', 'Teinté Blanc': 'White stain',
  'Gris foncé': 'Dark grey', 'Blanc Mat': 'Matte white', 'Beige doux': 'Soft beige',
  'Noir + Laiton': 'Black + brass', 'Blanc + Laiton': 'White + brass'
}));

export function translateLabel(source, locale = 'fr') {
  const french = locale !== 'en';
  if (bilingual.has(source)) return bilingual.get(source)[french ? 0 : 1];
  if (rooms.has(source)) return roomName(source, locale);
  const room = source.match(/^(→ )?(.+?)( \([\d.]+ m²\)| Walls| · \d+×\d+ cm · N:.*)?$/);
  if (room && rooms.has(room[2])) {
    const name = roomName(room[2], locale);
    if (room[3] === ' Walls' && french) return 'Murs · ' + name;
    return (room[1] || '') + name + (room[3] || '').replace(' W:', french ? ' O:' : ' W:');
  }
  if (/^GLB manquant · Missing GLB \(\d+\)$/.test(source)) {
    return source.replace('GLB manquant · Missing GLB', french ? 'GLB manquant' : 'Missing GLB');
  }
  if (!french) return english.get(source) ?? source;
  if (labels.has(source)) return labels.get(source);
  if (Object.hasOwn(finishDetails, source)) return finishDetails[source];
  return source
    .replace(/^Paintable area: ([\d.]+ m² · Dulux Valentine)$/, 'Surface à peindre · $1')
    .replace(/^(\d+ × \d+ cm · [\d–+]+) guests$/, '$1 personnes')
    .replace(/^Click any bed below to add a 160×200 Queen bed in CH(\d)\.$/, 'Choisissez un lit de 160 × 200 cm pour la chambre $1.')
    .replace(/^Clean Render Ready ✓ \(AI (.+)\)$/, 'Rendu débruité en $1')
    .replace(/^Sunrise (\d+:\d+)$/, 'Lever $1')
    .replace(/^Sunset (\d+:\d+)$/, 'Coucher $1')
    .replace(/^Az (.+) · Elev (.+)$/, 'Azimut $1 · Élévation $2')
    .replace(/^Clear \((\d+)\)$/, 'Effacer ($1)')
    .replace(/^→ Paint ([A-Z0-9]+)$/, '→ Peindre $1')
    .replace(/^(\d+) saved$/, '$1 en mémoire')
    .replace(/^Load\/Save Scenario ([ABC])$/, 'Charger ou enregistrer la variante $1')
    .replace(/^Save current design to Slot ([ABC])$/, 'Enregistrer la variante $1')
    .replace(/^Estimated Total: (.+ €) — Click to open Budget BOM$/, 'Total estimé · $1 · Ouvrir la liste d’achats')
    .replace(/^Duplicated (.+)$/, 'Copie de $1')
    .replace(/^Removed (.+)$/, 'Suppression de $1')
    .replace(/^Added (.+) to (.+)$/, 'Ajout de $1 · $2')
    .replace(/^Living Sofa → (.+)$/, 'Canapé du séjour → $1')
    .replace(/^Measured (.+)$/, 'Mesure · $1')
    .replace(/^Swapped → (.+)$/, 'Remplacé par $1')
    .replace(/^🎨 Painted (.+) → (.+)$/, 'Peinture · $1 → $2')
    .replace(/^Updated ([A-Z0-9]+) light fixture$/, 'Luminaire modifié · $1')
    .replace(/^Importing & saving (.+)…$/, 'Importation de $1…')
    .replace(/^Spawned (.+) in (.+)$/, 'Ajout de $1 · $2')
    .replace(/^Photo Path Tracing active (.+)$/, 'Rendu en cours $1')
    .replace(/^Photo cancelled: (.+)$/, 'Photo annulée · $1')
    .replace(/^Ray tracing failed: (.+)$/, 'Échec du rendu · $1')
    .replace(/^Realtime AO & Bloom FX: (.+)$/, 'Effets en temps réel · $1');
}

// Only known renderer labels are translated. Input values, asset names and
// custom labels stay untouched. Original source is cached per node to allow
// repeated locale changes, including when a renderer updates just its title.
const roots = [
  '#room-jump-select', '#top-mode-hint', '#top-budget-pill', '#toast', '#drawer-title', '#layers-menu',
  '#mode-subbar', '#panel-catalog', '#panel-kitchen', '#panel-paint', '#season-grid', '#fixture-room-list',
  '#sun-sunrise-lbl', '#sun-sunset-lbl', '#sun-angles-val', '#btn-sun-play', '#btn-d65-toggle',
  '#custom-lib-count', '#custom-lib-list',
  '[data-scenario]', '#insp-title', '#insp-subtitle', '#insp-body', '#rt-hud'
].join(',');
const original = new WeakMap();

function applyLabel(node, attribute, locale) {
  const current = attribute ? node.getAttribute(attribute) : node.data;
  if (!current?.trim()) return;
  const previous = original.get(node);
  const source = previous?.written === current ? previous.source : current;
  const value = source.trim();
  const translated = translateLabel(value, locale);
  const written = source.replace(value, () => translated);
  if (current !== written) {
    if (attribute) node.setAttribute(attribute, written);
    else node.data = written;
  }
  if (written === source) original.delete(node);
  else original.set(node, { source, written });
}

function update(element, locale) {
  if (element.closest('[data-fr], [contenteditable], textarea, #lighting-extras, #studio-extras, #ai-preview')) return;
  if (element.id === 'insp-title' && document.getElementById('insp-move-btn')) return;
  if (element.matches('[data-scenario], #top-budget-pill, [data-insp-action], [data-insp-rot]')) {
    applyLabel(element, 'title', locale);
    if (element.matches('[data-insp-action], [data-insp-rot]')) element.setAttribute('aria-label', element.title);
  }
  if (element.id === 'insp-refine-input') applyLabel(element, 'placeholder', locale);
  if (element.matches('input, textarea')) return;
  for (const child of element.childNodes) {
    if (child.nodeType === 1) update(child, locale);
    else if (child.nodeType === 3 && child.data.trim()) {
      if (element.closest('#custom-lib-list') && !element.matches('[data-respawn-idx]') &&
        !element.matches('#custom-lib-list > div:only-child:not(:has(button))')) continue;
      applyLabel(child, null, locale);
    }
  }
}

const listeners = [];
export function localizeDynamic(locale = 'fr') {
  for (const listener of listeners.splice(0)) listener.disconnect();
  // Reconnect only the affected list. Updating Text.data never retriggers
  // childList, and title/placeholder writes take place while disconnected.
  const options = { subtree: true, childList: true, attributes: true, attributeFilter: ['title', 'placeholder'] };
  for (const root of document.querySelectorAll(roots)) {
    const observer = new MutationObserver(records => {
      observer.disconnect();
      for (const target of new Set(records.map(record => record.target))) {
        if (root.contains(target)) update(target, locale);
      }
      observer.observe(root, options);
    });
    update(root, locale);
    observer.observe(root, options);
    listeners.push(observer);
  }
}
