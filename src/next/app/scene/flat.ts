/* The flat as it stands: the fixed building, the kitchen and everything in the design. */
import { Group, Mesh, MeshStandardMaterial } from 'three';
import type { Object3D, Scene } from 'three';
import { DULUX_PAINTS } from '../../../catalogs/materials.js';
import { buildLightFixtures } from '../../../builders/furniture3d.js';
import { disposeObject3D } from '../../../core/dispose.js';
import { buildCassiopeeEnvironment } from '../../../environment/cassiopeeBuilding.js';
import { buildScene } from '../../../scene/buildScene.js';
import { dressFixedRoom, layBoards, layTiles, pleatedCurtains, shadowFlags, upperSlab, woodClaustra, type Surfaces } from '../../look/room';
import { CEILING_Y, replacedPoints } from '../../store/place';
import type { AppState, Item } from '../../store/types';
import type { FurniturePiece, PlacedPiece } from '../../contracts';
import { TMA_LIGHT_POINTS } from '../../../catalogs/furniture.js';
import { itemContent, keep, pieceContent, upgradeItem } from './furnishings';

export class Flat {
  readonly parts: any;
  readonly exterior: any;
  readonly curtains: Group;
  /** Shades the rooms from the sky even while the ceilings are hidden. */
  readonly slab: Mesh;
  private holders = new Map<string, { group: Group; signature: string; piece?: FurniturePiece }>();
  private applied: { kitchen?: unknown; paints?: unknown; fixtures?: string } = {};
  private pending = new Set<Promise<unknown>>();
  private furnishing = new Group();

  /** `changed` runs whenever something that affects the light has changed. */
  constructor(private scene: Scene, private surfaces: Surfaces, private changed: () => void) {
    Object.values(surfaces).forEach(keep);
    this.parts = buildScene(scene, undefined);
    const before = new Set(scene.children);
    this.exterior = buildCassiopeeEnvironment(scene);
    this.exterior.group = scene.children.find(c => !before.has(c));
    const { apartmentShell: shell, kitchenBuilder, overlays } = this.parts;
    shell.studioGroundPlane.visible = false;
    if (overlays?.group) overlays.group.visible = false;
    layTiles(shell.root, surfaces.tile);
    layBoards(shell.root, surfaces.oak);
    dressFixedRoom(shell.root, surfaces.oak);
    this.curtains = pleatedCurtains(shell.curtainGroup);
    this.slab = upperSlab();
    Object.assign(this.slab.material as MeshStandardMaterial, { colorWrite: false, depthWrite: false });
    this.furnishing = this.parts.movableGroup;
    scene.add(this.curtains, this.slab);
    shadowFlags([shell.root, shell.ceilingGroup, kitchenBuilder.root, this.curtains]);
  }

  get roots(): Object3D[] {
    const { apartmentShell: shell, movableGroup, fixturesGroup } = this.parts;
    return [shell.root, shell.ceilingGroup, movableGroup, fixturesGroup, this.curtains];
  }

  holder(uid: string): Group | undefined { return this.holders.get(uid)?.group; }

  get busy() { return this.pending.size > 0; }

  apply({ design, project }: AppState, evening: boolean) {
    const { apartmentShell: shell, kitchenBuilder, fixturesGroup } = this.parts;
    let dirty = false;
    if (design.kitchen !== this.applied.kitchen) {
      this.applied.kitchen = design.kitchen;
      kitchenBuilder.applyAll(design.kitchen);
      const finish = design.kitchen.claustraFinish;
      if (finish === 'oak' || finish === 'walnut') woodClaustra(kitchenBuilder.claustraGroup, this.surfaces[finish]);
      shadowFlags([kitchenBuilder.root]);
      dirty = true;
    }
    if (design.paints !== this.applied.paints) {
      this.applied.paints = design.paints;
      this.paint(design.paints);
      dirty = true;
    }
    const hidden = replacedPoints(design, project.pieces);
    const lamps = JSON.stringify([design.fixtures, [...hidden], evening]);
    if (lamps !== this.applied.fixtures) {
      this.applied.fixtures = lamps;
      buildLightFixtures(fixturesGroup, design.fixtures, evening ? 'evening' : 'morning');
      (TMA_LIGHT_POINTS as any[]).forEach((point, i) => {
        const fixture = fixturesGroup.children[i] as Group;
        fixture.visible = !hidden.has(point.id);
        fixture.userData.room = point.room;
      });
      shadowFlags([fixturesGroup]);
      dirty = true;
    }

    const wanted = new Set<string>();
    for (const item of design.items) {
      wanted.add(item.uid);
      if (this.item(item)) dirty = true;
    }
    for (const placed of design.placed) {
      const piece = project.pieces[placed.pieceId];
      if (!piece) continue;
      wanted.add(placed.uid);
      if (this.piece(placed, piece)) dirty = true;
    }
    for (const [uid, entry] of this.holders) {
      if (wanted.has(uid)) continue;
      this.clear(entry.group);
      this.furnishing.remove(entry.group);
      this.holders.delete(uid);
      dirty = true;
    }
    shell.root.updateMatrixWorld(true);
    if (dirty) this.changed();
  }

