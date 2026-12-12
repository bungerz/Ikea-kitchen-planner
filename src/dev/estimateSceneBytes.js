// Three r181 texture types. The PMREM environment uses RGBA16F and has no CPU pixels.
const FLOAT = 1015;
const HALF_FLOAT = 1016;

function imageBytes(image, texture, generated = texture.generateMipmaps) {
  if (!image) return 0;
  const { width, height, depth = 1, data } = image;
  const channelBytes = texture.type === FLOAT ? 4 : texture.type === HALF_FLOAT ? 2 : 1;
  const base = data?.byteLength ?? width * height * depth * 4 * channelBytes;
  if (!width || !height || !generated) return base || 0;

  // Canvas textures use generated mips. Non-square levels end at 1 × 1.
  let pixels = width * height;
  let w = width, h = height;
  while (w > 1 || h > 1) {
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
    pixels += w * h;
  }
  return Math.round(base * pixels / (width * height));
}

/**
 * Estimate unique buffers and maps referenced by the scene, including hidden groups.
 * Counts source payloads once even when differing samplers could require GPU copies.
 * Assumes RGBA for images without pixel arrays. Excludes driver overhead, detached
 * caches, BVHs, shadow/post/trace targets and denoiser allocations. No GPU readback.
 */
export function estimateSceneBytes(scene) {
  let geometryBytes = 0, textureBytes = 0;
  const arrays = new Set(), geometries = new Set(), materials = new Set(), images = new Set();

  function countAttribute(attribute) {
    const array = attribute?.array ?? attribute?.data?.array;
    if (!array || arrays.has(array)) return;
    arrays.add(array);
    geometryBytes += array.byteLength;
  }

  function countTexture(texture) {
    if (!texture?.isTexture || (texture.isRenderTargetTexture && texture !== scene.environment)) return;
    const image = texture.image ?? texture.source?.data;
    const key = image?.data ?? image ?? texture.source ?? texture;
    if (images.has(key)) return;
    images.add(key);
    if (texture.mipmaps?.length) {
      // The planner's explicit sRGB pyramid already includes level zero.
      for (const mip of texture.mipmaps) textureBytes += imageBytes(mip, texture, false);
    } else if (Array.isArray(image)) {
      for (const face of image) textureBytes += imageBytes(face?.image ?? face, texture);
    } else if (image) {
      textureBytes += imageBytes(image, texture);
    }
  }

  function countMaterial(material) {
    if (!material || materials.has(material)) return;
    materials.add(material);
    for (const value of Object.values(material)) if (value?.isTexture) countTexture(value);
    for (const uniform of Object.values(material.uniforms ?? {})) countTexture(uniform?.value);
  }

  countTexture(scene.environment);
  scene.traverse(object => {
    const geometry = object.geometry;
    if (geometry && !geometries.has(geometry)) {
      geometries.add(geometry);
      countAttribute(geometry.index);
      for (const attr of Object.values(geometry.attributes ?? {})) countAttribute(attr);
      for (const targets of Object.values(geometry.morphAttributes ?? {})) {
        for (const attr of targets) countAttribute(attr);
      }
    }
    countAttribute(object.instanceMatrix);
    countAttribute(object.instanceColor);
    if (Array.isArray(object.material)) object.material.forEach(countMaterial);
    else countMaterial(object.material);
  });
  return { geometryBytes, textureBytes };
}
