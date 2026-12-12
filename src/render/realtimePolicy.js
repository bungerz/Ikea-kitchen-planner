// Native PCFSoft remains the fallback for unknown packed-depth layouts.
// Only rewrite the local material shader. Never edit Three's shared chunks.
export function solarShadowChunk(source, camera) {
  const anchor = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
  const signature = 'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord )';
  if (!camera?.isOrthographicCamera || !source?.includes(signature) ||
      !source.includes('float depth = unpackRGBAToDepth( texture2D( depths, uv ) );') ||
      !source.includes('float texture2DCompare( sampler2D depths, vec2 uv, float compare )') ||
      !source.slice(source.indexOf(signature)).includes(anchor)) return null;
  const width = camera.right - camera.left;
  const range = camera.far - camera.near;
  if (!(width > 0 && range > 0) || width !== camera.top - camera.bottom) return null;

  // Orthographic directional shadow: depth separation is already linear.
  // The sun's angular radius (~0.266 degrees) sets the penumbra width.
  const slope = range * Math.tan(0.266 * Math.PI / 180) / width;
  const solar = `
    #elif defined( SHADOWMAP_TYPE_PCF_SOFT ) && ! defined( USE_REVERSED_DEPTH_BUFFER )
      vec2 texel = 1.0 / shadowMapSize;
      vec2 ray = vec2( 1.0, 0.0 );
      mat2 spin = mat2( -0.737369, 0.675490, -0.675490, -0.737369 );
      float separation = 0.0;
      float blockers = 0.0;
      for ( int i = 0; i < 9; i ++ ) {
        vec2 uv = shadowCoord.xy + texel * ray * sqrt( float(i) * 2.0 );
        float dz = shadowCoord.z - unpackRGBAToDepth( texture2D( shadowMap, uv ) );
        separation += max( dz, 0.0 );
        blockers += step( 0.000001, dz );
        ray = spin * ray;
      }
      if ( blockers > 0.0 ) {
        float radius = clamp( ${slope.toFixed(8)} * separation / blockers, texel.x, 5.0 * texel.x );
        float visibility = 0.0;
        for ( int i = 0; i < 16; i ++ ) {
          vec2 uv = shadowCoord.xy + radius * ray * sqrt( ( float(i) + 0.5 ) / 16.0 );
          visibility += texture2DCompare( shadowMap, uv, shadowCoord.z );
          ray = spin * ray;
        }
        shadow = visibility / 16.0;
      }
    `;
  const start = source.indexOf(signature);
  return source.slice(0, start) + source.slice(start).replace(anchor, solar + anchor);
}

export function installSolarShadows(material, chunk) {
  const compile = material.onBeforeCompile;
  const cacheKey = material.customProgramCacheKey;
  const key = cacheKey.call(material);
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', chunk);
  };
  material.customProgramCacheKey = () => key + '/ambilly-solar-v1';
  material.needsUpdate = true;
  return () => {
    material.onBeforeCompile = compile;
    material.customProgramCacheKey = cacheKey;
    material.needsUpdate = true;
  };
}

export function realtimeSettings(tier, quality, ortho, d65) {
  const active = !ortho && quality !== 'off' && tier !== 'battery';
  const high = active && quality === 'high' && tier !== 'mobile';
  return {
    ao: active, halfRes: !high, samples: high ? 16 : 8,
    denoise: high ? 8 : 4, intensity: high ? 1.30 : 1.15,
    smaa: high, accents: high && !d65, localLighting: high && !d65 && tier === 'ultra'
  };
}

export function glowPower(material) {
  if (!material?.emissive || !material.visible || material.emissiveMap) return 0;
  const { r, g, b } = material.emissive;
  const radiance = Math.max(r, g, b) * material.emissiveIntensity;
  return Math.min(0.22, Math.max(0, radiance - 1) * 0.12);
}
