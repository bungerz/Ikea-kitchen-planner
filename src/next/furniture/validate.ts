import { SURFACES, type Blueprint } from './types.ts';

/* Strict checks before any geometry is made. Messages say what was wrong and what
 * is allowed, because they are sent back to whoever wrote the blueprint. */

export class BlueprintError extends Error {}

export const LIMIT = 4;
export const MAX_PARTS = 200;
export const MAX_INSTANCES = 400;
export const DEFAULT_GAP = .004;

const fail = (message: string): never => { throw new BlueprintError('Invalid blueprint: ' + message); };
const show = (v: unknown) => {
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 40 ? s.slice(0, 40) + '…' : s;
};
const need = (ok: unknown, message: string) => { if (!ok) fail(message); };
const num = (v: unknown, lo: number, hi: number, where: string) =>
  need(typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi,
    `${where} must be a number from ${+lo.toFixed(4)} to ${+hi.toFixed(4)}, got ${typeof v === 'number' ? v : show(v)}`);
const int = (v: unknown, lo: number, hi: number, where: string) => {
  num(v, lo, hi, where);
  need(Number.isInteger(v), `${where} must be a whole number, got ${show(v)}`);
};
const vec = (v: any, lo: number, hi: number, where: string) => {
  need(Array.isArray(v) && v.length === 3, `${where} must be a list of 3 numbers, got ${show(v)}`);
  v.forEach((n: unknown, i: number) => num(n, lo, hi, `${where}[${i}]`));
};
const pair = (v: any, lo: number, hi: number, where: string) => {
  need(Array.isArray(v) && v.length === 2, `${where} must be a list of 2 numbers, got ${show(v)}`);
  v.forEach((n: unknown, i: number) => num(n, lo, hi, `${where}[${i}]`));
};
const object = (v: unknown, where: string) => need(v !== null && typeof v === 'object' && !Array.isArray(v), `${where} must be an object`);
const keys = (v: object, allowed: readonly string[], where: string) => {
  for (const key of Object.keys(v)) {
    need(allowed.includes(key), `${where}.${key.slice(0, 40)} is not a known field (allowed: ${allowed.join(', ')})`);
  }
};
const choice = (v: unknown, allowed: readonly string[], where: string) =>
  need(typeof v === 'string' && allowed.includes(v), `${where} must be one of ${allowed.join(', ')}, got ${show(v)}`);
const optional = (v: unknown, check: () => void) => { if (v !== undefined) check(); };

const COMMON = ['shape', 'finish', 'sized', 'repeat', 'mirror'];
const SHAPES: Record<string, string[]> = {
  box: ['at', 'size', 'turn', 'bevel'],
  pad: ['at', 'size', 'turn', 'trims', 'radius', 'corner', 'puff', 'folds', 'seed', 'quilt'],
  pillow: ['at', 'size', 'turn', 'seam', 'pinch', 'round', 'slump', 'folds', 'seed'],
  lathe: ['at', 'turn', 'profile'],
  tube: ['path', 'radius', 'corner'],
  hoop: ['rim', 'radius'],
  spokes: ['rim', 'count', 'radius', 'hub', 'bend'],
  leg: ['from', 'to', 'radius', 'tip', 'section'],
  slab: ['at', 'size', 'turn', 'outline', 'corner', 'edge', 'under'],
  panel: ['at', 'size', 'turn', 'count', 'gap', 'profile'],
  arc: ['at', 'turn', 'radii', 'angles', 'thickness', 'height', 'ends', 'round', 'puff']
};

