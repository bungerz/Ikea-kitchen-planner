import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Evenly sample the soft centre as well as the rolled edges. One indexed
// surface carries the raised edge, compression crease and seat/duvet folds.
export function upholsteryGeometry(w, h, d, radius, style) {
  const geo = new THREE.BoxGeometry(w, h, d, 12, 8, 12);
  const { position } = geo.attributes;
  const r = Math.min(radius, Math.min(w, h, d) * 0.42);
  const dir = new THREE.Vector3();
  const half = new THREE.Vector3(w / 2, h / 2, d / 2);
  const core = half.clone().subScalar(r);
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    s.copy(p).divide(half);
    // Concentrate two grid rows in each bevel.
    for (const axis of ['x', 'y', 'z']) {
      const t = Math.abs(s[axis]);
      const edge = axis === 'y' ? 0.5 : 2 / 3;
      p[axis] = Math.sign(s[axis]) * (t <= edge
        ? core[axis] * t / edge
        : core[axis] + r * (t - edge) / (1 - edge));
    }
    const a = THREE.MathUtils.clamp;
    dir.set(p.x - a(p.x, -core.x, core.x), p.y - a(p.y, -core.y, core.y), p.z - a(p.z, -core.z, core.z));
    p.sub(dir).addScaledVector(dir.normalize(), r);
    const u = p.x / half.x, v = p.z / half.z;
    const envelope = Math.max(0, (1 - u * u) * (1 - v * v));
    const top = Math.max(0, p.y / half.y);
    const ripple = style === 'linen'
      ? 0.009 * Math.sin(u * 11 + v * 3) * Math.cos(v * 6) - 0.006
      : -0.014 + 0.003 * Math.sin(u * 4 + v * 7);
    p.y += top * envelope * ripple;
    // The compressed welt follows the perimeter rather than adding piping meshes.
    if (Math.abs(s.y - 0.5) < 0.01) {
      p.x -= 0.003 * u;
      p.z -= 0.003 * v;
    }
    position.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Preserve the item root, origin and picking metadata. At apartment scale the
// smaller level batches by finish. The full model remains the initial level.
export function withFurnitureLod(detail) {
  detail.updateMatrixWorld(true);
  const batches = new Map();
  detail.traverse(mesh => {
    if (!mesh.isMesh) return;
    const src = mesh.geometry;
    const { width, height, depth } = src.parameters || {};
    const shape = width && height && depth && !src.userData.inclinedLeg
      ? new THREE.BoxGeometry(width, height, depth)
      : src;
    const geo = shape.index ? shape.toNonIndexed() : shape.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    if (!batches.has(mesh.material)) batches.set(mesh.material, []);
    batches.get(mesh.material).push(geo);
  });
  const far = new THREE.Group();
  for (const [material, parts] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    far.add(mesh);
  }
  far.visible = false;
  const lod = new THREE.LOD();
  lod.addLevel(detail, 0);
  lod.addLevel(far, 7, 0.10);
  lod.userData.footprint = detail.userData.footprint;
  return lod;
}
