import { Vector3 } from 'three';
import { ROOMS } from '../../../catalogs/furniture.js';
import { fitCutaway } from '../../../interaction/framing.js';

export type ViewId = 'all' | 'cuisine' | 'sejour' | 'ch3' | 'ch1' | 'ch2' | 'entree' | 'sdb' | 'wc' | 'loggia';

// The séjour and kitchen views of the look test.
const FRAMED: Partial<Record<ViewId, [number[], number[], number]>> = {
  sejour: [[2.3, 1.55, 8.35], [3.35, 1.0, 4.3], 60],
  cuisine: [[1.75, 1.5, 5.35], [4.6, 1.1, 3.9], 58]
};

export function cameraFor(view: ViewId, aspect: number) {
  if (view === 'all') {
    const fov = 42, { pos, target } = fitCutaway(Math.max(.55, aspect), fov) as { pos: number[]; target: number[] };
    return { position: new Vector3(...pos), target: new Vector3(...target), fov };
  }
  const room = (ROOMS as any[]).find(r => r.id === view)!;
  const [position, target, fov] = FRAMED[view] ?? [room.camera.pos, room.camera.target, 62];
  return { position: new Vector3(...position), target: new Vector3(...target), fov: fovFor(fov, aspect) };
}

/** A vertical field of view that keeps enough width on a narrow screen. */
export const fovFor = (fov: number, aspect: number) =>
  Math.min(78, Math.atan(Math.tan(fov * Math.PI / 360) * Math.max(1, 1.15 / aspect)) * 360 / Math.PI);
