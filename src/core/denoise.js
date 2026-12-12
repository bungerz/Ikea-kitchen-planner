import * as THREE from 'three';
import { denoiseTiles } from '../render/photoPolicy.js';

/* =========================================================================
 * AI DENOISER (Intel Open Image Denoise UNet running in TensorFlow.js)
 *
 * Takes the path tracer's float accumulation buffer plus two cheap raster
 * "guide" buffers (albedo + normal) and returns a clean HDR image as a
 * float DataTexture. Lazy-loaded: the ~3.7 MB tfjs/OIDN bundle and the
 * weights (public/oidn/*.tza, self-hosted for GitHub Pages) are only fetched
 * the first time a render converges.
 * ========================================================================= */

let denoiserPromise = null;
let queue = Promise.resolve();

function checkRun(signal, renderer) {
  if (signal?.aborted || renderer.getContext().isContextLost()) {
    throw new DOMException('Accumulation changed', 'AbortError');
  }
}

async function getDenoiser() {
  if (!denoiserPromise) {
    denoiserPromise = (async () => {
      const { Denoiser } = await import('denoiser');
      // Own tfjs WebGL context: never touches three.js' GL state.
      const d = new Denoiser('webgl');
      d.weightsUrl = new URL('oidn', document.baseURI).href.replace(/\/$/, '');
      d.hdr = true;
      // Our albedo/normal guides come from the rasterizer, so they're noise-free:
      // use OIDN's 'clean aux' weights (public/oidn/rt_hdr_calb_cnrm*.tza).
      d.setProp('cleanAux', true);
      d.outputMode = 'float32';
      return d;
    })().catch(err => {
      denoiserPromise = null;
      throw err;
    });
  }
  return denoiserPromise;
}

const white = new THREE.Color(1, 1, 1);
const albedoMatCache = new WeakMap();
function albedoMaterialFor(mat) {
  let m = albedoMatCache.get(mat);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color: mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1),
      map: mat.map || null,
      alphaMap: mat.alphaMap || null,
      transparent: Boolean(mat.transparent),
      opacity: mat.opacity ?? 1,
      alphaTest: mat.alphaTest || 0,
      side: mat.side
    });
    m.toneMapped = false;
    albedoMatCache.set(mat, m);
  }
  m.color.set(mat.color ?? 0xffffff);
  if ((mat.metalness ?? 0) > 0.5) m.color.lerp(white, 0.6);
  if (Boolean(m.map) !== Boolean(mat.map)) m.needsUpdate = true;
  m.map = mat.map || null;
  m.opacity = mat.opacity ?? 1;
  return m;
}

const normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });

// Both guides are bounded to [0, 1]. One RGBA8 target replaces the former
// multisampled half-float scene + fullscreen float copy per guide.
function renderGuide(renderer, scene, camera, target, kind) {
  const swapped = [];
  const background = scene.background;
  const override = scene.overrideMaterial;
  const savedClear = renderer.getClearColor(new THREE.Color());
  const savedAlpha = renderer.getClearAlpha();
  const prevTarget = renderer.getRenderTarget();
  const shadows = renderer.shadowMap.autoUpdate;
  try {
    renderer.shadowMap.autoUpdate = false;
    if (kind === 'albedo') {
      scene.overrideMaterial = null;
      scene.traverseVisible(obj => {
        if (!obj.isMesh || !obj.material) return;
        swapped.push([obj, obj.material]);
        obj.material = Array.isArray(obj.material)
          ? obj.material.map(albedoMaterialFor) : albedoMaterialFor(obj.material);
      });
    } else {
      scene.overrideMaterial = normalMat;
      scene.background = null;
      renderer.setClearColor(new THREE.Color(0.5, 0.5, 0.5), 1);
    }
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
  } finally {
    for (const [obj, mat] of swapped) obj.material = mat;
    scene.overrideMaterial = override;
    scene.background = background;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setClearColor(savedClear, savedAlpha);
    renderer.setRenderTarget(prevTarget);
  }
}

async function readPixels(renderer, target, y, height, buffer) {
  if (renderer.readRenderTargetPixelsAsync) {
    await renderer.readRenderTargetPixelsAsync(target, 0, y, target.width, height, buffer);
  } else {
    renderer.readRenderTargetPixels(target, 0, y, target.width, height, buffer);
  }
}

async function readColor(renderer, target, signal) {
  const { width, height } = target;
  const half = target.texture.type === THREE.HalfFloatType;
  const Format = half ? Uint16Array : Float32Array;
  const step = Math.min(height, 256);
  const rgba = new Format(width * step * 4);
  const rgb = new Float32Array(width * height * 3);
  let peak = 0;
  for (let y = 0; y < height; y += step) {
    const rows = Math.min(step, height - y);
    await readPixels(renderer, target, y, rows, rgba.subarray(0, width * rows * 4));
    checkRun(signal, renderer);
    for (let i = 0, j = y * width * 3; i < width * rows * 4; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = half ? THREE.DataUtils.fromHalfFloat(rgba[i + c]) : rgba[i + c];
        const safe = Number.isFinite(v) ? Math.min(HDR_Y_MAX, Math.max(0, v)) : 0;
        rgb[j++] = safe;
        peak = Math.max(peak, safe);
      }
    }
  }
  if (!peak) throw new Error('Empty path tracing buffer');
  return rgb;
}

/* -------------------------------------------------------------------------
 * OIDN HDR pre/post-processing. Native OIDN feeds its HDR networks
 * autoexposed, PU-encoded ("perceptually uniform") values; the tfjs port
 * doesn't, so we do it here. Constants from OIDN's transfer_function.h.
 * ------------------------------------------------------------------------- */
