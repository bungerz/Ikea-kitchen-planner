/* The outline on the floor under the selected piece. */
import { BoxGeometry, BufferGeometry, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';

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

export type CabinetBox = { x: number; z: number; w: number; h: number; d: number; rotY: number };

/** The frame around the selected kitchen cabinet, drawn over whatever stands in front. */
export function createCabinetMarker() {
  const material = new MeshBasicMaterial({ color: '#2f8a6e', transparent: true, opacity: .95, depthTest: false, depthWrite: false, toneMapped: false });
  const bar = new BoxGeometry(1, 1, 1), group = new Group();
  const bars = Array.from({ length: 12 }, () => new Mesh(bar, material));
  for (const m of bars) m.renderOrder = 11;
  group.add(...bars);
  group.visible = false;
  return {
    group,
    show(box: CabinetBox | undefined) {
      group.visible = !!box;
      if (!box) return;
      group.position.set(box.x, box.h / 2, box.z);
      group.rotation.y = box.rotY;
      const size = [box.w, box.h, box.d], thick = .012;
      bars.forEach((m, i) => {
        const axis = Math.floor(i / 4), [p, q] = [0, 1, 2].filter(a => a !== axis);
        const scale = [thick, thick, thick], at = [0, 0, 0];
        scale[axis] = size[axis] + thick;
        at[p] = (i & 1 ? 1 : -1) * size[p] / 2;
        at[q] = (i & 2 ? 1 : -1) * size[q] / 2;
        m.scale.fromArray(scale);
        m.position.fromArray(at);
      });
    }
  };
}
