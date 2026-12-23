/* One 3D object per piece of furniture, standing at its holder's origin. */
import { BoxGeometry, Box3, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { Object3D } from 'three';
import { buildFurnitureItemMesh } from '../../../builders/furniture3d.js';
import { disposeObject3D } from '../../../core/dispose.js';
import { getItemFootprint } from '../../../core/floorplan.js';
import { loadModel } from '../../look/models';
import { resurfaceItem, sofaModel, type Surfaces } from '../../look/room';
import { buildBlueprint, type Blueprint } from '../../furniture/blueprint';
import { catalogueBlueprint, chair } from '../../furniture/catalogue';
import { loadSurfaces } from '../../furniture/materials';
import type { FurniturePiece } from '../../contracts';
import type { Item } from '../../store/types';

/** Materials and textures kept for the whole visit. Rebuilding a piece must not free them. */
export function keep(material: any) {
  material.userData.shared = true;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'bumpMap']) if (material[key]) material[key].userData.shared = true;
  return material;
}

function box(w: number, h: number, d: number) {
  const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial({ color: '#c9c1b4', roughness: .8 }));
  mesh.position.y = h / 2;
  return new Group().add(mesh);
}

const models = new Map<string, Promise<Group>>();
function model(id: string) {
  if (!models.has(id)) models.set(id, loadModel(`./models/${id}/${id}.gltf`).then(g => {
    g.traverse(o => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.userData.shared = true;
      keep(m.material);
    });
    return g;
  }));
  return models.get(id)!;
}

/** A scanned model sized to the footprint the plan rules use. */
async function fitted(id: string, w: number, d: number, h?: number) {
  const copy = (await model(id)).clone();
  const size = new Box3().setFromObject(copy).getSize(new Vector3());
  const sx = w / size.x, sz = d / size.z;
  if (h) copy.scale.set(sx, h / size.y, sz);
  else copy.scale.setScalar(Math.min(sx, sz));
  return new Group().add(copy);
}

/** The holder's content for a piece from the original catalogue. */
export function itemContent(item: Item, surfaces: Surfaces): Object3D {
  if (item.kind === 'customGlb') {
    const f = getItemFootprint(item);
    return box(f.w, (item.h ?? .8) * (Number(item.scaleFactor) || 1), f.d);
  }
  // `upgradeItem` draws these a moment later.
  if (catalogueBlueprint(item)) return new Group();
  if (item.kind === 'sofa' && item.modelId === 'soderhamn') return sofaModel(item, surfaces);
  const built = buildFurnitureItemMesh(item) as Object3D;
  built.position.set(0, 0, 0);
  built.rotation.set(0, 0, 0);
  built.userData = {};
  if (item.kind !== 'sofa' && item.kind !== 'plant') resurfaceItem(built, item, surfaces);
  return built;
}

/** Swap in a scanned model once it has downloaded, for the pieces that have one. */
export async function upgradeItem(item: Item, content: Object3D): Promise<Object3D | null> {
  const blueprint = catalogueBlueprint(item);
  if (blueprint) return drawn(blueprint);
  if (item.kind === 'diningTable') return tableWithChairs(item, content);
  if (item.kind === 'plant') return fitted('potted_plant_02', item.w ?? .52, item.d ?? .52);
  if (item.kind !== 'tvUnit') return null;
  const unit = await fitted('modern_wooden_cabinet', item.w ?? 1.8, item.d ?? .42, item.h ?? .5);
  // Keep the television itself: it hangs above the unit.
  content.updateMatrixWorld(true);
  const low: Object3D[] = [];
  for (const part of content.children) if (new Box3().setFromObject(part).max.y < .6) low.push(part);
  for (const part of low) { content.remove(part); disposeObject3D(part); }
  return new Group().add(content, unit);
}

const catalogue = new Map<string, Promise<Group>>();
/** A catalogue piece, drawn once per size and finish. */
async function drawn(blueprint: Blueprint) {
  const key = JSON.stringify(blueprint);
  if (!catalogue.has(key)) catalogue.set(key, build(blueprint, .5));
  return (await catalogue.get(key)!).clone();
}

async function tableWithChairs(item: Item, content: Object3D) {
  const seat = await drawn(chair(item.finish)), table = new Group();
  // The first level of detail holds the table and one group per chair.
  const [detail] = content.children;
  for (const part of [...detail.children]) {
    if (part.name === 'table-without-chairs') { table.add(part); continue; }
    const copy = seat.clone();
    copy.position.copy(part.position);
    copy.rotation.copy(part.rotation);
    table.add(copy);
    disposeObject3D(part);
  }
  return table;
}

/* Building a described piece can take a second or two, so each one is built once and
 * copied. Its geometry and materials stay until the description changes. */
const built = new Map<string, { blueprint: Blueprint; group: Promise<Group> }>();

async function build(blueprint: Blueprint, detail = 1): Promise<Group> {
  let group: Group;
  try {
    group = buildBlueprint(blueprint, await loadSurfaces(blueprint), { detail }).group;
  } catch (error) {
    console.warn('Piece could not be drawn', blueprint.name, error);
    const [w, h, d] = blueprint.size;
    group = box(w, h, d);
    if (blueprint.mount === 'ceiling') group.position.y = -h - .6;
  }
  group.traverse(o => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.userData.shared = true;
    for (const m of [mesh.material].flat()) keep(m);
  });
  return group;
}

function release(group: Group) {
  const owned = new Set<{ dispose(): void }>();
  group.traverse(o => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    owned.add(mesh.geometry);
    for (const m of [mesh.material].flat()) owned.add(m);
  });
  owned.forEach(part => part.dispose());
}

export async function pieceContent(piece: FurniturePiece): Promise<Object3D> {
  let entry = built.get(piece.id);
  if (entry?.blueprint !== piece.blueprint) {
    void entry?.group.then(release);
    entry = { blueprint: piece.blueprint, group: build(piece.blueprint) };
    built.set(piece.id, entry);
  }
  return (await entry.group).clone();
}
