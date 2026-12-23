/* A camera position that shows one piece whole: from inside its room when the walls
 * leave space for that, otherwise from above. */
import { Box3, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import type { Intersection, Material, Mesh, Object3D } from 'three';
import { ROOMS } from '../../../catalogs/furniture.js';
import { fovFor } from './views';

export type Shot = { position: Vector3; target: Vector3; fov: number; lookingUp: boolean };
export type Around = { walls: Object3D[]; others: Box3[] };

const raycaster = new Raycaster();

/** Points just inside the box's corners, and its middle. */
function samples(box: Box3) {
  const centre = box.getCenter(new Vector3());
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new Vector3(
    i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z
  ).lerp(centre, .12));
  return [centre, ...corners];
}

/** Whether a wall or cabinet stands between two points. */
export function hidden(from: Vector3, to: Vector3, walls: Object3D[]) {
  const way = to.clone().sub(from), distance = way.length();
  raycaster.set(from, way.normalize());
  raycaster.far = distance - .08;
  return raycaster.intersectObjects(walls, true).some((h: Intersection) => {
    const material = (h.object as Mesh).material as Material;
    let o: Object3D | null = h.object;
    while (o && o.visible) o = o.parent;
    return !o && !material.transparent;
  });
}

/** True when the whole piece is on screen, not too close and not behind a wall. */
export function wellSeen(camera: PerspectiveCamera, box: Box3, around: Around) {
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  if (box.distanceToPoint(camera.position) < .9) return false;
  const points = samples(box);
  const framed = [box.min, box.max, ...points].every(p => {
    const q = p.clone().project(camera);
    return q.z < 1 && Math.abs(q.x) < .97 && Math.abs(q.y) < .97;
  });
  return framed && points.filter(p => hidden(camera.position, p, around.walls)).length <= 2;
}

export function frame(box: Box3, roomId: string, heading: number, hanging: boolean, aspect: number, around: Around): Shot {
  const target = box.getCenter(new Vector3()), radius = box.getSize(new Vector3()).length() / 2;
  const fov = fovFor(52, aspect);
  const vertical = fov * Math.PI / 360, horizontal = Math.atan(Math.tan(vertical) * aspect);
  const distance = Math.max(2.2, radius / Math.sin(Math.min(vertical, horizontal)) * 1.05);
  const bounds = (ROOMS as any[]).find(r => r.id === roomId)?.bounds;
  const points = samples(box);
  let best: { position: Vector3; score: number } | undefined;

  for (const elevation of hanging ? [-20, -14, -25, 35] : [22, 34, 48, 62, 75]) {
    for (const turn of [25, -25, 0, 55, -55, 90, -90, 135, -135, 180]) {
      const up = elevation * Math.PI / 180, round = heading + turn * Math.PI / 180;
      const position = new Vector3(Math.sin(round) * Math.cos(up), Math.sin(up), Math.cos(round) * Math.cos(up))
        .multiplyScalar(distance).add(target);
      const above = position.y > 2.7;
      // Inside the room and under its ceiling, or clearly above the walls.
      if (position.y < .7 || (!above && (position.y > 2.35 || !bounds
        || position.x < bounds.minX + .12 || position.x > bounds.maxX - .12
        || position.z < bounds.minZ + .12 || position.z > bounds.maxZ - .12))) continue;
      const blocked = points.filter(p => hidden(position, p, around.walls)).length;
      const crowded = around.others.filter(o => {
        raycaster.set(position, target.clone().sub(position).normalize());
        const at = raycaster.ray.intersectBox(o, new Vector3());
        return o.containsPoint(position) || (!!at && at.distanceTo(position) < position.distanceTo(target) - radius);
      }).length;
      const score = blocked * 10 + crowded * 3 + (above ? 2 : 0);
      if (!best || score < best.score) best = { position, score };
      if (!score) return { position, target, fov, lookingUp: elevation < 0 };
    }
  }
  const position = best?.position ?? new Vector3(0, 1, .35).normalize().multiplyScalar(distance + 1).add(target);
  return { position, target, fov, lookingUp: position.y < target.y };
}
