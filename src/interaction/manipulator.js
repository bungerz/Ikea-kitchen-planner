import * as THREE from 'three';
import {
  getItemFootprint,
  detectRoomAt,
  getFootprintBounds
} from '../core/floorplan.js';
import { TOOL_MODES, resolvePointerAction } from '../core/toolModes.js';
import { clearGroupAndDispose } from '../core/dispose.js';
import { selectionEnvelope, translateSelection, rotateSelection } from './selection.js';
import { attachObjectList } from './selectionControls.js';

/* =========================================================================
 * MODE-AWARE DIRECT 3D FURNITURE MANIPULATOR & PAINT BRUSH PICKER
 * - Navigate mode (Default): Left-drag ALWAYS orbits! Short click inspects.
 * - Arrange mode: Left-drag moves furniture (+ wall snap, 3D cm arrows,
 *   drag-to-rotate knob); right-drag or empty left-drag orbits!
 * - Paint mode: Hover highlights walls; click brushes active Dulux swatch!
 * - Measure / Studio modes: Completely passive (never interferes).
 * ========================================================================= */

function createDimBadgeSprite(text) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 44;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(24, 22, 19, 0.90)';
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 36, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.80)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FDE68A';
  ctx.font = 'bold 20px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 23);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.42, 0.145, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export class FurnitureManipulator {
  constructor({
    domElement,
    getCamera,
    getControls,
    getToolMode,
    scene,
    movableGroup,
    getItems,
    onSelect,
    onSelectContext,
    onPaintWall,
    onHoverWall,
    onTransformLive,
    onTransformEnd,
    onLiveClearance,
    isBlocked
  }) {
    this.dom = domElement;
    this.getCamera = getCamera;
    this.getControls = getControls;
    this.getToolMode = getToolMode || (() => 'navigate');
    this.scene = scene;
    this.movableGroup = movableGroup;
    this.getItems = getItems;
    this.onSelect = onSelect;
    this.onSelectContext = onSelectContext;
    this.onPaintWall = onPaintWall;
    this.onHoverWall = onHoverWall;
    this.onTransformLive = onTransformLive;
    this.onTransformEnd = onTransformEnd;
    this.onLiveClearance = onLiveClearance;
    this.isBlocked = isBlocked || (() => false);

    this.selectedUid = null;
    this._selection = [];
    this._gesture = null;
    this.snapEnabled = true;
    this.wallSnapEnabled = true;
    this.snapStep = 0.05;

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._hitPoint = new THREE.Vector3();
    this._dragStart = new THREE.Vector3();

    this._pointerDownPos = { x: 0, y: 0 };
    this._pointerDownBtn = 0;

    // Wall hover highlight state for Paint mode
    this._hoveredWallMat = null;
    this._hoveredWallOrigEmissive = new THREE.Color(0x000000);
    this._hoveredWallOrigIntensity = 0;

    // Reusable zero-allocation floor selection ring + drag-to-rotate knob
    this._selectionRing = new THREE.Group();
    this._selectionRing.visible = false;
    this._selectionRing.userData.hideInRT = true;
    this._initReusableRing();
    this.scene.add(this._selectionRing);
    this._memberRings = new THREE.Group();
    this._memberRings.userData.hideInRT = true;
    this.scene.add(this._memberRings);

    // On-canvas 3D floor dimension arrows + cm badges
    this._dimOverlay = new THREE.Group();
    this._dimOverlay.visible = false;
    this._dimOverlay.userData.hideInRT = true;
    this.scene.add(this._dimOverlay);
    this._lastDimSig = '';

    this._bindEvents();
  }

  _initReusableRing() {
    const pts = [
      new THREE.Vector3(-0.5, 0.025, -0.5),
      new THREE.Vector3( 0.5, 0.025, -0.5),
      new THREE.Vector3( 0.5, 0.025,  0.5),
      new THREE.Vector3(-0.5, 0.025,  0.5),
      new THREE.Vector3(-0.5, 0.025, -0.5)
    ];
    this._ringBorder = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: '#D97706' })
    );
    this._ringFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: '#F59E0B', transparent: true, opacity: 0.13, depthWrite: false })
    );
    this._ringFill.rotation.x = -Math.PI / 2;
    this._ringFill.position.y = 0.02;

    this._ringArrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.14, 3),
      new THREE.MeshBasicMaterial({ color: '#D97706' })
    );
    this._ringArrow.rotation.x = Math.PI / 2;

    this._rotateHandle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.025, 20),
      new THREE.MeshBasicMaterial({ color: '#F59E0B' })
    );
    this._rotateHandle.userData.isRotateHandle = true;
    const innerDot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14),
      new THREE.MeshBasicMaterial({ color: '#1E1C19' })
    );
    innerDot.userData.isRotateHandle = true;
    this._rotateHandle.add(innerDot);

    this._selectionRing.add(this._ringFill, this._ringBorder, this._ringArrow, this._rotateHandle);
  }

  _updateNdc(e) {
    const rect = this.dom.getBoundingClientRect();
    this._ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this._ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _findMovableRoot(obj) {
    let cur = obj;
    while (cur) {
      if (!cur.visible) return null;
      if (cur.userData && cur.userData.movable && cur.userData.uid) return cur;
      cur = cur.parent;
    }
    return null;
  }

  _pickRotateHandle(e) {
    if (!this._selectionRing.visible || !this._rotateHandle.visible || !this.selectedUid) return false;
    this._updateNdc(e);
    this._raycaster.setFromCamera(this._ndc, this.getCamera());
    return this._raycaster.intersectObject(this._rotateHandle, true).length > 0;
  }

  _pickMovable(e) {
    this._updateNdc(e);
    this._raycaster.setFromCamera(this._ndc, this.getCamera());
    const hits = this._raycaster.intersectObjects(this.movableGroup.children, true);
    for (const h of hits) {
      const root = this._findMovableRoot(h.object);
      if (root) return root;
    }
    return null;
  }

  _pickStaticContext(e) {
    this._updateNdc(e);
    this._raycaster.setFromCamera(this._ndc, this.getCamera());
    const hits = this._raycaster.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      if (!h.object.visible || h.object.userData?.hideInRT) continue;
      if (h.object.userData?.clickableKitchen) return { kind: 'kitchen', mesh: h.object };
      if (h.object.userData?.clickableWall && h.object.userData?.paintRoom) {
        return {
          kind: 'wall',
          roomId: h.object.userData.paintRoom,
          isAccent: Boolean(h.object.userData.isAccent),
          mesh: h.object
        };
      }
      if (this._findMovableRoot(h.object)) return null;
    }
    return null;
  }

  _intersectFloor(e) {
    this._updateNdc(e);
    this._raycaster.setFromCamera(this._ndc, this.getCamera());
    return this._raycaster.ray.intersectPlane(this._floorPlane, this._hitPoint);
  }

  clearWallHover() {
    if (this._hoveredWallMat) {
      this._hoveredWallMat.emissive.copy(this._hoveredWallOrigEmissive);
      this._hoveredWallMat.emissiveIntensity = this._hoveredWallOrigIntensity;
      this._hoveredWallMat = null;
      this.onHoverWall?.(null);
      this.onTransformLive?.();
    }
  }

  _setWallHover(mesh, roomId) {
    const mat = mesh?.material || null;
    if (mat === this._hoveredWallMat) return;
    this.clearWallHover();
    if (mat && mat.emissive) {
      this._hoveredWallMat = mat;
      this._hoveredWallOrigEmissive.copy(mat.emissive);
      this._hoveredWallOrigIntensity = mat.emissiveIntensity ?? 0;
      mat.emissive.set('#F59E0B');
      mat.emissiveIntensity = 0.14;
      this.onHoverWall?.(roomId);
      this.onTransformLive?.();
    }
  }

  syncToolMode(mode) {
    this._cancelGesture();
    this._pointerId = null;
    this._refreshObjectList?.(mode, this._selection.length);
    if (mode !== 'paint') this.clearWallHover();
    const def = TOOL_MODES[mode] || TOOL_MODES.navigate;
    this.dom.style.cursor = def.cursor;
    // Show the orange drag-to-rotate knob & 3D cm arrows prominently in Arrange mode
    this._rotateHandle.visible = (mode === 'arrange');
    if (mode === 'studio' || mode === 'measure' || mode === 'paint') {
      this._selectionRing.visible = false;
      this._memberRings.visible = false;
      this._dimOverlay.visible = false;
    } else if (this.selectedUid) {
      this.updateSelectionVisual();
      this._refreshClearance();
    }
  }

  get selectedUids() {
    return this._selection.slice();
  }

  attachSelectionControls(toolbar, arrange) {
    if (!toolbar || this._refreshObjectList) return;
    this._refreshObjectList = attachObjectList(toolbar, this, arrange);
    this._refreshObjectList(this.getToolMode(), this._selection.length);
  }

  _capture() {
    const items = this.getItems();
    const entries = [];
    for (const uid of this._selection) {
      const item = items.find(it => it.uid === uid);
      const mesh = this.movableGroup.children.find(m => m.userData.uid === uid);
      if (!item || !mesh) continue;
      const pose = { x: item.x, z: item.z, rotY: item.rotY || 0, room: item.room };
      entries.push({ pose, item, mesh, footprint: mesh.userData.footprint || getItemFootprint(item) });
    }
    return entries;
  }

  _refreshClearance(wall = null) {
    const entries = this._capture();
    const active = entries.at(-1);
    if (!active) return null;
    const { item, mesh } = active;
    const cl = this.computeClearance(item, mesh, wall, entries);
    this._updateDimensionArrows(item, mesh, cl);
    this.onLiveClearance?.(cl);
    return cl;
  }

  _apply(entries, transform, restore = false) {
    if (!transform) return false;
    let changed = false;
    transform.poses.forEach(({ x, z, rotY, room }, i) => {
      const { item, mesh } = entries[i];
      if (item.x === x && item.z === z && (item.rotY || 0) === rotY && !restore) return;
      changed = true;
      item.x = mesh.position.x = x;
      item.z = mesh.position.z = z;
      item.rotY = mesh.rotation.y = rotY;
      item.room = restore ? room : (detectRoomAt(x, z)?.id || item.room);
    });
    if (changed) {
      this.updateSelectionVisual();
      this._refreshClearance(transform.snappedWall);
      this.onTransformLive?.();
    }
    return changed;
  }

  _step(action, transform) {
    if (this._gesture || this.isBlocked() || !['arrange', 'navigate'].includes(this.getToolMode())) return false;
    const entries = this._capture();
    if (!entries.length || !this._apply(entries, transform(entries))) return false;
    this.onTransformEnd?.(entries.at(-1).item, action);
    return true;
  }

  nudgeSelected(dx, dz) {
    return Number.isFinite(dx) && Number.isFinite(dz) &&
      this._step('move', entries => translateSelection(entries, dx, dz));
  }

  rotateSelected(radians) {
    return Number.isFinite(radians) && this._step('rotate', entries => rotateSelection(entries, radians));
  }

  _releaseGesture() {
    const { pointerId, controls, enabled } = this._gesture;
    this._gesture = null;
    if (!this.isBlocked() && controls === this.getControls()) controls.enabled = enabled;
    this.dom.style.cursor = (TOOL_MODES[this.getToolMode()] || TOOL_MODES.navigate).cursor;
    if (this.dom.hasPointerCapture?.(pointerId)) this.dom.releasePointerCapture(pointerId);
  }

  _cancelGesture() {
    if (!this._gesture) return;
    const { entries, moved } = this._gesture;
    this._releaseGesture();
    this._pointerId = null;
    if (moved) this._apply(entries, { poses: entries.map(entry => entry.pose) }, true);
  }

  _bindEvents() {
    this.dom.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this._gesture) {
        e.preventDefault();
        this._cancelGesture();
        return;
      }
      if (!this.selectedUid || this.getToolMode() !== 'arrange' || this.isBlocked() || e.ctrlKey || e.metaKey || e.altKey) return;
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!direction) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.01 : this.snapStep;
      this.nudgeSelected(direction[0] * step, direction[1] * step);
    });
    this.dom.addEventListener('pointerdown', e => {
      if (this.isBlocked() || this._gesture || e.isPrimary === false) return;
      this._pointerId = e.pointerId;
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
      this._pointerDownBtn = e.pointerType === 'mouse' ? e.button : 0;
      const mode = this.getToolMode();
      if (this._pointerDownBtn !== 0 || mode !== 'arrange' || e.shiftKey) return;
      const rotate = this._pickRotateHandle(e);
      const hit = rotate ? null : this._pickMovable(e);
      const action = resolvePointerAction({
        mode, phase: 'pointerdown', button: 0, hitKind: rotate ? 'rotateHandle' : hit ? 'movable' : 'none'
      });
      if (action !== 'rotate-furniture' && action !== 'drag-furniture') return;
      if (hit && !this._selection.includes(hit.userData.uid)) this.select(hit.userData.uid);
      if (!this._intersectFloor(e)) return;
      this._dragStart.copy(this._hitPoint);
      const entries = this._capture();
      if (!entries.length) return;
      const controls = this.getControls();
      this._gesture = { entries, controls, enabled: controls.enabled, rotate, pointerId: e.pointerId, moved: false };
      controls.enabled = false;
      this.dom.style.cursor = rotate ? 'alias' : 'grabbing';
      this.dom.setPointerCapture?.(e.pointerId);
    }, true);

    this.dom.addEventListener('pointermove', e => {
      if (this.isBlocked()) return this._cancelGesture();
      const mode = this.getToolMode();
      if (this._gesture) {
        const { entries, rotate, pointerId } = this._gesture;
        if (pointerId !== e.pointerId) return;
        const distance = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
        if (!this._gesture.moved && distance < 5) return;
        if (!this._intersectFloor(e)) return;
        let transform;
        if (rotate) {
          const { centerX, centerZ } = selectionEnvelope(entries);
          const angle = p => Math.atan2(p.x - centerX, p.z - centerZ);
          const start = entries.length === 1 ? entries[0].pose.rotY : 0;
          const target = start + angle(this._hitPoint) - angle(this._dragStart);
          const step = Math.PI / 12;
          transform = rotateSelection(entries, (e.altKey ? target : Math.round(target / step) * step) - start);
        } else {
          transform = translateSelection(entries, this._hitPoint.x - this._dragStart.x, this._hitPoint.z - this._dragStart.z, {
            gridSnap: this.snapEnabled && !e.altKey,
            gridStep: this.snapStep,
            wallSnap: this.wallSnapEnabled && !e.altKey,
            wallSnapDist: 0.12,
            preventCollisions: !e.shiftKey
          });
        }
        if (this._apply(entries, transform)) this._gesture.moved = true;
        return;
      }

      if (e.pointerType !== 'mouse') return;

      // Mode-specific hover cues
      if (mode === 'paint') {
        const hit = this._pickStaticContext(e);
        if (hit?.kind === 'wall') {
          this._setWallHover(hit.mesh, hit.roomId);
          this.dom.style.cursor = 'cell';
        } else {
          this.clearWallHover();
          this.dom.style.cursor = 'grab';
        }
      } else if (mode === 'arrange') {
        if (this._pickRotateHandle(e)) this.dom.style.cursor = 'alias';
        else if (this._pickMovable(e)) this.dom.style.cursor = 'move';
        else this.dom.style.cursor = 'grab';
      } else {
        const def = TOOL_MODES[mode] || TOOL_MODES.navigate;
        this.dom.style.cursor = def.cursor;
      }
    });

    const finishDrag = e => {
      if (this._pointerId !== e.pointerId) return;
      this._pointerId = null;
      if (this.isBlocked()) return this._cancelGesture();
      const mode = this.getToolMode();
      if (this._gesture) {
        const { entries, moved, rotate } = this._gesture;
        this._releaseGesture();
        if (moved && entries.some(({ item, pose }) =>
          item.x !== pose.x || item.z !== pose.z || (item.rotY || 0) !== pose.rotY
        )) this.onTransformEnd?.(entries.at(-1).item, rotate ? 'rotate' : 'move');
        return;
      }
      if (this._pointerDownBtn !== 0) return;

      // Only treat as a click if pointer barely moved (< 5px -> NOT an orbit drag!)
      const dist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
      if (dist >= 5) return;

      // Resolve click action cleanly via the Tool Mode state machine!
      if (mode === 'paint') {
        const hit = this._pickStaticContext(e);
        const action = resolvePointerAction({ mode, phase: 'click', button: 0, hitKind: hit?.kind || 'none' });
        if (action === 'paint-wall' && hit?.kind === 'wall') {
          this.clearWallHover();
          this.onPaintWall?.(hit.roomId, hit.isAccent);
        }
        return;
      }

      if (mode === 'navigate' || mode === 'arrange') {
        const hitMov = this._pickMovable(e);
        if (hitMov) {
          const action = resolvePointerAction({ mode, phase: 'click', button: 0, hitKind: 'movable' });
          if (action === 'select-movable') this.select(hitMov.userData.uid, { toggle: e.shiftKey });
          return;
        }
        const ctx = this._pickStaticContext(e);
        const action = resolvePointerAction({ mode, phase: 'click', button: 0, hitKind: ctx?.kind || 'none' });
        if (action === 'select-kitchen') {
          this.select(null, { silent: true });
          this.onSelectContext?.({ kind: 'kitchen' });
        } else if (action === 'select-wall' && ctx?.roomId) {
          this.select(null, { silent: true });
          this.onSelectContext?.({ kind: 'wall', roomId: ctx.roomId, isAccent: ctx.isAccent });
        } else if (action === 'deselect') {
          this.select(null);
          this.onSelectContext?.(null);
        }
      }
    };

    this.dom.addEventListener('pointerup', finishDrag);
    const abort = e => {
      if (e.pointerId !== this._pointerId) return;
      this._pointerId = null;
      this._cancelGesture();
    };
    this.dom.addEventListener('pointercancel', abort);
    this.dom.addEventListener('lostpointercapture', abort);
  }

  computeClearance(item, mesh, snappedWall = null, entries = null) {
    if (!item || !mesh) return null;
    const room = detectRoomAt(item.x, item.z);
    let fp = mesh.userData.footprint || { w: item.w || 1, d: item.d || 1 };
    let bounds = getFootprintBounds(item, fp);
    if (this?._selection?.length > 1 && this._selection.includes(item.uid)) {
      const members = entries || this._capture();
      if (members.length > 1 && members.every(m => detectRoomAt(m.pose.x, m.pose.z) === room)) {
        bounds = selectionEnvelope(members);
        fp = { w: bounds.halfX * 2, d: bounds.halfZ * 2 };
      }
    }

    if (!room) {
      return { roomName: 'Apartment', wCm: Math.round(fp.w * 100), dCm: Math.round(fp.d * 100), snappedWall };
    }
    const b = room.bounds;
    return {
      roomName: room.shortName,
      roomBounds: b,
      ...bounds,
      wCm: Math.round(fp.w * 100),
      dCm: Math.round(fp.d * 100),
      northCm: Math.max(0, Math.round((bounds.minZ - b.minZ) * 100)),
      southCm: Math.max(0, Math.round((b.maxZ - bounds.maxZ) * 100)),
      westCm:  Math.max(0, Math.round((bounds.minX - b.minX) * 100)),
      eastCm:  Math.max(0, Math.round((b.maxX - bounds.maxX) * 100)),
      snappedWall
    };
  }

  _updateDimensionArrows(item, mesh, cl) {
    if (!item || !mesh || !cl || !cl.roomBounds || this.getToolMode() !== 'arrange') {
      this._dimOverlay.visible = false;
      return;
    }
    const sig = `${item.uid}:${cl.northCm}:${cl.southCm}:${cl.westCm}:${cl.eastCm}:${cl.snappedWall}`;
    if (sig === this._lastDimSig && this._dimOverlay.visible) return;
    this._lastDimSig = sig;

    clearGroupAndDispose(this._dimOverlay);
    const b = cl.roomBounds;
    const y = 0.04;
    const lineMat = new THREE.LineBasicMaterial({ color: '#F59E0B' });

    const addRay = (x1, z1, x2, z2, cm) => {
      if (cm < 6) return;
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x1, y, z1),
        new THREE.Vector3(x2, y, z2)
      ]);
      this._dimOverlay.add(new THREE.Line(geo, lineMat));
      const badge = createDimBadgeSprite(`${cm} cm`);
      badge.position.set((x1 + x2) / 2, 0.14, (z1 + z2) / 2);
      this._dimOverlay.add(badge);
    };

    addRay(cl.centerX, cl.minZ, cl.centerX, b.minZ, cl.northCm);
    addRay(cl.centerX, cl.maxZ, cl.centerX, b.maxZ, cl.southCm);
    addRay(cl.minX, cl.centerZ, b.minX, cl.centerZ, cl.westCm);
    addRay(cl.maxX, cl.centerZ, b.maxX, cl.centerZ, cl.eastCm);

    // Keep an aligned edge visible when the small clearance badge disappears.
    for (const wall of cl.snappedWall?.split('+') || []) {
      const vertical = wall === 'west' || wall === 'east';
      const x = wall === 'west' ? cl.minX : cl.maxX;
      const z = wall === 'north' ? cl.minZ : cl.maxZ;
      const endpoints = vertical
        ? [[x, b.minZ], [x, b.maxZ]]
        : [[b.minX, z], [b.maxX, z]];
      const geometry = new THREE.BufferGeometry().setFromPoints(
        endpoints.map(([px, pz]) => new THREE.Vector3(px, 0.045, pz))
      );
      const guide = new THREE.Line(geometry, new THREE.LineDashedMaterial({
        color: '#067AAA', depthTest: false, depthWrite: false, dashSize: 0.09, gapSize: 0.04
      }));
      guide.name = 'snap-' + wall;
      guide.computeLineDistances();
      guide.renderOrder = 9;
      this._dimOverlay.add(guide);
    }
    this._dimOverlay.visible = true;
  }

  select(uid, { silent = false, toggle = false } = {}) {
    if (!toggle || !uid) return this.selectMany(uid ? [uid] : [], { silent });
    const next = new Set(this._selection);
    if (next.has(uid)) next.delete(uid);
    else next.add(uid);
    this.selectMany([...next], { silent });
  }

  selectMany(ids, { silent = false } = {}) {
    this._cancelGesture();
    const present = new Set(this.getItems().map(item => item.uid));
    this._selection = [...new Set(ids)].filter(uid => present.has(uid));
    const uid = this.selectedUid = this._selection.at(-1) || null;
    this.updateSelectionVisual();
    const item = uid ? this.getItems().find(i => i.uid === uid) : null;
    const mesh = uid ? this.movableGroup.children.find(m => m.userData.uid === uid) : null;
    const cl = item && mesh ? this.computeClearance(item, mesh) : null;
    if (cl && this.getToolMode() === 'arrange') {
      this._updateDimensionArrows(item, mesh, cl);
    } else {
      this._dimOverlay.visible = false;
      this._lastDimSig = '';
    }
    if (!silent) {
      this.onSelect?.(item || null, cl);
    }
  }

  updateSelectionVisual() {
    const mode = this.getToolMode();
    this._refreshObjectList?.(mode, this._selection.length);
    this._memberRings.visible = false;
    if (!this.selectedUid || mode === 'studio' || mode === 'paint' || mode === 'measure') {
      this._selectionRing.visible = false;
      this._dimOverlay.visible = false;
      return;
    }
    const mesh = this.movableGroup.children.find(m => m.userData.uid === this.selectedUid);
    if (!mesh) {
      this._selectionRing.visible = false;
      this._dimOverlay.visible = false;
      return;
    }
    const fp = mesh.userData.footprint || { w: 1.0, d: 1.0 };
    const entries = this._selection.length > 1 ? this._capture() : [];
    const union = entries.length > 1 ? selectionEnvelope(entries) : null;
    const pad = 0.08;
    const rw = (union ? 2 * union.halfX : fp.w) + pad * 2;
    const rd = (union ? 2 * union.halfZ : fp.d) + pad * 2;

    this._ringBorder.scale.set(rw, 1, rd);
    this._ringFill.scale.set(rw, rd, 1);
    this._ringArrow.position.set(0, 0.03, rd / 2 + 0.09);
    this._rotateHandle.position.set(0, 0.03, rd / 2 + 0.28);
    this._rotateHandle.visible = (mode === 'arrange');

    const { centerX, centerZ } = getFootprintBounds({
      x: mesh.position.x, z: mesh.position.z, rotY: mesh.rotation.y
    }, fp);
    this._selectionRing.position.set(union?.centerX ?? centerX, 0, union?.centerZ ?? centerZ);
    this._selectionRing.rotation.y = union ? 0 : mesh.rotation.y;
    this._selectionRing.visible = true;
    if (union) {
      this._memberRings.visible = true;
      while (this._memberRings.children.length < entries.length) {
        this._memberRings.add(this._ringBorder.clone());
      }
      this._memberRings.children.forEach((line, i) => {
        const row = entries[i];
        line.visible = !!row;
        if (!row) return;
        const bounds = getFootprintBounds(row.pose, row.footprint);
        line.position.set(bounds.centerX, 0, bounds.centerZ);
        line.rotation.y = row.pose.rotY;
        line.scale.set(row.footprint.w + pad, 1, row.footprint.d + pad);
      });
    }
  }
}
