import { Box3, Group, Vector3 } from 'three';
import type { Mesh, MeshStandardMaterial, Object3D } from 'three';
import { TMA_LIGHT_POINTS } from '../../catalogs/furniture.js';
import { buildBlueprint } from '../furniture/blueprint';
import alara from '../furniture/alara.json';
import celestin from '../furniture/celestin.json';
import { scanned } from './surfaces';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Load a finished 3D model, standing on the floor and centred on its footprint. */
export async function loadModel(url: string, scale = 1) {
  const { scene } = await new GLTFLoader().loadAsync(url);
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene), centre = box.getCenter(new Vector3());
  scene.position.sub(new Vector3(centre.x, box.min.y, centre.z));
  const group = new Group();
  group.add(scene);
  group.scale.setScalar(scale);
  scene.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = m.receiveShadow = true;
    const mat = m.material as MeshStandardMaterial;
    // Leaves are cut-outs. Blending them would break sorting and shadows.
    if (mat.transparent || mat.alphaTest) { mat.transparent = false; mat.alphaTest = .5; mat.depthWrite = true; }
  });
  return group;
}

/** Real models in place of the TV unit and the plant, plus an armchair. */
export async function furnishedCorner(movableGroup: Group) {
  const url = (id: string) => `./models/${id}/${id}.gltf`;
  const [chair, cabinet, plant, vase] = await Promise.all([
    loadModel(url('modern_arm_chair_01')), loadModel(url('modern_wooden_cabinet'), .75),
    loadModel(url('potted_plant_02'), .7), loadModel(url('ceramic_vase_04'), .8)
  ]);
  const pieces = new Group();
  const place = (g: Group, x: number, y: number, z: number, turn = 0) => {
    g.position.set(x, y, z); g.rotation.y = turn; pieces.add(g);
  };
  place(cabinet, 5.27, 0, 7.08, -Math.PI / 2);
  place(chair, 4.6, 0, 6.03, .08);
  place(plant, 5.1, 0, 8.21, .6);
  place(vase, 4.2, .39, 7.2, .8);

  const replaced: Object3D[] = [];
  for (const g of movableGroup.children) {
    if (!/^tv-sejour|^plant-sejour/.test(g.userData.uid)) continue;
    // Keep the television itself: it hangs above the unit.
    for (const o of g.children) {
      const box = new Box3().setFromObject(o);
      if (g.userData.uid.startsWith('plant') || box.max.y < .6) replaced.push(o);
    }
  }
  const show = (on: boolean) => {
    pieces.visible = on;
    for (const o of replaced) o.visible = !on;
  };
  show(false);
  return { pieces, show };
}

/** The Alara pendant, described from its product page, in place of the dining lampshade. */
export function diningPendant(fixtures: Group) {
  const { group } = buildBlueprint(alara);
  const point = TMA_LIGHT_POINTS.find((p: any) => p.kind === 'dining-pendant')!;
  const old = fixtures.children.find(g => g.position.x === point.x && g.position.z === point.z)!;
  group.position.set(point.x, 2.5, point.z);
  const show = (on: boolean) => { group.visible = on; old.visible = !on; };
  show(false);
  return { group, show };
}

/** The Célestin sofa, described from its product photo, in place of the current sofa. */
export async function celestinSofa(movableGroup: Group) {
  const { color, roughness } = celestin.finishes.linen;
  const linen = await scanned('linen', { tint: color, roughness, relief: 1.2 });
  const { group } = buildBlueprint(celestin, { linen });
  const old = movableGroup.children.find(g => g.userData.uid === 'sofa-sejour')!;
  // Same back line as the sofa it replaces, facing the television.
  group.position.set(3.1, 0, old.position.z);
  group.rotation.copy(old.rotation);
  const show = (on: boolean) => { group.visible = on; old.visible = !on; };
  show(false);
  return { group, show };
}
