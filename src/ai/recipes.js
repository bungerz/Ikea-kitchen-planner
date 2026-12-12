// Pure constructors used by the offline prompt engine and imported v2 recipes.
export const RECIPES = [
  'fluted-sideboard', 'tv-slatted-console', 'arched-mirror', 'curved-armchair',
  'designer-bookcase', 'marble-coffee-table', 'vanity-desk', 'bar-stools',
  'arc-floor-lamp', 'entry-bench', 'wine-cabinet', 'desk'
];

export function normalizeDimensions({ w, d, h }) {
  const limit = (value, min, max) => Math.round(Math.max(min, Math.min(max, value)) * 10000) / 10000;
  return { w: limit(w, 0.25, 3.5), d: limit(d, 0.25, 3), h: limit(h, 0.18, 2.45) };
}

/**
 * Generates a rich declarative Schema v2 `parts[]` array for a named designer recipe!
 */
export function buildRecipeParts(recipe, { w, d, h, mainMat, accentMetal, fabricMat }) {
  const parts = [];
  const legMat = accentMetal || { type: 'metal', color: '#C8A156' };
  const bodyMat = mainMat || { type: 'wood', finish: 'walnut' };
  const softMat = fabricMat || { type: 'fabric', color: '#E5DDD0' };

  if (recipe === 'fluted-sideboard' || recipe === 'tv-slatted-console') {
    const legH = Math.min(0.17, h * 0.22);
    const bodyH = h - legH - 0.03;
    const bodyY = legH + bodyH / 2;
    // Main cabinet carcass
    parts.push({ shape: 'box', pos: [0, bodyY, 0], size: [w - 0.012, bodyH, d - 0.036], mat: bodyMat });
    // Top beveled slab
    parts.push({ shape: 'box', role: 'top', bevel: 0.004, pos: [0, h - 0.015, 0], size: [w, 0.03, d], mat: bodyMat });
    // Architectural fluted vertical slats across front!
    const slatCount = Math.max(8, Math.min(34, Math.floor(w / 0.055)));
    for (let i = 0; i < slatCount; i++) {
      const sx = -w / 2 + 0.04 + ((w - 0.08) * i) / (slatCount - 1);
      parts.push({ shape: 'box', pos: [sx, bodyY, d / 2 - 0.009], size: [0.022, bodyH - 0.06, 0.018], mat: bodyMat });
    }
    // 4 slender tapered legs + brass caps
    for (const lx of [-w / 2 + 0.12, w / 2 - 0.12]) {
      for (const lz of [-d / 2 + 0.07, d / 2 - 0.07]) {
        parts.push({ shape: 'cylinder', pos: [lx, legH / 2, lz], size: [0.028, legH, 0.028], mat: legMat });
      }
    }
  } else if (recipe === 'arched-mirror') {
    const mw = Math.max(0.55, w);
    const mh = Math.max(1.55, h);
    // Outer arched brass/black frame
    parts.push({ shape: 'arch', pos: [0, mh / 2, 0], size: [mw, mh, 0.035], mat: legMat });
    // Inner reflective arched mirror glass
    parts.push({ shape: 'arch', pos: [0, mh / 2, 0.014], size: [mw - 0.045, mh - 0.045, 0.016], mat: { type: 'mirror' } });
    // Rear easel support leg
    parts.push({ shape: 'box', pos: [0, mh * 0.35, -0.22], size: [0.03, mh * 0.72, 0.03], rot: [0.28, 0, 0], mat: legMat });
  } else if (recipe === 'curved-armchair') {
    const seatH = 0.42;
    // 4 slender legs
    for (const lx of [-w * 0.34, w * 0.34]) {
      for (const lz of [-d * 0.32, d * 0.32]) {
        parts.push({ shape: 'cylinder', pos: [lx, 0.14, lz], size: [0.032, 0.28, 0.032], mat: legMat });
      }
    }
    // Plush rounded seat cushion
    parts.push({ shape: 'cylinder', pos: [0, seatH - 0.08, 0.02], size: [w * 0.88, 0.18, d * 0.86], mat: softMat });
    // Sculptural curved barrel backrest & armrests
    const segs = 7;
    const rad = w * 0.42;
    for (let i = 0; i < segs; i++) {
      const a = -Math.PI * 0.82 + (Math.PI * 0.64 * i) / (segs - 1);
      const bx = Math.cos(a) * rad;
      const bz = Math.sin(a) * rad * 0.85;
      parts.push({
        shape: 'cylinder',
        pos: [bx, seatH + 0.16, bz],
        size: [0.18, 0.42, 0.18],
        mat: softMat
      });
    }
    // Warm accent lumbar pillow
    parts.push({ shape: 'box', pos: [0, seatH + 0.12, -d * 0.16], size: [0.36, 0.24, 0.11], rot: [-0.2, 0, 0], mat: { type: 'fabric', color: '#B58468' } });
  } else if (recipe === 'designer-bookcase') {
    // Architectural side uprights & shelves
    parts.push({ shape: 'box', pos: [-w / 2 + 0.018, h / 2, 0], size: [0.035, h, d], mat: bodyMat });
    parts.push({ shape: 'box', pos: [ w / 2 - 0.018, h / 2, 0], size: [0.035, h, d], mat: bodyMat });
    parts.push({ shape: 'box', pos: [0, h / 2, -d / 2 + 0.01], size: [w, h, 0.018], mat: bodyMat });
    const shelfCount = Math.max(4, Math.min(7, Math.round(h / 0.36)));
    const bookColors = ['#D6CEC2', '#8E9E8F', '#C48B73', '#3D4854', '#EAE4D8', '#A6886D'];
    for (let i = 0; i <= shelfCount; i++) {
      const sy = 0.08 + ((h - 0.12) * i) / shelfCount;
      parts.push({ shape: 'box', pos: [0, sy, 0.01], size: [w - 0.04, 0.028, d - 0.02], mat: bodyMat });
      // Style shelves with minimalist books & ceramic bowls!
      if (i > 0 && i < shelfCount) {
        const bx = (i % 2 === 0 ? -w * 0.26 : w * 0.18);
        for (let b = 0; b < 4; b++) {
          parts.push({
            shape: 'box',
            pos: [bx + b * 0.036, sy + 0.12, 0.02],
            size: [0.028, 0.20 + (b % 2) * 0.03, 0.17],
            mat: { type: 'matte', color: bookColors[(i + b) % bookColors.length] }
          });
        }
        parts.push({
          shape: 'sphere',
          pos: [-bx * 0.85, sy + 0.09, 0.02],
          size: [0.14, 0.15, 0.14],
          mat: { type: 'matte', color: '#E8E2D7' }
        });
      }
    }
  } else if (recipe === 'marble-coffee-table') {
    const topMat = mainMat?.type === 'marble' ? mainMat : { type: 'marble', color: '#F3F1EC' };
    if (Math.abs(w - d) < 0.15) {
      // Sculptural round coffee table with fluted wood/stone pedestal!
      parts.push({ shape: 'cylinder', pos: [0, h - 0.02, 0], size: [w, 0.04, w], mat: topMat });
      parts.push({ shape: 'cylinder', pos: [0, (h - 0.04) / 2, 0], size: [w * 0.36, h - 0.04, w * 0.36], mat: bodyMat });
      parts.push({ shape: 'cylinder', pos: [0, 0.015, 0], size: [w * 0.52, 0.03, w * 0.52], mat: legMat });
    } else {
      parts.push({ shape: 'box', pos: [0, h - 0.02, 0], size: [w, 0.04, d], mat: topMat });
      parts.push({ shape: 'box', pos: [-w * 0.34, (h - 0.04) / 2, 0], size: [0.08, h - 0.04, d * 0.72], mat: legMat });
      parts.push({ shape: 'box', pos: [ w * 0.34, (h - 0.04) / 2, 0], size: [0.08, h - 0.04, d * 0.72], mat: bodyMat });
    }
  } else if (recipe === 'vanity-desk') {
    // Bedroom dressing table + backlit round LED mirror + bouclé pouf!
    parts.push({ shape: 'box', pos: [0, h - 0.07, 0], size: [w, 0.14, d], mat: bodyMat });
    for (const lx of [-w / 2 + 0.06, w / 2 - 0.06]) {
      for (const lz of [-d / 2 + 0.06, d / 2 - 0.06]) {
        parts.push({ shape: 'cylinder', pos: [lx, (h - 0.14) / 2, lz], size: [0.028, h - 0.14, 0.028], mat: legMat });
      }
    }
    // Round backlit mirror above desk
    parts.push({ shape: 'cylinder', pos: [0, h + 0.36, -d / 2 + 0.03], size: [0.58, 0.022, 0.58], rot: [Math.PI / 2, 0, 0], mat: { type: 'emissive', color: '#FFE0B0' } });
    parts.push({ shape: 'cylinder', pos: [0, h + 0.36, -d / 2 + 0.045], size: [0.54, 0.018, 0.54], rot: [Math.PI / 2, 0, 0], mat: { type: 'mirror' } });
    // Bouclé round ottoman pouf tucked in front
    parts.push({ shape: 'cylinder', pos: [0, 0.22, d / 2 + 0.16], size: [0.40, 0.44, 0.40], mat: softMat });
  } else if (recipe === 'bar-stools') {
    // Pair of designer 65cm kitchen counter stools!
    const offsets = w >= 0.95 ? [-w * 0.28, w * 0.28] : [0];
    for (const ox of offsets) {
      parts.push({ shape: 'cylinder', pos: [ox, 0.65, 0], size: [0.36, 0.06, 0.36], mat: softMat });
      parts.push({ shape: 'box', pos: [ox, 0.78, -0.15], size: [0.34, 0.16, 0.04], mat: bodyMat });
      for (const lx of [-0.14, 0.14]) {
        for (const lz of [-0.14, 0.14]) {
          parts.push({ shape: 'cylinder', pos: [ox + lx, 0.32, lz], size: [0.02, 0.64, 0.02], mat: legMat });
        }
      }
      parts.push({ shape: 'torus', pos: [ox, 0.22, 0], size: [0.28, 0.02, 0.02], rot: [Math.PI / 2, 0, 0], mat: legMat });
    }
  } else if (recipe === 'arc-floor-lamp') {
    parts.push({ shape: 'cylinder', pos: [0, 0.04, -0.22], size: [0.34, 0.08, 0.34], mat: { type: 'marble', color: '#F2EFEA' } });
    parts.push({ shape: 'cylinder', pos: [0, h * 0.48, -0.22], size: [0.024, h * 0.88, 0.024], mat: legMat });
    parts.push({ shape: 'box', pos: [0, h - 0.12, 0.05], size: [0.022, 0.022, 0.56], rot: [-0.15, 0, 0], mat: legMat });
    parts.push({ shape: 'sphere', pos: [0, h - 0.18, 0.30], size: [0.24, 0.24, 0.24], mat: { type: 'emissive', color: '#FFD89E' } });
  } else if (recipe === 'entry-bench') {
    parts.push({ shape: 'box', pos: [0, h - 0.08, 0], size: [w, 0.05, d], mat: bodyMat });
    parts.push({ shape: 'box', pos: [0, h - 0.025, 0], size: [w - 0.04, 0.07, d - 0.04], mat: softMat });
    parts.push({ shape: 'box', pos: [0, 0.14, 0], size: [w - 0.14, 0.025, d - 0.08], mat: bodyMat });
    for (const lx of [-w / 2 + 0.06, w / 2 - 0.06]) {
      for (const lz of [-d / 2 + 0.05, d / 2 - 0.05]) {
        parts.push({ shape: 'cylinder', pos: [lx, (h - 0.08) / 2, lz], size: [0.032, h - 0.08, 0.032], mat: legMat });
      }
    }
  } else if (recipe === 'wine-cabinet') {
    parts.push({ shape: 'box', pos: [0, h / 2, 0], size: [w, h, d], mat: bodyMat });
    parts.push({ shape: 'box', pos: [0, h * 0.62, d / 2 + 0.004], size: [w - 0.08, h * 0.56, 0.015], mat: { type: 'glass', color: '#D4E4EC' } });
    // Subtle dark wine bottles inside
    for (let r = 0; r < 3; r++) {
      for (let c = -2; c <= 2; c++) {
        parts.push({ shape: 'cylinder', pos: [c * (w * 0.14), h * 0.42 + r * 0.22, 0.02], size: [0.055, 0.22, 0.055], rot: [Math.PI / 2, 0, 0], mat: { type: 'matte', color: '#243528' } });
      }
    }
  } else {
    // Fallback refined cabinet/table
    const legH = 0.16;
    parts.push({ shape: 'box', pos: [0, legH + (h - legH) / 2, 0], size: [w, h - legH, d], mat: bodyMat });
    for (const lx of [-w / 2 + 0.08, w / 2 - 0.08]) {
      for (const lz of [-d / 2 + 0.06, d / 2 - 0.06]) {
        parts.push({ shape: 'cylinder', pos: [lx, legH / 2, lz], size: [0.026, legH, 0.026], mat: legMat });
      }
    }
  }
  return parts;
}
