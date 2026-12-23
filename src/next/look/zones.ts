import type { Bounds } from './daylight.ts';

/* Where light is calculated. One room at a time: the one the camera is in. */
export type ZoneId = 'living' | 'ch3' | 'ch1' | 'ch2' | 'sdb' | 'wc' | 'entree' | 'loggia';
export type Lamp = { at: [number, number, number]; colour: [number, number, number] };
export interface Zone { bounds: Bounds; /** Where reflections are captured. */ probe: [number, number, number]; cell?: number; lamps?: Lamp[] }

const H = 2.5;
const lamp = (x: number, z: number, power = 2): Lamp => ({ at: [x, 2.36, z], colour: [power, power * .93, power * .83] });
// Rooms without a window show their ceiling lights by day too.
const inner = [lamp(6.9, 4.55), lamp(8.76, 4.5, 1.3), lamp(10.5, 4.9), lamp(7.65, 6.08), lamp(9.5, 6.08, 1.4)];

export const ZONES: Record<ZoneId, Zone> = {
  // Séjour and kitchen, wall face to wall face.
  living: { bounds: { min: [.26, 0, 3.12], max: [5.49, H, 8.56] }, probe: [2.9, 1.45, 5.9] },
  ch3: { bounds: { min: [.26, 0, .26], max: [5.71, H, 3.02] }, probe: [3, 1.5, 1.9], cell: .32 },
  ch1: { bounds: { min: [8.31, 0, 6.78], max: [11.11, H, 10.98] }, probe: [9.4, 1.5, 8.9], cell: .3 },
  ch2: { bounds: { min: [5.56, 0, 6.78], max: [8.24, H, 10.98] }, probe: [7.4, 1.5, 8.8], cell: .3 },
  sdb: { bounds: { min: [5.56, 0, 3.13], max: [8.28, H, 5.41] }, probe: [7, 1.5, 4.6], cell: .28, lamps: [inner[0]] },
  wc: { bounds: { min: [8.35, 0, 3.6], max: [9.17, H, 5.41] }, probe: [8.72, 1.5, 4.9], cell: .22, lamps: [inner[1]] },
  entree: { bounds: { min: [5.49, 0, 3.12], max: [11.11, H, 6.71] }, probe: [8.5, 1.5, 6.1], cell: .4, lamps: inner.slice(2) },
  loggia: { bounds: { min: [.26, 0, 8.82], max: [5.27, H, 11.11] }, probe: [2.4, 1.6, 9.9] }
};
/** Everything that can shade or light a room. */
export const AROUND: Bounds = { min: [-3, -1, -2], max: [14, 5.5, 14] };
export const zoneOf = (room: string): ZoneId => Object.hasOwn(ZONES, room) ? room as ZoneId : 'living';
