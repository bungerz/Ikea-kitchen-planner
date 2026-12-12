import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { VignetteShader } from 'three/examples/jsm/shaders/VignetteShader.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';
import { FixtureGlow, KitchenLighting } from '../render/realtimeLighting.js';
import { realtimeSettings } from '../render/realtimePolicy.js';

/* =========================================================================
 * REALTIME ARCHITECTURAL POST-PROCESSING PIPELINE
 * - Single-pass scene render (N8AOPass autoRenderBeauty when AO is active,
 *   or RenderPass when in 2D Plan / AO-bypass) -> ZERO duplicate scene draws!
 * - N8AOPass (contact ambient occlusion tuned in meters for 2.50m ceilings)
 * - Light fixture glow isolated at the source, then gentle corner falloff
 * - SMAAPass (crisp edge anti-aliasing in High quality)
 * - OutputPass (AgX or Neutral + sRGB output)
 * ========================================================================= */

export class RealtimePostPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = 'high'; // 'high' | 'fast' | 'off'
    this.tier = 'high';
    this._width = 800;
    this._height = 600;
    this._failed = false;
  }

  // Create passes on the first enabled frame, so Battery and unsupported
  // devices don't allocate floating-point targets at startup.
  _initialize() {
    const { renderer, scene, camera } = this;
    try {
      const rt = new THREE.WebGLRenderTarget(this._width, this._height, {
        type: THREE.HalfFloatType
      });

      this.composer = new EffectComposer(renderer, rt);
      // The display manager supplies exact physical buffer dimensions below.
      this.composer.setPixelRatio(1);
      this.renderPass = new RenderPass(scene, camera);

      this.n8aoPass = new N8AOPass(scene, camera, this._width, this._height);
      this.n8aoPass.configuration.gammaCorrection = false; // OutputPass handles tone mapping + sRGB
      this.n8aoPass.configuration.aoRadius = 0.22;
      this.n8aoPass.configuration.distanceFalloff = 0.55;
      this.n8aoPass.configuration.color = new THREE.Color('#222222');
      this.n8aoPass.configuration.denoiseRadius = 4;
      this.outputPass = new OutputPass();
      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.n8aoPass);
      if (this.quality === 'high') {
        this.vignettePass = new ShaderPass(VignetteShader);
        this.vignettePass.uniforms.offset.value = 0.30; // at most 4.5% attenuation in the corners
        this.composer.addPass(this.vignettePass);
        this.smaaPass = new SMAAPass();
        this.composer.addPass(this.smaaPass);
      }
      this.composer.addPass(this.outputPass);

      this._syncPassStates();
    } catch (err) {
      console.warn('Post-processing init failed, falling back to direct render:', err);
      this._failed = true;
      this.dispose();
    }
  }

  _syncPassStates() {
    if (this._failed || !this.n8aoPass) return;
    const d65 = Boolean(this.scene.environment?.userData.d65);
    this.d65 = d65;
    const state = realtimeSettings(this.tier, this.quality, this.camera.isOrthographicCamera, d65);
    const config = this.n8aoPass.configuration;
    config.halfRes = state.halfRes;
    config.aoSamples = state.samples;
    config.denoiseSamples = state.denoise;
    config.intensity = state.intensity;

    // N8AOPass renders beauty itself (autoRenderBeauty: true), so disable RenderPass when AO is active!
    this.n8aoPass.enabled = state.ao;
    this.renderPass.enabled = !state.ao;
    if (this.smaaPass) this.smaaPass.enabled = state.smaa;
    if (this.vignettePass) this.vignettePass.enabled = state.accents;
    if (state.accents) this.glow ??= new FixtureGlow(this.scene);
    else { this.glow?.dispose(); this.glow = null; }
    if (state.localLighting) this.lighting ??= new KitchenLighting(this.scene);
    else { this.lighting?.dispose(); this.lighting = null; }
  }

  setCamera(camera) {
    this.camera = camera;
    if (this._failed || !this.renderPass) return;
    this.renderPass.camera = camera;
    this.n8aoPass.camera = camera;
    this._syncPassStates();
  }

  setTier(tier) {
    if (tier === this.tier) return;
    this.tier = tier;
    this.dispose();
  }

  setQuality(quality = 'high') {
    if (quality === this.quality) return;
    this.quality = quality;
    // Drop high-resolution SMAA targets when switching to the Fold profile.
    this.dispose();
  }

  setSize(width, height, pixelRatio = 1) {
    const w = Math.max(1, Math.floor(width * pixelRatio));
    const h = Math.max(1, Math.floor(height * pixelRatio));
    if (w === this._width && h === this._height) return;
    this._width = w;
    this._height = h;
    if (this._failed || !this.composer) return;
    this.composer.setSize(w, h);
  }

  render() {
    if (!this.composer && !this._failed && this.quality !== 'off') this._initialize();
    if (this.quality === 'off' || this._failed) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    try {
      if (this.d65 !== Boolean(this.scene.environment?.userData.d65)) this._syncPassStates();
      this.lighting?.apply(this.scene);
      this.glow?.apply(this.scene, this.camera);
      this.composer.render();
    } catch (err) {
      console.warn('Post-processing fallback to direct render:', err);
      this._failed = true;
      this.renderer.setRenderTarget(null);
      this.dispose();
      this.renderer.render(this.scene, this.camera);
    } finally {
      // Realtime-only resources must stay out of the next path-tracer BVH.
      this.glow?.release();
      this.lighting?.release();
    }
  }

  dispose() {
    for (const key of ['glow', 'lighting', 'renderPass', 'n8aoPass', 'vignettePass', 'smaaPass', 'outputPass', 'composer']) {
      this[key]?.dispose?.();
      this[key] = null;
    }
  }

  restore() {
    this.dispose();
    this._failed = false;
  }
}
