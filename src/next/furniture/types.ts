import type { Pad, Pillow, Trim } from './soft.ts';

export type Vec3 = [number, number, number];
/** A closed outline around the Y axis. Waves lift it: amp * cos(n * (angle - at)), angles in degrees from +X to +Z. */
export type Rim = { r: number; rz?: number; y: number; waves?: { n: number; amp: number; at: number }[] };
export type Finish = {
  color: string; roughness?: number; metalness?: number;
  /** Below 1 the material is see-through. */ opacity?: number;
  /** Brightness when the lamp is on. */ glow?: number;
  /** Strip of cord or paper wound around a tube: width in metres. */ wrap?: number;
  /** Scanned surface, tinted with the colour. */ surface?: Surface;
  /** Size of one repeat of the surface in metres, for a coarser or finer weave. */ weave?: number;
};
export const SURFACES = ['linen', 'walnut', 'oak'] as const;
export type Surface = typeof SURFACES[number];

/** Copies of a part: `count` in all, moved by `step` each time or turned by `angle`
 * degrees (from +X towards +Z) around the vertical axis through `center`. */
export type Repeat = { count: number; step?: Vec3; angle?: number; center?: [number, number] };
type Common = {
  finish: string;
  /** Included when the size is checked against the product sheet. */ sized?: boolean;
  repeat?: Repeat;
  /** Add the reflection across x = 0, z = 0, or both. */ mirror?: 'x' | 'z' | 'xz';
};
/** `turn` is tilt back/forward, heading and roll in degrees. */
export type Part = Common & (
  | { shape: 'box'; at: Vec3; size: Vec3; turn?: Vec3; bevel?: number }
  /** Boxed cushion or upholstered panel. */
  | Pad & { shape: 'pad'; at: Vec3; turn?: Vec3; trims?: Trim[] }
  /** Loose pillow standing up, front towards +Z. */
  | Pillow & { shape: 'pillow'; at: Vec3; turn?: Vec3; seam?: number }
  | { shape: 'lathe'; at?: Vec3; turn?: Vec3; profile: [number, number][] }
  | { shape: 'tube'; path: Vec3[]; radius: number; /** Straight runs with bends of this radius. */ corner?: number }
  | { shape: 'hoop'; rim: string; radius: number }
  | { shape: 'spokes'; rim: string; count: number; radius: number; hub: { r: number; y: number }; bend: { r: number; y: number } }
  /** Straight leg or rail. `radius` at `from`, `tip` at `to`. Square: half the side. */
  | { shape: 'leg'; from: Vec3; to: Vec3; radius: number; tip?: number; section?: 'round' | 'square' }
  /** Flat board with a plan outline. `edge` rounds the rim, `under` chamfers it from below. */
  | { shape: 'slab'; at: Vec3; size: Vec3; turn?: Vec3; outline?: 'rect' | 'oval'; corner?: number; edge?: number; under?: number }
  /** Upright slats or reeds side by side across the width, facing +Z. */
  | { shape: 'panel'; at: Vec3; size: Vec3; turn?: Vec3; count: number; gap?: number; profile?: 'flat' | 'round' }
  /** Curved upholstered band around an ellipse. Its height goes from `ends` up to `height` in the middle. */
  | { shape: 'arc'; at: Vec3; turn?: Vec3; radii: [number, number]; angles: [number, number]; thickness: number; height: number; ends?: number; round?: number; puff?: number }
);
export type Blueprint = {
  name: string; mount: 'floor' | 'ceiling';
  /** Width, height and depth on the product sheet. */ size: Vec3;
  finishes: Record<string, Finish>; rims?: Record<string, Rim>; parts: Part[];
};
