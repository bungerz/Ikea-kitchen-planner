import { Vector3 } from 'three';
import { ROOMS } from '../../../catalogs/furniture.js';
import { fitCutaway } from '../../../interaction/framing.js';

export type ViewId = 'all' | 'cuisine' | 'sejour' | 'ch3' | 'ch1' | 'ch2' | 'entree' | 'sdb' | 'wc' | 'loggia';

const FRAMED: Partial<Record<ViewId, [number[], number[], number]>> = {
  sejour: [[2.3, 1.55, 8.35], [3.35, 1.0, 4.3], 60],
  cuisine: [[1.75, 1.5, 5.35], [4.6, 1.1, 3.9], 58],
  ch3: [[3.45, 1.4, 2.85], [1.45, .92, .8], 62],
  ch1: [[8.58, 1.5, 7.4], [10.0, .85, 9.4], 62],
  ch2: [[8.0, 1.5, 7.4], [6.5, .85, 9.5], 62],
  entree: [[10.95, 1.5, 6.55], [10.05, 1.05, 3.9], 66],
  sdb: [[8.05, 1.6, 5.2], [6.35, .8, 3.85], 66],
  wc: [[8.62, 1.6, 5.32], [8.80, .85, 3.95], 74],
  loggia: [[.62, 1.6, 9.05], [3.7, .7, 10.35], 60]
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
