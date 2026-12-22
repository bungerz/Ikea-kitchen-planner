import {
  Color, Data3DTexture, HalfFloatType, DataUtils, LinearFilter, Material, Mesh, Object3D, RGBAFormat,
  Vector3
} from 'three';
import type { DaylightGrid } from './daylight';

/* Applies a daylight grid to materials. It replaces the flat ambient light, and
 * corrects reflections so they line up with the walls of the room. */

const declarations = /* glsl */`
uniform highp sampler3D dayR, dayG, dayB;
uniform vec3 dayMin, daySize, dayProbe, dayOutside, dayElsewhere;
uniform float dayElsewhereOn, dayStrength;
varying vec3 vDayPos;
float dayEval(vec4 s, vec3 n) {
  float len = length(s.yzw) * .5;
  if (s.x < 1e-5) return 0.;
  float ratio = min(.98, len / s.x);
  float q = len > 1e-6 ? .5 * (1. + dot(s.yzw, n) / (2. * len)) : .5;
  float p = 1. + 2. * ratio, a = (1. - ratio) / (1. + ratio);
  return s.x * (a + (1. - a) * (p + 1.) * pow(max(0., q), p));
}
vec3 dayIrradiance(vec3 pos, vec3 n) {
  vec3 uvw = (pos + n * .1 - dayMin) / daySize;
  vec3 e = vec3(dayEval(texture(dayR, uvw), n), dayEval(texture(dayG, uvw), n), dayEval(texture(dayB, uvw), n));
  // West facade and loggia are outdoors. Other rooms borrow the nearest edge of the
  // grid until they get their own.
  float beyond = max(dayMin.x - pos.x, pos.x < dayMin.x + daySize.x ? pos.z - dayMin.z - daySize.z : 0.);
  e = mix(e, dayOutside * (.6 + .4 * n.y), smoothstep(.1, .3, beyond));
  // Rooms east and north of the grid can ask for an even fill instead of the edge.
  float other = max(pos.x - dayMin.x - daySize.x, dayMin.z - pos.z);
  e = mix(e, dayElsewhere * (.7 + .3 * n.y), dayElsewhereOn * smoothstep(.02, .12, other));
  return e * dayStrength;
}
`;

const lighting = /* glsl */`
#if defined( RE_IndirectDiffuse )
  vec3 dayN = inverseTransformDirection(geometryNormal, viewMatrix);
  vec3 dayE = dayIrradiance(vDayPos, dayN);
  iblIrradiance += dayE;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
{
  vec3 r = reflect(-geometryViewDir, geometryNormal);
  r = inverseTransformDirection(normalize(mix(r, geometryNormal, pow4(material.roughness))), viewMatrix);
  // Follow the reflected ray to the walls, then look there from the capture point.
  vec3 pos = clamp(vDayPos, dayMin + .01, dayMin + daySize - .01);
  vec3 safe = mix(r, vec3(1e-4), vec3(lessThan(abs(r), vec3(1e-4))));
  vec3 far = max((dayMin - pos) / safe, (dayMin + daySize - pos) / safe);
  vec3 toWall = pos + r * min(far.x, min(far.y, far.z)) - dayProbe;
  vec3 captured = PI * textureCubeUV(envMap, dayN, 1.0).rgb;
  // The capture has one brightness for the whole room. Match it to the light at this spot.
  float local = clamp(luminance(dayE) / max(luminance(captured), 1e-3), 0., 1.4);
  radiance += textureCubeUV(envMap, normalize(toWall), material.roughness).rgb * envMapIntensity * mix(1., local, .8);
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += textureCubeUV(envMap, normalize(toWall), material.clearcoatRoughness).rgb * envMapIntensity;
  #endif
}
#endif
`;

type Zone = { value: Vector3 };

export class RoomLight {
  readonly uniforms = {
    dayR: { value: null as Data3DTexture | null }, dayG: { value: null as Data3DTexture | null },
    dayB: { value: null as Data3DTexture | null },
    dayMin: { value: new Vector3() }, daySize: { value: new Vector3(1, 1, 1) },
    dayProbe: { value: new Vector3() }, dayOutside: { value: new Color() },
    dayElsewhere: { value: new Color() }, dayElsewhereOn: { value: 0 }, dayStrength: { value: 1 }
  };
  private patched = new Set<Material>();

  setGrid(grid: DaylightGrid, probe: Vector3, outside: Color) {
    const u = this.uniforms;
    grid.channels.forEach((data, i) => {
      const half = Uint16Array.from(data, v => DataUtils.toHalfFloat(v));
      const t = new Data3DTexture(half, ...grid.size);
      t.format = RGBAFormat; t.type = HalfFloatType;
      t.minFilter = t.magFilter = LinearFilter;
      t.needsUpdate = true;
      const slot = [u.dayR, u.dayG, u.dayB][i];
      slot.value?.dispose();
      slot.value = t;
    });
    u.dayMin.value.fromArray(grid.bounds.min);
    u.daySize.value.fromArray(grid.bounds.max).sub(u.dayMin.value);
    u.dayProbe.value.copy(probe);
    u.dayOutside.value.copy(outside);
  }

  /** `zone` is the capture point for surfaces that use their own reflection capture. */
  apply(root: Object3D, zone?: Zone) {
    root.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) this.patch(m, zone);
    });
  }

  private patch(material: Material & { isMeshStandardMaterial?: boolean; envMapIntensity?: number }, zone?: Zone) {
    if (!material.isMeshStandardMaterial || this.patched.has(material)) return;
    this.patched.add(material);
    // The old scene dimmed reflections by hand per material. They are measured now.
    material.envMapIntensity = 1;
    const dayProbe = zone ?? this.uniforms.dayProbe;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms, { dayProbe });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vDayPos;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 dayWorld = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            dayWorld = instanceMatrix * dayWorld;
          #endif
          vDayPos = (modelMatrix * dayWorld).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + declarations)
        .replace('#include <lights_fragment_maps>', lighting);
    };
    material.customProgramCacheKey = () => 'room-light-1';
    material.needsUpdate = true;
  }
}
