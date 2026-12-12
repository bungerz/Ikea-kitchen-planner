import { Vector3 } from 'three';
import { APARTMENT_DIMS, OVERVIEW_CAMERAS } from '../catalogs/furniture.js';

// Pull back along the original view direction. Solving each corner in camera
// space preserves the 42° lens and the room cameras on a narrow cover screen.
export function fitCutaway(aspect, fov = 42) {
  const { pos, target } = OVERVIEW_CAMERAS.cutaway;
  const centre = new Vector3(...target);
  const back = new Vector3(...pos).sub(centre).normalize();
  const right = new Vector3(0, 1, 0).cross(back).normalize();
  const up = back.clone().cross(right);
  const slope = Math.tan(fov * Math.PI / 360) * .93;
  const width = slope * Math.max(.2, aspect);
  const { totalW, totalD, ceilingH } = APARTMENT_DIMS;
  let distance = 0;
  for (const x of [0, totalW]) for (const z of [0, totalD]) for (const y of [0, ceilingH]) {
    const delta = new Vector3(x, y, z).sub(centre);
    const depth = delta.dot(back);
    distance = Math.max(distance, depth + Math.abs(delta.dot(right)) / width,
      depth + Math.abs(delta.dot(up)) / slope);
  }
  return { target, pos: centre.addScaledVector(back, distance).toArray() };
}

export function planHalfSize(frustum, aspect) {
  const halfH = frustum / (2 * Math.min(aspect, 1));
  return { halfH, halfW: halfH * aspect };
}
