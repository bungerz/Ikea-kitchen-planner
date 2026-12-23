import { APARTMENT_DIMS, ROOMS, IKEA_BEDS, IKEA_SOFAS } from '../catalogs/furniture.js';
import {
  getItemFootprint, getFootprintBounds, FIXED_OBSTACLES, APPLIANCE_ZONES, DOOR_SWINGS, TMA_TECHNICAL_POINTS
} from './floorplan.js';

// Keep these spans aligned with the openings and sills in builders/apartment.js.
// A glass door has zero sill and always keeps its landing.
const glazing = {
  sejour: [['west',3.85,5.25,.45], ['west',6.2,7.6,.45], ['south',.65,1.65,0], ['south',2,4.95,.06]],
  ch3: [['west',.92,2.32,.45]], ch1: [['south',9.01,10.41,.45]], ch2: [['south',6.2,7.6,.45]],
  loggia: [['north',.65,1.65,0], ['north',2,4.95,.06]]
};
const box = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });
// The entrance bounds include the corridor around the bathroom and WC.
const hallInset = box(5.49,9.88,3.12,5.48);
const fixtures = {
  sejour: [box(.26,.40,5.27,6.07)],
  entree: [hallInset, box(6.13,7.19,6.57,6.71)],
  sdb: [box(5.56,8.28,3.12,3.93), box(5.56,6.26,3.89,5.41), box(8.15,8.28,4.1,5)],
  wc: [box(8.53,8.99,3.6,4.20), box(8.93,9.17,4.46,4.9)],
  ch3: [box(1.33,2.23,2.88,3.02)],
  // The duct centred on (8.22, 8.98) projects into both bedrooms.
  ch1: [box(8.31,8.47,7.85,8.65), box(8.31,8.34,8.86,9.10)],
  ch2: [box(8.09,8.24,7.85,8.65), box(8.10,8.24,8.86,9.10)]
};
// Doorway landings inside each room. This checks routes between landings
// with the leaves shut, never widths through door frames (the WC is 73 cm).
// Reserve the swept volume of each leaf independently.
const landings = {
  entree: [[10.31,3.57],[5.91,6.07],[7.74,5.92],[8.8,5.92],[7.75,6.28],[8.86,6.28]],
  sejour: [[4.85,6.02],[.86,3.57],[1.15,8.12]],
  loggia: [[1.15,9.26]], ch3: [[.85,2.59]], ch1: [[8.86,7.22]],
  ch2: [[7.76,7.22]], sdb: [[7.76,4.98]], wc: [[8.76,5]]
};
const sides = { north: 0, east: -Math.PI / 2, south: Math.PI, west: Math.PI / 2 };
const clearance = .8;
const inset = clearance / 2;
const epsilon = 1e-8;
const closetAccess = box(hallInset.maxX, hallInset.maxX + clearance, hallInset.minZ, hallInset.maxZ);
const distance = (x, z, b) => Math.hypot(Math.max(0, b.minX - x, x - b.maxX), Math.max(0, b.minZ - z, z - b.maxZ));
const intersects = (a,b,pad = 0) => a.maxX > b.minX - pad && a.minX < b.maxX + pad &&
  a.maxZ > b.minZ - pad && a.minZ < b.maxZ + pad;

// Include attached accessories from buildGenericFurniture in the occupied
// space without changing any saved product dimensions or anchor coordinates.
function envelope(item) {
  const fp = getItemFootprint(item);
  if (item.kind === 'desk' || item.kind === 'wardrobe') {
    const extra = item.kind === 'desk' ? Math.max(0, .505 - fp.d / 2) : .0275;
    fp.d += extra;
    fp.offsetZ = extra / 2;
    if (item.kind === 'desk') fp.w = Math.max(fp.w, .44);
  } else if (item.kind === 'plant') {
    fp.w = Math.max(fp.w, .70);
    fp.d = Math.max(fp.d, .58);
  } else if (item.kind === 'floorLamp') {
    const extra = Math.max(0, .25 - fp.w / 2);
    fp.w += extra;
    fp.offsetX = extra / 2;
  }
  return getFootprintBounds(item, fp);
}

