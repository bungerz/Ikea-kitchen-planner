// Pixel ceilings are budgets, not GPU benchmarks. The orbit HUD reports actual
// drawing-buffer dimensions and timing. Trace profiles have their own sampler.
export const QUALITY_TIERS = {
  ultra:   { fps: 60, maxDpr: 2,    pixels: 3840 * 2160, shadow: 2048, effects: 'high', trace: 'balanced' },
  high:    { fps: 60, maxDpr: 1.5,  pixels: 2560 * 1440, shadow: 2048, effects: 'high', trace: 'balanced' },
  mobile:  { fps: 30, maxDpr: 1.25, pixels: 1440 * 1000, shadow: 1024, effects: 'fast', trace: 'fast' },
  battery: { fps: 30, maxDpr: 1,    pixels: 1024 * 768,  shadow: 512,  effects: 'off',  trace: 'fast' }
};

export function readCapabilities(renderer, host) {
  const gl = renderer.getContext();
  const nav = host.navigator;
  const maxTexture = renderer.capabilities.maxTextureSize;
  const maxBuffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  let gpu = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) gpu = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
  } catch {
    // Privacy settings can suppress the renderer name. Limits still apply.
  }
  return {
    gpu,
    maxSide: Math.min(maxTexture, maxBuffer || maxTexture),
    mobile: nav.userAgentData?.mobile || /Android|iPhone|iPad|Mobile/i.test(nav.userAgent) ||
      Boolean(nav.maxTouchPoints && host.matchMedia?.('(pointer: coarse)').matches),
    memory: nav.deviceMemory,
    saveData: nav.connection?.saveData,
    floatTargets: Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
  };
}

export function detectTier({ gpu, maxSide, mobile, memory, saveData, floatTargets }) {
  if (!floatTargets || saveData || memory <= 2 || maxSide < 4096 ||
      /swiftshader|llvmpipe|software|basic render driver/i.test(gpu)) return 'battery';
  if (mobile || /adreno|mali|immortalis|xclipse|powervr/i.test(gpu)) return 'mobile';
  if (maxSide >= 8192 && /\bRTX\b|Radeon RX [6789]\d{3}|Apple M\d+ (Pro|Max|Ultra)/i.test(gpu)) return 'ultra';
  return 'high';
}

export function renderRatio(preset, width, height, dpr, maxSide, scale) {
  return Math.min(dpr, preset.maxDpr, Math.sqrt(preset.pixels / (width * height)),
    maxSide / Math.max(width, height)) * scale;
}

// Use the last 0.75 s of continuous draws. One slow window reduces resolution,
// three stable windows restore it more slowly. Ignore idle gaps and tab swaps.
export class AdaptiveResolution {
  scale = 1;
  stable = 0;
  elapsed = 0;
  frames = 0;
  previous = null;

  reset() {
    this.previous = null;
    this.elapsed = this.frames = this.stable = 0;
  }

  sample(now, fps) {
    const dt = this.previous === null ? 0 : now - this.previous;
    if (dt < 0 || dt > 500) this.reset();
    this.previous = now;
    if (dt <= 0 || dt > 500) return false;
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < 750) return false;

    const load = this.elapsed / this.frames * fps / 1000;
    this.elapsed = this.frames = 0;
    const previous = this.scale;
    this.stable = load <= 1.025 ? this.stable + 1 : 0;
    if (load > 1.12) this.scale = Math.max(0.6, this.scale - 0.1);
    if (this.stable >= 3) {
      this.scale = Math.min(1, this.scale + 0.05);
      this.stable = 0;
    }
    this.scale = Math.round(this.scale * 100) / 100;
    return this.scale !== previous;
  }
}
