import { planHalfSize } from './framing.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { APARTMENT_DIMS } from '../core/floorplan.js';
import { acceptsWalkKey, mountWalkControls, walkAxes } from './walkControls.js';

/* =========================================================================
 * MULTI-MODE CAMERA CONTROLLER
 * - 'orbit'  : 3D Perspective OrbitControls + optional Smart Auto-Hide Walls
 * - 'plan2d' : True OrthographicCamera top-down Blueprint mode (zero distortion)
 * - 'walk'   : First-Person Eye-Level (1.65 m) WASD + Drag-to-Look Walkthrough
 * ========================================================================= */

export class CameraModeController {
  constructor({ domElement, perspCamera, controls, apartmentShell, onCameraMove, onModeChange }) {
    this.dom = domElement;
    this.perspCamera = perspCamera;
    this.controls = controls;
    this.apartmentShell = apartmentShell;
    this.onCameraMove = onCameraMove;
    this.onModeChange = onModeChange;

    this.mode = 'orbit'; // 'orbit' | 'plan2d' | 'walk'
    this.autoHideWalls = false;

    // True Orthographic Camera for 2D Blueprint Mode
    this.orthoFrustum = 13.8;
    this.orthoCamera = new THREE.OrthographicCamera(-7, 7, 7, -7, 0.1, 80);
    this.orthoCamera.position.set(5.68, 18, 5.62);
    this.orthoCamera.lookAt(5.68, 0, 5.62);
    this.orthoCamera.zoom = 1.0;

    this.orthoControls = new OrbitControls(this.orthoCamera, domElement);
    this.orthoControls.enableRotate = false;
    this.orthoControls.enableDamping = true;
    this.orthoControls.dampingFactor = 0.09;
    this.orthoControls.screenSpacePanning = true;
    this.orthoControls.minZoom = 0.55;
    this.orthoControls.maxZoom = 4.2;
    this.orthoControls.target.set(5.68, 0, 5.62);
    this.orthoControls.enabled = false;
    this.orthoControls.addEventListener('change', () => this.onCameraMove?.());

    // First-person walkthrough state
    this._walkYaw = Math.PI * 0.15;
    this._walkPitch = -0.05;
    this._walkPointer = null;
    this._walkLast = { x: 0, y: 0 };
    this._keys = new Set();
    this._walkEvents = new AbortController();

    this._bindWalkEvents();
  }

  get activeCamera() {
    return this.mode === 'plan2d' ? this.orthoCamera : this.perspCamera;
  }

  get activeControls() {
    return this.mode === 'plan2d' ? this.orthoControls : this.controls;
  }

  attachWalkControls(root) {
    this._sticks?.dispose();
    this._sticks = null;
    if (!root) return;
    this._sticks = mountWalkControls(root, (kind, x, y) => {
      if (this.mode !== 'walk') return;
      if (kind === 'move') this._advanceWalk(x, y, 0.2);
      else this._turnWalk(x * Math.PI / 12, -y * Math.PI / 18);
      this._syncWalkLook();
      this.onCameraMove?.();
    });
    this._sticks.show(this.mode === 'walk');
  }

  _resetWalk() {
    this._keys.clear();
    this._sticks?.reset();
    const pointer = this._walkPointer;
    this._walkPointer = null;
    if (pointer != null && this.dom.hasPointerCapture?.(pointer)) this.dom.releasePointerCapture(pointer);
  }

  dispose() {
    this._resetWalk();
    this._walkEvents.abort();
    this._sticks?.dispose();
    this.orthoControls.dispose();
  }