function topOf(item) {
  let height = item.spec?.h ?? item.h ?? .75;
  switch (item.kind) {
    case 'bed': height = (IKEA_BEDS.find(b => b.id === item.modelId) || IKEA_BEDS[0]).headboardH; break;
    case 'sofa': height = (IKEA_SOFAS.find(s => s.id === item.modelId) || IKEA_SOFAS[0]).h; break;
    case 'diningTable': height = .82; break; // chair backs
    case 'customGlb': height *= item.scaleFactor ?? 1; break;
    case 'nightstand': height += .27; break;
    case 'tvUnit': height += .79; break;
    case 'floorLamp': height += .03; break;
    case 'desk': height = Math.max(height, .81); break;
    case 'armchair': height = Math.max(height, .86); break;
  }
  return (item.y ?? 0) + height;
}

function roomData(item, items) {
  const room = ROOMS.find(r => r.id === item?.room);
  if (!room || !landings[room.id]) return null;
  const obstacles = [...FIXED_OBSTACLES.filter(o => o.room === room.id), ...(fixtures[room.id] || [])];
  const barriers = [...obstacles];
  for (const other of items) {
    if ((item.uid && other.uid === item.uid) || other.kind === 'rug') continue;
    const b = envelope(other);
    if (!intersects(room.bounds, b)) continue;
    if ((other.y ?? 0) < 2.05) barriers.push(b);
    if ((other.y ?? 0) < topOf(item) && topOf(other) > (item.y ?? 0)) obstacles.push(b);
  }
  return { room, obstacles, barriers, windows: glazing[room.id] || [] };
}

function checkEnvelope(item, data) {
  const top = topOf(item);
  if (![item.x, item.z, item.rotY ?? 0, item.y ?? 0, top].every(Number.isFinite) ||
      (item.y ?? 0) < 0 || top > APARTMENT_DIMS.ceilingH || top <= (item.y ?? 0) ||
      [item.w, item.d, item.h, item.scaleFactor, item.spec?.w, item.spec?.d, item.spec?.h].some(
        n => n !== undefined && (!Number.isFinite(n) || n <= 0)
      )) return 'bounds';
  const b = envelope(item), { bounds: r } = data.room;
  const gaps = { west: b.minX - r.minX, east: r.maxX - b.maxX, north: b.minZ - r.minZ, south: r.maxZ - b.maxZ };
  if (!Object.values(gaps).every(Number.isFinite) || Math.min(...Object.values(gaps)) < -epsilon) return 'bounds';
  if (data.obstacles.some(o => intersects(o, b, .01)) || APPLIANCE_ZONES.some(o => intersects(o,b))) return 'collision';
  // The bounding box spans the bathroom. Measure to the first inside wall.
  if (item.room === 'entree') {
    if (b.minZ < hallInset.maxZ) gaps.west = b.minX - hallInset.maxX;
    if (b.minX < hallInset.maxX) gaps.north = b.minZ - hallInset.maxZ;
  }
  for (const door of DOOR_SWINGS) {
    // All six architectural sectors point towards +X and span one quadrant.
    const north = door.startAngle < 0;
    if (b.maxX < door.hx || (north ? b.minZ > door.hz : b.maxZ < door.hz)) continue;
    if (distance(door.hx, door.hz, b) < door.radius + .01) return 'door';
  }
  for (const [side, from, to, sill] of data.windows) {
    const [lo, hi] = side === 'west' ? [b.minZ, b.maxZ] : [b.minX, b.maxX];
    if (lo < to && hi > from && gaps[side] < (sill ? .18 : .82) && top > sill - .02 + epsilon) return 'window';
  }
  if (item.room === 'entree' && intersects(b, closetAccess, -epsilon)) return 'walkway';
  if (TMA_TECHNICAL_POINTS.some(p => p.room === item.room && p.y <= top + .05 &&
      p.y >= (item.y || 0) - .05 && distance(p.x, p.z, b) < .15)) return 'outlet';
  return { bounds: b, gaps };
}

