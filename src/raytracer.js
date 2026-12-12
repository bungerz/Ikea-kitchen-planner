import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import {
  WebGLPathTracer,
  PhysicalCamera,
  ProceduralEquirectTexture,
  ShapedAreaLight
} from 'three-gpu-pathtracer';

import { TMA_LIGHT_POINTS } from './catalogs/furniture.js';
import { areaLightPosition, geometrySignature, photoDimensions, traceTiles } from './render/photoPolicy.js';

// Use a full sample during ordinary previews. Large exports and constrained
// GPUs use progressive tile draws without changing the requested sample count.
export const RT_PROFILES = {
  fast: {
    key: 'fast',
    label: 'Fast Preview',
    renderScale: 0.6,
    tiles: [1, 1],
    bounces: 4,
    targetSamples: 32,
    textureSize: 512,
    filterGlossyFactor: 0.4,
    maxDpr: 1.0,
    denoiseQuality: 'fast'
  },
  balanced: {
    key: 'balanced',
    label: 'Balanced',
    renderScale: 1.0,
    tiles: [1, 1],
    bounces: 6,
    targetSamples: 96,
    textureSize: 1024,
    filterGlossyFactor: 0.25,
    maxDpr: 1.25,
    denoiseQuality: 'balanced'
  },
  photo: {
    key: 'photo',
    label: 'Studio Photo',
    renderScale: 1.0,
    tiles: [1, 1],
    bounces: 8,
    targetSamples: 256,
    textureSize: 1024,
    filterGlossyFactor: 0.15,
    maxDpr: 2.0,
    denoiseQuality: 'balanced'
  }
};