  _bindWalkEvents() {
    const options = { signal: this._walkEvents.signal };
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'walk' || !acceptsWalkKey(e)) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'z', 'q', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault();
        this._keys.add(k);
      }
    }, options);
    window.addEventListener('keyup', (e) => {
      this._keys.delete(e.key.toLowerCase());
    }, options);
    for (const event of ['blur', 'resize', 'orientationchange', 'pagehide']) {
      window.addEventListener(event, () => this._resetWalk(), options);
    }
    document.addEventListener('visibilitychange', () => this._resetWalk(), options);
    this.dom.addEventListener('webglcontextlost', () => this._resetWalk(), options);
    document.addEventListener('focusin', e => {
      if (this.mode === 'walk' && !acceptsWalkKey(e)) this._resetWalk();
    }, options);

    this.dom.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'walk' || this._walkPointer != null) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this._walkPointer = e.pointerId;
      this.dom.setPointerCapture?.(e.pointerId);
      this._walkLast = { x: e.clientX, y: e.clientY };
    }, options);

    this.dom.addEventListener('pointermove', (e) => {
      if (this.mode !== 'walk' || this._walkPointer !== e.pointerId) return;
      const dx = e.clientX - this._walkLast.x;
      const dy = e.clientY - this._walkLast.y;
      this._walkLast = { x: e.clientX, y: e.clientY };
      this._turnWalk(-dx * 0.0042, -dy * 0.0036);
      this._syncWalkLook();
      this.onCameraMove?.();
    }, options);

    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.dom.addEventListener(event, e => {
        if (e.pointerId === this._walkPointer) this._walkPointer = null;
      }, options);
    }
  }

  _turnWalk(yaw, pitch) {
    this._walkYaw += yaw;
    this._walkPitch = Math.max(-0.75, Math.min(0.65, this._walkPitch + pitch));
  }

  _advanceWalk(x, y, distance) {
    const p = this.perspCamera.position;
    const sin = Math.sin(this._walkYaw), cos = Math.cos(this._walkYaw);
    p.x = Math.max(0.45, Math.min(APARTMENT_DIMS.totalW - 0.45, p.x + (x * cos - y * sin) * distance));
    p.z = Math.max(0.45, Math.min(APARTMENT_DIMS.totalD - 0.45, p.z + (x * sin + y * cos) * distance));
    p.y = 1.65;
  }

  _syncWalkLook() {
    const dir = new THREE.Vector3(
      Math.sin(this._walkYaw) * Math.cos(this._walkPitch),
      Math.sin(this._walkPitch),
      -Math.cos(this._walkYaw) * Math.cos(this._walkPitch)
    );
    this.perspCamera.lookAt(this.perspCamera.position.clone().add(dir));
    this.controls.target.copy(this.perspCamera.position).addScaledVector(dir, 2.0);
  }

  setAspect(width, height) {
    const aspect = Math.max(0.2, width / Math.max(1, height));
    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();

    const { halfH, halfW } = planHalfSize(this.orthoFrustum, aspect);
    this.orthoCamera.left = -halfW;
    this.orthoCamera.right = halfW;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.updateProjectionMatrix();
  }

  setMode(newMode) {
    if (!['orbit', 'plan2d', 'walk'].includes(newMode)) return;
    this._resetWalk();
    this._sticks?.show(newMode === 'walk');
    this.mode = newMode;

    if (newMode === 'plan2d') {
      this.controls.enabled = false;
      this.orthoControls.enabled = true;
      this.orthoCamera.position.set(5.68, 18, 5.62);
      this.orthoControls.target.set(5.68, 0, 5.62);
      this.orthoCamera.zoom = 1.0;
      this.orthoCamera.updateProjectionMatrix();
      this.orthoControls.update();
      this._restoreExteriorWalls();
    } else if (newMode === 'walk') {
      this.orthoControls.enabled = false;
      this.controls.enabled = false;
      // Start eye-level (1.65 m) inside Séjour looking toward Kitchen & Loggia if currently outside
      const p = this.perspCamera.position;
      const inside = p.x > 0.4 && p.x < 11.0 && p.z > 0.4 && p.z < 10.9 && p.y < 2.3;
      if (!inside) {
        p.set(2.2, 1.65, 7.6);
        this._walkYaw = 0.55;
        this._walkPitch = -0.06;
      } else {
        p.y = 1.65;
        const lookDir = this.controls.target.clone().sub(p).normalize();
        this._walkYaw = Math.atan2(lookDir.x, -lookDir.z);
        this._walkPitch = Math.max(-0.5, Math.min(0.5, Math.asin(Math.max(-1, Math.min(1, lookDir.y)))));
      }
      this._syncWalkLook();
      this._restoreExteriorWalls();
    } else {
      // 'orbit'
      this.orthoControls.enabled = false;
      this.controls.enabled = true;
      this.controls.update();
    }

    this.onModeChange?.(newMode);
    this.onCameraMove?.();
  }

  /**
   * Adapts OrbitControls mouse buttons to the active Studio Tool Mode so
   * right-drag always orbits effortlessly while in Arrange / Paint / Measure!
   */
  setToolMode(toolMode) {
    if (toolMode === 'arrange' || toolMode === 'paint' || toolMode === 'measure') {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.ROTATE
      };
    } else {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN
      };
    }
  }

  setAutoHideWalls(enabled) {
    this.autoHideWalls = Boolean(enabled);
    if (!this.autoHideWalls) this._restoreExteriorWalls();
    this.updateAutoHideWalls();
  }

  _restoreExteriorWalls() {
    const g = this.apartmentShell?.exteriorWallGroups;
    if (!g) return;
    g.west.visible = true;
    g.south.visible = true;
    g.east.visible = true;
    g.north.visible = true;
  }

  updateAutoHideWalls() {
    const g = this.apartmentShell?.exteriorWallGroups;
    if (!g) return;
    if (!this.autoHideWalls || this.mode !== 'orbit') {
      this._restoreExteriorWalls();
      return;
    }
    const p = this.perspCamera.position;
    const t = this.controls.target;
    // Hide exterior walls sitting directly between an outside orbit camera and the apartment interior
    g.south.visible = !(p.z > t.z + 2.2 && p.z > 10.5);
    g.north.visible = !(p.z < t.z - 2.2 && p.z < 0.8);
    g.west.visible  = !(p.x < t.x - 2.2 && p.x < 0.6);
    g.east.visible  = !(p.x > t.x + 2.2 && p.x > 10.8);
  }

  /**
   * Called per animation frame; returns true if camera moved (for on-demand rendering!).
   */
  update(dtSec = 0.016) {
    let moved = false;

    if (this.mode === 'plan2d') {
      const prevP = this.orthoCamera.position.clone();
      const prevZ = this.orthoCamera.zoom;
      this.orthoControls.update();
      if (prevP.distanceToSquared(this.orthoCamera.position) > 1e-8 || Math.abs(prevZ - this.orthoCamera.zoom) > 1e-6) {
        moved = true;
      }
      return moved;
    }

    if (this.mode === 'walk') {
      if (!this._keys.size && !this._sticks?.move.x && !this._sticks?.move.y &&
          !this._sticks?.look.x && !this._sticks?.look.y) return false;
      const { x, y } = walkAxes(this._keys, this._sticks?.move);
      const look = this._sticks?.look;
      if (!x && !y && !look?.x && !look?.y) return false;
      const dt = Math.min(dtSec, 0.05);
      if (look) this._turnWalk(look.x * 2 * dt, -look.y * 1.25 * dt);
      if (x || y) this._advanceWalk(x, y, 2.6 * dt);
      this._syncWalkLook();
      this.onCameraMove?.();
      return true;
    }

    // Orbit mode
    const prevP = this.perspCamera.position.clone();
    const prevT = this.controls.target.clone();
    this.controls.update();
    if (prevP.distanceToSquared(this.perspCamera.position) > 1e-8 || prevT.distanceToSquared(this.controls.target) > 1e-8) {
      moved = true;
      this.updateAutoHideWalls();
    }
    return moved;
  }
}
