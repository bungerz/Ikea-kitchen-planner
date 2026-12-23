import {
  Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial, Vector3, WebGLRenderer
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/* A small photo studio for one piece of furniture. */

/** Degrees. Azimuth 0 faces the front, positive walks towards the piece's right. */
export interface View { azimuth: number; elevation: number }
export const FRONT: View = { azimuth: 0, elevation: 12 };
const rad = Math.PI / 180, FOV = 28;

export function createStage(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(), camera = new PerspectiveCamera(FOV, 1, .02, 100);
  const pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  pmrem.dispose();
  scene.environment = environment;
  scene.environmentIntensity = .55;
  const sky = new HemisphereLight('#fff6ea', '#9b8d7c', .75);
  const sun = new DirectionalLight('#fff1dd', 1.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .012;
  const floor = new Mesh(new PlaneGeometry(20, 20), new ShadowMaterial({ opacity: .2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(sky, sun, sun.target, floor);

  let model: Group | undefined;
  const focus = new Box3(), centre = new Vector3();

  function discard() {
    model?.traverse(o => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
    });
    if (model) scene.remove(model);
    model = undefined;
  }

  return {
    camera, renderer,
    get centre() { return centre; },
    setModel(group: Group, mount: 'floor' | 'ceiling') {
      discard();
      model = group;
      scene.add(group);
      group.updateMatrixWorld(true);
      focus.makeEmpty();
      for (const child of group.children) if (child.userData.sized !== false) focus.expandByObject(child);
      if (focus.isEmpty()) focus.setFromObject(group);
      focus.getCenter(centre);
      const reach = focus.getSize(new Vector3()).length();
      floor.visible = mount === 'floor';
      sun.position.copy(centre).add(new Vector3(-.45, 1, .65).multiplyScalar(reach * 1.6));
      sun.target.position.copy(centre);
      Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: .05, far: reach * 5 });
      sun.shadow.camera.updateProjectionMatrix();
    },
    /** Put the camera where the whole piece fits, seen from `view`. */
    frame({ azimuth, elevation }: View, margin = 1.1) {
      const az = azimuth * rad, el = elevation * rad;
      const back = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const right = new Vector3(Math.cos(az), 0, -Math.sin(az));
      const up = new Vector3().crossVectors(back, right);
      const tanV = Math.tan(FOV / 2 * rad), tanH = tanV * camera.aspect;
      let distance = .1;
      for (let i = 0; i < 8; i++) {
        const c = new Vector3(i & 1 ? focus.max.x : focus.min.x, i & 2 ? focus.max.y : focus.min.y, i & 4 ? focus.max.z : focus.min.z).sub(centre);
        distance = Math.max(distance, c.dot(back) + margin * Math.max(Math.abs(c.dot(right)) / tanH, Math.abs(c.dot(up)) / tanV));
      }
      camera.position.copy(centre).addScaledVector(back, distance);
      camera.lookAt(centre);
    },
    resize(width: number, height: number, ratio = 1) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    background(color: string | null) { scene.background = color ? new Color(color) : null; },
    render() { renderer.render(scene, camera); },
    /** A JPEG of the piece against a plain wall, for comparing with a photo. */
    snapshot(view: View, width = 900, height = 720) {
      this.background('#e7e3dd');
      this.resize(width, height);
      this.frame(view);
      this.render();
      return canvas.toDataURL('image/jpeg', .88);
    },
    /** `release` frees the drawing context at once; only for a canvas that will not be used again. */
    dispose(release = false) {
      discard();
      environment.dispose();
      floor.geometry.dispose();
      renderer.dispose();
      if (release) renderer.forceContextLoss();
    }
  };
}
export type Stage = ReturnType<typeof createStage>;
