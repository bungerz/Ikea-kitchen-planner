/* The daylight calculation takes seconds, so it runs off the page's thread. */
import { Color, Vector3 } from 'three';
import { buildOccluders, computeDaylight, type Bounds, type DaylightGrid } from './daylight';
import type { Triangles } from './occluders';
import type { Lamp } from './zones';

export type SkyData = {
  zenith: number[]; horizon: number[]; ground: number[]; sunDir: number[]; sun: number[];
};
export type DaylightJob = Triangles & { bounds: Bounds; sky: SkyData; cell?: number; lamps?: Lamp[] };

const colour = (c: number[]) => new Color(c[0], c[1], c[2]);
const post = self as unknown as { postMessage(message: DaylightGrid, transfer: Transferable[]): void };

addEventListener('message', ({ data }: MessageEvent<DaylightJob>) => {
  const { bounds, sky, cell, lamps } = data;
  const grid = computeDaylight(buildOccluders(data), bounds, {
    zenith: colour(sky.zenith), horizon: colour(sky.horizon), ground: colour(sky.ground),
    sunDir: new Vector3().fromArray(sky.sunDir), sun: colour(sky.sun)
  }, { cell, lamps });
  post.postMessage(grid, grid.channels.map(c => c.buffer));
});
