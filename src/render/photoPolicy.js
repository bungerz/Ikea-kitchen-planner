// Sizes refer to output pixels, independent of CSS and device pixel ratio.
export function photoDimensions({ width, height, longSide, aspect, limited, maxSize = 4096 }) {
  if (width === undefined && height === undefined) {
    if (longSide !== undefined) {
      width = aspect >= 1 ? longSide : Math.max(1, Math.round(longSide * aspect));
      height = aspect >= 1 ? Math.max(1, Math.round(longSide / aspect)) : longSide;
    } else {
      width = 2560;
      height = 1440;
    }
  }
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError('Photo dimensions must be positive whole pixels');
  }
  const maxEdge = Math.min(maxSize, limited ? 1280 : 3840);
  const maxPixels = limited ? 1280 * 720 : 3840 * 2160;
  const factor = Math.min(1, maxEdge / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  return {
    width: Math.max(1, Math.round(width * factor)),
    height: Math.max(1, Math.round(height * factor)),
    scaled: factor < 1
  };
}

// Keep ordinary previews at one sample per frame. Split larger frames so the
// browser can handle input and cancellation between individual tile draws.
export function traceTiles(width, height, limited) {
  const edge = limited ? 768 : 2048;
  const tiles = n => Math.min(4, Math.max(1, Math.ceil(n / edge)));
  return [tiles(width), tiles(height)];
}

// Light centres sit just outside the rendered shade, measured from each TMA
// anchor. Keep the fixture coordinates in the catalogue as the only source.
export function areaLightPosition(point, styles = {}) {
  const { kind, x, y, z, room } = point;
  if (kind === 'sconce') return [x, y + 0.04, z + 0.18];
  if (kind === 'flush' || styles[room] === 'flush-minimal') return [x, y - 0.12, z];
  const drop = kind === 'dining-pendant' ? 0.82 : 0.48;
  const clearance = kind === 'dining-pendant' && ['brass-opal', 'matte-black'].includes(styles[room])
    ? 0.18 : styles[room] === 'brass-opal' ? 0.27 : 0.22;
  return [x, y - drop - clearance, z];
}

// Called only when entering tracing or when geometry was marked dirty.
// The tracer keeps its acceleration structure on camera and lighting changes.
// Force a new build for deformed geometry without a reliable change counter.
export function geometrySignature(scene) {
  scene.updateMatrixWorld(true);
  const parts = [];
  let dynamic = false;
  scene.traverseVisible(obj => {
    if (!obj.isMesh) return;
    if (obj.isSkinnedMesh || obj.morphTargetInfluences || obj.isBatchedMesh) dynamic = true;
    const g = obj.geometry;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    parts.push([
      obj.id, g.id, g.index?.version, g.drawRange.start, g.drawRange.count,
      obj.count, obj.instanceMatrix?.version, obj.instanceColor?.version,
      ...Object.values(g.attributes).map(a => a.version ?? a.data?.version),
      ...materials.map(m => m.id), ...obj.matrixWorld.elements
    ].join(','));
  });
  return dynamic ? null : parts.join('|');
}

// Read overlapping input windows and keep only their cores. Edge tiles use
// actual image bounds, with the same exposure applied to every window.
export function* denoiseTiles(width, height, limited) {
  const edge = limited ? 384 : 768;
  const halo = 64;
  for (let y = 0; y < height; y += edge) {
    for (let x = 0; x < width; x += edge) {
      const left = Math.max(0, x - halo), bottom = Math.max(0, y - halo);
      const right = Math.min(width, x + edge), top = Math.min(height, y + edge);
      yield {
        x, y, right, top, left, bottom,
        width: Math.min(width, right + halo) - left,
        height: Math.min(height, top + halo) - bottom
      };
    }
  }
}
