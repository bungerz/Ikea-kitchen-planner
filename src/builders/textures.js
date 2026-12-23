import * as THREE from 'three';

/* =========================================================================
 * PROCEDURAL PBR TEXTURES ENGINE (CACHED: ALBEDO + NORMAL + ROUGHNESS MAPS!)
 * Generates faithful paired PBR materials for CASSIOPÉE Lot 17:
 * - Kevin Taupe 60x60 concrete-effect porcelain tile (Réf. 4880309)
 * - Egger Chêne du Nord Naturel (EL 2970) bedroom laminate planks
 * - SDB Faïence Kevin Taupe 25x40 & Kevin Decor Chaud Mat 25x40
 * - Rich Mobili Fiver Walnut, Natural Oak, Birch, Woven Fabric & Countertops
 * - Subtle Roller-Plaster Wall Normal Map for Dulux Valentine paints
 * ========================================================================= */

const texCache = new Map();

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeNoise2D(seed) {
  const rng = makeRng(seed);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];

  const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const grad = (hash, x, y) => {
    const h = hash & 3;
    return ((h & 1) ? -x : x) + ((h & 2) ? -y : y);
  };

  function noise(x, y) {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    return lerp(
      lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u),
      lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u),
      v
    );
  }

  return function fbm(x, y, octaves = 4) {
    let val = 0, amp = 0.5, freq = 1, max = 0;
    for (let i = 0; i < octaves; i++) {
      val += noise(x * freq, y * freq) * amp;
      max += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return (val / max) * 0.5 + 0.5;
  };
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const IS_MOBILE_DEVICE = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile|SM-F/i.test(navigator.userAgent || '');

// Decode before filtering, then encode once. The short LUTs avoid pow() per
// texel and keep the manual Android mip chain, including NPOT wall tiles.
const linear16 = Uint16Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return Math.round(65535 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
});
const encoded = Uint8Array.from({ length: 65536 }, (_, i) => {
  const c = i / 65535;
  return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
});

function averageSrgb(a, b, c, d) {
  return encoded[(linear16[a] + linear16[b] + linear16[c] + linear16[d] + 2) >> 2];
}

/**
 * Builds a WebGL2-compliant DataTexture with an explicit pure-JS box-filtered mipmap pyramid
 * down to 1×1 without allocating extra canvases.
 * Completely bypasses gl.generateMipmap() on immutable SRGB8_ALPHA8 textures (Three.js r181
 * Android Chrome / ANGLE driver bug #32246 where mip levels > 0 read corrupted blue/black VRAM).
 */
export function buildSrgbDataTexture(canvas, { repX = 1, repY = 1, wrap = true } = {}) {
  if (!canvas || !canvas.width || !canvas.height) return null;
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx || typeof ctx.getImageData !== 'function') return null;

  const w0 = canvas.width;
  const h0 = canvas.height;
  const imgData = ctx.getImageData(0, 0, w0, h0);
  const src0 = new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);

  const mipmaps = [{ data: src0, width: w0, height: h0 }];
  let prev = src0;
  let pw = w0;
  let ph = h0;
  while (pw > 1 || ph > 1) {
    const nw = Math.max(1, pw >> 1);
    const nh = Math.max(1, ph >> 1);
    const next = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      const sy0 = Math.min(ph - 1, y * 2);
      const sy1 = Math.min(ph - 1, sy0 + 1);
      for (let x = 0; x < nw; x++) {
        const sx0 = Math.min(pw - 1, x * 2);
        const sx1 = Math.min(pw - 1, sx0 + 1);
        const i00 = (sy0 * pw + sx0) * 4;
        const i10 = (sy0 * pw + sx1) * 4;
        const i01 = (sy1 * pw + sx0) * 4;
        const i11 = (sy1 * pw + sx1) * 4;
        const di = (y * nw + x) * 4;
        next[di]     = averageSrgb(prev[i00], prev[i10], prev[i01], prev[i11]);
        next[di + 1] = averageSrgb(prev[i00 + 1], prev[i10 + 1], prev[i01 + 1], prev[i11 + 1]);
        next[di + 2] = averageSrgb(prev[i00 + 2], prev[i10 + 2], prev[i01 + 2], prev[i11 + 2]);
        next[di + 3] = (prev[i00 + 3] + prev[i10 + 3] + prev[i01 + 3] + prev[i11 + 3] + 2) >> 2;
      }
    }
    mipmaps.push({ data: next, width: nw, height: nh });
    prev = next;
    pw = nw;
    ph = nh;
  }

  const tex = new THREE.DataTexture(src0, w0, h0, THREE.RGBAFormat);
  tex.mipmaps = mipmaps;
  tex.generateMipmaps = false;
  tex.flipY = true;
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repX, repY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = IS_MOBILE_DEVICE ? 4 : 8;
  tex.userData.shared = true; // Never disposed by disposeObject3D()!
  tex.needsUpdate = true;
  return tex;
}

