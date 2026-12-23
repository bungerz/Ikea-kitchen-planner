import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { cabinetFront, cabinetPull, worktopGeometry } from './kitchenGeometry.js';
import { DOORS, COUNTERTOPS } from '../catalogs/materials.js';
import { getCountertopPbrTextures, getBacksplashPbrTextures, getWoodPbrTextures } from './textures.js';
import { clearGroupAndDispose } from '../core/dispose.js';
import { IKEA_LAYOUT, ROWS, ROW_IDS, SHAFT, isTall, spotsOf } from '../next/kitchen/layout.ts';

/* =========================================================================
 * IKEA METOD U-KITCHEN BUILDER
 * Draws the cabinets described by next/kitchen/layout.ts. Positions follow the
 * IKEA plan (18/05/2026) and TMA #5, #6, #7.
 * ========================================================================= */

const NORTH_Z = 3.13;
const EAST_X = 5.48;
const PEN_Z = 5.38; // Kitchen face of the half-wall
const PLINTH_H = 0.08;
const CAB_TOP = 0.88;
const WALL_BOT = 1.48;
const TALL_TOP = 2.48; // 240 cm frames on 8 cm legs, 2 cm under the ceiling
const FRONT = 0.61; // From the wall to the middle of a base front
const HALF_WALL_Z = 5.42;
const HALF_WALL_H = 1.20;
const HALF_WALL_LEN = 2.50;
const CEIL_Y = 2.50;
const JOINT = 0.0025;
const SINK = { d: 0.40 };
const HOB = { w: 0.56, d: 0.48 };
const sinkWidth = bay => bay.b - bay.a - 0.10;

const FRAMES = {
  north: { x: 0, z: NORTH_Z, rotY: 0 },
  east: { x: EAST_X, z: 0, rotY: -Math.PI / 2 },
  peninsula: { x: 0, z: PEN_Z, rotY: Math.PI }
};
const worldOf = (row, v, d) => row === 'north' ? { x: v, z: NORTH_Z + d }
  : row === 'east' ? { x: EAST_X - d, z: v } : { x: -v, z: PEN_Z - d };

export class KitchenBuilder {
  constructor(scene, initialState) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'ikea-metod-kitchen';
    scene.add(this.root);

    this.frontSpecs = [];
    this.structure = new THREE.Group();
    this.frontsGroup = new THREE.Group();
    this.countertopGroup = new THREE.Group();
    this.claustraGroup = new THREE.Group();
    this.root.add(this.structure, this.frontsGroup, this.countertopGroup, this.claustraGroup);

    // Dynamic materials updated live on door / countertop / hardware / backsplash switch
    this.doorMat = new THREE.MeshPhysicalMaterial({ color: '#B2A593', roughness: 0.82, metalness: 0.0, envMapIntensity: 0.28 });
    this.doorGripMat = new THREE.MeshStandardMaterial({ color: '#7D7366', roughness: 0.44, metalness: 0.46 });
    this.plinthMat = new THREE.MeshStandardMaterial({ color: '#A19584', roughness: 0.86 });
    this.hardwareMat = new THREE.MeshStandardMaterial({ color: '#1E1F22', roughness: 0.34, metalness: 0.65 });
    this.faucetMat = new THREE.MeshStandardMaterial({ color: '#1E1F22', roughness: 0.34, metalness: 0.65 });
    this.countertopMat = new THREE.MeshStandardMaterial({ color: '#F6F6F4', roughness: 0.44, metalness: 0.01 });
    this.backsplashMat = new THREE.MeshStandardMaterial({ color: '#F7F7F5', roughness: 0.82 });
    this.underCabLedMat = new THREE.MeshStandardMaterial({
      color: '#FFF6E6',
      emissive: '#FFD08E',
      emissiveIntensity: 0.85,
      roughness: 0.2
    });

    this.currentState = {
      doorId: 'havstorp-beige',
      countertopId: 'ekbacken-blanc',
      backsplash: 'white',
      hardware: 'black',
      claustraHeight: 'half',
      claustraFinish: 'oak'
    };

