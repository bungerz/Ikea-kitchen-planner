/* The 3D flat on screen: camera, drawing, tapping and dragging. It reads the store's
 * state and reports what the user does; it never changes the design itself. */
import {
  ACESFilmicToneMapping, AgXToneMapping, Box3, PCFSoftShadowMap, PerspectiveCamera, Plane, Raycaster, Scene, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer
} from 'three';
import type { Intersection, Material, Mesh, Object3D } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getItemFootprint, detectRoomAt } from '../../../core/floorplan.js';
import { StillRenderer } from '../../look/stillRenderer';
import { roomSurfaces } from '../../look/room';
import { asItem, clampToRoom, floorItems, problemAt, type Problem } from '../../store/place';
import type { Pose } from '../../store/commands';
import type { AppState, Item } from '../../store/types';
import { Flat } from './flat';
import { Lighting, type LightMode } from './lighting';
import { createCabinetMarker, createMarker } from './marker';
import { cameraFor, type ViewId } from './views';
import { zoneOf } from '../../look/zones';
import { frame, hidden, wellSeen } from './framing';

export type Pick =
  | { kind: 'furniture'; uid: string; room: string }
  | { kind: 'kitchen'; bay: string | null }
  | { kind: 'wall' | 'light' | 'floor'; room: string }
  | null;

export type Events = {
  pick(pick: Pick): void;
  move(uid: string, pose: Pose): void;
  /** The clearance problem of the selected piece, live while it is dragged. */
  problem(problem: Problem | null): void;
  status(status: { mode: LightMode; working: boolean }): void;
};