function finalizeTexture(canvas, { srgb = true, repX = 1, repY = 1 } = {}) {
  if (srgb) {
    const dt = buildSrgbDataTexture(canvas, { repX, repY, wrap: true });
    if (dt) return dt;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = IS_MOBILE_DEVICE ? 4 : 8;
  tex.userData.shared = true; // Never disposed by disposeObject3D()!
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable tangent-space NormalMap CanvasTexture from a Float32 height buffer [0..1].
 */
function buildNormalFromHeight(heightBuf, w, h, strength = 2.0, repX = 1, repY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const hL = heightBuf[y * w + xm];
      const hR = heightBuf[y * w + xp];
      const hU = heightBuf[ym * w + x];
      const hD = heightBuf[yp * w + x];

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      img.data[idx]     = clampByte((dx * invLen * 0.5 + 0.5) * 255);
      img.data[idx + 1] = clampByte((dy * invLen * 0.5 + 0.5) * 255);
      img.data[idx + 2] = clampByte((dz * invLen * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, { srgb: false, repX, repY });
}

/**
 * Generates a tileable grayscale RoughnessMap CanvasTexture from a Float32 buffer [0..1].
 */
function buildGrayscaleTexture(buf, w, h, repX = 1, repY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = clampByte(buf[i] * 255);
    const idx = i * 4;
    img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = v;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, { srgb: false, repX, repY });
}

/**
 * 0. Shared Subtle Painted-Plaster Normal Map (makes matte Dulux walls react softly to grazing sun!)
 */
export function getWallPlasterNormalMap(repX = 4, repY = 4) {
  const key = `wallNormal:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);
  const size = 128;
  const fbm = makeNoise2D(31337);
  const hBuf = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      hBuf[y * size + x] = fbm(x * 0.14, y * 0.14, 3) * 0.65 + fbm(x * 0.42, y * 0.42, 2) * 0.35;
    }
  }
  const normalMap = buildNormalFromHeight(hBuf, size, size, 0.85, repX, repY);
  texCache.set(key, normalMap);
  return normalMap;
}

/**
 * 1. Floor: Grès Cérame Rectifié Effet Béton Taupe 60x60 (Réf. 4880309) + Joint 113 Gris Ciment
 * Returns full PBR bundle: { map, normalMap, roughnessMap }
 */
export function getTaupeTileTextures(repX = 10, repY = 10) {
  const key = `taupeTile:${repX.toFixed(1)}:${repY.toFixed(1)}`;
  if (texCache.has(key)) return texCache.get(key);

  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(4880309);
  const img = ctx.createImageData(size, size);
  const hBuf = new Float32Array(size * size);
  const rBuf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = y * size + x;
      const idx = pIdx * 4;
      const isGrout = x < 4 || y < 4;
      const isBevel = !isGrout && (x < 6 || y < 6 || x >= size - 2 || y >= size - 2);
      if (isGrout) {
        img.data[idx] = 120; img.data[idx + 1] = 115; img.data[idx + 2] = 109; img.data[idx + 3] = 255;
        hBuf[pIdx] = 0.12;
        rBuf[pIdx] = 0.94; // Dead-matte cement grout
      } else {
        const n = fbm(x * 0.015, y * 0.015, 4);
        const fine = fbm(x * 0.09, y * 0.09, 2);
        const delta = (n - 0.5) * 20 + (fine - 0.5) * 6;
        const bevelDark = isBevel ? -5 : 0;
        img.data[idx]     = clampByte(158 + delta + bevelDark);
        img.data[idx + 1] = clampByte(150 + delta * 0.96 + bevelDark);
        img.data[idx + 2] = clampByte(140 + delta * 0.92 + bevelDark);
        img.data[idx + 3] = 255;
        hBuf[pIdx] = (isBevel ? 0.65 : 0.85) + (n - 0.5) * 0.14 + (fine - 0.5) * 0.08;
        rBuf[pIdx] = 0.54 + n * 0.18 + (fine - 0.5) * 0.06; // Satin concrete porcelain sheen
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, size, size, 2.2, repX, repY);
  const roughnessMap = buildGrayscaleTexture(rBuf, size, size, repX, repY);
  const res = { map, normalMap, roughnessMap };
  texCache.set(key, res);
  return res;
}

/**
 * 2. Floor: Egger Natur Sense 8/32 Classic — Chêne du Nord Naturel (EL 2970)
 * Returns full PBR bundle: { map, normalMap, roughnessMap }
 */
export function getOakLaminateTextures(repX = 3, repY = 4) {
  const key = `oakLam:${repX.toFixed(1)}:${repY.toFixed(1)}`;
  if (texCache.has(key)) return texCache.get(key);

  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(2970);
  const rng = makeRng(2970);

  const planks = 6;
  const pw = size / planks;
  const offsets = Array.from({ length: planks }, () => Math.floor(rng() * size));
  const tones = Array.from({ length: planks }, () => (rng() - 0.5) * 16);

  const img = ctx.createImageData(size, size);
  const hBuf = new Float32Array(size * size);
  const rBuf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = y * size + x;
      const p = Math.min(planks - 1, Math.floor(x / pw));
      const lx = x - p * pw;
      const ly = (y + offsets[p]) % size;
      const idx = pIdx * 4;
      const seam = lx < 1.8 || ly < 1.8;

      const grain = Math.sin((lx * 0.25 + fbm(lx * 0.04, ly * 0.008, 3) * 10)) * 0.5 + 0.5;
      const streak = fbm(lx * 0.16, ly * 0.014, 3);
      const t = tones[p] + (grain - 0.5) * 16 + (streak - 0.5) * 14;
      const seamDark = seam ? -36 : 0;

      img.data[idx]     = clampByte(203 + t + seamDark);
      img.data[idx + 1] = clampByte(176 + t * 0.88 + seamDark);
      img.data[idx + 2] = clampByte(139 + t * 0.72 + seamDark);
      img.data[idx + 3] = 255;

      hBuf[pIdx] = seam ? 0.10 : (0.78 + grain * 0.10 + (streak - 0.5) * 0.12);
      rBuf[pIdx] = seam ? 0.92 : (0.46 + (1.0 - grain) * 0.14 + (streak - 0.5) * 0.08);
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, size, size, 2.0, repX, repY);
  const roughnessMap = buildGrayscaleTexture(rBuf, size, size, repX, repY);
  const res = { map, normalMap, roughnessMap };
  texCache.set(key, res);
  return res;
}

/**
 * 3. Loggia Outdoor Concrete Paving Tile
 */
export function getLoggiaTileTextures(repX = 8, repY = 4) {
  const key = `loggia:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(9011);
  const img = ctx.createImageData(size, size);
  const hBuf = new Float32Array(size * size);
  const rBuf = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = y * size + x;
      const idx = pIdx * 4;
      const seam = x < 3 || y < 3;
      const nv = fbm(x * 0.04, y * 0.04, 3);
      const n = (nv - 0.5) * 20;
      const base = seam ? 115 : 172 + n;
      img.data[idx] = clampByte(base);
      img.data[idx + 1] = clampByte(base - 2);
      img.data[idx + 2] = clampByte(base - 5);
      img.data[idx + 3] = 255;
      hBuf[pIdx] = seam ? 0.15 : 0.72 + nv * 0.20;
      rBuf[pIdx] = seam ? 0.96 : 0.80 + nv * 0.14;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, size, size, 2.2, repX, repY);
  const roughnessMap = buildGrayscaleTexture(rBuf, size, size, repX, repY);
  const res = { map, normalMap, roughnessMap };
  texCache.set(key, res);
  return res;
}

/**
 * 4. SDB Faïence 25x40: Kevin Taupe (4880347) & Kevin Decor Chaud Mat (4880348)
 */
export function getBathroomTileTextures(mode = 'taupe', repX = 4, repY = 6) {
  const key = `sdbTilePbr:${mode}:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);
  const w = 512, h = 320;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(mode === 'decor' ? 4880348 : 4880347);

  const img = ctx.createImageData(w, h);
  const hBuf = new Float32Array(w * h);
  const rBuf = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const pIdx = y * w + x;
      const idx = pIdx * 4;
      const isGrout = x < 3 || y < 3;
      if (isGrout) {
        img.data[idx] = 240; img.data[idx + 1] = 239; img.data[idx + 2] = 235;
        hBuf[pIdx] = 0.12;
        rBuf[pIdx] = 0.94;
      } else {
        let d = (fbm(x * 0.02, y * 0.02, 3) - 0.5) * 16;
        let relief = 0.80;
        if (mode === 'decor') {
          // Pressed lozenges, eight across a tile: the light shows them more than the colour does.
          const u = Math.abs(((x + y) / 64) % 1 * 2 - 1), v = Math.abs((((x - y) / 64) % 1 + 1) % 1 * 2 - 1);
          const facet = Math.min(1, Math.min(1 - u, 1 - v) * 2.2);
          d += (facet - 0.6) * 5;
          relief = 0.66 + facet * 0.14;
        }
        img.data[idx]     = clampByte((mode === 'decor' ? 182 : 168) + d);
        img.data[idx + 1] = clampByte((mode === 'decor' ? 171 : 158) + d * 0.94);
        img.data[idx + 2] = clampByte((mode === 'decor' ? 159 : 147) + d * 0.88);
        hBuf[pIdx] = relief;
        rBuf[pIdx] = mode === 'decor' ? 0.56 : 0.44;
      }
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, w, h, mode === 'decor' ? 2.4 : 1.8, repX, repY);
  const roughnessMap = buildGrayscaleTexture(rBuf, w, h, repX, repY);
  const res = { map, normalMap, roughnessMap };
  texCache.set(key, res);
  return res;
}

export function getBathroomTileTexture(mode = 'taupe', repX = 4, repY = 6) {
  return getBathroomTileTextures(mode, repX, repY).map;
}

/**
 * 5. Wood Grain PBR Bundle (Walnut for Mobili Fiver, Oak, Birch, Black Ash, White)
 */
export function getWoodPbrTextures(finishKey = 'walnut', repX = 1, repY = 1) {
  const key = `woodPbr:${finishKey}:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);

  const palettes = {
    walnut:   { base: [96, 62, 40],    dark: [56, 33, 20],    seed: 701, roughBase: 0.42 },
    oak:      { base: [198, 160, 114], dark: [158, 121, 78],  seed: 702, roughBase: 0.50 },
    birch:    { base: [224, 200, 163], dark: [194, 168, 130], seed: 703, roughBase: 0.52 },
    whiteOak: { base: [216, 205, 187], dark: [186, 173, 154], seed: 704, roughBase: 0.54 },
    blackAsh: { base: [42, 40, 39],    dark: [24, 23, 22],    seed: 705, roughBase: 0.48 },
    white:    { base: [243, 241, 236], dark: [232, 229, 223], seed: 706, roughBase: 0.56 },
    concrete: { base: [168, 164, 158], dark: [138, 134, 128], seed: 707, roughBase: 0.72 }
  };
  const pal = palettes[finishKey] || palettes.walnut;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(pal.seed);
  const img = ctx.createImageData(size, size);
  const hBuf = new Float32Array(size * size);
  const rBuf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = y * size + x;
      const idx = pIdx * 4;
      let t;
      if (finishKey === 'concrete') {
        t = fbm(x * 0.03, y * 0.03, 4);
      } else {
        const warp = fbm(x * 0.015, y * 0.05, 3) * 14;
        const ring = Math.sin(y * 0.16 + warp) * 0.5 + 0.5;
        const streak = fbm(x * 0.012, y * 0.14, 3);
        t = ring * 0.58 + streak * 0.42;
      }
      img.data[idx]     = clampByte(pal.dark[0] + (pal.base[0] - pal.dark[0]) * t);
      img.data[idx + 1] = clampByte(pal.dark[1] + (pal.base[1] - pal.dark[1]) * t);
      img.data[idx + 2] = clampByte(pal.dark[2] + (pal.base[2] - pal.dark[2]) * t);
      img.data[idx + 3] = 255;
      hBuf[pIdx] = 0.5 + (t - 0.5) * 0.45;
      rBuf[pIdx] = Math.min(0.95, Math.max(0.22, pal.roughBase + (1.0 - t) * 0.16));
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, size, size, finishKey === 'concrete' ? 1.5 : 1.1, repX, repY);
  const roughnessMap = buildGrayscaleTexture(rBuf, size, size, repX, repY);
  const res = { map, normalMap, roughnessMap };
  texCache.set(key, res);
  return res;
}