function assertPart(p: any, b: any, at: string) {
  object(p, at);
  need(typeof p.shape === 'string' && Object.hasOwn(SHAPES, p.shape), `${at}.shape must be one of ${Object.keys(SHAPES).join(', ')}, got ${show(p.shape)}`);
  keys(p, [...COMMON, ...SHAPES[p.shape]], at);
  need(typeof p.finish === 'string' && Object.hasOwn(b.finishes, p.finish), `${at}.finish ${show(p.finish)} is not one of the finishes`);
  optional(p.sized, () => need(typeof p.sized === 'boolean', `${at}.sized must be true or false`));
  optional(p.turn, () => vec(p.turn, -360, 360, `${at}.turn`));

  if (p.shape === 'box') {
    vec(p.at, -LIMIT, LIMIT, `${at}.at`); vec(p.size, .001, LIMIT, `${at}.size`);
    optional(p.bevel, () => num(p.bevel, 0, Math.min(...p.size as number[]) / 2, `${at}.bevel`));
  } else if (p.shape === 'pad' || p.shape === 'pillow') {
    vec(p.at, -LIMIT, LIMIT, `${at}.at`); vec(p.size, .01, LIMIT, `${at}.size`);
    const least = Math.min(...p.size as number[]) / 2;
    for (const [key, max] of [['radius', least], ['puff', .2], ['folds', .05], ['pinch', least], ['round', .2], ['slump', .9], ['seam', .02], ['seed', 999]] as const) {
      optional(p[key], () => num(p[key], 0, max, `${at}.${key}`));
    }
    optional(p.corner, () => num(p.corner, 0, Math.min(p.size[0], p.size[2]) / 2, `${at}.corner`));
    optional(p.quilt, () => {
      object(p.quilt, `${at}.quilt`); keys(p.quilt, ['nx', 'nz', 'depth'], `${at}.quilt`);
      int(p.quilt.nx, 1, 40, `${at}.quilt.nx`); int(p.quilt.nz, 1, 40, `${at}.quilt.nz`);
      num(p.quilt.depth, 0, .1, `${at}.quilt.depth`);
    });
    optional(p.trims, () => {
      need(Array.isArray(p.trims) && p.trims.length <= 4, `${at}.trims must be a list of at most 4`);
      p.trims.forEach((t: any, i: number) => {
        object(t, `${at}.trims[${i}]`); keys(t, ['y', 'radius', 'wave'], `${at}.trims[${i}]`);
        num(t.y, -1, 1, `${at}.trims[${i}].y`); num(t.radius, .0005, .03, `${at}.trims[${i}].radius`);
        optional(t.wave, () => num(t.wave, 0, .03, `${at}.trims[${i}].wave`));
      });
    });
  } else if (p.shape === 'lathe') {
    optional(p.at, () => vec(p.at, -LIMIT, LIMIT, `${at}.at`));
    need(Array.isArray(p.profile) && p.profile.length >= 2 && p.profile.length <= 64, `${at}.profile must be a list of 2 to 64 [radius, y] pairs`);
    p.profile.forEach((q: any, i: number) => {
      need(Array.isArray(q) && q.length === 2, `${at}.profile[${i}] must be [radius, y]`);
      num(q[0], 0, LIMIT, `${at}.profile[${i}][0]`); num(q[1], -LIMIT, LIMIT, `${at}.profile[${i}][1]`);
    });
  } else if (p.shape === 'tube') {
    need(Array.isArray(p.path) && p.path.length >= 2 && p.path.length <= 256, `${at}.path must be a list of 2 to 256 points`);
    p.path.forEach((q: any, i: number) => vec(q, -LIMIT, LIMIT, `${at}.path[${i}]`));
    num(p.radius, .0005, .5, `${at}.radius`);
    optional(p.corner, () => num(p.corner, 0, .5, `${at}.corner`));
  } else if (p.shape === 'hoop' || p.shape === 'spokes') {
    need(typeof p.rim === 'string' && !!b.rims && Object.hasOwn(b.rims, p.rim), `${at}.rim ${show(p.rim)} is not one of the rims`);
    num(p.radius, .0005, .5, `${at}.radius`);
    if (p.shape === 'spokes') {
      int(p.count, 3, 160, `${at}.count`);
      for (const key of ['hub', 'bend']) {
        object(p[key], `${at}.${key}`); keys(p[key], ['r', 'y'], `${at}.${key}`);
        num(p[key].r, 0, LIMIT, `${at}.${key}.r`); num(p[key].y, -LIMIT, LIMIT, `${at}.${key}.y`);
      }
    }
  } else if (p.shape === 'leg') {
    vec(p.from, -LIMIT, LIMIT, `${at}.from`); vec(p.to, -LIMIT, LIMIT, `${at}.to`);
    need(Math.hypot(...p.from.map((v: number, i: number) => v - p.to[i])) >= .005, `${at}: from and to must be at least 0.005 apart`);
    num(p.radius, .002, .3, `${at}.radius`);
    optional(p.tip, () => num(p.tip, .002, .3, `${at}.tip`));
    optional(p.section, () => choice(p.section, ['round', 'square'], `${at}.section`));
  } else if (p.shape === 'slab') {
    vec(p.at, -LIMIT, LIMIT, `${at}.at`); vec(p.size, .003, LIMIT, `${at}.size`);
    const [w, t, d] = p.size as number[];
    optional(p.outline, () => choice(p.outline, ['rect', 'oval'], `${at}.outline`));
    optional(p.corner, () => num(p.corner, 0, Math.min(w, d) / 2, `${at}.corner`));
    optional(p.edge, () => num(p.edge, 0, Math.min(t / 2, w / 4, d / 4), `${at}.edge`));
    optional(p.under, () => num(p.under, 0, Math.min(w, d) / 4, `${at}.under`));
  } else if (p.shape === 'panel') {
    vec(p.at, -LIMIT, LIMIT, `${at}.at`); vec(p.size, .003, LIMIT, `${at}.size`);
    int(p.count, 2, 80, `${at}.count`);
    optional(p.gap, () => num(p.gap, 0, .1, `${at}.gap`));
    optional(p.profile, () => choice(p.profile, ['flat', 'round'], `${at}.profile`));
    need((p.size[0] - (p.gap ?? DEFAULT_GAP) * (p.count - 1)) / p.count >= .003,
      `${at}: ${p.count} slats with that gap do not fit in a width of ${p.size[0]}`);
  } else {
    vec(p.at, -LIMIT, LIMIT, `${at}.at`);
    pair(p.radii, .05, 2, `${at}.radii`);
    pair(p.angles, -360, 720, `${at}.angles`);
    const span = p.angles[1] - p.angles[0];
    need(span >= 10 && span <= 340, `${at}.angles must go from a start to a larger end, 10 to 340 degrees apart`);
    num(p.thickness, .01, .4, `${at}.thickness`);
    need(p.thickness / 2 < Math.min(...p.radii as number[]), `${at}.thickness must be less than twice the smallest radius`);
    num(p.height, .02, 2, `${at}.height`);
    optional(p.ends, () => num(p.ends, .02, 2, `${at}.ends`));
    optional(p.round, () => num(p.round, 0, p.thickness / 2, `${at}.round`));
    optional(p.puff, () => num(p.puff, 0, .1, `${at}.puff`));
  }

  optional(p.repeat, () => {
    const r = p.repeat, where = `${at}.repeat`;
    object(r, where); keys(r, ['count', 'step', 'angle', 'center'], where);
    int(r.count, 2, 64, `${where}.count`);
    need((r.step === undefined) !== (r.angle === undefined), `${where} needs exactly one of step (a row) or angle (a ring)`);
    optional(r.step, () => vec(r.step, -LIMIT, LIMIT, `${where}.step`));
    optional(r.angle, () => num(r.angle, -360, 360, `${where}.angle`));
    optional(r.center, () => pair(r.center, -LIMIT, LIMIT, `${where}.center`));
  });
  optional(p.mirror, () => choice(p.mirror, ['x', 'z', 'xz'], `${at}.mirror`));
}

