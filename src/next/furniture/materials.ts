import { Color, type Material, type MeshStandardMaterial } from 'three';
import { scanned } from '../look/surfaces.ts';
import type { Blueprint } from './types.ts';

/** Scanned materials for the finishes that ask for one, ready for `buildBlueprint`.
 * The finish colour is the colour wanted on screen, for wood as for cloth.
 * Browser only. Without the textures the finishes stay plain colours. */
export async function loadSurfaces(blueprint: Blueprint) {
  const out: Record<string, Material> = {};
  await Promise.all(Object.entries(blueprint.finishes ?? {}).map(async ([id, f]) => {
    if (!f.surface) return;
    try {
      const cloth = f.surface === 'linen';
      const m = await scanned(f.surface, { tint: cloth ? f.color : '#ffffff', roughness: f.roughness ?? (cloth ? 1 : .75), relief: cloth ? 1.2 : .6 }) as MeshStandardMaterial;
      if (!cloth) {
        // Wood scans carry their own colour: scale it until its mean is the wanted one.
        const wanted = new Color(f.color), mean = m.userData.averageColor as [number, number, number];
        m.color.setRGB(wanted.r / mean[0], wanted.g / mean[1], wanted.b / mean[2]);
      }
      m.metalness = f.metalness ?? 0;
      out[id] = m;
    } catch { /* plain colour */ }
  }));
  return out;
}