export function getWoodTexture(finishKey = 'walnut', repX = 1, repY = 1) {
  return getWoodPbrTextures(finishKey, repX, repY).map;
}

/**
 * 6. Woven Upholstery / Linen / Rug Fabric PBR Bundle
 */
export function getFabricPbrTextures(hex = '#DDD4C6', repX = 4, repY = 4, boucle = false) {
  const key = `fabPbr:${hex}:${repX}:${repY}:${boucle}`;
  if (texCache.has(key)) return texCache.get(key);
  const [r, g, b] = hexToRgb(hex);
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(r * 31 + g * 17 + b);
  const img = ctx.createImageData(size, size);
  const hBuf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = y * size + x;
      const idx = pIdx * 4;
      const isWarp = ((x % 4 < 2) ^ (y % 4 < 2));
      const weave = boucle ? (fbm(x * 0.26, y * 0.26, 3) - 0.5) * 52 : (isWarp ? 6 : -6);
      const n = (fbm(x * 0.08, y * 0.08, 2) - 0.5) * 12;
      const d = weave + n;
      img.data[idx]     = clampByte(r + d);
      img.data[idx + 1] = clampByte(g + d);
      img.data[idx + 2] = clampByte(b + d);
      img.data[idx + 3] = 255;
      hBuf[pIdx] = (boucle ? 0.5 + weave / 42 : (isWarp ? 0.68 : 0.36)) + (n / 48);
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, size, size, 1.3, repX, repY);
  const res = { map, normalMap };
  texCache.set(key, res);
  return res;
}

