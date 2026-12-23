import {
  Camera, DirectionalLight, FloatType, HalfFloatType, NearestFilter, PerspectiveCamera, Scene, ShaderChunk,
  ShaderMaterial, Vector3, WebGLRenderTarget, WebGLRenderer
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { N8AOPass } from 'n8ao';

/* Draws a normal frame while the camera moves. Once it stops, averages frames
 * with tiny changes in camera and sun position. Edges become smooth and shadows
 * get softer with distance, as they do in daylight. */

const halton = (i: number, base: number) => {
  let f = 1, r = 0;
  for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); }
  return r;
};

const SUN_SPREAD = .011; // Radius in radians. The real sun is .0047; haze and glazing soften it.

export class StillRenderer {
  frame = 0;
  private composer: EffectComposer;
  private ao: any;
  // AgX keeps bright windows natural but looks flat on its own. Restore some
  // contrast and colour after it, pivoting on mid grey so finishes keep their lightness.
  private output = new FullScreenQuad(new ShaderMaterial({
    uniforms: { image: { value: null }, exposure: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D image; uniform float exposure;
      #define toneMappingExposure exposure
      ${ShaderChunk.tonemapping_pars_fragment.replace('uniform float toneMappingExposure;', '')}
      void main() {
        vec3 c = sRGBTransferOETF(vec4(AgXToneMapping(texture2D(image, vUv).rgb), 1.)).rgb;
        c = mix(c, c * c * (3. - 2. * c), .3);
        float l = dot(c, vec3(.2126, .7152, .0722));
        gl_FragColor = vec4(clamp(mix(vec3(l), c, 1.04), 0., 1.), 1.);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false
  }));
  private sums: WebGLRenderTarget[];
  private blend = new FullScreenQuad(new ShaderMaterial({
    uniforms: { previous: { value: null }, next: { value: null }, weight: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    // A lone pixel brighter than everything around it is a hairline gap between two
    // surfaces, not a highlight. Averaged in, it would leave a speck.
    fragmentShader: `varying vec2 vUv; uniform sampler2D previous, next; uniform float weight;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(next, 0) - 1;
        vec4 around = vec4(0.);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) if (x != 0 || y != 0)
          around = max(around, texelFetch(next, clamp(at + ivec2(x, y), ivec2(0), last), 0));
        gl_FragColor = mix(texture2D(previous, vUv), min(min(texture2D(next, vUv), around), vec4(40.)), weight);
      }`,
    depthTest: false, depthWrite: false
  }));
  private sunHome = new Vector3();
  private width = 1;
  private height = 1;

  constructor(private renderer: WebGLRenderer, scene: Scene, private camera: PerspectiveCamera,
    private sun: DirectionalLight, readonly maxFrames = 64) {
    this.composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType }));
    this.composer.setPixelRatio(1);
    this.composer.renderToScreen = false;
    this.ao = new N8AOPass(scene, camera as Camera, 1, 1);
    Object.assign(this.ao.configuration, {
      aoRadius: .38, distanceFalloff: .5, intensity: 1.9, aoSamples: 12, denoiseSamples: 4, denoiseRadius: 6,
      gammaCorrection: false
    });
    // The camera shifts every frame, which makes the pass restart its noise. Drive it from here instead.
    Object.defineProperty(this.ao, 'frame', { get: () => this.frame, set() {} });
    this.composer.addPass(this.ao);
    this.sums = [0, 1].map(() => new WebGLRenderTarget(1, 1, {
      type: FloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false
    }));
    this.syncSun();
  }

  setSize(width: number, height: number) {
    this.width = width; this.height = height;
    this.composer.setSize(width, height);
    this.sums.forEach(t => t.setSize(width, height));
    this.reset();
  }

  /** Call after moving the sun. */
  syncSun() {
    this.sunHome.copy(this.sun.position).sub(this.sun.target.position);
    this.reset();
  }

  reset() { this.frame = 0; }
  get done() { return this.frame >= this.maxFrames; }

  render() {
    if (this.done) return false;
    const i = this.frame, { camera, sun } = this;
    // The first frame is unshifted so a moving view does not shake.
    if (i) camera.setViewOffset(this.width, this.height, halton(i, 2) - .5, halton(i, 3) - .5, this.width, this.height);
    const r = i ? Math.sqrt(halton(i, 5)) * SUN_SPREAD * this.sunHome.length() : 0, a = halton(i, 7) * Math.PI * 2;
    const side = new Vector3(0, 1, 0).cross(this.sunHome).normalize();
    const up = new Vector3().crossVectors(this.sunHome, side).normalize();
    sun.position.copy(sun.target.position).add(this.sunHome)
      .addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
    this.composer.render();
    camera.clearViewOffset();
    sun.position.copy(sun.target.position).add(this.sunHome);

    const [previous, next] = [this.sums[i % 2], this.sums[(i + 1) % 2]];
    const u = (this.blend.material as ShaderMaterial).uniforms;
    u.previous.value = previous.texture;
    u.next.value = this.composer.readBuffer.texture;
    u.weight.value = 1 / (i + 1);
    this.renderer.setRenderTarget(next);
    this.blend.render(this.renderer);
    this.frame++;
    this.show();
    return true;
  }

  /** Put the current average on screen, for example after an exposure change. */
  show() {
    const u = (this.output.material as ShaderMaterial).uniforms;
    u.image.value = this.sums[this.frame % 2].texture;
    u.exposure.value = this.renderer.toneMappingExposure;
    this.renderer.setRenderTarget(null);
    this.output.render(this.renderer);
  }
}
