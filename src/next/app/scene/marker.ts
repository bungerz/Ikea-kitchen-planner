/* The outline on the floor under the selected piece. */
import { BufferGeometry, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';

export function createMarker() {
  const corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5], [-.5, -.5]].map(([x, z]) => new Vector3(x, 0, z));
  const line = new Line(new BufferGeometry().setFromPoints(corners),
    new LineBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  const fill = new Mesh(new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ transparent: true, opacity: .45, depthWrite: false, toneMapped: false }));
  fill.rotation.x = -Math.PI / 2;
  line.renderOrder = fill.renderOrder = 10;
  const group = new Group().add(fill, line);
  group.visible = false;
  return {
    group,
    show(x: number, z: number, w: number, d: number, rotY: number, warning: boolean) {
      group.position.set(x, .03, z);
      group.rotation.y = rotY;
      group.scale.set(w + .16, 1, d + .16);
      for (const m of [line.material, fill.material]) (m as MeshBasicMaterial).color.set(warning ? '#e0831f' : '#2f8a6e');
      group.visible = true;
    }
  };
}
