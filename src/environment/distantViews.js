import * as THREE from 'three';
import { buildSrgbDataTexture } from '../builders/textures.js';

// A shared grid of 16 × 16 bays. Each wall samples only as many rows and
// columns as the detailed facade. The top and base sample plain plaster.
let bays;
function facadeAtlas() {
  if (bays) return bays;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = '#e2e0dc';
      ctx.fillRect(x * 16, y * 16, 16, 1);
      ctx.fillStyle = (x + y * 3) % 7 ? '#929fac' : '#b5c3cc';
      ctx.fillRect(x * 16 + 4, y * 16 + 3, 8, 10);
      ctx.fillStyle = '#768898';
      ctx.fillRect(x * 16 + 4, y * 16 + 3, 8, 2);
    }
  }
  bays = buildSrgbDataTexture(canvas, { wrap: false });
  bays.userData.shared = true;
  return bays;
}

function levels(detail, proxy, distance) {
  const lod = new THREE.LOD();
  lod.name = detail.name;
  lod.position.copy(detail.position);
  detail.position.set(0, 0, 0);
  lod.addLevel(detail, 0);
  lod.addLevel(proxy, distance, 0.1);
  proxy.visible = false;
  lod.traverse(obj => { obj.userData.hideInRT = true; });
  return lod;
}

export function distantFacade(detail, { w, d, h, colsX, colsZ, floors, color }) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face === 2 || face === 3) uv.setXY(i, 2 / 256, 2 / 256);
    else uv.setXY(i, uv.getX(i) * Math.min(16, face < 2 ? colsZ : colsX) / 16,
      uv.getY(i) * Math.min(16, floors) / 16);
  }
  const proxy = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color, map: facadeAtlas(), roughness: 0.88
  }));
  proxy.position.y = h / 2;
  return levels(detail, proxy, Math.max(34, 1.25 * Math.max(w, d)));
}

// Preserve each schematic ridge outline in its original local coordinate
// system. A two-sided vertical strip replaces six triangles per interval.
export function distantRidge(detail, profile, heightScale, offset) {
  const vertices = [], indices = [];
  for (const [x, y] of profile) {
    const i = vertices.length / 3;
    vertices.push(x, 0, offset, x, heightScale * y, offset);
    if (i) indices.push(i - 2, i, i + 1, i - 2, i + 1, i - 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide });
  mat.color = detail.material.color; // shared twilight updates
  return levels(detail, new THREE.Mesh(geometry, mat), 155);
}
