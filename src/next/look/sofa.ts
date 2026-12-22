import {
  BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, Material, Mesh, MeshStandardMaterial, TubeGeometry, Vector3
} from 'three';

/* SÖDERHAMN-style sofa: thin raised base, low padded arms, large loose cushions
 * with piped seams. Same outer size and origin as the original model. */

export interface SofaSize { w: number; d: number; chaiseD: number; h: number; seatH: number }

const hash = (x: number) => { const s = Math.sin(x * 127.1) * 43758.5453; return s - Math.floor(s); };

/** A filled cushion. Corners stay flat and sharp-ish, faces swell, and the
 * cover pulls into shallow folds towards the corners. */
export function cushion(w: number, h: number, d: number, { puff = .035, radius = .045, seed = 1 } = {}) {
  const geo = new BoxGeometry(w, h, d, 32, 12, 32);
  const p = geo.attributes.position, half = [w / 2, h / 2, d / 2];
  const r = Math.min(radius, h * .45, w * .4, d * .4);
  const [f1, f2, f3] = [hash(seed) * 6.28, hash(seed + 1) * 6.28, hash(seed + 2) * 6.28];
  const v = new Vector3(), core = new Vector3(), out = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Spend more of the grid on the rounded edges.
    for (let a = 0; a < 3; a++) {
      const s = v.getComponent(a) / half[a];
      v.setComponent(a, Math.sign(s) * half[a] * Math.pow(Math.abs(s), .8));
    }
    core.set(...half.map((x, a) => Math.max(-(x - r), Math.min(x - r, v.getComponent(a)))) as [number, number, number]);
    out.copy(v).sub(core);
    if (out.lengthSq() > 0) v.copy(core).addScaledVector(out.normalize(), r);
    const [x, y, z] = [v.x / half[0], v.y / half[1], v.z / half[2]];
    const swell = (a: number, b: number) => Math.pow(Math.max(0, 1 - a * a), .6) * Math.pow(Math.max(0, 1 - b * b), .6);
    const fold = .006 * Math.sin(x * 5 + z * 3 + f1) * Math.sin(z * 6 - x * 2 + f2)
      + .008 * Math.pow(Math.abs(x * z), 2) * Math.sin(24 * Math.atan2(z, x) + f3);
    v.y += Math.sign(y) * Math.pow(Math.abs(y), 3) * (swell(x, z) * puff + fold);
    v.x += Math.sign(x) * Math.pow(Math.abs(x), 6) * swell(y, z) * puff * .45;
    v.z += Math.sign(z) * Math.pow(Math.abs(z), 6) * swell(x, y) * puff * .45;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function piping(w: number, d: number, y: number, r = .05) {
  const [x, z] = [w / 2 - .004, d / 2 - .004], k = r * .3;
  const pts = [[x, z - r], [x - k, z - k], [x - r, z], [-x + r, z], [-x + k, z - k], [-x, z - r],
    [-x, -z + r], [-x + k, -z + k], [-x + r, -z], [x - r, -z], [x - k, -z + k], [x, -z + r]];
  return new TubeGeometry(new CatmullRomCurve3(pts.map(([a, b]) => new Vector3(a, y, b)), true, 'catmullrom', .1), 120, .0032, 6, true);
}

export function buildSofa({ w, d, chaiseD, h, seatH }: SofaSize, chaise: string | undefined, cover: Material, accent: Material) {
  const g = new Group();
  const metal = new MeshStandardMaterial({ color: '#8d8f92', roughness: .28, metalness: 1 });
  let seed = 3;
  const add = (geo: BoxGeometry | TubeGeometry | CylinderGeometry, mat: Material, x: number, y: number, z: number, tilt = 0, turn = 0) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(tilt, turn, 0);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const pad = (cw: number, ch: number, cd: number, x: number, y: number, z: number, opts = {}, tilt = 0, piped = true) => {
    const m = add(cushion(cw, ch, cd, { seed: seed++, ...opts }), cover, x, y, z, tilt);
    if (piped) for (const side of [-1, 1]) {
      const seam = new Mesh(piping(cw, cd, side * (ch / 2 - .02)), cover);
      m.add(seam);
    }
    return m;
  };

  const legH = .14, base = .085, armW = .1, count = 3;
  const inner = w - 2 * armW, seg = inner / count;
  const seatT = seatH - legH - base;
  const chaiseAt = chaise === 'left' ? 0 : chaise === 'right' ? count - 1 : -1;

  // Upholstered frame, back and low arms.
  pad(w, base, d, 0, legH + base / 2, 0, { puff: .002, radius: .018 }, 0, false);
  pad(w, h - .24 - legH, .1, 0, legH + (h - .24 - legH) / 2, -d / 2 + .05, { puff: .006, radius: .03 }, 0, false);
  for (const s of [-1, 1]) {
    pad(armW, .36, d - .1, s * (w / 2 - armW / 2), legH + .18, .05, { puff: .008, radius: .035 }, 0, false);
  }

  for (let i = 0; i < count; i++) {
    const x = -inner / 2 + seg * (i + .5), long = i === chaiseAt;
    const depth = (long ? chaiseD : d) - .11;
    if (long) pad(seg + armW * .5, base, chaiseD - d + .06, x, legH + base / 2, d / 2 + (chaiseD - d) / 2 - .03, { puff: .002, radius: .018 }, 0, false);
    pad(seg - .008, seatT + .03, depth, x, legH + base + (seatT + .03) / 2 - .008, -d / 2 + .1 + depth / 2, { puff: .022, radius: .05 });
    // Back cushions lean on the frame and rise above it.
    pad(seg - .02, .2, .46, x + (hash(i + 9) - .5) * .015, seatH + .2, -d / 2 + .235, { puff: .062, radius: .06 }, Math.PI / 2 - .2);
  }

  for (const [x, turn, tilt] of [[-inner / 2 + .27, .32, 1.12], [inner / 2 - .3, -.38, 1.18]]) {
    const m = add(cushion(.46, .13, .46, { puff: .055, radius: .04, seed: seed++ }), accent, x, seatH + .22, -d / 2 + .42, 0, 0);
    m.rotation.set(tilt, turn, 0, 'YXZ');
  }

  const legs = [[-w / 2 + .08, -d / 2 + .08], [w / 2 - .08, -d / 2 + .08], [-w / 2 + .08, d / 2 - .08], [w / 2 - .08, d / 2 - .08]];
  if (chaiseAt >= 0) {
    const x = -inner / 2 + seg * (chaiseAt + .5);
    for (const s of [-1, 1]) legs.push([x + s * (seg / 2 - .08), chaiseD - d / 2 - .08]);
  }
  for (const [x, z] of legs) add(new CylinderGeometry(.011, .011, legH, 16), metal, x, legH / 2, z);
  return g;
}
