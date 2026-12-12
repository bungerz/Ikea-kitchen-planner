import { clampAndSnapItemToRoom, detectRoomAt, FIXED_OBSTACLES, getFootprintBounds } from '../core/floorplan.js';

export function selectionEnvelope(entries) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const { pose, footprint } of entries) {
    const b = getFootprintBounds(pose, footprint);
    minX = Math.min(minX, b.minX);
    minZ = Math.min(minZ, b.minZ);
    maxX = Math.max(maxX, b.maxX);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  return {
    minX, maxX, minZ, maxZ,
    centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2,
    halfX: (maxX - minX) / 2, halfZ: (maxZ - minZ) / 2
  };
}

function allowed({ item, footprint }, pose) {
  const room = detectRoomAt(pose.x, pose.z);
  if (!room) return false;
  const b = getFootprintBounds(pose, footprint);
  const walls = room.bounds;
  if (b.minX < walls.minX || b.maxX > walls.maxX || b.minZ < walls.minZ || b.maxZ > walls.maxZ) return false;
  return item.kind === 'rug' || !FIXED_OBSTACLES.some(o => o.room === room.id &&
    b.minX < o.maxX && b.maxX > o.minX && b.minZ < o.maxZ && b.maxZ > o.minZ);
}

// Compute all candidate poses before mutating any item. Each mouse move uses
// the original transform, so rounding and snap corrections never accumulate.
export function translateSelection(entries, dx, dz, snap = null) {
  let snappedWall = null;
  if (snap) {
    const { pose, footprint, item } = entries[0];
    const union = entries.length > 1 ? selectionEnvelope(entries) : null;
    const x = union?.centerX ?? pose.x, z = union?.centerZ ?? pose.z;
    const result = clampAndSnapItemToRoom(
      { x: x + dx, z: z + dz, rotY: union ? 0 : pose.rotY, kind: union ? 'group' : item.kind },
      union ? { w: 2 * union.halfX, d: 2 * union.halfZ } : footprint,
      snap
    );
    dx = result.x - x;
    dz = result.z - z;
    snappedWall = result.snappedWall;
  }
  const poses = entries.map(({ pose }) => ({ ...pose, x: pose.x + dx, z: pose.z + dz }));
  if ((!snap || entries.length > 1) && poses.some((p, i) => !allowed(entries[i], p))) return null;
  return { poses, snappedWall };
}

export function rotateSelection(entries, radians) {
  const { centerX, centerZ } = selectionEnvelope(entries);
  const c = Math.cos(radians), s = Math.sin(radians);
  const poses = entries.map(({ pose }) => {
    const x = pose.x - centerX, z = pose.z - centerZ;
    return {
      x: entries.length === 1 ? pose.x : centerX + c * x + s * z,
      z: entries.length === 1 ? pose.z : centerZ - s * x + c * z,
      rotY: pose.rotY + radians
    };
  });
  if (entries.length > 1 && poses.some((p, i) => !allowed(entries[i], p))) return null;
  return { poses, snappedWall: null };
}
