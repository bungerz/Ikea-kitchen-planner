import { Matrix4, Vector3 } from 'three';
import type { Color, InstancedMesh, Material, Mesh, Object3D } from 'three';
import type { Bounds } from './daylight.ts';

export interface Triangles { positions: Float32Array; albedo: Float32Array }

const white = [1, 1, 1];

function materialAlbedo(material: Material): number[] {
  const m = material as Material & { color?: Color };
  const c = m.color ?? { r: .5, g: .5, b: .5 };
  // Textured materials record their average colour because pixels are not read here.
  const t: number[] = m.userData.averageColor ?? white;
  return [c.r * t[0], c.g * t[1], c.b * t[2]].map(v => Math.min(.92, v));
}

/** The solid triangles around a room and their colours, ready to send to a worker. */
export function collectTriangles(roots: Object3D[], clip: Bounds): Triangles {
  const positions: number[] = [], albedo: number[] = [];
  const v = [new Vector3(), new Vector3(), new Vector3()];
  const world = new Matrix4(), instance = new Matrix4();

  function add(mesh: Mesh, matrix: Matrix4) {
    const { index, attributes, groups } = mesh.geometry;
    const pos = attributes.position;
    const count = index ? index.count : pos.count;
    const mats = Array.isArray(mesh.material) ? mesh.material : null;
    let color = materialAlbedo(mats ? mats[0] : mesh.material as Material);
    for (let i = 0; i < count; i += 3) {
      if (mats) {
        const g = groups.find(x => i >= x.start && i < x.start + x.count);
        color = materialAlbedo(mats[g?.materialIndex ?? 0]);
      }
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(matrix);
      let outside = false;
      for (let a = 0; a < 3 && !outside; a++) {
        const p = v.map(q => q.getComponent(a));
        outside = Math.max(...p) < clip.min[a] || Math.min(...p) > clip.max[a];
      }
      if (outside) continue;
      for (const q of v) positions.push(q.x, q.y, q.z);
      albedo.push(...color);
    }
  }

  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverseVisible(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || mesh.userData.ignoreDaylight) return;
      const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material;
      // Glass and sheer curtains let daylight through.
      if (material.transparent || !(material as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial) return;
      if ((mesh as InstancedMesh).isInstancedMesh) {
        const batch = mesh as InstancedMesh;
        for (let i = 0; i < batch.count; i++) {
          batch.getMatrixAt(i, instance);
          add(mesh, world.multiplyMatrices(mesh.matrixWorld, instance));
        }
      } else add(mesh, mesh.matrixWorld);
    });
  }

  return { positions: new Float32Array(positions), albedo: new Float32Array(albedo) };
}