    // METOD cabinet frames and exposed sides are white, whatever the fronts.
    this.carcassMat = new THREE.MeshStandardMaterial({ color: '#F4F3EF', roughness: 0.62 });
    this.whiteMat = new THREE.MeshStandardMaterial({ color: '#F6F6F3', roughness: 0.90 });
    this.revealDark = new THREE.MeshStandardMaterial({ color: '#38332E', roughness: 0.94 });
    this.glassBlack = new THREE.MeshStandardMaterial({ color: '#141517', roughness: 0.14, metalness: 0.35 });
    this.steelMat = new THREE.MeshStandardMaterial({ color: '#C5C9CE', roughness: 0.28, metalness: 0.82 });
    this.fridgeMat = new THREE.MeshStandardMaterial({ color: '#D4D6D8', roughness: 0.32, metalness: 0.55 });
    this.sinkMat = new THREE.MeshStandardMaterial({ color: '#AEB4BA', roughness: 0.24, metalness: 0.88 });
    this.sinkDarkMat = new THREE.MeshStandardMaterial({ color: '#7D848B', roughness: 0.30, metalness: 0.85 });
    this.ringMat = new THREE.MeshStandardMaterial({ color: '#6E7278', roughness: 0.4 }); // Printed zones, not lights

    this.applyAll(initialState || this.currentState);
  }

  _regFront(spec) {
    // All movable fronts use the same reveal, shared by adjacent modules.
    if (spec.kind !== 'cover' && spec.kind !== 'filler') {
      spec.w -= JOINT;
      spec.h -= JOINT;
    }
    this.frontSpecs.push(spec);
  }

  /** Rebuild every cabinet from the layout. Does nothing when it is already shown. */
  applyLayout(layout = IKEA_LAYOUT) {
    if (layout === this.layout) return;
    this.layout = layout;
    clearGroupAndDispose(this.structure);
    this.frontSpecs = [];
    this.boxes = new Map();
    this.worktops = [];

    const { carcassMat, steelMat, glassBlack, revealDark } = this;
    const rows = {};
    for (const [id, row] of Object.entries(FRAMES)) {
      rows[id] = new THREE.Group();
      rows[id].position.set(row.x, 0, row.z);
      rows[id].rotation.y = row.rotY;
      this.structure.add(rows[id]);
    }
    // Along a row: v runs to the right of someone facing it, d comes out from the wall.
    const block = (row, [v0, v1], [y0, y1], [d0, d1], material, bay) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(v1 - v0, y1 - y0, d1 - d0), material);
      m.position.set((v0 + v1) / 2, (y0 + y1) / 2, (d0 + d1) / 2);
      m.castShadow = m.receiveShadow = true;
      m.userData.bay = bay;
      rows[row].add(m);
      return m;
    };
    const front = (row, [v0, v1], [y0, y1], d, kind, gripEdge, handle, bay) => {
      const at = worldOf(row, (v0 + v1) / 2, d);
      this._regFront({ w: v1 - v0, h: y1 - y0, ...at, y: (y0 + y1) / 2, rotY: FRAMES[row].rotY, kind, gripEdge, handle, bay });
    };
    const top = { dir: 'h', oy: 0.04 }, deep = { dir: 'h', oy: 0.13 };
    const drawer = (row, span, y, handle, bay) => front(row, span, y, FRONT, 'drawer', 'top', handle, bay);
    const threeDrawers = (row, span, bay) => {
      drawer(row, span, [0.68, CAB_TOP], top, bay);
      drawer(row, span, [0.48, 0.68], top, bay);
      drawer(row, span, [PLINTH_H, 0.48], deep, bay);
    };
    const twoDrawers = (row, span, bay) => {
      drawer(row, span, [0.48, CAB_TOP], deep, bay);
      drawer(row, span, [PLINTH_H, 0.48], deep, bay);
    };
    // Wide cabinets get two doors that meet in the middle.
    const doors = (row, [v0, v1], y, d, kind, gripEdge, oy, bay, left) => {
      const w = v1 - v0, mid = (v0 + v1) / 2;
      const pull = (width, side) => ({ dir: 'v', len: 0.14, ox: side * (width / 2 - Math.min(0.06, width * 0.3)), oy });
      if (w > 0.65) {
        front(row, [v0, mid], y, d, kind, gripEdge, pull(w / 2, 1), bay);
        front(row, [mid, v1], y, d, kind, gripEdge, pull(w / 2, -1), bay);
      } else front(row, [v0, v1], y, d, kind, gripEdge, pull(w, left ? -1 : 1), bay);
    };
    // Beside the fridge the panel is a visible end down to the floor.
    const sideOf = tall => tall.kind === 'fridge' ? [0, CAB_TOP] : [PLINTH_H, TALL_TOP];
    const wallUnit = (row, span, height, bay, left) => {
      const h = height / 100, bottom = h < 1 ? WALL_BOT : row === 'east' ? WALL_BOT - 0.02 : WALL_BOT;
      block(row, span, [bottom, bottom + h], [0, 0.37], carcassMat, bay);
      doors(row, span, [bottom, bottom + h], 0.38, 'wallDoor', 'bottom', -h / 2 + 0.14, bay, left);
      const led = block(row, [span[0] + 0.02, span[1] - 0.02], [bottom - 0.011, bottom - 0.001], [0.15, 0.168], this.underCabLedMat, bay);
      led.castShadow = false;
    };

    /* ---- The service duct in the corner. Part of the building, never a cupboard. ---- */
    const duct = new THREE.Mesh(new THREE.BoxGeometry(SHAFT.maxX - SHAFT.minX, CEIL_Y, SHAFT.maxZ - SHAFT.minZ), this.whiteMat);
    duct.name = 'service-duct';
    duct.position.set((SHAFT.minX + SHAFT.maxX) / 2, CEIL_Y / 2, (SHAFT.minZ + SHAFT.maxZ) / 2);
    duct.castShadow = duct.receiveShadow = true;
    this.structure.add(duct);

    /* ---- Half-wall separating kitchen and séjour (TMA #5, 250 × 120 cm) ---- */
    const halfWall = new THREE.Mesh(new THREE.BoxGeometry(HALF_WALL_LEN, HALF_WALL_H, 0.08), this.whiteMat);
    halfWall.name = 'half-wall';
    halfWall.position.set(EAST_X - HALF_WALL_LEN / 2, HALF_WALL_H / 2, HALF_WALL_Z);
    halfWall.castShadow = halfWall.receiveShadow = true;
    this.structure.add(halfWall);

    /* ---- Cabinets ---- */
    this.appliances = new THREE.Group();
    this.appliances.name = 'worktop-appliances';
    this.structure.add(this.appliances);
    const standing = {};
    for (const row of ROW_IDS) {
      const spots = standing[row] = spotsOf(layout, row);
      spots.forEach((bay, i) => {
        const span = [bay.a, bay.b], { id, kind } = bay, tall = isTall(bay);
        const next = spots[i + 1], previous = spots[i - 1];
        const height = kind === 'fridge' ? 1.86 : tall ? TALL_TOP : bay.wall ? 2.48 : CAB_TOP;
        this.boxes.set(id, { ...worldOf(row, (bay.a + bay.b) / 2, 0.31), w: bay.b - bay.a, h: height, d: 0.64, rotY: FRAMES[row].rotY });

        if (kind === 'fridge') {
          block(row, [bay.a + 0.005, bay.b - 0.005], [0, 1.86], [0.01, 0.61], this.fridgeMat, id);
          block(row, [bay.a + 0.0025, bay.b - 0.0025], [0.676, 0.684], [0.605, 0.615], revealDark, id);
        } else if (kind === 'sink') {
          // Open down to the underside of the bowl: a solid block would cover the drain.
          block(row, span, [PLINTH_H, PLINTH_H + 0.018], [0, 0.58], carcassMat, id);
          block(row, span, [PLINTH_H, CAB_TOP], [0, 0.018], carcassMat, id);
          block(row, [bay.a, bay.a + 0.018], [PLINTH_H, CAB_TOP], [0, 0.60], carcassMat, id);
          block(row, [bay.b - 0.018, bay.b], [PLINTH_H, CAB_TOP], [0, 0.60], carcassMat, id);
          block(row, span, [PLINTH_H, CAB_TOP], [0.588, 0.60], carcassMat, id);
        } else {
          const y1 = tall ? TALL_TOP : kind === 'hob' ? CAB_TOP - 0.05 : CAB_TOP;
          block(row, span, [PLINTH_H, y1], [0, 0.60], carcassMat, id);
        }

        if (kind === 'drawers' || kind === 'hob' || kind === 'oven') threeDrawers(row, span, id);
        if (kind === 'pans' || kind === 'sink') twoDrawers(row, span, id);
        if (kind === 'doors') doors(row, span, [PLINTH_H, CAB_TOP], FRONT, 'door', 'top', 0.24, id, i % 2);
        if (kind === 'pullout' || kind === 'dishwasher') {
          front(row, span, [PLINTH_H, CAB_TOP], FRONT, 'door', 'top', { dir: 'h', len: Math.min(0.15, bay.b - bay.a - 0.06), oy: 0.33 }, id);
        }
        if (kind === 'larder') {
          doors(row, span, [PLINTH_H, WALL_BOT], FRONT, 'door', 'none', 0.35, id);
          doors(row, span, [WALL_BOT, TALL_TOP], FRONT, 'wallDoor', 'bottom', -0.36, id);
        }
        if (kind === 'oven') {
          const mid = (bay.a + bay.b) / 2;
          block(row, span, [CAB_TOP, 0.904], [0.59, 0.604], carcassMat, id);
          block(row, [mid - 0.2925, mid + 0.2925], [0.905, 1.475], [0.595, 0.62], glassBlack, id);
          block(row, [mid - 0.23, mid + 0.23], [1.371, 1.389], [0.62, 0.652], steelMat, id);
          doors(row, span, [WALL_BOT, TALL_TOP], FRONT, 'wallDoor', 'bottom', -0.36, id, true);
        }
        if (bay.wall) wallUnit(row, span, bay.wall, id, i % 2);
        // Cover panels close the side of a cabinet next to a tall unit or the fridge.
        if (!tall && next && isTall(next)) block(row, [bay.b, bay.b + 0.0115], sideOf(next), [0, 0.60], carcassMat, id);
        if (!tall && previous && isTall(previous)) block(row, [bay.a - 0.0115, bay.a], sideOf(previous), [0, 0.60], carcassMat, id);
        if (kind === 'sink') this._addSink(bay, row, [previous, next].map(b => !!b && !isTall(b)));
        if (kind === 'hob') this._addHob(bay, row);
      });
    }

    // The 63 mm beside the duct, closed to the full height.
    const ductSide = SHAFT.minX;
    const north = standing.north, last = north.at(-1);
    if (last) {
      front('north', [last.b, ductSide], [PLINTH_H, isTall(last) ? TALL_TOP : CAB_TOP], 0.60, 'filler', 'none', null, last.id);
    }

    /* ---- Corner cabinet between the hob wall and the half-wall ---- */
    const eastFrom = SHAFT.maxZ, eastEnd = standing.east.at(-1)?.b ?? ROWS.east.from;
    const kitchenSide = PEN_Z - 0.62, corner = [ROWS.peninsula.from - 0.655, ROWS.peninsula.from];
    const penEnd = standing.peninsula.at(-1)?.b ?? ROWS.peninsula.from;
    block('east', [eastFrom, ROWS.east.from], [0, CAB_TOP], [0, 0.61], carcassMat);
    block('east', [eastEnd, PEN_Z], [PLINTH_H, CAB_TOP - 0.001], [0, 0.59], carcassMat, 'corner');
    block('peninsula', corner, [PLINTH_H, CAB_TOP - 0.001], [0, 0.60], carcassMat, 'corner');
    front('peninsula', [ROWS.peninsula.from - 0.60, ROWS.peninsula.from], [PLINTH_H, CAB_TOP], FRONT, 'door', 'top',
      { dir: 'v', len: 0.14, ox: 0.24, oy: 0.24 }, 'corner');
    front('peninsula', [corner[0], ROWS.peninsula.from - 0.60], [PLINTH_H, CAB_TOP], 0.605, 'filler', 'none', null, 'corner');
    front('east', [eastEnd, kitchenSide], [PLINTH_H, CAB_TOP], 0.605, 'filler', 'none', null, 'corner');
    this.boxes.set('corner', { x: EAST_X - 0.63, z: PEN_Z - 0.32, w: 1.27, h: CAB_TOP, d: 0.64, rotY: 0 });
    const cornerFrom = ROWS.east.to + 0.002;
    if (layout.cornerWall) {
      wallUnit('east', [cornerFrom, cornerFrom + 0.60], layout.cornerWall, 'corner', true);
      const bottom = layout.cornerWall < 100 ? WALL_BOT : WALL_BOT - 0.02;
      block('east', [cornerFrom + 0.60, PEN_Z], [bottom, bottom + layout.cornerWall / 100], [0, 0.375], carcassMat, 'corner');
    }
    // The visible end of the half-wall side.
    block('peninsula', [penEnd, penEnd + 0.024], [0, CAB_TOP], [0, 0.62], carcassMat);

    /* ---- Plinths, worktops and splashbacks follow the cabinets ---- */
    const plinth = (row, span) => span[1] > span[0] && block(row, span, [0, PLINTH_H], [0.53, 0.55], this.plinthMat);
    const runs = keep => north.reduce((found, bay) => {
      const run = found.at(-1);
      if (!keep(bay)) return found;
      if (run && bay.a - run[1] < 0.02) run[1] = bay.b;
      else found.push([bay.a, bay.b]);
      return found;
    }, []);
    for (const run of runs(b => b.kind !== 'fridge')) plinth('north', [run[0], run[1] === last.b ? ductSide : run[1]]);
    plinth('east', [eastFrom, PEN_Z - 0.55]);
    plinth('peninsula', [0.55 - EAST_X, penEnd]);

    const holes = row => standing[row].flatMap(bay => bay.kind === 'sink' ? [this._hole(bay, row, SINK.d)]
      : bay.kind === 'hob' ? [this._hole(bay, row, HOB.d)] : []);
    const splash = (row, [v0, v1]) => {
      const geometry = new THREE.PlaneGeometry(v1 - v0, 0.60);
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (v1 - v0) / 1.82);
      const m = new THREE.Mesh(geometry, this.backsplashMat);
      m.position.set((v0 + v1) / 2, 1.19, 0.012);
      m.receiveShadow = true;
      rows[row].add(m);
    };
    for (const run of runs(b => !isTall(b))) {
      const end = run[1] === last.b ? ductSide : run[1];
      const span = [run[0] - 0.012, end + (end === ductSide ? 0 : 0.012)];
      this.worktops.push({ name: 'worktop-north', w: span[1] - span[0], d: 0.635, x: (span[0] + span[1]) / 2, z: NORTH_Z + 0.318,
        holes: holes('north').filter(h => h.x > span[0] && h.x < span[1]) });
      splash('north', span);
    }
    const seam = PEN_Z - 0.635;
    this.worktops.push({ name: 'worktop-east', w: 0.635, d: seam - eastFrom, x: EAST_X - 0.318, z: (eastFrom + seam) / 2, holes: holes('east') });
    const penWidth = EAST_X + penEnd + 0.026;
    this.worktops.push({ name: 'worktop-peninsula', w: penWidth, d: 0.635, x: EAST_X - penWidth / 2, z: PEN_Z - 0.3175, holes: [] });
    splash('east', [eastFrom, PEN_Z]);

    this.structure.traverse(obj => {
      if (obj.isMesh) obj.userData.clickableKitchen = true;
    });
  }

  /** The opening in the worktop, in world axes. `d` and `w` are given for someone facing the row. */
  _hole(bay, row, depth) {
    const at = worldOf(row, (bay.a + bay.b) / 2, 0.31), w = bay.kind === 'sink' ? sinkWidth(bay) : HOB.w;
    return row === 'east' ? { ...at, w: depth, d: w } : { ...at, w, d: depth };
  }

  _onWorktop(bay, row) {
    const group = new THREE.Group(), { x, z } = worldOf(row, (bay.a + bay.b) / 2, 0.31);
    group.position.set(x, 0, z);
    group.rotation.y = FRAMES[row].rotY;
    group.userData.bay = bay.id;
    this.appliances.add(group);
    const add = (geometry, material, px, py, pz, name = '') => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(px, py, pz);
      m.name = name;
      m.userData.bay = bay.id;
      group.add(m);
      return m;
    };
    return { add, box: (w, h, d, ...rest) => add(new THREE.BoxGeometry(w, h, d), ...rest) };
  }

  _addSink(bay, row, [freeLeft, freeRight]) {
    const { add, box } = this._onWorktop(bay, row), { steelMat, sinkMat, sinkDarkMat, faucetMat } = this;
    const w = sinkWidth(bay), { d } = SINK, depth = 0.18, wall = 0.012;
    box(w + 0.04, 0.008, 0.02, steelMat, 0, 0.004, -d / 2 - 0.01);
    box(w + 0.04, 0.008, 0.02, steelMat, 0, 0.004, d / 2 + 0.01, 'sink-rim');
    box(0.02, 0.008, d, steelMat, -w / 2 - 0.01, 0.004, 0);
    box(0.02, 0.008, d, steelMat, w / 2 + 0.01, 0.004, 0);
    box(w, wall, d, sinkDarkMat, 0, -depth, 0, 'sink-bottom');
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.008, 16), steelMat, 0, -depth + 0.008, 0, 'sink-drain');
    box(w, depth, wall, sinkMat, 0, -depth / 2, -d / 2);
    box(w, depth, wall, sinkMat, 0, -depth / 2, d / 2);
    box(wall, depth, d, sinkMat, -w / 2, -depth / 2, 0);
    box(wall, depth, d, sinkMat, w / 2, -depth / 2, 0);
    // The drainer lies over the neighbouring base cabinet, as on the IKEA plan.
    const side = freeLeft ? -1 : freeRight ? 1 : 0;
    if (side) {
      const cx = side * (w / 2 + 0.19);
      box(0.34, 0.005, d + 0.04, steelMat, cx, 0.0025, 0);
      for (let i = 0; i < 7; i++) box(0.29, 0.004, 0.008, sinkMat, cx, 0.006, (i - 3) * 0.05);
    }
    // Gooseneck faucet
    const back = -0.245;
    add(new THREE.CylinderGeometry(0.022, 0.026, 0.04, 14), faucetMat, 0, 0.020, back);
    add(new THREE.CylinderGeometry(0.011, 0.012, 0.26, 12), faucetMat, 0, 0.15, back);
    add(new THREE.TorusGeometry(0.088, 0.011, 10, 20, Math.PI), faucetMat, 0, 0.28, back + 0.088).rotation.y = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.011, 0.014, 0.048, 12), faucetMat, 0, 0.256, back + 0.176);
    add(new RoundedBoxGeometry(0.064, 0.008, 0.014, 1, 0.003), faucetMat, 0.03, 0.057, back);
  }

  _addHob(bay, row) {
    const { add, box } = this._onWorktop(bay, row);
    add(new RoundedBoxGeometry(HOB.w + 0.02, 0.010, HOB.d + 0.02, 2, 0.003), this.glassBlack, 0, 0.005, 0, 'hob-glass');
    box(HOB.w - 0.004, 0.045, HOB.d - 0.004, this.revealDark, 0, -0.0225, 0);
    for (const [x, z] of [[-0.14, -0.12], [-0.14, 0.11], [0.14, -0.12], [0.14, 0.11]]) {
      add(new THREE.RingGeometry(0.068, 0.074, 24), this.ringMat, x, 0.0105, z).rotation.x = -Math.PI / 2;
    }
  }

  _rebuildFronts(doorDef) {
    clearGroupAndDispose(this.frontsGroup);
    const thick = (doorDef.thicknessMm || 16) / 1000;
    const p = doorDef.profile;

    for (const s of this.frontSpecs) {
      const g = new THREE.Group();
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = s.rotY;
      g.userData.bay = s.bay;

      const slabGeo = cabinetFront(s, p, thick);
      const slab = new THREE.Mesh(slabGeo, s.kind === 'cover' ? this.carcassMat : this.doorMat);
      slab.castShadow = true;
      slab.receiveShadow = true;
      slab.userData.clickableKitchen = true;
      g.add(slab);

      if (p === 'upplov' && s.gripEdge !== 'none') {
        const gy = s.gripEdge === 'top' ? s.h / 2 - 0.008 : -s.h / 2 + 0.008;
        const grip = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.004, 0.014, thick + 0.004), this.doorGripMat);
        grip.position.set(0, gy, 0.002);
        g.add(grip);
      }

      // External handles (automatically hidden for integrated handle doors like UPPLÖV / VOXTORP)
      if (s.handle && !doorDef.integratedHandle) {
        const hLen = s.handle.len || 0.15;
        const bar = new THREE.Mesh(cabinetPull(hLen, s.handle.dir === 'h'), this.hardwareMat);
        bar.position.set(s.handle.ox || 0, s.handle.oy || 0, thick / 2);
        bar.userData.clickableKitchen = true;
        g.add(bar);
      }

      this.frontsGroup.add(g);
    }
  }

  _rebuildCountertops(ctDef) {
    clearGroupAndDispose(this.countertopGroup);
    const t = (ctDef.thicknessCm || 2.8) / 100;
    this.appliances.position.y = CAB_TOP + t;
    for (const { name, w, d, x, z, holes } of this.worktops) {
      const m = new THREE.Mesh(worktopGeometry(w, d, t, x, z, holes), this.countertopMat);
      m.name = name;
      m.position.set(x, CAB_TOP, z);
      m.castShadow = m.receiveShadow = true;
      m.userData.clickableKitchen = true;
      this.countertopGroup.add(m);
    }
  }

  _rebuildClaustra(heightMode, finishKey) {
    clearGroupAndDispose(this.claustraGroup);
    if (heightMode === 'off') return;

    const woodTex = (finishKey === 'oak' || finishKey === 'walnut') ? getWoodPbrTextures(finishKey, 1, 2) : null;
    const finMap = {
      oak:    { map: woodTex?.map, normalMap: woodTex?.normalMap, roughnessMap: woodTex?.roughnessMap, color: '#FFFFFF', roughness: 1.0 },
      walnut: { map: woodTex?.map, normalMap: woodTex?.normalMap, roughnessMap: woodTex?.roughnessMap, color: '#FFFFFF', roughness: 1.0 },
      black:  { map: null, normalMap: null, roughnessMap: null, color: '#222326', roughness: 0.52 },
      white:  { map: null, normalMap: null, roughnessMap: null, color: '#F6F6F3', roughness: 0.78 }
    };
    const f = finMap[finishKey] || finMap.oak;
    const mat = new THREE.MeshStandardMaterial({
      map: f.map,
      normalMap: f.normalMap,
      roughnessMap: f.roughnessMap,
      color: f.color,
      roughness: f.roughness
    });

    const cH = heightMode === 'full' ? (CEIL_Y - HALF_WALL_H) : 0.72;
    const startX = EAST_X - HALF_WALL_LEN + 0.08;
    const endX = EAST_X - 0.42;
    const span = endX - startX;
    const slatCount = Math.floor(span / 0.085);

    const botRail = new THREE.Mesh(new RoundedBoxGeometry(span, 0.032, 0.065, 2, 0.003), mat);
    botRail.position.set((startX + endX) / 2, HALF_WALL_H + 0.016, HALF_WALL_Z);
    const topRail = new THREE.Mesh(new RoundedBoxGeometry(span, 0.032, 0.065, 2, 0.003), mat);
    topRail.position.set((startX + endX) / 2, HALF_WALL_H + cH - 0.016, HALF_WALL_Z);
    this.claustraGroup.add(botRail, topRail);

    // Instanced vertical architectural slats (1 draw call instead of ~25!)
    const slatGeo = new RoundedBoxGeometry(0.032, cH - 0.03, 0.062, 2, 0.003);
    const inst = new THREE.InstancedMesh(slatGeo, mat, slatCount + 1);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.userData.clickableKitchen = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i <= slatCount; i++) {
      const sx = startX + (span * i) / slatCount;
      dummy.position.set(sx, HALF_WALL_H + cH / 2, HALF_WALL_Z);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.claustraGroup.add(inst);
  }

  applyDoor(doorId) {
    const def = DOORS.find(d => d.id === doorId) || DOORS[2];
    this.currentState.doorId = def.id;
    this.doorMat.color.set(def.hex);
    this.doorMat.roughness = def.materialParams.roughness;
    this.doorMat.clearcoat = def.materialParams.clearcoat;
    this.doorMat.clearcoatRoughness = def.materialParams.clearcoatRoughness;
    this.doorMat.envMapIntensity = def.materialParams.envMapIntensity;
    this.doorMat.needsUpdate = true;

    this.plinthMat.color.set(def.plinthHex || def.hex);
    if (def.gripHex) this.doorGripMat.color.set(def.gripHex);

    this._rebuildFronts(def);
  }

  applyCountertop(ctId) {
    const def = COUNTERTOPS.find(c => c.id === ctId) || COUNTERTOPS[4];
    this.currentState.countertopId = def.id;
    const pbr = getCountertopPbrTextures(def);
    this.countertopMat.map = pbr.map;
    this.countertopMat.normalMap = pbr.normalMap || null;
    this.countertopMat.normalScale = new THREE.Vector2(0.32, 0.32);
    this.countertopMat.roughnessMap = pbr.roughnessMap || null;
    this.countertopMat.color.set('#FFFFFF');
    this.countertopMat.roughness = pbr.roughnessMap ? 1.0 : def.roughness;
    this.countertopMat.metalness = def.metalness;
    this.countertopMat.needsUpdate = true;
    this._rebuildCountertops(def);
    if (this.currentState.backsplash === 'matching') this.applyBacksplash('matching');
  }

  applyBacksplash(mode) {
    this.currentState.backsplash = mode;
    if (mode === 'matching') {
      const ctDef = COUNTERTOPS.find(c => c.id === this.currentState.countertopId) || COUNTERTOPS[4];
      const pbr = getCountertopPbrTextures(ctDef);
      this.backsplashMat.map = pbr.map;
      this.backsplashMat.normalMap = pbr.normalMap || null;
      this.backsplashMat.roughness = ctDef.roughness;
    } else {
      const pbr = getBacksplashPbrTextures(mode);
      this.backsplashMat.map = pbr.map;
      this.backsplashMat.normalMap = pbr.normalMap || null;
      this.backsplashMat.normalScale = new THREE.Vector2(0.5, 0.5);
      this.backsplashMat.roughness = mode === 'subway' ? 0.32 : 0.85;
    }
    this.backsplashMat.color.set('#FFFFFF');
    this.backsplashMat.needsUpdate = true;
  }

  applyHardware(mode) {
    this.currentState.hardware = mode;
    const cfg = {
      black: { color: '#1E1F22', roughness: 0.34, metalness: 0.65 },
      brass: { color: '#C8A156', roughness: 0.24, metalness: 0.90 },
      steel: { color: '#CFD4D9', roughness: 0.18, metalness: 0.92 }
    }[mode] || { color: '#1E1F22', roughness: 0.34, metalness: 0.65 };
    this.hardwareMat.color.set(cfg.color);
    this.hardwareMat.roughness = cfg.roughness;
    this.hardwareMat.metalness = cfg.metalness;
    this.faucetMat.color.set(cfg.color);
    this.faucetMat.roughness = cfg.roughness;
    this.faucetMat.metalness = cfg.metalness;
  }

  applyClaustra(heightMode, finishKey) {
    this.currentState.claustraHeight = heightMode;
    this.currentState.claustraFinish = finishKey;
    this._rebuildClaustra(heightMode, finishKey);
  }

  applyAll(st) {
    this.applyLayout(st.layout);
    this.applyDoor(st.doorId);
    this.applyCountertop(st.countertopId);
    this.applyBacksplash(st.backsplash);
    this.applyHardware(st.hardware);
    this.applyClaustra(st.claustraHeight, st.claustraFinish);
  }
}