const PU_A = 1.41283765e+03, PU_B = 1.64593172e+00, PU_C = 4.31384981e-01;
const PU_D = -2.94139609e-03, PU_E = 1.92653254e-01, PU_F = 6.26026094e-03;
const PU_G = 9.98620152e-01, PU_Y0 = 1.57945760e-06, PU_Y1 = 3.22087631e-02;
const PU_X0 = 2.23151711e-03, PU_X1 = 3.70974749e-01;
const HDR_Y_MAX = 65504;

export function puForward(y) {
  if (y <= PU_Y0) return PU_A * y;
  if (y <= PU_Y1) return PU_B * Math.pow(y, PU_C) + PU_D;
  return PU_E * Math.log(y + PU_F) + PU_G;
}
export function puInverse(x) {
  if (x <= PU_X0) return x / PU_A;
  if (x <= PU_X1) return Math.pow((x - PU_D) / PU_B, 1 / PU_C);
  return Math.exp((x - PU_G) / PU_E) - PU_F;
}
const PU_NORM = 1 / puForward(HDR_Y_MAX);

// OIDN autoexposure: key 0.18 over the log-average luminance of 16x16 pixel bins.
function autoexposure(rgb, w, h) {
  const bin = 16;
  let logSum = 0;
  let count = 0;
  for (let by = 0; by < h; by += bin) {
    for (let bx = 0; bx < w; bx += bin) {
      let sum = 0;
      let n = 0;
      for (let y = by; y < Math.min(by + bin, h); y++) {
        for (let x = bx; x < Math.min(bx + bin, w); x++) {
          const i = (y * w + x) * 3;
          sum += 0.212671 * rgb[i] + 0.715160 * rgb[i + 1] + 0.072169 * rgb[i + 2];
          n++;
        }
      }
      const L = sum / n;
      if (L > 1e-8) { logSum += Math.log2(L); count++; }
    }
  }
  return count > 0 ? 0.18 / Math.pow(2, logSum / count) : 1;
}

function inputTile(data, imageWidth, tile, guide) {
  const rgb = new Float32Array(tile.width * tile.height * 3);
  for (let y = 0, dest = 0; y < tile.height; y++) {
    const offset = (tile.bottom + y) * imageWidth + tile.left;
    if (guide) {
      for (let i = offset * 4; i < (offset + tile.width) * 4; i += 4) {
        rgb[dest++] = data[i] / 255;
        rgb[dest++] = data[i + 1] / 255;
        rgb[dest++] = data[i + 2] / 255;
      }
    } else {
      rgb.set(data.subarray(offset * 3, (offset + tile.width) * 3), dest);
      dest += tile.width * 3;
    }
  }
  return rgb;
}

async function denoise({ renderer, scene, camera, colorTarget, quality, limited, signal }) {
  checkRun(signal, renderer);
  const { width, height } = colorTarget;
  const color = await readColor(renderer, colorTarget, signal);
  checkRun(signal, renderer);
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter
  });
  const albedo = new Uint8Array(width * height * 4);
  const normal = new Uint8Array(width * height * 4);
  try {
    for (const [kind, data] of [['albedo', albedo], ['normal', normal]]) {
      renderGuide(renderer, scene, camera, target, kind);
      await readPixels(renderer, target, 0, height, data);
      checkRun(signal, renderer);
    }
  } finally {
    target.dispose();
  }

  const d = await getDenoiser();
  checkRun(signal, renderer);
  d.quality = quality || 'balanced';
  const scale = autoexposure(color, width, height);
  for (let i = 0; i < color.length; i++) color[i] = puForward(color[i] * scale) * PU_NORM;
  const rgba = new Uint16Array(width * height * 4);
  let hasSignal = false;
  for (const tile of denoiseTiles(width, height, limited)) {
    checkRun(signal, renderer);
    d.width = tile.width;
    d.height = tile.height;
    d.setInputData('color', inputTile(color, width, tile, false), { channels: 3 });
    d.setInputData('albedo', inputTile(albedo, width, tile, true), { channels: 3 });
    d.setInputData('normal', inputTile(normal, width, tile, true), { channels: 3 });
    const out = await d.execute();
    checkRun(signal, renderer);
    const channels = out?.length / (tile.width * tile.height);
    if (channels !== 3 && channels !== 4) throw new Error('Unexpected denoiser size');
    for (let y = tile.y; y < tile.top; y++) {
      for (let x = tile.x; x < tile.right; x++) {
        const i = ((y - tile.bottom) * tile.width + x - tile.left) * channels;
        const j = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const value = puInverse(out[i + c] / PU_NORM) / scale;
          if (!Number.isFinite(value)) throw new Error('Non-finite denoiser output');
          rgba[j + c] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(HDR_Y_MAX, value)));
          if (rgba[j + c] !== 0) hasSignal = true;
        }
        rgba[j + 3] = 0x3c00; // half float 1
      }
    }
  }
  if (!hasSignal) throw new Error('Empty denoiser output');
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = limited ? THREE.NearestFilter : THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// The TensorFlow backend is mutable. Never interleave tiles from two photos.
// Canceled generations discard their output without altering the next job.
export function denoisePathTrace(options) {
  const result = queue.then(() => denoise(options));
  queue = result.then(() => {}, error => {
    if (error?.name !== 'AbortError') denoiserPromise = null;
  });
  return result;
}