export function detectGpuProfile(renderer) {
  const gl = renderer?.getContext ? renderer.getContext() : null;
  let raw = '';
  try {
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) raw = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  } catch (_) {}

  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|SM-F|SM-S/i.test(ua);
  const isCoarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const upper = raw.toUpperCase();

  let gpuLabel = 'WebGL2 GPU';
  const rtxMatch = raw.match(/RTX\s*\d{4}\s*(?:Ti|SUPER)?/i);
  const gtxMatch = raw.match(/GTX\s*\d{4}\s*(?:Ti|SUPER)?/i);
  const rxMatch = raw.match(/RX\s*\d{4}\s*(?:XT|XTX)?/i);
  const adrenoMatch = raw.match(/Adreno\s*(?:\(TM\)\s*)?\d+/i);
  const xclipseMatch = raw.match(/Xclipse\s*\d+/i);
  const appleMatch = raw.match(/Apple\s*(?:M\d+(?:\s*(?:Pro|Max|Ultra))?|GPU)/i);
  const intelMatch = raw.match(/Intel\s*(?:\(R\)\s*)?(?:Arc|Iris|UHD|HD)\s*[A-Za-z0-9]*/i);

  if (rtxMatch) gpuLabel = `NVIDIA ${rtxMatch[0].replace(/\s+/g, ' ').trim()}`;
  else if (gtxMatch) gpuLabel = `NVIDIA ${gtxMatch[0].replace(/\s+/g, ' ').trim()}`;
  else if (rxMatch) gpuLabel = `AMD ${rxMatch[0].replace(/\s+/g, ' ').trim()}`;
  else if (adrenoMatch) gpuLabel = `Qualcomm ${adrenoMatch[0].replace(/\(TM\)\s*/i, '').replace(/\s+/g, ' ').trim()}`;
  else if (xclipseMatch) gpuLabel = `Samsung ${xclipseMatch[0].replace(/\s+/g, ' ').trim()}`;
  else if (/IMMORTALIS/i.test(raw)) gpuLabel = 'ARM Immortalis GPU';
  else if (/MALI/i.test(raw)) gpuLabel = 'ARM Mali GPU';
  else if (appleMatch) gpuLabel = appleMatch[0].trim();
  else if (intelMatch) gpuLabel = intelMatch[0].replace(/\(R\)\s*/i, '').replace(/\s+/g, ' ').trim();
  else if (/SWIFTSHADER|LLVMPIPE|SOFTWARE/i.test(upper)) gpuLabel = 'Software WebGL';
  else if (raw && !/^ANGLE\s*\(Google/i.test(raw)) {
    gpuLabel = raw.replace(/^ANGLE\s*\([^,]+,\s*/i, '').split(/[(),]/)[0].trim().slice(0, 24) || 'WebGL2 GPU';
  }

  if (/SWIFTSHADER|LLVMPIPE|SOFTWARE/i.test(upper)) {
    return { profileKey: 'fast', gpuLabel, isSoftware: true };
  }
  if (isMobileUa || isCoarse || /ADRENO|MALI|XCLIPSE|IMMORTALIS|POWERVR/i.test(upper)) {
    return { profileKey: 'fast', gpuLabel, isSoftware: false };
  }
  if (/RTX|RADEON RX\s*[6789]|ARC\s*[AB]\d|M[2-9]\s*(?:PRO|MAX|ULTRA)|TITAN|QUADRO|GTX\s*1080|GTX\s*1660/i.test(upper)) {
    return { profileKey: 'balanced', gpuLabel, isSoftware: false };
  }
  return { profileKey: 'balanced', gpuLabel, isSoftware: false };
}

/**
 * Sharpness-Preserving Firefly Guard + Edge-Stopping À-Trous Denoiser + Live Exposure EV.
 * - Never pre-blurs with a 3x3 box filter!
 * - Clamps statistical firefly spikes (> 2.8x local neighborhood median luminance) only.
 * - Anchors edge-stopping bilateral weights on the unblurred pixel so wood grain,
 *   tile grout, and cabinet bevels stay crisp!
 */
function createSharpDenoiseDisplayMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NoBlending,
    uniforms: {
      map: { value: null },
      opacity: { value: 1.0 },
      exposureMult: { value: 1.0 },
      denoiseStrength: { value: 0.5 }, // 0.0 = raw (+firefly guard), 0.5 = subtle, 1.0 = smooth
      colorSigma: { value: 0.16 },
      stepSize: { value: 1.0 }
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D map;
      uniform float opacity;
      uniform float exposureMult;
      uniform float denoiseStrength;
      uniform float colorSigma;
      uniform float stepSize;
      varying vec2 vUv;

      float luma(vec3 c) {
        return dot(c, vec3(0.2126, 0.7152, 0.0722));
      }

      vec3 safeSample(vec2 uv) {
        vec3 c = texture2D(map, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
        if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
        return max(c, vec3(0.0));
      }

      // Perceptual log-compression for edge comparison (preserves shadow & highlight edges equally)
      vec3 toLogP(vec3 c) {
        return log(vec3(1.0) + max(c, vec3(0.0)) * 2.5);
      }

      void main() {
        vec2 texSize = vec2(textureSize(map, 0));
        vec2 invSize = 1.0 / max(texSize, vec2(1.0));

        vec3 center = safeSample(vUv);

        // Step 1: Firefly-only outlier suppressor (3x3 neighborhood trimmed mean)
        // Touches ONLY isolated extreme hot spikes (> 2.8x neighbor average)
        vec3 nSum = vec3(0.0);
        float maxLum = 0.0;
        vec3 maxCol = vec3(0.0);
        for (int gx = -1; gx <= 1; gx++) {
          for (int gy = -1; gy <= 1; gy++) {
            if (gx == 0 && gy == 0) continue;
            vec3 nc = safeSample(vUv + vec2(float(gx), float(gy)) * invSize);
            float nl = luma(nc);
            nSum += nc;
            if (nl > maxLum) {
              maxLum = nl;
              maxCol = nc;
            }
          }
        }
        // Drop the brightest neighbor to resist double-fireflies
        vec3 trimMean = (nSum - maxCol) / 7.0;
        float trimLum = luma(trimMean);
        float cLum = luma(center);
        if (cLum > trimLum * 2.8 + 0.35) {
          float targetLum = trimLum * 2.2 + 0.25;
          center *= targetLum / max(cLum, 1e-4);
        }

        vec3 finalCol = center;

        // Step 2: Sharpness-preserving 5x5 À-Trous edge-stopping filter anchored on sharp center
        if (denoiseStrength > 0.01) {
          vec3 centerP = toLogP(center);
          float invColor2 = 0.5 / max(colorSigma * colorSigma, 0.002);

          // 1D B-spline à-trous kernel weights: [1/16, 1/4, 3/8, 1/4, 1/16]
          float kw[5];
          kw[0] = 0.0625;
          kw[1] = 0.25;
          kw[2] = 0.375;
          kw[3] = 0.25;
          kw[4] = 0.0625;

          vec3 accum = vec3(0.0);
          float wSum = 0.0;

          for (int dx = -2; dx <= 2; dx++) {
            float wx = kw[dx + 2];
            for (int dy = -2; dy <= 2; dy++) {
              float wy = kw[dy + 2];
              vec2 off = vec2(float(dx), float(dy)) * stepSize * invSize;
              vec3 sCol = (dx == 0 && dy == 0) ? center : safeSample(vUv + off);
              // Clamp neighbor fireflies too so they never bleed into neighbors
              float sLum = luma(sCol);
              if (sLum > trimLum * 3.0 + 0.45) {
                sCol *= (trimLum * 2.4 + 0.30) / max(sLum, 1e-4);
              }
              vec3 diff = toLogP(sCol) - centerP;
              float wColor = exp(-dot(diff, diff) * invColor2);
              float w = wx * wy * wColor;
              accum += sCol * w;
              wSum += w;
            }
          }

          vec3 denoised = accum / max(wSum, 1e-5);
          finalCol = mix(center, denoised, clamp(denoiseStrength, 0.0, 1.0));
        }

        // Apply live EV exposure trim BEFORE AgX tone mapping & sRGB encoding!
        gl_FragColor = vec4(finalCol * exposureMult, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = opacity;
      }
    `
  });
}

/**
 * Generates a 1024x512 physically-scaled HDR equirectangular sky synchronized
 * to Ambilly's live NOAA sun — WITH baked Mont Salève (SSW), Jura (NW), and
 * Voirons (E) mountain horizons so windows show a real sunlit skyline in RT!
 */
function buildAmbillyHdrEnv(sunData, d65Override = false) {
  const tex = new ProceduralEquirectTexture(1024, 512);
  const sunDir = (sunData?.dir || new THREE.Vector3(-0.5, 0.5, 0.7)).clone().normalize();
  const dir = new THREE.Vector3();

  const zenith = sunData?.skyZenith || new THREE.Color('#4D88D1');
  const horizon = sunData?.skyHorizon || new THREE.Color('#E0EBF5');
  const sunCol = sunData?.sunColor || new THREE.Color('#FFF4DE');
  const isNight = Boolean(sunData?.isNight) && !d65Override;
  const isTwilight = Boolean(sunData?.isTwilight) && !d65Override;

  // Approximate Alpine ridge elevation angle (radians) around azimuth atan2(x, z)
  const alpineRidgeHeight = (dx, dz) => {
    const az = Math.atan2(dx, dz); // 0 = +Z (SSW Loggia/Salève), -PI/2 = -X (WNW Jura), +PI/2 = +X (ESE Voirons)
    // Mont Salève broad flat-topped ridge toward +Z (az around -0.25..+0.45)
    const saleve = Math.exp(-Math.pow((az - 0.05) / 0.58, 2)) * 0.135 * (0.85 + 0.15 * Math.cos(az * 7.0));
    // Massif du Jura gentle blue ridge toward -X/-Z (az around -2.1)
    const jura = Math.exp(-Math.pow((az + 2.0) / 0.75, 2)) * 0.085 * (0.8 + 0.2 * Math.sin(az * 9.0));
    // Les Voirons toward +X (az around +1.6)
    const voirons = Math.exp(-Math.pow((az - 1.55) / 0.65, 2)) * 0.10 * (0.8 + 0.2 * Math.cos(az * 6.0));
    return Math.max(saleve, jura, voirons);
  };

  tex.generationCallback = (polar, _uv, _coord, color) => {
    dir.setFromSpherical(polar);
    const up = Math.max(0, dir.y);
    const down = Math.max(0, -dir.y);

    if (d65Override) {
      // Same neutral zenith, horizon and ground reflectance as the D65 PMREM.
      const k = up > 0 ? Math.pow(up, 0.55) : Math.pow(Math.min(1, down * 2.5), 0.7);
      const v = THREE.MathUtils.lerp(0.888, up > 0 ? 0.716 : 0.392, k);
      color.setRGB(v, v, v);
      return;
    }

    if (isNight) {
      const r = 0.02 + 0.015 * (1 - up) + 0.015 * down;
      const g = 0.028 + 0.02 * (1 - up) + 0.015 * down;
      const b = 0.055 + 0.03 * (1 - up) + 0.015 * down;
      color.setRGB(r, g, b);
      return;
    }

    // Physical sky dome luminance (boosted naturally so daylight fills rooms via real windows!)
    const skyScale = isTwilight ? 1.05 : 1.75;
    const k = Math.pow(up, 0.52);
    let r = THREE.MathUtils.lerp(horizon.r, zenith.r, k) * skyScale;
    let g = THREE.MathUtils.lerp(horizon.g, zenith.g, k) * skyScale;
    let b = THREE.MathUtils.lerp(horizon.b, zenith.b, k) * skyScale;

    // Subtle sunlit cumulus cloud wisps in upper sky for organic window reflections
    if (dir.y > 0.08) {
      const cx = dir.x / (dir.y + 0.25);
      const cz = dir.z / (dir.y + 0.25);
      const cloud = Math.max(0, Math.sin(cx * 1.4 + 0.7) * Math.cos(cz * 1.1 - 0.4) * 0.5 + 0.18);
      const fade = Math.min(1, (dir.y - 0.08) * 3.0) * (1 - up * 0.45);
      const cBoost = cloud * fade * (isTwilight ? 0.22 : 0.35);
      r += cBoost * sunCol.r;
      g += cBoost * sunCol.g;
      b += cBoost * sunCol.b;
    }

    // Baked Alpine Horizon Silhouette (Mont Salève / Jura / Voirons) & Écoquartier Ground Bounce
    const ridgeH = alpineRidgeHeight(dir.x, dir.z);
    if (dir.y >= -0.02 && dir.y < ridgeH) {
      const blend = THREE.MathUtils.smoothstep(dir.y, ridgeH - 0.018, ridgeH);
      const mtR = THREE.MathUtils.lerp(0.36, horizon.r * 0.85, 0.52);
      const mtG = THREE.MathUtils.lerp(0.42, horizon.g * 0.85, 0.52);
      const mtB = THREE.MathUtils.lerp(0.50, horizon.b * 0.90, 0.55);
      r = THREE.MathUtils.lerp(mtR, r, blend);
      g = THREE.MathUtils.lerp(mtG, g, blend);
      b = THREE.MathUtils.lerp(mtB, b, blend);
    } else if (down > 0) {
      // Warm sunlit limestone/courtyard ground bounce below the 4th floor
      const gd = Math.min(1, down * 3.0);
      const bounceScale = isTwilight ? 0.35 : 0.62;
      r = THREE.MathUtils.lerp(r, 0.56 * bounceScale, gd);
      g = THREE.MathUtils.lerp(g, 0.53 * bounceScale, gd);
      b = THREE.MathUtils.lerp(b, 0.46 * bounceScale, gd);
    }

    // Soft aureole only. The sun itself is the scene's DirectionalLight, which the
    // path tracer samples directly: baking a bright disc here too counted the sun
    // twice and produced fireflies.
    const sunDot = Math.max(0, dir.dot(sunDir));
    const halo = Math.pow(sunDot, 12.0) * (isTwilight ? 0.35 : 0.6);
    r += sunCol.r * halo;
    g += sunCol.g * halo;
    b += sunCol.b * halo;

    color.setRGB(r, g, b);
  };

  tex.update();
  return tex;
}

/**
 * Full-Apartment On-Demand WebGL2 GPU Path Tracing Studio Engine.
 */
export class KitchenRayTracer {
  constructor({ renderer, scene, camera, controls, lightRefs, constants }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.controls = controls;
    this.aperture = 0;
    this._traceCamera = null;
    this.lightRefs = lightRefs;
    this.constants = constants;

    this.active = false;
    this.paused = false;
    this.denoiseMode = 'ai';     // 'ai' (OIDN once converged) | 'off'
    this.exposureEv = 0.0;       // -1.2 .. +1.2 EV live trim without resetting samples!
    this.lampsMode = 'auto';     // 'auto' | 'on' | 'off'
    this.initialized = false;
    this.needsRebuild = false;
    this.needsMaterialsUpdate = false;
    this.needsLightsUpdate = false;
    this.needsEnvUpdate = false;

    const detected = detectGpuProfile(renderer);
    this.gpuLabel = detected.gpuLabel;
    this.profileKey = detected.profileKey;
    this.isSoftware = Boolean(detected.isSoftware);
    this.limited = detected.profileKey === 'fast';
    this._sceneSignature = null;
    this._session = 0;
    this._photo = null;
    this._denoiseController = null;
    this.targetSamples = RT_PROFILES[this.profileKey].targetSamples;
    this.currentSunData = null;
    this.currentD65 = false;

    this._savedRaster = null;
    this._hiddenMeshes = [];
    this._lods = [];
    this._hdrEnvTex = null;
    this._rtLightsGroup = null;
    this._rtBackLedLight = null;
    this._rtLeftLedLight = null;
    this._rtPendantLights = [];
    this._rtSconceLights = [];

    this._pathTracer = null;
    this._displayQuad = null;

    // AI denoise state: a generation counter invalidates in-flight results whenever
    // the accumulation resets (camera, geometry, light or profile change).
    this._generation = 0;
    this._denoisedTex = null;
    this._denoiseGen = -1;
    this.denoiseState = 'idle'; // 'idle' | 'running' | 'done' | 'failed'
    this.denoiseError = null;
    this._photoRequest = null;  // { resolve, reject } while a "Render photo" is in progress

    // Samples/sec telemetry
    this._rateStartTs = 0;
    this._rateStartSamples = 0;
    this.samplesPerSec = 0;
  }

  _ensureInitialized() {
    if (this.initialized) return;

    this._pathTracer = new WebGLPathTracer(this.renderer);
    this._traceCamera = new PhysicalCamera();
    this._pathTracer.multipleImportanceSampling = true;
    this._pathTracer.transmissiveBounces = 4;
    this._pathTracer.renderDelay = 30;
    this._pathTracer.minSamples = 1;
    this._pathTracer.fadeDuration = 90;
    this._pathTracer.rasterizeScene = true;
    this._pathTracer.dynamicLowRes = true;
    this._pathTracer.lowResScale = this.limited ? 0.25 : 0.45;
    this._pathTracer.synchronizeRenderSize = true;

    this._displayQuad = new FullScreenQuad(createSharpDenoiseDisplayMaterial());

    this._pathTracer.renderToCanvasCallback = (target, renderer, quad) => {
      const currentAutoClear = renderer.autoClear;
      renderer.autoClear = false;

      const samples = this._pathTracer.samples;
      const dMat = this._displayQuad.material;
      const showDenoised = this.denoiseMode === 'ai' && this._denoisedTex && this._denoiseGen === this._generation;
      dMat.uniforms.map.value = showDenoised ? this._denoisedTex : target.texture;
      dMat.uniforms.opacity.value = quad.material.opacity;
      dMat.uniforms.exposureMult.value = Math.pow(2.0, this.exposureEv);
      dMat.blending = quad.material.opacity < 1 ? THREE.NormalBlending : THREE.NoBlending;

      // While accumulating, a light edge-stopping blur makes the preview readable.
      // The final image comes from the AI denoiser (or raw samples with denoise off).
      if (showDenoised || this.denoiseMode === 'off' || this.paused || samples < 2 || this.limited) {
        dMat.uniforms.denoiseStrength.value = 0.0;
      } else {
        dMat.uniforms.denoiseStrength.value = samples < 16 ? 0.8 : 0.55;
        dMat.uniforms.colorSigma.value = samples < 16 ? 0.26 : 0.16;
        dMat.uniforms.stepSize.value = samples < 8 ? 2.0 : 1.0;
      }

      try {
        this._displayQuad.render(renderer);
      } finally {
        renderer.autoClear = currentAutoClear;
      }
    };

    this._buildPhysicalInteriorLights();
    this._applyProfileSettings(this.profileKey);
    this.initialized = true;
  }

  _buildPhysicalInteriorLights() {
    const grp = new THREE.Group();
    grp.name = 'RTPhysicalInteriorLights';

    // Kitchen under-cabinet warm 2700K LED strips
    const backLed = new ShapedAreaLight(new THREE.Color('#FFD296'), 8.0, 1.70, 0.06);
    backLed.isCircular = false;
    backLed.position.set(3.47, 1.45, 3.34);
    backLed.rotation.x = -Math.PI / 2;
    grp.add(backLed);
    this._rtBackLedLight = backLed;

    const leftLed = new ShapedAreaLight(new THREE.Color('#FFD296'), 8.0, 0.06, 1.20);
    leftLed.isCircular = false;
    leftLed.position.set(5.28, 1.45, 4.62);
    leftLed.rotation.x = -Math.PI / 2;
    grp.add(leftLed);
    this._rtLeftLedLight = leftLed;

    this._rtPendantLights = [];
    this._rtSconceLights = [];
    for (const point of TMA_LIGHT_POINTS) {
      const wall = point.kind === 'sconce';
      const diameter = wall ? 0.14 : point.kind === 'flush' ? 0.26 : 0.30;
      const light = new ShapedAreaLight(new THREE.Color(wall ? '#FFCA80' : '#FFD08A'), 1, diameter, diameter);
      light.name = point.id;
      light.userData.anchor = point;
      light.isCircular = true;
      light.position.set(...areaLightPosition(point, this.lightRefs.roomFixtures));
      if (wall) light.rotation.y = Math.PI;
      else light.rotation.x = -Math.PI / 2;
      grp.add(light);
      (wall ? this._rtSconceLights : this._rtPendantLights).push(light);
    }
    this._rtLightsGroup = grp;
  }

  _syncFixtures() {
    for (const light of this._rtPendantLights) {
      light.position.set(...areaLightPosition(light.userData.anchor, this.lightRefs.roomFixtures));
    }
    for (const light of this.lightRefs.pendantLights || []) light.visible = false;
  }

  _configureSceneLightingForRT(sunData, d65Override = false) {
    this.currentSunData = sunData;
    this.currentD65 = Boolean(d65Override);
    const { sunLight, fillLight, rimLight, underCabLights, pendantLights } = this.lightRefs;

    // Disable raster fake fill/point lights so physically-based path tracing takes over cleanly
    if (fillLight) fillLight.visible = Boolean(d65Override);
    if (rimLight) rimLight.visible = false;
    (underCabLights || []).forEach(l => { l.visible = false; });
    (pendantLights || []).forEach(l => { l.visible = false; });

    const skyKey = d65Override ? 'd65' : [
      sunData?.elevationDeg, sunData?.azimuthDeg, sunData?.isNight, sunData?.isTwilight
    ].join('|');
    if (!this._hdrEnvTex || skyKey !== this._skyKey) {
      const next = buildAmbillyHdrEnv(sunData, d65Override);
      this._hdrEnvTex?.dispose();
      this._hdrEnvTex = next;
      this._skyKey = skyKey;
    }
    this.scene.environment = this._hdrEnvTex;
    this.scene.background = this._hdrEnvTex;

    const isNight = Boolean(sunData?.isNight) && !d65Override;
    const isEvening = Boolean(sunData?.lightsRecommendedOn) && !d65Override;
    const lampsOn = !d65Override && (this.lampsMode === 'on' ||
      (this.lampsMode === 'auto' && (isNight || isEvening)));

    if (d65Override) {
      this.scene.environmentIntensity = 0.65;
      this.renderer.toneMappingExposure = 1.0;
      sunLight.visible = true;
      sunLight.color.set('#FFFFFF');
      sunLight.intensity = 1.45;
      sunLight.position.set(2.0, 14.0, 8.0);
    } else if (isNight) {
      this.scene.environmentIntensity = 0.22;
      this.renderer.toneMappingExposure = 1.08;
      sunLight.visible = false;
    } else {
      // Strong, natural sun-to-sky contrast (carves real warm shafts through Loggia & West windows!)
      this.scene.environmentIntensity = isEvening ? 0.95 : 1.35;
      this.renderer.toneMappingExposure = 1.02;
      sunLight.visible = true;
      if (sunData) {
        sunLight.color.copy(sunData.sunColor);
        // Direct sun ~4x the sky's contribution, close to a real clear day.
        sunLight.intensity = sunData.sunIntensity * 4.0;
        sunLight.position.set(
          5.6 + sunData.dir.x * 24,
          Math.max(2.2, sunData.dir.y * 24),
          5.6 + sunData.dir.z * 24
        );
      }
    }

    const lampScale = isNight ? 1.35 : isEvening ? 1.0 : 0.65;
    this._rtBackLedLight.visible = lampsOn;
    this._rtBackLedLight.intensity = 10.0 * lampScale;
    this._rtLeftLedLight.visible = lampsOn;
    this._rtLeftLedLight.intensity = 10.0 * lampScale;
    this._rtPendantLights.forEach(l => {
      l.visible = lampsOn;
      l.intensity = 15.0 * lampScale;
    });
    this._rtSconceLights.forEach(l => {
      l.visible = lampsOn;
      l.intensity = 8.5 * lampScale;
    });
  }

  _hideRtIncompatibleMeshes() {
    this._hiddenMeshes = [];
    this._lods = [];
    this.scene.traverse(obj => {
      if (obj.isLOD && obj.levels.length) {
        const visibility = obj.levels.map(level => level.object.visible);
        this._lods.push({ obj, autoUpdate: obj.autoUpdate, visibility });
        obj.autoUpdate = false;
        obj.levels.forEach((level, index) => { level.object.visible = index === 0; });
      }
      if (obj.visible && obj.userData && (obj.userData.hideInRT || obj.userData.isWindowGlass)) {
        obj.visible = false;
        this._hiddenMeshes.push(obj);
      }
    });
  }

  _restoreHiddenMeshes() {
    for (const obj of this._hiddenMeshes) obj.visible = true;
    this._hiddenMeshes = [];
    for (const { obj, autoUpdate, visibility } of this._lods) {
      obj.autoUpdate = autoUpdate;
      obj.levels.forEach((level, index) => { level.object.visible = visibility[index] ?? true; });
    }
    this._lods = [];
  }

  _applyProfileSettings(profileKey) {
    // Support legacy 'mobile' / 'ultra' keys gracefully
    const mapped = profileKey === 'mobile' ? 'fast' : profileKey === 'ultra' ? 'photo' : profileKey;
    const p = RT_PROFILES[mapped] || RT_PROFILES.balanced;
    this.profileKey = p.key;
    this.targetSamples = p.targetSamples;

    if (!this._pathTracer) return;
    const pt = this._pathTracer;
    pt.renderScale = this.isSoftware ? 0.35 : this.limited ? Math.min(0.6, p.renderScale) : p.renderScale;
    pt.tiles.set(...p.tiles);
    pt.bounces = this.limited ? Math.min(p.bounces, 4) : p.bounces;
    pt.filterGlossyFactor = p.filterGlossyFactor;
    const textureSize = this.limited ? 512 : p.textureSize;
    pt.textureSize.set(textureSize, textureSize);
    if (this.limited) this.targetSamples = Math.min(64, p.targetSamples);
  }

  _clearDenoise() {
    this._generation++;
    this._denoiseController?.abort();
    this._denoiseController = null;
    this._denoisedTex?.dispose();
    this._denoisedTex = null;
    this.denoiseState = 'idle';
    this.denoiseError = null;
    this.denoiseMs = 0;
  }

  _restart() {
    this._clearDenoise();
    this._rateStartTs = performance.now();
    this._rateStartSamples = 0;
    this.samplesPerSec = 0;
    this.paused = false;
    this.hudDirty = true;
    this._pathTracer.pausePathTracing = false;
    this._pathTracer.reset();
  }

  getMaxDpr() {
    if (this.photoActive || this.limited) return 1;
    return RT_PROFILES[this.profileKey].maxDpr;
  }

  get photoActive() {
    return Boolean(this._photo);
  }

  _syncLens() {
    if (!this._traceCamera) return;
    const lens = this._traceCamera;
    lens.copy(this.camera, false);
    lens.focusDistance = Math.max(0.1, this.camera.position.distanceTo(this.controls.target));
    if (this.aperture) lens.fStop = this.aperture;
    else lens.bokehSize = 0;
    lens.updateMatrixWorld(true);
  }

  _updateCamera() {
    this._syncLens();
    this._pathTracer.updateCamera();
  }

  setDepthOfField(fStop = 0) {
    const aperture = [2.8, 5.6].includes(fStop) ? fStop : 0;
    if (this.aperture === aperture) return;
    this.aperture = aperture;
    this.notifyCameraChanged();
  }

  async _startDenoise() {
    if (!this.active || this.denoiseMode !== 'ai' || this.denoiseState !== 'idle') return;
    const generation = this._generation;
    const controller = new AbortController();
    this._denoiseController = controller;
    const { signal } = controller;
    const current = () => generation === this._generation && this.active;
    this.denoiseState = 'running';
    const started = performance.now();
    const timeout = setTimeout(() => {
      if (!current() || signal.aborted) return;
      controller.abort();
      this._denoiseFailed(new Error('Denoise timeout'));
    }, 90000);
    signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      const { denoisePathTrace } = await import('./core/denoise.js');
      if (!current() || signal.aborted) return;
      const tex = await denoisePathTrace({
        renderer: this.renderer, scene: this.scene, camera: this.camera,
        colorTarget: this._pathTracer.target,
        quality: this.limited ? 'fast' : RT_PROFILES[this.profileKey].denoiseQuality,
        limited: this.limited, signal
      });
      if (!current() || signal.aborted) {
        tex.dispose();
        return;
      }
      this._denoisedTex = tex;
      this._denoiseGen = generation;
      this.denoiseState = 'done';
      this.denoiseMs = Math.round(performance.now() - started);
      this.redrawDisplayOnly();
      this._finishPhoto();
    } catch (error) {
      if (current() && !signal.aborted) this._denoiseFailed(error);
    } finally {
      clearTimeout(timeout);
    }
  }

  _denoiseFailed(error) {
    this._denoisedTex?.dispose();
    this._denoisedTex = null;
    this.denoiseState = 'failed';
    this.denoiseError = error?.message || String(error);
    try {
      this.redrawDisplayOnly();
      this._finishPhoto();
    } catch (drawError) {
      this._finishPhoto(drawError);
    }
  }

  /** Render the requested aspect with an exact physical drawing buffer. */
  renderPhoto(options = {}) {
    if (!this.active) return Promise.reject(new Error('Path tracing is not active'));
    if (this._photoRequest) return this._photoRequest.promise;
    if (this.photoActive) this.endPhoto();
    const renderer = this.renderer;
    const canvas = renderer.domElement;
    const gl = renderer.getContext();
    const output = photoDimensions({
      ...options, aspect: this.camera.aspect,
      limited: this.limited || this.profileKey === 'fast',
      maxSize: Math.min(renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))
    });
    this._photo = {
      output, size: renderer.getSize(new THREE.Vector2()), dpr: renderer.getPixelRatio(),
      aspect: this.camera.aspect, fit: canvas.style.objectFit
    };
    try {
      this._pathTracer.renderScale = 1;
      this._pathTracer.tiles.set(...traceTiles(output.width, output.height, this.limited));
      canvas.style.objectFit = 'contain';
      renderer.setDrawingBufferSize(output.width, output.height, 1);
      if (gl.drawingBufferWidth !== output.width || gl.drawingBufferHeight !== output.height) {
        throw new Error('Photo buffer unavailable at this size');
      }
      this.camera.aspect = output.width / output.height;
      this.camera.updateProjectionMatrix();
      this._updateCamera();
      this._restart();
    } catch (error) {
      this.endPhoto();
      return Promise.reject(error);
    }
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    this._photoRequest = { promise, resolve, reject };
    return promise;
  }

  _finishPhoto(error) {
    const req = this._photoRequest;
    if (!req) return;
    this._photoRequest = null;
    if (error) return req.reject(error);
    const { output } = this._photo;
    const { width, height } = output;
    const canvas = this.renderer.domElement;
    const target = this._pathTracer.target;
    if (this.renderer.getContext().isContextLost() || canvas.width !== width || canvas.height !== height ||
        target.width !== width || target.height !== height) {
      req.reject(new Error('Photo buffer changed during rendering'));
      return;
    }
    req.resolve({
      ...output, denoised: this.denoiseState === 'done',
      denoiseState: this.denoiseMode === 'ai' ? this.denoiseState : 'off',
      denoiseError: this.denoiseError
    });
  }

  _releasePhoto(keepAspect = false) {
    if (!this._photo) return;
    const { size, dpr, aspect, fit } = this._photo;
    this._photo = null;
    this.renderer.domElement.style.objectFit = fit;
    this.renderer.setDrawingBufferSize(size.x, size.y, dpr);
    if (!keepAspect) this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this._applyProfileSettings(this.profileKey);
  }

  /** Restore interactive dimensions once the caller has captured the PNG. */
  endPhoto() {
    if (!this.photoActive) return;
    this._finishPhoto(new Error('Photo cancelled'));
    this._releasePhoto();
    if (this.active) {
      this._updateCamera();
      this._restart();
    }
  }

  cancelPhoto() {
    this.endPhoto();
  }

  _syncScene() {
    this._syncFixtures();
    const signature = geometrySignature(this.scene);
    if (signature === null || signature !== this._sceneSignature) {
      this._syncLens();
      this._pathTracer.setScene(this.scene, this._traceCamera);
      this._sceneSignature = signature;
    } else {
      this._updateCamera();
      this._pathTracer.updateMaterials();
      this._pathTracer.updateEnvironment();
      this._pathTracer.updateLights();
    }
    this.needsRebuild = this.needsMaterialsUpdate = false;
    this.needsLightsUpdate = this.needsEnvUpdate = false;
  }

  async enable({ sunData, d65Override = false } = {}, onStatus) {
    if (this.active) return;
    this._ensureInitialized();
    const session = ++this._session;
    const { sunLight, fillLight, rimLight, underCabLights, pendantLights } = this.lightRefs;
    const lights = [sunLight, fillLight, rimLight, ...(underCabLights || []), ...(pendantLights || [])].filter(Boolean);
    this._savedRaster = {
      background: this.scene.background, environment: this.scene.environment,
      environmentIntensity: this.scene.environmentIntensity ?? 1.0,
      exposure: this.renderer.toneMappingExposure, pixelRatio: this.renderer.getPixelRatio(),
      sunColor: sunLight.color.clone(), sunIntensity: sunLight.intensity, sunPos: sunLight.position.clone(),
      visibility: new Map(lights.map(light => [light, light.visible]))
    };

    this.active = true;
    try {
      onStatus?.('compiling');
      // Keep the preceding raster frame intact until the first trace draw.
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!this.active || session !== this._session) throw new Error('Path tracing stopped');
      this._hideRtIncompatibleMeshes();
      this.scene.add(this._rtLightsGroup);
      this._configureSceneLightingForRT(sunData, d65Override);
      this._pathTracer.enablePathTracing = true;
      this._syncScene();
      this.notifyResize();
      onStatus?.('ready');
    } catch (error) {
      if (session === this._session) this.disable();
      throw error;
    }
  }

  disable() {
    this._session++;
    if (!this.active) return;
    this.active = false;
    this.paused = false;
    this._finishPhoto(new Error('Path tracing stopped'));
    this._releasePhoto();
    this._clearDenoise();

    if (this._pathTracer) this._pathTracer.enablePathTracing = false;
    this._rtLightsGroup?.removeFromParent();
    this._restoreHiddenMeshes();
    const { sunLight, pendantLights } = this.lightRefs;
    if (this._savedRaster) {
      const s = this._savedRaster;
      this.scene.background = s.background;
      this.scene.environment = s.environment;
      this.scene.environmentIntensity = s.environmentIntensity;
      this.renderer.toneMappingExposure = s.exposure;
      this.renderer.setPixelRatio(s.pixelRatio);
      sunLight.color.copy(s.sunColor);
      sunLight.intensity = s.sunIntensity;
      sunLight.position.copy(s.sunPos);
      for (const [light, visible] of s.visibility) light.visible = visible;
      for (const light of pendantLights || []) if (!s.visibility.has(light)) light.visible = true;
      this._savedRaster = null;
    }
  }

  dispose() {
    this.disable();
    this._hdrEnvTex?.dispose();
    this._pathTracer?.dispose?.();
    this._displayQuad?.material.dispose();
    this._displayQuad?.dispose();
    this._hdrEnvTex = this._pathTracer = this._displayQuad = this._sceneSignature = this._traceCamera = null;
    this.initialized = false;
  }

  setProfile(profileKey) {
    if (this.photoActive) this.cancelPhoto();
    this._applyProfileSettings(profileKey);
    if (this.active) {
      this.needsMaterialsUpdate = true;
      this.notifyResize();
    }
  }

  setDenoiseMode(mode) {
    const next = mode === 'off' ? 'off' : 'ai';
    if (next === this.denoiseMode) return;
    this.denoiseMode = next;
    this._clearDenoise();
    if (this.paused && next === 'ai') this._startDenoise();
    this.redrawDisplayOnly();
    if (this.paused && next === 'off') this._finishPhoto();
  }

  setExposureEv(ev) {
    this.exposureEv = Math.max(-1.5, Math.min(1.5, Number(ev) || 0));
    this.redrawDisplayOnly();
  }

  setLampsMode(mode) {
    this.lampsMode = ['auto', 'on', 'off'].includes(mode) ? mode : 'auto';
    if (this.active && this.currentSunData) {
      if (this.photoActive) this.cancelPhoto();
      this._configureSceneLightingForRT(this.currentSunData, this.currentD65);
      this.needsLightsUpdate = true;
      this._restart();
    }
  }

  redrawDisplayOnly() {
    this.hudDirty = true;
    if (this.active && this._pathTracer && this.paused) this._pathTracer.renderSample();
  }

  syncAmbillySun(sunData, d65Override = false) {
    if (!this.active) return;
    if (this.photoActive) this.cancelPhoto();
    const previousEnv = this._hdrEnvTex;
    this._configureSceneLightingForRT(sunData, d65Override);
    if (previousEnv !== this._hdrEnvTex) this.needsEnvUpdate = true;
    this.needsLightsUpdate = true;
    this._restart();
  }

  notifyCameraChanged() {
    if (!this.active || !this._pathTracer) return;
    if (this.photoActive) this.cancelPhoto();
    this._updateCamera();
    this._restart();
  }

  notifyGeometryChanged() {
    if (!this.active) return;
    if (this.photoActive) this.cancelPhoto();
    this.needsRebuild = true;
    this._restart();
  }

  notifyMaterialsChanged() {
    if (!this.active) return;
    if (this.photoActive) this.cancelPhoto();
    this.needsMaterialsUpdate = true;
    this._restart();
  }

  notifyResize() {
    if (!this.active || !this._pathTracer) return;
    // The display manager has already computed the new viewport aspect.
    if (this.photoActive) {
      this._finishPhoto(new Error('Viewport changed'));
      this._releasePhoto(true);
    }
    const safeDpr = Math.min(window.devicePixelRatio || 1, this.getMaxDpr());
    if (safeDpr !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(safeDpr);
    this.camera.updateProjectionMatrix();
    this._updateCamera();
    this._restart();
  }

  get samples() {
    return this._pathTracer ? Math.floor(this._pathTracer.samples) : 0;
  }

  renderFrame() {
    if (!this.active || !this._pathTracer) return null;
    this.hudDirty = false;

    if (this.needsRebuild) {
      this._restoreHiddenMeshes();
      this._hideRtIncompatibleMeshes();
      this._syncScene();
    } else {
      if (this.needsMaterialsUpdate) {
        this.needsMaterialsUpdate = false;
        this._pathTracer.updateMaterials();
      }
      if (this.needsEnvUpdate) {
        this.needsEnvUpdate = false;
        this._pathTracer.updateEnvironment();
      }
      if (this.needsLightsUpdate) {
        this.needsLightsUpdate = false;
        this._syncFixtures();
        this._pathTracer.updateLights();
      }
    }

    // Consume a pending reset *before* inspecting the counter. Otherwise a
    // converged image can pause the replacement frame after a size change.
    this._pathTracer.renderSample();
    const curSamples = this.samples;
    if (!this.paused && !this._pathTracer.isCompiling && curSamples >= this.targetSamples) {
      this.paused = true;
      this._pathTracer.pausePathTracing = true;
      if (this.denoiseMode === 'ai') this._startDenoise();
      else this._finishPhoto();
    }
    const elapsedSec = (performance.now() - this._rateStartTs) / 1000;
    if (!this.paused && elapsedSec > 0.35 && curSamples > this._rateStartSamples) {
      this.samplesPerSec = Math.round(((curSamples - this._rateStartSamples) / elapsedSec) * 10) / 10;
    }

    return {
      samples: curSamples,
      targetSamples: this.targetSamples,
      samplesPerSec: this.samplesPerSec,
      isCompiling: Boolean(this._pathTracer.isCompiling),
      converged: curSamples >= this.targetSamples,
      paused: this.paused,
      denoiseState: this.denoiseMode === 'ai' ? this.denoiseState : 'off',
      denoiseMs: this.denoiseMs || 0,
      photo: Boolean(this._photoRequest)
    };
  }
}