// Test the centre of an axis-aligned 80 cm square against inflated obstacles.
// Include exact clearance boundaries so even an 80 or 81 cm aisle is found.
// Adjacent samples are always closer than the width of an inflated obstacle,
// so an axial step between free points cannot jump over a blocked interval.
function axis(min, max, stops, edges) {
  const lo = min + inset, hi = max - inset;
  const values = new Set([lo, hi, ...stops]);
  for (let value = lo + inset; value < hi; value += inset) values.add(value);
  // Bound memory for imported layouts with unusually large numbers of objects.
  // Additional sampling may be missed there, but no blocked path can pass.
  for (const edge of edges) {
    if (values.size >= 256) break;
    if (edge >= lo - epsilon && edge <= hi + epsilon) values.add(edge);
  }
  return [...values].sort((a, b) => a - b);
}

const directional = new Set([
  'desk', 'wardrobe', 'sideboard', 'tvUnit', 'sofa', 'armchair', 'entry-bench',
  'fluted-sideboard', 'tv-slatted-console', 'arched-mirror', 'curved-armchair',
  'designer-bookcase', 'vanity-desk', 'bar-stools', 'wine-cabinet'
]);

function accessSide(item) {
  if (!directional.has(item.spec?.recipe || item.kind)) return null;
  // Front is local +Z. Oblique furniture uses the conservative outer box.
  const dx = Math.sin(item.rotY ?? 0), dz = Math.cos(item.rotY ?? 0);
  if (Math.abs(dx) < epsilon) return dz < 0 ? 'north' : 'south';
  if (Math.abs(dz) < epsilon) return dx < 0 ? 'west' : 'east';
  return null;
}

function hasRoute({ room, barriers }, b, item) {
  const r = room.bounds, starts = landings[room.id];
  if (starts.some(([x,z]) => x < r.minX + inset || x > r.maxX - inset ||
      z < r.minZ + inset || z > r.maxZ - inset)) return false;
  const blocks = [b, ...barriers].map(rect => box(
    rect.minX - inset, rect.maxX + inset, rect.minZ - inset, rect.maxZ + inset
  ));
  const xs = axis(r.minX, r.maxX, starts.map(s => s[0]), [
    b.minX, b.centerX, b.maxX, ...blocks.flatMap(o => [o.minX, o.maxX])
  ]);
  const zs = axis(r.minZ, r.maxZ, starts.map(s => s[1]), [
    b.minZ, b.centerZ, b.maxZ, ...blocks.flatMap(o => [o.minZ, o.maxZ])
  ]);
  const w = xs.length, h = zs.length;
  const cells = new Uint8Array(w * h), queue = new Int32Array(w * h);
  for (const rect of blocks) {
    const left = xs.findIndex(x => x > rect.minX + epsilon);
    if (left < 0 || xs[left] >= rect.maxX - epsilon) continue;
    let end = left + 1;
    while (end < w && xs[end] < rect.maxX - epsilon) end++;
    for (let row = 0; row < h; row++) {
      if (zs[row] > rect.minZ + epsilon && zs[row] < rect.maxZ - epsilon) {
        cells.fill(1, row * w + left, row * w + end);
      }
    }
  }
  const targets = starts.map(([x,z]) => zs.indexOf(z) * w + xs.indexOf(x));
  if (targets.some(i => cells[i] !== 0)) return false;
  const side = accessSide(item);
  const close = (x, y) => Math.abs(x - y) < epsilon;
  const reachable = (x, z) => (
    (x >= b.minX && x <= b.maxX && (
      ((!side || side === 'south') && close(z, b.maxZ + inset)) ||
      ((!side || side === 'north') && close(z, b.minZ - inset))
    )) ||
    (z >= b.minZ && z <= b.maxZ && (
      ((!side || side === 'east') && close(x, b.maxX + inset)) ||
      ((!side || side === 'west') && close(x, b.minX - inset))
    ))
  );
  let head = 0, tail = 0, accessible = false;
  const visit = i => { if (!cells[i]) { cells[i] = 2; queue[tail++] = i; } };
  visit(targets[0]);
  while (head < tail) {
    const i = queue[head++], col = i % w, row = Math.floor(i / w);
    if (!accessible && reachable(xs[col], zs[row])) accessible = true;
    if (col > 0) visit(i-1);
    if (col < w-1) visit(i+1);
    if (row > 0) visit(i-w);
    if (row < h-1) visit(i+w);
  }
  return accessible && targets.every(i => cells[i] === 2);
}