  private paint(paints: AppState['design']['paints']) {
    const white = DULUX_PAINTS[0];
    for (const [room, choice] of Object.entries(paints)) {
      const materials = this.parts.apartmentShell.roomPaintMaterials[room];
      if (!materials) continue;
      const paint = DULUX_PAINTS.find((p: any) => p.id === choice.paintId) ?? white;
      for (const [material, def] of [[materials.main, choice.coverage === 'accent' ? white : paint], [materials.accent, paint]]) {
        material.color.set(def.hex);
        material.roughness = def.roughness;
      }
    }
  }

  private entry(uid: string, signature: string, piece?: FurniturePiece) {
    let entry = this.holders.get(uid);
    const fresh = !entry || entry.signature !== signature || entry.piece !== piece;
    if (!entry) {
      entry = { group: new Group(), signature, piece };
      entry.group.userData.uid = uid;
      this.holders.set(uid, entry);
      this.furnishing.add(entry.group);
    }
    Object.assign(entry, { signature, piece });
    return { entry, fresh };
  }

  private place(group: Group, x: number, y: number, z: number, rotY: number) {
    const moved = group.position.x !== x || group.position.z !== z || group.position.y !== y || group.rotation.y !== rotY;
    group.position.set(x, y, z);
    group.rotation.y = rotY;
    group.updateMatrixWorld(true);
    return moved;
  }

  private clear(group: Group) {
    for (const child of [...group.children]) {
      group.remove(child);
      disposeObject3D(child);
    }
  }

  private fill(group: Group, content: Object3D) {
    this.clear(group);
    group.add(content);
    shadowFlags([group]);
    group.updateMatrixWorld(true);
  }

  /** Run a download and use its result only if the piece is still the one that asked. */
  private later(uid: string, signature: string, work: Promise<Object3D | null>) {
    const task = work.then(content => {
      const entry = this.holders.get(uid);
      if (!content || !entry || entry.signature !== signature) return;
      this.fill(entry.group, content);
      this.changed();
    }).catch(error => console.warn('Model could not be loaded', error)).finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  private item(item: Item) {
    const { x: _, y: __, z: ___, rotY: ____, ...shape } = item;
    const signature = JSON.stringify(shape);
    const { entry, fresh } = this.entry(item.uid, signature);
    entry.group.userData.room = item.room;
    if (fresh) {
      const content = itemContent(item, this.surfaces);
      this.fill(entry.group, content);
      this.later(item.uid, signature, upgradeItem(item, content));
    }
    return this.place(entry.group, item.x, item.y ?? 0, item.z, item.rotY ?? 0) || fresh;
  }

  private piece(placed: PlacedPiece, piece: FurniturePiece) {
    const signature = placed.pieceId;
    const known = this.holders.get(placed.uid);
    const fresh = !known || known.signature !== signature || known.piece?.blueprint !== piece.blueprint;
    const { entry } = this.entry(placed.uid, signature, known && !fresh ? known.piece : piece);
    entry.group.userData.room = placed.room;
    if (fresh) {
      entry.piece = piece;
      this.clear(entry.group);
      this.later(placed.uid, signature, pieceContent(piece));
    }
    const y = piece.blueprint.mount === 'ceiling' ? CEILING_Y : 0;
    return this.place(entry.group, placed.x, y, placed.z, placed.rotY) || fresh;
  }
}
