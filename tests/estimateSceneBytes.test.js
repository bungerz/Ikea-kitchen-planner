import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateSceneBytes } from '../src/dev/estimateSceneBytes.js';

const sceneOf = (...objects) => ({ traverse: visit => objects.forEach(visit) });
const attribute = length => ({ array: new Float32Array(length) });

test('shared vertex, interleaved, index and morph buffers count once, each instance buffer counts separately', () => {
  const data = attribute(18);
  const geometry = {
    attributes: { position: { data }, normal: { data }, uv: attribute(6) },
    index: { array: new Uint16Array(3) },
    morphAttributes: { position: [attribute(9)] }
  };
  const scene = sceneOf(
    { geometry, instanceMatrix: attribute(32), instanceColor: attribute(6) },
    { geometry, instanceMatrix: attribute(16) },
    { geometry: { ...geometry }, visible: false }
  );
  assert.deepEqual(estimateSceneBytes(scene), {
    geometryBytes: (18 + 6 + 9 + 32 + 6 + 16) * 4 + 3 * 2,
    textureBytes: 0
  });
});

test('explicit sRGB mipmaps include level zero and shared data across maps only once', () => {
  const image = { width: 2, height: 2, data: new Uint8Array(16) };
  const map = {
    isTexture: true, image, generateMipmaps: false,
    mipmaps: [image, { width: 1, height: 1, data: new Uint8Array(4) }]
  };
  const material = { map, emissiveMap: map };
  const scene = sceneOf({ material }, { material: [material, { map: { ...map, image: { ...image } } }] });
  assert.deepEqual(estimateSceneBytes(scene), { geometryBytes: 0, textureBytes: 20 });
});

test('generated non-square mips shrink to 1x1, unloaded maps are skipped and edits are reflected', () => {
  const map = { isTexture: true, generateMipmaps: true, image: { width: 5, height: 2 } };
  const material = { normalMap: map, roughnessMap: { isTexture: true, image: null } };
  const scene = sceneOf({ material });
  assert.equal(estimateSceneBytes(scene).textureBytes, (5 * 2 + 2 + 1) * 4);
  material.normalMap = null;
  assert.equal(estimateSceneBytes(scene).textureBytes, 0);
});

test('PMREM environment counts once, other render targets are omitted and float HDR data is included', () => {
  const environment = { isTexture: true, isRenderTargetTexture: true, type: 1016, image: { width: 8, height: 4 } };
  const hdr = { isTexture: true, image: { width: 2, height: 1, data: new Float32Array(8) } };
  const scene = sceneOf({ material: {
    envMap: environment, map: { ...environment, image: { width: 512, height: 512 } },
    uniforms: { sky: { value: hdr } }
  } });
  scene.environment = environment;
  assert.equal(estimateSceneBytes(scene).textureBytes, 8 * 4 * 8 + 8 * 4);
  scene.environment = hdr;
  assert.equal(estimateSceneBytes(scene).textureBytes, 8 * 4);
});