export function getFabricTexture(hex = '#DDD4C6', repX = 4, repY = 4) {
  return getFabricPbrTextures(hex, repX, repY).map;
}

/**
 * 7. Kitchen Countertop Procedural PBR Bundle (12 IKEA France worktops)
 */
export function getCountertopPbrTextures(item) {
  const key = `ctPbr:${item.id}`;
  if (texCache.has(key)) return texCache.get(key);

  if (item.id === 'karlby-chene') return getWoodPbrTextures('oak', 2, 1);
  if (item.id === 'karlby-noyer') return getWoodPbrTextures('walnut', 2, 1);

  const [r0, g0, b0] = hexToRgb(item.baseHex);
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const fbm = makeNoise2D(item.id.split('').reduce((a, ch) => a + ch.charCodeAt(0) * 19, 100));
  const rng = makeRng(item.id.length * 919);
  const img = ctx.createImageData(size, size);
  const hBuf = new Float32Array(size * size);
  const rBuf = new Float32Array(size * size);

  const isMarble = item.id.includes('marbre');
  const isTerrazzo = item.id.includes('terrazzo');
  const isDark = item.category === 'dark';
  const baseRough = item.roughness ?? 0.45;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = y * size + x;
      const idx = pIdx * 4;
      const nv = fbm(x * 0.025, y * 0.025, 4);
      let d = (nv - 0.5) * (isDark ? 14 : 10);
      let vein = 0;
      if (isMarble) {
        const warp = fbm(x * 0.018, y * 0.018, 4) * 12;
        vein = Math.pow(1 - Math.abs(Math.sin((x * 0.022 + y * 0.014) + warp)), 12);
        d += isDark ? vein * 72 : -vein * 38;
      }
      img.data[idx]     = clampByte(r0 + d);
      img.data[idx + 1] = clampByte(g0 + d);
      img.data[idx + 2] = clampByte(b0 + d);
      img.data[idx + 3] = 255;
      hBuf[pIdx] = 0.65 + (nv - 0.5) * 0.14 - vein * 0.08;
      rBuf[pIdx] = Math.min(0.95, Math.max(0.10, baseRough + (nv - 0.5) * 0.10 + vein * 0.08));
    }
  }
  ctx.putImageData(img, 0, 0);

  if (isTerrazzo) {
    const chips = ['#B8ADA0', '#968B7E', '#CFC7BC', '#7A7268', '#F2EEE6'];
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = chips[Math.floor(rng() * chips.length)];
      ctx.beginPath();
      const cx = rng() * size, cy = rng() * size, rad = 1.5 + rng() * 4;
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const map = finalizeTexture(c, { srgb: true, repX: 2, repY: 1 });
  const normalMap = buildNormalFromHeight(hBuf, size, size, isMarble ? 0.65 : 1.0, 2, 1);
  const roughnessMap = buildGrayscaleTexture(rBuf, size, size, 2, 1);
  const res = { map, normalMap, roughnessMap };
  texCache.set(key, res);
  return res;
}