function inspect(item, data) {
  if (!data) return { ok: false, reason: 'room' };
  const match = checkEnvelope(item, data);
  if (typeof match === 'string') return { ok: false, reason: match };
  if (!hasRoute(data, match.bounds, item)) return { ok: false, reason: 'walkway' };
  const gapsCm = Object.fromEntries(Object.entries(match.gaps).map(([k,v]) => [k,Math.max(0, Math.round(v * 100))]));
  return { ok: true, item, gapsCm, routeCm: clearance * 100 };
}

export function inspectPlacement(item, items = []) {
  return inspect(item, roomData(item, items));
}

// Test one pose at a time. Most wall placements succeed before a search
// across the floor is necessary. Positions are in metres, rounded to 1 mm.
function* poses(item, data, anchor, items) {
  // A changed anchor takes precedence even if the old pose still fits.
  if (anchor === 'free' && item.uid && items.some(i => i.uid === item.uid) &&
      Number.isFinite(item.x) && Number.isFinite(item.z)) yield { ...item };
  const b = data.room.bounds;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const millimetres = v => Math.round(v * 1000) / 1000;
  const candidate = (x, z, rotY) => ({ ...item, x: millimetres(x), z: millimetres(z), rotY });
  const boundsAt = rotY => envelope({ ...item, x: 0, z: 0, rotY });
  function against(side) {
    const rotY = sides[side];
    const { halfX, halfZ, centerX, centerZ } = boundsAt(rotY);
    const x = side === 'west' ? b.minX + halfX + .02 : side === 'east' ? b.maxX - halfX - .02 : null;
    const z = side === 'north' ? b.minZ + halfZ + .02 : side === 'south' ? b.maxZ - halfZ - .02 : null;
    return p => candidate((x ?? p) - centerX, (z ?? p) - centerZ, rotY);
  }
  if (anchor === 'window') {
    for (const [side, lo, hi, sill] of data.windows) {
      if (sill >= topOf(item) + .02 - epsilon) yield against(side)((lo + hi) / 2);
    }
    return;
  }
  if (anchor === 'center') {
    for (const angle of [0, Math.PI / 2]) {
      const { centerX, centerZ } = boundsAt(angle);
      yield candidate(cx - centerX, cz - centerZ, angle);
    }
    return;
  }
  for (const side of Object.keys(sides)) {
    if (!['free', 'wall', side].includes(anchor)) continue;
    const wall = against(side);
    const mid = ['west', 'east'].includes(side) ? cz : cx;
    yield wall(mid);
    for (let step = 1; step <= 30; step++) {
      yield wall(mid + step / 10);
      yield wall(mid - step / 10);
    }
  }
  if (anchor !== 'free') return;
  for (const angle of [0, Math.PI / 2]) {
    for (let x = b.minX + .2; x < b.maxX; x += .2) {
      for (let z = b.minZ + .2; z < b.maxZ; z += .2) yield candidate(x, z, angle);
    }
  }
}

export function proposePlacement(item, items = [], variant = 0) {
  const data = roomData(item, items);
  if (!data) return { ok: false, reason: 'room' };
  const anchor = ({ left: 'west', right: 'east' })[item.anchor] || item.anchor || 'free';
  const seen = new Set();
  let first = null, reason = anchor === 'window' ? 'window' : 'bounds';
  for (const candidate of poses(item, data, anchor, items)) {
    const key = [candidate.x, candidate.z, candidate.rotY ?? 0].join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    const result = inspect(candidate, data);
    if (result.ok) {
      first ??= result;
      if (variant-- <= 0) return result;
    } else if (result.reason !== 'bounds' && reason !== 'walkway') reason = result.reason;
  }
  return first || { ok: false, reason };
}
