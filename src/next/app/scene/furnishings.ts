/* One 3D object per piece of furniture, standing at its holder's origin. */
import { BoxGeometry, Box3, Color, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { Material, Object3D } from 'three';
import { buildFurnitureItemMesh } from '../../../builders/furniture3d.js';
import { disposeObject3D } from '../../../core/dispose.js';
import { getItemFootprint } from '../../../core/floorplan.js';
import { loadModel } from '../../look/models';
import { resurfaceItem, sofaModel, type Surfaces } from '../../look/room';
import { scanned } from '../../look/surfaces';
import { buildBlueprint, type Blueprint } from '../../furniture/blueprint';
import type { FurniturePiece } from '../../contracts';
import type { Item } from '../../store/types';

/** Materials and textures kept for the whole visit. Rebuilding a piece must not free them. */
export function keep(material: any) {
  material.userData.shared = true;
  for (const key of ['map', 'normalMap', 'roughnessMap']) if (material[key]) material[key].userData.shared = true;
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
  const lounge = item.room === 'sejour';
  if (lounge && item.kind === 'sofa' && item.modelId === 'soderhamn') return sofaModel(item, surfaces);
  const built = buildFurnitureItemMesh(item) as Object3D;
  built.position.set(0, 0, 0);
  built.rotation.set(0, 0, 0);
  built.userData = {};
  if (lounge && item.kind !== 'sofa' && item.kind !== 'plant') resurfaceItem(built, item, surfaces);
  return built;
}

/** Swap in a scanned model once it has downloaded, for the pieces that have one. */
export async function upgradeItem(item: Item, content: Object3D): Promise<Object3D | null> {
  if (item.room !== 'sejour') return null;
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

const finishes = new Map<string, Promise<Material>>();
function finishMaterial(surface: 'linen' | 'walnut' | 'oak', color: string, roughness: number) {
  const key = surface + color + roughness;
  if (!finishes.has(key)) finishes.set(key, scanned(surface, {
    tint: surface === 'linen' ? color : '#ffffff', roughness, relief: surface === 'linen' ? 1.2 : .6
  }).then(m => {
    // Wood scans are photographs. Tint them towards the product's own colour.
    if (surface !== 'linen') {
      const want = new Color(color), [r, g, b] = m.userData.averageColor;
      m.color.setRGB(Math.min(3, want.r / r), Math.min(3, want.g / g), Math.min(3, want.b / b));
    }
    return keep(m);
  }));
  return finishes.get(key)!;
}

/** Build a described product. A description that cannot be drawn shows as a plain box. */
export async function pieceContent(piece: FurniturePiece): Promise<Object3D> {
  const blueprint: Blueprint = piece.blueprint;
  try {
    const loaded = await Promise.all(Object.entries(blueprint.finishes)
      .filter(([, f]) => f.surface)
      .map(async ([id, f]) => [id, await finishMaterial(f.surface!, f.color, f.roughness ?? .9)] as const));
    return buildBlueprint(blueprint, Object.fromEntries(loaded)).group;
  } catch (error) {
    console.warn('Piece could not be drawn', piece.id, error);
    const [w, h, d] = blueprint.size;
    const stand = box(w, h, d);
    if (blueprint.mount === 'ceiling') stand.position.y = -h - .6;
    return stand;
  }
}
