import { BufferAttribute, Box3, type Material, Mesh, Vector3 } from 'three';

/* Darkens the crevices of soft furniture, so that cushions read as separate pieces.
 * The piece is filled into a coarse voxel grid, a few rays per vertex march through it,
 * and the result is kept in vertex colours. The work is bounded and repeatable. */

const RAYS = 12, REACH = .17, CELL = .011, MAX_CELLS = 5_000_000, STRENGTH = .74;

/** Cosine-weighted directions on the hemisphere around +Z. */
const directions = Array.from({ length: RAYS }, (_, i) => {
  const r = Math.sqrt((i + .5) / RAYS), angle = i * 2.399963;
  return [Math.cos(angle) * r, Math.sin(angle) * r, Math.sqrt(1 - r * r)];
});

function voxels(meshes: Mesh[], floor: boolean) {
  const box = new Box3();
  for (const mesh of meshes) box.expandByObject(mesh);
  box.expandByScalar(.02);
  const size = box.getSize(new Vector3());
  const cell = Math.max(CELL, Math.cbrt(size.x * size.y * size.z / MAX_CELLS));
  const nx = Math.ceil(size.x / cell) + 1, ny = Math.ceil(size.y / cell) + 1, nz = Math.ceil(size.z / cell) + 1;
  const filled = new Uint8Array(nx * ny * nz);
  const { x: ox, y: oy, z: oz } = box.min;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (const mesh of meshes) {
    const { position } = mesh.geometry.attributes, index = mesh.geometry.index;
    const count = index?.count ?? position.count;
    for (let i = 0; i < count; i += 3) {
      for (const [k, v] of [a, b, c].entries()) v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld);
      // Sample the triangle more finely than the grid, so that no cell is skipped.
      const n = Math.max(1, Math.ceil(Math.sqrt(Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a))) / (cell * .7)));
      for (let u = 0; u <= n; u++) for (let v = 0; u + v <= n; v++) {
        const s = u / n, t = v / n, w = 1 - s - t;
        const x = (a.x * w + b.x * s + c.x * t - ox) / cell | 0;
        const y = (a.y * w + b.y * s + c.y * t - oy) / cell | 0;
        const z = (a.z * w + b.z * s + c.z * t - oz) / cell | 0;
        filled[x + nx * (y + ny * z)] = 1;
      }
    }
  }
  // Empty cells that cannot be reached from outside are the inside of a part.
  const open = new Uint8Array(filled.length), queue = new Int32Array(filled.length);
  let tail = 0;
  const reach = (i: number) => { if (!open[i] && !filled[i]) { open[i] = 1; queue[tail++] = i; } };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (!x || !y || !z || x === nx - 1 || y === ny - 1 || z === nz - 1) reach(x + nx * (y + ny * z));
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head], x = i % nx, y = (i / nx | 0) % ny, z = i / (nx * ny) | 0;
    if (x > 0) reach(i - 1);
    if (x < nx - 1) reach(i + 1);
    if (y > 0) reach(i - nx);
    if (y < ny - 1) reach(i + nx);
    if (z > 0) reach(i - nx * ny);
    if (z < nz - 1) reach(i + nx * ny);
  }
  return {
    cell,
    inside(px: number, py: number, pz: number) {
      const x = Math.floor((px - ox) / cell), y = Math.floor((py - oy) / cell), z = Math.floor((pz - oz) / cell);
      if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return false;
      const i = x + nx * (y + ny * z);
      return !filled[i] && !open[i];
    },
    hit(px: number, py: number, pz: number) {
      if (floor && py < -.002) return true;
      const x = Math.floor((px - ox) / cell), y = Math.floor((py - oy) / cell), z = Math.floor((pz - oz) / cell);
      return x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz && filled[x + nx * (y + ny * z)] === 1;
    }
  };
}

/** Gives points hidden inside another part the shade of their visible neighbours, so that
 * they do not bleed dark streaks over it, then evens out ray noise. */
