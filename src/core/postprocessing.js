import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';

/* =========================================================================
 * REALTIME ARCHITECTURAL POST-PROCESSING PIPELINE
 * - Single-pass scene render (N8AOPass autoRenderBeauty when AO is active,
 *   or RenderPass when in 2D Plan / AO-bypass) -> ZERO duplicate scene draws!
 * - N8AOPass (contact ambient occlusion tuned in meters for 2.50m ceilings)
 * - UnrealBloomPass (luminance threshold of 1.08)
 * - SMAAPass (crisp edge anti-aliasing in High quality)
 * - OutputPass (THREE.AgXToneMapping + sRGB output)
 * ========================================================================= */

export class RealtimePostPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = 'high'; // 'high' | 'fast' | 'off'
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
      this.n8aoPass.configuration.gammaCorrection = false; // OutputPass handles AgX + sRGB!
      this.n8aoPass.configuration.aoRadius = 0.55;
      this.n8aoPass.configuration.distanceFalloff = 0.72;
      this.n8aoPass.configuration.color = new THREE.Color('#2A241E');
      this.n8aoPass.configuration.denoiseRadius = 6;

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this._width, this._height),
        0.16,
        0.38,
        1.08
      );

      this.outputPass = new OutputPass();
      this.smaaPass = new SMAAPass();

      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.n8aoPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(this.smaaPass);
      this.composer.addPass(this.outputPass);

      this.setQuality(this.quality);
    } catch (err) {
      console.warn('Post-processing init failed, falling back to direct render:', err);
      this._failed = true;
      this.dispose();
    }
  }

  _syncPassStates() {
    if (this._failed || !this.n8aoPass) return;
    const isOrtho = Boolean(this.camera && this.camera.isOrthographicCamera);
    const useAo = this.quality !== 'off' && !isOrtho;

    // N8AOPass renders beauty itself (autoRenderBeauty: true), so disable RenderPass when AO is active!
    this.n8aoPass.enabled = useAo;
    this.renderPass.enabled = !useAo;
    this.bloomPass.enabled = useAo;
    this.smaaPass.enabled = this.quality === 'high' && !isOrtho;
  }

  setCamera(camera) {
    this.camera = camera;
    if (this._failed || !this.renderPass) return;
    this.renderPass.camera = camera;
    this.n8aoPass.camera = camera;
    this._syncPassStates();
  }

  setQuality(quality = 'high') {
    this.quality = quality;
    if (quality === 'off') {
      this.dispose();
      return;
    }
    if (this._failed || !this.n8aoPass) return;
    if (quality === 'fast') {
      this.n8aoPass.configuration.halfRes = true;
      this.n8aoPass.configuration.aoSamples = 8;
      this.n8aoPass.configuration.denoiseSamples = 4;
      this.n8aoPass.configuration.intensity = 1.85;
    } else if (quality === 'high') {
      this.n8aoPass.configuration.halfRes = false;
      this.n8aoPass.configuration.aoSamples = 16;
      this.n8aoPass.configuration.denoiseSamples = 8;
      this.n8aoPass.configuration.intensity = 2.05;
    }
    this._syncPassStates();
  }

  setSize(width, height, pixelRatio = 1) {
    const w = Math.max(1, Math.floor(width * pixelRatio));
    const h = Math.max(1, Math.floor(height * pixelRatio));
    if (w === this._width && h === this._height) return;
    this._width = w;
    this._height = h;
    if (this._failed || !this.composer) return;
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  render() {
    if (!this.composer && !this._failed && this.quality !== 'off') this._initialize();
    if (this.quality === 'off' || this._failed) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    try {
      this.composer.render();
    } catch (err) {
      console.warn('Post-processing fallback to direct render:', err);
      this._failed = true;
      this.renderer.setRenderTarget(null);
      this.dispose();
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    for (const key of ['renderPass', 'n8aoPass', 'bloomPass', 'smaaPass', 'outputPass', 'composer']) {
      this[key]?.dispose?.();
      this[key] = null;
    }
  }

  restore() {
    this.dispose();
    this._failed = false;
  }
}