export async function createFlatView(host: HTMLElement, state: AppState, events: Events) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping ?? ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  host.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, .1, 560);
  // Registered before the orbit controls so that dragging a piece can pause them.
  const listeners = new AbortController();
  let onDown = (_: PointerEvent) => {};
  canvas.addEventListener('pointerdown', e => onDown(e), { capture: true, signal: listeners.signal });
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .12;
  controls.maxPolarAngle = Math.PI * .56;
  controls.minDistance = .85;
  controls.maxDistance = 40;

  const surfaces = await roomSurfaces();
  let current = state, selected: string | null = null, bay: string | null = null, view: ViewId = 'cuisine';
  let still: StillRenderer | undefined, changed = false;
  const redraw = () => still?.reset();
  // Pieces arrive one by one. Light them together, before the next frame.
  const flat = new Flat(scene, surfaces, () => {
    if (changed) return;
    changed = true;
    queueMicrotask(() => {
      changed = false;
      lighting.dress();
      lighting.schedule();
      mark();
      redraw();
    });
  });
  const marker = createMarker(), cabinet = createCabinetMarker();
  scene.add(marker.group, cabinet.group);
  const lighting = new Lighting(renderer, scene, flat, {
    helpers: [marker.group, cabinet.group], redraw: () => still?.syncSun(),
    status: () => events.status({ mode: lighting.mode, working: lighting.working })
  });
  const coarse = matchMedia('(pointer: coarse)').matches;
  still = new StillRenderer(renderer, scene, camera, flat.parts.sunLight, coarse ? 24 : 40);

  /* ---- State ---- */
  function sync(next: AppState) {
    current = next;
    lighting.setSun(next.prefs);
    flat.apply(next, lighting.evening);
    mark();
    redraw();
  }

  function shapeOf(uid: string): Item | undefined {
    const placed = current.design.placed.find(p => p.uid === uid);
    if (!placed) return current.design.items.find(i => i.uid === uid);
    const piece = current.project.pieces[placed.pieceId];
    return piece && asItem(placed, piece);
  }

  const hanging = (uid: string) => {
    const placed = current.design.placed.find(p => p.uid === uid);
    return !!placed && current.project.pieces[placed.pieceId]?.blueprint.mount === 'ceiling';
  };

  function mark(item = selected ? shapeOf(selected) : undefined) {
    cabinet.show(bay ? flat.parts.kitchenBuilder.boxes.get(bay) : undefined);
    if (!item) {
      marker.group.visible = false;
      events.problem(null);
      return;
    }
    const fp = getItemFootprint(item) as { w: number; d: number; offsetZ?: number };
    const rotY = item.rotY ?? 0, offset = fp.offsetZ ?? 0;
    const problem = hanging(item.uid) ? null
      : problemAt(item, floorItems(current.design, current.project.pieces));
    marker.show(item.x + Math.sin(rotY) * offset, item.z + Math.cos(rotY) * offset, fp.w, fp.d, rotY, !!problem);
    events.problem(problem);
  }

  /* ---- Camera ---- */
  let tween: { t: number; from: [Vector3, Vector3, number]; to: [Vector3, Vector3, number] } | null = null;
  const POLAR = Math.PI * .56;
  function move(to: { position: Vector3; target: Vector3; fov: number }, instant = false) {
    tween = {
      t: instant ? 1 : 0, from: [camera.position.clone(), controls.target.clone(), camera.fov],
      to: [to.position, to.target, to.fov]
    };
    settle(to.position);
    step(0);
  }
  /** Light the room the camera is in. From above, that is the living room. */
  function settle(at: Vector3) {
    if (at.y > 2.5) return lighting.setZone('living');
    const room = detectRoomAt(at.x, at.z) as { id: string } | null;
    if (room) lighting.setZone(zoneOf(room.id));
  }
  function goTo(next: ViewId, instant = false) {
    view = next;
    controls.maxPolarAngle = POLAR;
    move(cameraFor(view, camera.aspect), instant);
  }

  function boundsOf(uid: string): Box3 | null {
    const item = shapeOf(uid), holder = flat.holder(uid);
    if (!item || !holder) return null;
    const placed = current.design.placed.find(p => p.uid === uid);
    if (!placed) return new Box3().setFromObject(holder);
    // From the described size: the model itself may still be on its way.
    const [w, h, d] = current.project.pieces[placed.pieceId].blueprint.size;
    const c = Math.abs(Math.cos(placed.rotY)), s = Math.abs(Math.sin(placed.rotY));
    const half = new Vector3((w * c + d * s) / 2, 0, (w * s + d * c) / 2);
    const top = hanging(uid) ? holder.position.y : h;
    return new Box3(new Vector3(placed.x - half.x, top - h, placed.z - half.z), new Vector3(placed.x + half.x, top, placed.z + half.z));
  }

  /** Move the camera only if the piece is not already wholly in view. */
  function reveal(uid: string) {
    const item = shapeOf(uid), box = boundsOf(uid);
    if (!item || !box || box.isEmpty()) return;
    const { apartmentShell, kitchenBuilder } = flat.parts;
    const around = {
      walls: [apartmentShell.root, kitchenBuilder.root],
      others: [...current.design.items, ...current.design.placed]
        .filter(o => o.uid !== uid && o.room === item.room && (o as Item).kind !== 'rug')
        .flatMap(o => boundsOf(o.uid) ?? [])
    };
    // While the camera is moving, judge where it is going.
    const eye = camera.clone();
    if (tween) {
      eye.position.copy(tween.to[0]);
      eye.fov = tween.to[2];
      eye.lookAt(tween.to[1]);
    }
    const inside = eye.position.y < 2.35, room = detectRoomAt(eye.position.x, eye.position.z) as { id: string } | null;
    if ((!inside || !room || room.id === item.room || item.room === 'sejour') && wellSeen(eye, box, around)) return;
    const shot = frame(box, item.room, item.rotY ?? 0, hanging(uid), camera.aspect, around);
    controls.maxPolarAngle = shot.lookingUp ? Math.PI * .66 : POLAR;
    move(shot);
  }
  /** Turn to a kitchen cabinet when the middle of its front cannot be seen. */
  function revealBay(id: string) {
    const at = flat.parts.kitchenBuilder.boxes.get(id);
    if (!at) return;
    const side = Math.abs(Math.sin(at.rotY)) > .5;
    const centre = new Vector3(at.x + Math.sin(at.rotY) * .39, at.h / 2, at.z + Math.cos(at.rotY) * .39);
    const box = new Box3().setFromCenterAndSize(centre, new Vector3(side ? .04 : at.w, at.h, side ? at.w : .04));
    const walls = [flat.parts.apartmentShell.root, flat.parts.kitchenBuilder.root];
    camera.updateMatrixWorld();
    const seen = centre.clone().project(camera);
    if (seen.z < 1 && Math.abs(seen.x) < .95 && Math.abs(seen.y) < .95 && !hidden(camera.position, centre, walls)) return;
    controls.maxPolarAngle = POLAR;
    move(frame(box, 'sejour', at.rotY, false, camera.aspect, { walls, others: [] }));
  }
  function step(seconds: number) {
    if (!tween) return;
    tween.t = Math.min(1, tween.t + seconds / .5);
    const k = tween.t * tween.t * (3 - 2 * tween.t);
    camera.position.lerpVectors(tween.from[0], tween.to[0], k);
    controls.target.lerpVectors(tween.from[1], tween.to[1], k);
    camera.fov = tween.from[2] + (tween.to[2] - tween.from[2]) * k;
    camera.updateProjectionMatrix();
    controls.update();
    redraw();
    if (tween.t >= 1) tween = null;
  }
  controls.addEventListener('start', () => { tween = null; });
  controls.addEventListener('change', redraw);
  controls.addEventListener('end', () => settle(camera.position));

  /* ---- Picking ---- */
  const raycaster = new Raycaster(), ndc = new Vector2();
  const aim = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
  };
  const chain = (o: Object3D | null) => {
    const list: Object3D[] = [];
    for (; o; o = o.parent) list.push(o);
    return list;
  };

  function hit(e: PointerEvent): Pick {
    aim(e);
    const { apartmentShell, kitchenBuilder, movableGroup, fixturesGroup } = flat.parts;
    const roots = [movableGroup, fixturesGroup, kitchenBuilder.root, apartmentShell.root];
    const first = raycaster.intersectObjects(roots, true).find((h: Intersection) => {
      const material = (h.object as Mesh).material as Material | undefined;
      // Glass and curtains are seen through, but not a see-through lamp shade.
      return chain(h.object).every(o => o.visible)
        && (!material?.transparent || chain(h.object).some(o => o.userData.uid));
    });
    if (!first) return null;
    const up = chain(first.object);
    const holder = up.find(o => o.userData.uid);
    if (holder) return { kind: 'furniture', uid: holder.userData.uid, room: holder.userData.room };
    if (up.includes(kitchenBuilder.root)) return { kind: 'kitchen', bay: up.find(o => o.userData.bay)?.userData.bay ?? null };
    const lamp = up.find(o => o.parent === fixturesGroup);
    if (lamp) return { kind: 'light', room: lamp.userData.room };
    if (first.object.userData.paintRoom) return { kind: 'wall', room: first.object.userData.paintRoom };
    // Step back towards the camera so that a wall counts for the room in front of it.
    const inside = first.point.clone().addScaledVector(raycaster.ray.direction, -.15);
    const room = detectRoomAt(inside.x, inside.z) as { id: string } | null;
    if (!room) return null;
    return { kind: first.point.y < .05 ? 'floor' : 'wall', room: room.id };
  }

  /* ---- Tap and drag ---- */
  const floor = new Plane(new Vector3(0, 1, 0), 0), point = new Vector3();
  let press: { id: number; x: number; y: number; at: number; many: boolean } | null = null;
  let drag: { item: Item; start: Vector3; pose: Pose; moved: boolean } | null = null;

  onDown = e => {
    if (press) { press.many = true; return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Event times, not the clock: a slow frame between press and release must not lose a tap.
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, many: false };
    if (!selected) return;
    const target = hit(e), item = shapeOf(selected);
    if (!item || target?.kind !== 'furniture' || target.uid !== selected) return;
    // Drag on a level plane at the height that was touched.
    aim(e);
    const touched = raycaster.intersectObject(flat.holder(selected)!, true)[0];
    floor.constant = -(touched?.point.y ?? 0);
    if (!raycaster.ray.intersectPlane(floor, point)) return;
    drag = { item, start: point.clone(), pose: { x: item.x, z: item.z, rotY: item.rotY ?? 0 }, moved: false };
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
  };

  canvas.addEventListener('pointermove', e => {
    if (!press || press.id !== e.pointerId || !drag) return;
    if (!drag.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) return;
    aim(e);
    if (!raycaster.ray.intersectPlane(floor, point)) return;
    drag.moved = true;
    const at = clampToRoom(drag.item, drag.item.x + point.x - drag.start.x, drag.item.z + point.z - drag.start.z);
    drag.pose = { ...drag.pose, ...at };
    const holder = flat.holder(drag.item.uid)!;
    holder.position.x = at.x;
    holder.position.z = at.z;
    mark({ ...drag.item, ...at });
    redraw();
  }, { signal: listeners.signal });

  const release = (e: PointerEvent) => {
    if (!press || press.id !== e.pointerId) return;
    const tap = e.type === 'pointerup' && !press.many && e.timeStamp - press.at < 600
      && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8;
    press = null;
    controls.enabled = true;
    if (drag?.moved) {
      const { item, pose } = drag;
      drag = null;
      if (e.type === 'pointerup') events.move(item.uid, pose);
      else sync({ ...current });
      return;
    }
    drag = null;
    if (tap) events.pick(hit(e));
  };
  for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, release, { signal: listeners.signal });

  /* ---- Drawing ---- */
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2200 * 1300 / (w * h)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    still!.setSize(Math.floor(w * ratio), Math.floor(h * ratio));
  };
  const observer = new ResizeObserver(() => { resize(); if (!tween) redraw(); });

  sync(state);
  resize();
  goTo(view, true);
  observer.observe(host);

  let last = performance.now(), slow = 0, drew = false;
  renderer.setAnimationLoop(() => {
    const now = performance.now(), gap = now - last, seconds = Math.min(.1, gap / 1000);
    last = now;
    // On a slow machine, stop refining the still picture sooner so the page stays usable.
    if (drew) slow = gap > 150 ? Math.min(6, slow + 2) : Math.max(0, slow - 1);
    step(seconds);
    controls.update();
    lighting.setOutside(camera.position.y > 5);
    const inside = current.prefs.ceilings && camera.position.y < 2.5;
    const { ceilingGroup } = flat.parts.apartmentShell;
    if (ceilingGroup.visible !== inside) {
      ceilingGroup.visible = inside;
      flat.exterior.setUpperFloorsVisible(inside);
      redraw();
    }
    drew = (slow < 4 || still!.frame < 8) && still!.render();
    host.dataset.frame = String(still!.frame);
    host.dataset.light = lighting.working ? 'working' : lighting.mode;
  });

  return {
    sync,
    select(uid: string | null) {
      if (uid === selected) return;
      selected = uid;
      mark();
      redraw();
    },
    /** Outline one kitchen cabinet. */
    selectBay(id: string | null) {
      if (id === bay) return;
      bay = id;
      mark();
      redraw();
    },
    goTo,
    reveal,
    revealBay,
    /** A small picture of what is on screen, without the selection outline. */
    snapshot(width = 480, height = 300) {
      const outlined = marker.group.visible || cabinet.group.visible, before = [marker.group.visible, cabinet.group.visible];
      marker.group.visible = cabinet.group.visible = false;
      if (outlined) redraw();
      if (!still!.frame) still!.render();
      // Drawn again just before reading: the browser may already have cleared the canvas.
      still!.show();
      const small = document.createElement('canvas');
      small.width = width;
      small.height = height;
      const scale = Math.min(canvas.width / width, canvas.height / height);
      const w = width * scale, h = height * scale;
      small.getContext('2d')!.drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, 0, 0, width, height);
      [marker.group.visible, cabinet.group.visible] = before;
      if (outlined) redraw();
      return small.toDataURL('image/jpeg', .82);
    },
    /** The floor direction that an arrow key points to on screen. */
    screenAxis(key: string) {
      const forward = controls.target.clone().sub(camera.position);
      const [x, z] = Math.abs(forward.x) > Math.abs(forward.z) ? [Math.sign(forward.x), 0] : [0, Math.sign(forward.z) || -1];
      return { ArrowUp: { x, z }, ArrowDown: { x: -x, z: -z }, ArrowRight: { x: -z, z: x }, ArrowLeft: { x: z, z: -x } }[key];
    },
    /** Where a piece is on screen, for the browser checks. */
    screenPoint(uid: string) {
      const holder = flat.holder(uid);
      if (!holder) return null;
      const r = canvas.getBoundingClientRect();
      const box = shapeOf(uid);
      for (const lift of [.35, .5, .2, .02, .8, 1.3]) {
        const p = new Vector3(holder.position.x, holder.position.y ? 1.45 : lift, holder.position.z).project(camera);
        const at = { clientX: r.left + (p.x + 1) / 2 * r.width, clientY: r.top + (1 - p.y) / 2 * r.height };
        if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || !box) continue;
        const found = hit(at as PointerEvent);
        if (found?.kind === 'furniture' && found.uid === uid) return { x: at.clientX, y: at.clientY };
      }
      return null;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      listeners.abort();
      controls.dispose();
      lighting.dispose();
      renderer.dispose();
      canvas.remove();
    }
  };
}
export type FlatView = Awaited<ReturnType<typeof createFlatView>>;