export function getCountertopTexture(item) {
  return getCountertopPbrTextures(item).map;
}

/**
 * 8. Kitchen Backsplash Texture + Subway Tile Normal Map
 */
export function getBacksplashPbrTextures(mode) {
  const key = `bsPbr:${mode}`;
  if (texCache.has(key)) return texCache.get(key);
  const w = 256, h = 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const hBuf = new Float32Array(w * h);
  hBuf.fill(0.85);

  if (mode === 'subway') {
    ctx.fillStyle = '#F5F5F2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#D6D2CA';
    ctx.lineWidth = 2;
    for (let row = 0; row < 4; row++) {
      const y = row * 32;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      const off = (row % 2) * 32;
      for (let x = off; x < w; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 32); ctx.stroke();
      }
    }
    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / 32);
      const off = (row % 2) * 32;
      const ly = y % 32;
      for (let x = 0; x < w; x++) {
        const lx = (x + off) % 64;
        if (ly < 2 || lx < 2) hBuf[y * w + x] = 0.15;
      }
    }
  } else if (mode === 'warmStone') {
    ctx.fillStyle = '#DFD8CC';
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = '#F7F7F5';
    ctx.fillRect(0, 0, w, h);
  }

  const map = finalizeTexture(c, { srgb: true, repX: 4, repY: 1.5 });
  const normalMap = mode === 'subway' ? buildNormalFromHeight(hBuf, w, h, 2.2, 4, 1.5) : null;
  const res = { map, normalMap };
  texCache.set(key, res);
  return res;
}

