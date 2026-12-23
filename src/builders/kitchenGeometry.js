import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// One watertight front per cabinet. Build concentric profile rings to recess
// the panel in the original slab thickness. Grooves are part of the panel.
function panelFront(w, h, thickness, beadboard) {
  const x = w / 2, y = h / 2, z = thickness / 2;
  const panelX = x - Math.min(0.055, w * 0.20);
  const panelY = y - Math.min(0.055, h * 0.22);
  const vertices = [];
  function quad(a, b, c, d) { vertices.push(...a, ...b, ...c, ...a, ...c, ...d); }
  function ring(a, b, level) {
    return [[-a, -b, level], [a, -b, level], [a, b, level], [-a, b, level]];
  }
  let prev = ring(x, y, -z);
  quad(prev[3], prev[2], prev[1], prev[0]);
  function step(a, b, level) {
    const next = ring(a, b, level);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(prev[i], prev[j], next[j], next[i]);
    }
    prev = next;
  }
  step(x, y, z - 0.002);
  step(x - 0.002, y - 0.002, z);
  step(panelX + 0.007, panelY + 0.007, z);
  step(panelX + 0.004, panelY + 0.004, z - 0.003);
  step(panelX + 0.002, panelY + 0.002, z - 0.003);
  step(panelX, panelY, z - 0.006);
  if (!beadboard) {
    step(panelX - 0.004, panelY - 0.004, z - 0.006);
    step(panelX - 0.012, panelY - 0.012, z - 0.002);
    quad(...prev);
  } else {
    const count = Math.max(2, Math.floor(panelX * 2 / 0.055));
    const top = z - 0.006;
    let [bottom, upper] = [prev[0], prev[3]];
    function strip(u, level) {
      const b = [u, -panelY, level], t = [u, panelY, level];
      quad(bottom, b, t, upper);
      bottom = b;
      upper = t;
    }
    for (let i = 1; i < count; i++) {
      const mid = panelX * (2 * i / count - 1);
      const left = mid - 0.0015, right = mid + 0.0015, valley = top - 0.0015;
      strip(left, top);
      strip(mid, valley);
      strip(right, top);
      vertices.push(left, -panelY, top, mid, -panelY, valley, right, -panelY, top,
        left, panelY, top, right, panelY, top, mid, panelY, valley);
    }
    strip(panelX, top);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  geo.computeVertexNormals();
  return geo;
}

export function cabinetFront(spec, profile, thickness) {
  const { w, h, kind, gripEdge } = spec;
  if (kind !== 'cover' && kind !== 'filler' && (profile === 'stensund' || profile === 'bodbyn')) {
    return panelFront(w, h, thickness, profile === 'stensund');
  }
  if (profile === 'voxtorp' && gripEdge !== 'none') {
    // Extrude the recessed J pull across the full width of the slab.
    const z = thickness / 2, y = h / 2;
    const profileShape = new THREE.Shape();
    profileShape.moveTo(-z, -y);
    profileShape.lineTo(z - 0.002, -y);
    profileShape.lineTo(z, -y + 0.002);
    profileShape.lineTo(z, y - 0.035);
    profileShape.quadraticCurveTo(-z + 0.005, y - 0.032, -z + 0.005, y - 0.018);
    profileShape.lineTo(-z + 0.005, y - 0.006);
    profileShape.lineTo(z - 0.004, y - 0.008);
    profileShape.lineTo(z - 0.004, y);
    profileShape.lineTo(-z, y);
    profileShape.closePath();
    const geo = new THREE.ExtrudeGeometry(profileShape, { depth: w, bevelEnabled: false, curveSegments: 4 });
    geo.translate(0, 0, -w / 2).rotateY(-Math.PI / 2);
    if (gripEdge === 'bottom') geo.rotateZ(Math.PI);
    return geo;
  }
  return new RoundedBoxGeometry(w, h, thickness, 2, 0.0025);
}

// U-section pull with two feet contacting the door, in one draw.
export function cabinetPull(length, horizontal) {
  const x = length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-x, 0);
  shape.lineTo(-x + 0.011, 0);
  shape.lineTo(-x + 0.011, 0.020);
  shape.lineTo(x - 0.011, 0.020);
  shape.lineTo(x - 0.011, 0);
  shape.lineTo(x, 0);
  shape.lineTo(x, 0.027);
  shape.quadraticCurveTo(x, 0.030, x - 0.003, 0.030);
  shape.lineTo(-x + 0.003, 0.030);
  shape.quadraticCurveTo(-x, 0.030, -x, 0.027);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.011, bevelEnabled: false, curveSegments: 3 });
  geo.translate(0, 0, -0.0055).rotateX(Math.PI / 2);
  if (!horizontal) geo.rotateZ(Math.PI / 2);
  return geo;
}

// Outer dimensions include the bevel. Size the opening at its narrowest point.
// The UV origin is shared across worktops for contiguous stone veining.
export function worktopGeometry(w, d, thickness, cx, cz, openings = []) {
  const bevel = 0.002;
  function rectangle(path, x, y, halfW, halfD) {
    path.moveTo(x - halfW, y - halfD);
    path.lineTo(x + halfW, y - halfD);
    path.lineTo(x + halfW, y + halfD);
    path.lineTo(x - halfW, y + halfD);
    path.closePath();
    return path;
  }
  const shape = rectangle(new THREE.Shape(), 0, 0, w / 2 - bevel, d / 2 - bevel);
  for (const opening of openings) {
    shape.holes.push(rectangle(new THREE.Path(), opening.x - cx, cz - opening.z,
      opening.w / 2 + bevel, opening.d / 2 + bevel));
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - bevel * 2, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel
  });
  geo.rotateX(-Math.PI / 2).translate(0, bevel, 0);
  const { position, normal, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) + cx, y = position.getY(i), z = position.getZ(i) + cz;
    const u = Math.abs(normal.getX(i)) > 0.95 ? z : x;
    const v = Math.abs(normal.getY(i)) > 0.5 ? -z : y;
    uv.setXY(i, u / 2, v);
  }
  return geo;
}