export function instanceCount(p: { repeat?: { count: number }; mirror?: string }) {
  return (p.repeat?.count ?? 1) * (p.mirror === 'xz' ? 4 : p.mirror ? 2 : 1);
}

export function assertBlueprint(b: any): asserts b is Blueprint {
  object(b, 'blueprint');
  keys(b, ['name', 'mount', 'size', 'finishes', 'rims', 'parts'], 'blueprint');
  need(typeof b.name === 'string' && b.name.length <= 120, 'name must be text of at most 120 characters');
  choice(b.mount, ['floor', 'ceiling'], 'mount');
  vec(b.size, .01, LIMIT, 'size');
  object(b.finishes, 'finishes');
  need(Object.keys(b.finishes).length <= 40, 'finishes: at most 40');
  for (const [id, f] of Object.entries<any>(b.finishes)) {
    object(f, id);
    keys(f, ['color', 'roughness', 'metalness', 'opacity', 'glow', 'wrap', 'surface', 'weave'], id);
    need(typeof f.color === 'string' && /^#[0-9a-f]{6}$/i.test(f.color), `${id}.color must be a colour like #a0b1c2, got ${show(f.color)}`);
    for (const key of ['roughness', 'metalness', 'opacity']) optional(f[key], () => num(f[key], 0, 1, `${id}.${key}`));
    optional(f.glow, () => num(f.glow, 0, 20, `${id}.glow`));
    optional(f.surface, () => choice(f.surface, SURFACES, `${id}.surface`));
    optional(f.weave, () => num(f.weave, .05, 3, `${id}.weave`));
    optional(f.wrap, () => num(f.wrap, .002, .2, `${id}.wrap`));
  }
  optional(b.rims, () => object(b.rims, 'rims'));
  for (const [id, r] of Object.entries<any>(b.rims ?? {})) {
    object(r, id); keys(r, ['r', 'rz', 'y', 'waves'], id);
    num(r.r, .005, LIMIT, `${id}.r`); num(r.y, -LIMIT, LIMIT, `${id}.y`);
    optional(r.rz, () => num(r.rz, .005, LIMIT, `${id}.rz`));
    optional(r.waves, () => {
      need(Array.isArray(r.waves) && r.waves.length <= 4, `${id}.waves must be a list of at most 4`);
      for (const w of r.waves) {
        object(w, `${id}.waves`); keys(w, ['n', 'amp', 'at'], `${id}.waves`);
        int(w.n, 1, 24, `${id}.waves.n`); num(w.amp, -1, 1, `${id}.waves.amp`); num(w.at, -360, 360, `${id}.waves.at`);
      }
    });
  }
  need(Array.isArray(b.parts) && b.parts.length > 0 && b.parts.length <= MAX_PARTS, `parts must be a list of 1 to ${MAX_PARTS}`);
  let instances = 0;
  b.parts.forEach((p: any, i: number) => {
    assertPart(p, b, `parts[${i}]`);
    instances += instanceCount(p);
  });
  need(instances <= MAX_INSTANCES, `repeat and mirror make ${instances} pieces, at most ${MAX_INSTANCES}`);
}