export function getBacksplashTexture(mode) {
  return getBacksplashPbrTextures(mode).map;
}

/**
 * 9. Minimalist Scandinavian Framed Wall Artwork
 */
export function getArtworkTexture(variant = 0) {
  const key = `art:${variant}`;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 320;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#F5F2EC';
  ctx.fillRect(0, 0, 256, 320);

  if (variant === 0) {
    ctx.fillStyle = '#C4B39E';
    ctx.beginPath(); ctx.arc(118, 174, 70, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#E2DACF';
    ctx.fillRect(114, 82, 74, 148);
    ctx.strokeStyle = '#2A2622'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(146, 130, 38, 0.25, Math.PI * 1.6); ctx.stroke();
  } else if (variant === 1) {
    ctx.fillStyle = '#5E422E';
    ctx.beginPath(); ctx.arc(128, 145, 58, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#D9CFC1';
    ctx.beginPath(); ctx.arc(128, 210, 62, Math.PI, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1E1C19'; ctx.lineWidth = 2.5;
    ctx.strokeRect(42, 42, 172, 236);
  } else {
    ctx.fillStyle = '#97A496';
    ctx.fillRect(46, 56, 164, 118);
    ctx.fillStyle = '#D2B59A';
    ctx.beginPath(); ctx.arc(128, 198, 52, 0, Math.PI * 2); ctx.fill();
  }

  const tex = buildSrgbDataTexture(c, { wrap: false }) || (() => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.userData.shared = true;
    t.needsUpdate = true;
    return t;
  })();
  texCache.set(key, tex);
  return tex;
}

/**
 * 10. Clément Vergély Architectural Concrete (Alternating Smooth vs Rough/Bush-Hammered)
 * Faithful to Cassiopée's official ÉcoQuartier de l'Étoile specification:
 * "Le béton de façade est traité avec alternance entre un aspect lisse et un aspect rugueux"
 */
export function getExteriorConcreteTextures(variant = 'rough', repX = 2, repY = 2) {
  const key = `extConcrete:${variant}:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);

  const w = 256, h = 256;
  const fbm = makeNoise2D(variant === 'smooth' ? 881 : 997);
  const rng = makeRng(variant === 'smooth' ? 4211 : 7331);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const hBuf = new Float32Array(w * h);

  const isSmooth = variant === 'smooth';
  const baseR = isSmooth ? 225 : 213;
  const baseG = isSmooth ? 219 : 207;
  const baseB = isSmooth ? 208 : 196;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = fbm(x / 36, y / 36, 4);
      const grit = isSmooth ? (rng() - 0.5) * 4 : (rng() - 0.5) * 20;
      const microBand = isSmooth ? 0 : Math.sin(y * 0.45) * 3.5;

      // Subtle architectural formwork joints on smooth bands
      const isJoint = isSmooth && (x % 128 < 2 || y % 128 < 2);
      const jointDip = isJoint ? -14 : 0;

      const delta = (n - 0.5) * (isSmooth ? 12 : 24) + grit + microBand + jointDip;
      const idx = (y * w + x) * 4;
      img.data[idx]     = clampByte(baseR + delta);
      img.data[idx + 1] = clampByte(baseG + delta * 0.96);
      img.data[idx + 2] = clampByte(baseB + delta * 0.90);
      img.data[idx + 3] = 255;

      hBuf[y * w + x] = isJoint
        ? 0.15
        : Math.max(0, Math.min(1, 0.5 + (n - 0.5) * (isSmooth ? 0.18 : 0.45) + (grit / (isSmooth ? 90 : 48))));
    }
  }
  ctx.putImageData(img, 0, 0);

  if (isSmooth) {
    // Subtle architectural formwork tie-cone recesses
    ctx.fillStyle = 'rgba(135, 128, 118, 0.35)';
    for (const tx of [32, 96, 160, 224]) {
      for (const ty of [64, 192]) {
        ctx.beginPath();
        ctx.arc(tx, ty, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, w, h, isSmooth ? 0.75 : 2.35, repX, repY);
  const res = { map, normalMap };
  texCache.set(key, res);
  return res;
}

/**
 * 11. Atelier LJN Signature 20×20 cm Limestone Paver Grid (Îlot B3 Cœur d'Îlot)
 */
export function getCourtyardPaverTexture(repX = 6, repY = 6) {
  const key = `ljnPaver:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);

  const w = 256, h = 256;
  const cells = 8; // 8×8 grid of 20cm pavers per tile = 1.6m repeat
  const cellPx = w / cells;
  const rng = makeRng(31415);
  const fbm = makeNoise2D(2718);

  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const hBuf = new Float32Array(w * h);

  // Subtle green-grey permeable joint background
  ctx.fillStyle = '#859177';
  ctx.fillRect(0, 0, w, h);

  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const shade = Math.round((rng() - 0.5) * 18);
      const r = clampByte(209 + shade);
      const g = clampByte(204 + shade * 0.95);
      const b = clampByte(192 + shade * 0.88);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(cx * cellPx + 1.5, cy * cellPx + 1.5, cellPx - 3, cellPx - 3);
    }
  }

  for (let y = 0; y < h; y++) {
    const ly = y % cellPx;
    for (let x = 0; x < w; x++) {
      const lx = x % cellPx;
      const seam = lx < 2 || lx > cellPx - 2 || ly < 2 || ly > cellPx - 2;
      hBuf[y * w + x] = seam ? 0.15 : 0.65 + (fbm(x / 18, y / 18, 2) - 0.5) * 0.2;
    }
  }

  const map = finalizeTexture(c, { srgb: true, repX, repY });
  const normalMap = buildNormalFromHeight(hBuf, w, h, 1.9, repX, repY);
  const res = { map, normalMap };
  texCache.set(key, res);
  return res;
}