function soften(values: Float32Array, corner: Uint32Array) {
  let current = values;
  for (let pass = 0; pass < 10; pass++) {
    const sum = new Float32Array(values.length), count = new Uint16Array(values.length);
    for (let i = 0; i < corner.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        for (const other of [1, 2]) {
          const from = corner[i + (k + other) % 3];
          if (current[from] < 0) continue;
          sum[corner[i + k]] += current[from];
          count[corner[i + k]]++;
        }
      }
    }
    // The first passes spread into hidden points, the later ones smooth everything.
    current = current.map((v, i) => !count[i] ? v : v < 0 ? sum[i] / count[i] : pass < 4 ? v : (v + sum[i] / count[i]) / 2);
  }
  return current.map(v => v < 0 ? .5 : v);
}

/** Adds vertex colours to `soft` meshes, occluded by `solid` ones (which include them). */
export function bakeOcclusion(soft: Mesh[], solid: Mesh[], floor: boolean) {
  if (!soft.length) return;
  for (const mesh of solid) mesh.updateMatrixWorld(true);
  const grid = voxels(solid, floor), { cell } = grid;
  const p = new Vector3(), n = new Vector3(), tangent = new Vector3(), side = new Vector3(), d = new Vector3();
  const sample = () => {
    // Start clear of the surface's own cells.
    p.addScaledVector(n, cell * 1.75);
    if (grid.inside(p.x, p.y, p.z)) return -1;
    tangent.set(Math.abs(n.y) < .9 ? 0 : 1, Math.abs(n.y) < .9 ? 1 : 0, 0).cross(n).normalize();
    // Turn the rays differently at each point: banding becomes noise, which smoothing removes.
    const turn = Math.abs(Math.sin(p.x * 1291.7 + p.y * 3137.3 + p.z * 2011.9) * 43758.5453) % 1 * Math.PI * 2;
    tangent.applyAxisAngle(n, turn);
    side.crossVectors(n, tangent);
    let blocked = 0;
    for (const [u, v, w] of directions) {
      d.copy(tangent).multiplyScalar(u).addScaledVector(side, v).addScaledVector(n, w);
      for (let t = cell * .9 * (turn / 7); t < REACH; t += cell * .9) {
        if (!grid.hit(p.x + d.x * t, p.y + d.y * t, p.z + d.z * t)) continue;
        blocked += 1 - (t / REACH) ** 2;
        break;
      }
    }
    return Math.min(1, blocked / RAYS * 1.1);
  };
  const materials = new Map<Material, Material>();
  for (const mesh of soft) {
    const { position, normal } = mesh.geometry.attributes, index = mesh.geometry.index;
    // Triangles may not share their corners: join those at the same place, so that shade runs on.
    const ids = new Map<number, number>(), point = new Uint32Array(position.count), first: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const key = (Math.round(position.getX(i) * 1e4) * 131072 + Math.round(position.getY(i) * 1e4)) * 131072 + Math.round(position.getZ(i) * 1e4);
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, id = first.length); first.push(i); }
      point[i] = id;
    }
    const blocked = Float32Array.from(first, i => {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      n.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld);
      return sample();
    });
    const shade = soften(blocked, index ? Uint32Array.from(index.array, i => point[i]) : point);
    const color = new Float32Array(position.count * 3);
    point.forEach((id, i) => color.fill(1 - STRENGTH * shade[id], i * 3, i * 3 + 3));
    mesh.geometry.setAttribute('color', new BufferAttribute(color, 3));
    // Materials may be shared with hard parts, or lent by the caller: tint a copy.
    const source = mesh.material as Material;
    if (!materials.has(source)) {
      const copy = source.clone();
      (copy as Material & { vertexColors: boolean }).vertexColors = true;
      materials.set(source, copy);
    }
    mesh.material = materials.get(source)!;
  }
}
