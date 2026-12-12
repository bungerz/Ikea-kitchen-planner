import test from 'node:test';
import assert from 'node:assert/strict';
import { glowPower, installSolarShadows, realtimeSettings, solarShadowChunk } from '../src/render/realtimePolicy.js';

test('only Ultra perspective gets local lighting, D65 and plan views bypass stylization', () => {
  assert.ok(realtimeSettings('ultra', 'high').localLighting);
  assert.equal(realtimeSettings('high', 'high').localLighting, false);
  assert.ok(realtimeSettings('high', 'high').smaa);
  for (const [tier, quality, plan, d65] of [
    ['ultra', 'fast'], ['mobile', 'fast'], ['battery', 'off'], ['ultra', 'high', true], ['ultra', 'high', false, true]
  ]) {
    const state = realtimeSettings(tier, quality, plan, d65);
    assert.equal(state.localLighting, false);
    assert.equal(state.accents, false);
    if (!d65) assert.equal(state.smaa, false);
    if (tier === 'battery' || plan) assert.equal(state.ao, false);
  }
  const mobile = realtimeSettings('mobile', 'fast');
  assert.ok(mobile.ao && mobile.halfRes);
  assert.equal(mobile.samples, 8);
});

test('glow depends only on visible emissive radiance', () => {
  const bulb = { visible: true, emissive: { r: 1, g: 0.6, b: 0.5 }, emissiveIntensity: 2.4 };
  assert.ok(glowPower(bulb) > 0);
  assert.equal(glowPower({ ...bulb, emissiveIntensity: 100 }), 0.22);
  assert.equal(glowPower({ color: { r: 100, g: 100, b: 100 } }), 0);
  for (const settings of [{ emissiveIntensity: 0.55 }, { visible: false }, { emissiveMap: {} }]) {
    assert.equal(glowPower({ ...bulb, ...settings }), 0);
  }
});

test('unknown depth layout, perspective and rectangular projections keep native filtering', () => {
  const camera = { isOrthographicCamera: true, left: -8.2, right: 8.2, top: 8.2, bottom: -8.2, near: 2, far: 42 };
  const layout = `
    float texture2DCompare( sampler2D depths, vec2 uv, float compare )
    float depth = unpackRGBAToDepth( texture2D( depths, uv ) );
    float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord )
    #elif defined( SHADOWMAP_TYPE_PCF_SOFT )`;
  assert.equal(solarShadowChunk(layout, { ...camera, right: 6 }), null);
  assert.equal(solarShadowChunk(layout, { ...camera, isOrthographicCamera: false }), null);
  assert.equal(solarShadowChunk(layout.replace('unpackRGBAToDepth', 'linearDepth'), camera), null);
  const chunk = solarShadowChunk(layout, camera);
  assert.match(chunk, /separation \/ blockers/);
  assert.match(chunk, /! defined\( USE_REVERSED_DEPTH_BUFFER \)/);
});

test('solar filtering composes with existing material hooks and restores them on exit', () => {
  const material = {
    customProgramCacheKey() { return 'original'; },
    onBeforeCompile(shader) { shader.marker = this; }
  };
  const original = { ...material };
  const restore = installSolarShadows(material, 'local');
  const shader = { fragmentShader: '#include <shadowmap_pars_fragment>' };
  material.onBeforeCompile(shader);
  assert.equal(shader.marker, material);
  assert.equal(shader.fragmentShader, 'local');
  assert.notEqual(material.customProgramCacheKey(), 'original');
  restore();
  assert.equal(material.customProgramCacheKey, original.customProgramCacheKey);
  assert.equal(material.onBeforeCompile, original.onBeforeCompile);
});