/**
 * 12. Urban Ground Surfaces (Asphalt, Voie Verte Ochre Mineral, Railway Ballast)
 */
export function getGroundSurfaceTexture(kind = 'asphalt', repX = 8, repY = 8) {
  const key = `ground:${kind}:${repX}:${repY}`;
  if (texCache.has(key)) return texCache.get(key);

  const w = 128, h = 128;
  const rng = makeRng(kind === 'ballast' ? 9103 : kind === 'voieVerte' ? 5407 : 1297);
  const fbm = makeNoise2D(kind === 'ballast' ? 404 : 606);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);

  const palette = kind === 'voieVerte'
    ? [198, 178, 146, 18]
    : kind === 'ballast'
      ? [116, 113, 108, 34]
      : [92, 96, 102, 16];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = fbm(x / 16, y / 16, 3);
      const speck = (rng() - 0.5) * palette[3];
      const delta = (n - 0.5) * 18 + speck;
      const idx = (y * w + x) * 4;
      img.data[idx]     = clampByte(palette[0] + delta);
      img.data[idx + 1] = clampByte(palette[1] + delta * 0.98);
      img.data[idx + 2] = clampByte(palette[2] + delta * 0.95);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = finalizeTexture(c, { srgb: true, repX, repY });
  texCache.set(key, map);
  return map;
}

