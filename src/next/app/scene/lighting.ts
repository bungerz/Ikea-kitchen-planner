/* Light for the flat. A simple light shows at once; the daylight calculation runs in a
 * worker and replaces it. In the evening the lamps take over. */
import { Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { DirectionalLight, HemisphereLight, Object3D, Scene, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
import { DynamicSkyIBL } from '../../../core/ibl.js';
import { computeAmbillySun } from '../../../environment/ambillySun.js';
import type { DaylightGrid } from '../../look/daylight';
import type { DaylightJob } from '../../look/daylight.worker';
import { collectTriangles } from '../../look/occluders';
import { RoomLight } from '../../look/roomLight';
import {
  KITCHEN_PROBE, NEARBY, PROBE, ROOM, aimSun, captureRoom, exposureFor, holdExterior, meanLight, newCapture,
  outsideLight, roomSky
} from '../../look/room';
import type { Prefs } from '../../store/types';
import type { Flat } from './flat';

export type LightMode = 'simple' | 'daylight' | 'evening';
const CENTRE = new Vector3(5.6, 1, 5.6);

export class Lighting {
  mode: LightMode = 'simple';
  evening = false;
  /** A calculation is waiting or running. */
  working = false;
  private sun: DirectionalLight;
  private hemi: HemisphereLight;
  private sunData: any;
  private key = '';
  private grid: DaylightGrid | null = null;
  private roomLight = new RoomLight();
  private worker: Worker | null = null;
  private idle = true;
  private timer = 0;
  private sky: InstanceType<typeof DynamicSkyIBL>;
  private skyMap: Texture | null = null;
  private pmrem;
  private captures: WebGLRenderTarget[] = [];
  private broken = false;
  private outside = false;

  constructor(private renderer: WebGLRenderer, private scene: Scene, private flat: Flat,
    private options: { helpers: Object3D[]; redraw(): void; status(): void }) {
    this.sun = flat.parts.sunLight;
    this.hemi = flat.parts.hemiLight;
    flat.parts.fillLight.intensity = 0;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sky = new DynamicSkyIBL(renderer);
    this.pmrem = newCapture(renderer);
    this.roomLight.uniforms.dayElsewhereOn.value = 1;
  }

  setSun({ sunHour, sunSeason }: Prefs) {
    const key = sunSeason + sunHour;
    if (key === this.key) return;
    this.key = key;
    this.sunData = computeAmbillySun(sunSeason, sunHour);
    this.evening = this.sunData.elevationDeg < 4;
    this.flat.exterior.updateSky(this.sunData);
    this.scene.background = this.sunData.skyHorizon.clone().multiplyScalar(this.evening ? .6 : .55);
    this.skyMap = this.sky.update(this.sunData, false, 'high');
    this.sun.color.copy(this.sunData.sunColor);
    aimSun(this.sun, this.sunData.dir.clone().normalize(), CENTRE, 8.4);
    this.show(this.evening ? 'evening' : this.grid ? 'daylight' : 'simple');
    this.schedule(this.grid ? 300 : 30);
  }

  private show(mode: LightMode) {
    this.mode = mode;
    const lit = mode === 'daylight';
    this.roomLight.uniforms.dayStrength.value = mode === 'evening' ? 0 : 1;
    this.hemi.color.set(mode === 'evening' ? '#ffd9ac' : '#fffdf8');
    this.hemi.groundColor.set(mode === 'evening' ? '#8a6c52' : '#ccc5ba');
    if (lit) {
      this.hemi.intensity = 0;
      this.sun.intensity = 11;
    } else {
      this.hemi.intensity = mode === 'evening' ? .55 : 1.5;
      this.sun.intensity = mode === 'evening' ? 0 : this.sunData.sunIntensity * 1.3;
      this.renderer.toneMappingExposure = mode === 'evening' ? 1.25 : 1.15;
      this.scene.environment = this.skyMap;
      this.scene.environmentIntensity = this.sunData.envIntensity;
    }
    this.holdOutside();
    if (lit) this.capture(1);
    this.options.redraw();
  }

  /** Seen from above the building, the surroundings are dimmed further so they stay readable. */
  setOutside(outside: boolean) {
    if (outside === this.outside) return;
    this.outside = outside;
    this.holdOutside();
    this.options.redraw();
  }

  private holdOutside() {
    const dim = this.mode !== 'daylight' ? 1 : this.outside ? .11 : .3;
    holdExterior(this.flat.exterior.group, this.skyMap, dim);
  }

  /** Give the daylight to anything added or rebuilt since the last calculation. */
  dress() {
    if (!this.grid) return;
    const { kitchenBuilder } = this.flat.parts;
    this.roomLight.apply(kitchenBuilder.root, { value: KITCHEN_PROBE });
    for (const root of this.flat.roots) this.roomLight.apply(root);
    const view = this.captures[1]?.texture;
    if (view) this.kitchenReflections(view);
  }

  private kitchenReflections(view: Texture) {
    this.flat.parts.kitchenBuilder.root.traverse((o: Object3D) => {
      for (const m of [(o as Mesh).material ?? []].flat() as MeshStandardMaterial[]) {
        if (!m.isMeshStandardMaterial || m.envMap === view) continue;
        if (!m.envMap) m.needsUpdate = true;
        m.envMap = view;
      }
    });
  }

  /** Recalculate soon, dropping a calculation that is now out of date. */
  schedule(delay = 700) {
    if (this.broken) return;
    clearTimeout(this.timer);
    if (!this.idle) { this.worker?.terminate(); this.worker = null; this.idle = true; }
    this.working = !this.evening;
    this.options.status();
    if (this.evening) return;
    this.timer = window.setTimeout(() => this.compute(), delay);
  }

  private compute() {
    // Wait for models still downloading, so they are counted once.
    if (this.flat.busy) return this.schedule(300);
    const { apartmentShell: shell, kitchenBuilder, movableGroup } = this.flat.parts;
    const ceiling = shell.ceilingGroup.visible, upper = this.flat.exterior.upperFloorsGroup.visible;
    shell.ceilingGroup.visible = this.flat.exterior.upperFloorsGroup.visible = true;
    const triangles = collectTriangles(
      [shell.root, shell.ceilingGroup, kitchenBuilder.root, movableGroup, this.flat.slab, this.flat.exterior.group], NEARBY);
    shell.ceilingGroup.visible = ceiling;
    this.flat.exterior.upperFloorsGroup.visible = upper;

    const sky = roomSky(this.sunData);
    const job: DaylightJob = {
      ...triangles, bounds: ROOM,
      sky: {
        zenith: sky.zenith.toArray(), horizon: sky.horizon.toArray(), ground: sky.ground.toArray(),
        sunDir: sky.sunDir.toArray(), sun: sky.sun.toArray()
      }
    };
    if (!this.worker) {
      this.worker = new Worker(new URL('../../look/daylight.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<DaylightGrid>) => this.receive(data);
      this.worker.onerror = event => {
        console.warn('Daylight calculation failed', event.message);
        this.broken = true;
        this.working = false;
        this.options.status();
      };
    }
    this.idle = false;
    this.worker.postMessage(job, [job.positions.buffer, job.albedo.buffer]);
  }

  private receive(grid: DaylightGrid) {
    this.idle = true;
    this.working = false;
    const first = !this.grid;
    this.grid = grid;
    this.roomLight.setGrid(grid, PROBE, outsideLight(roomSky(this.sunData)));
    const [r, g, b] = meanLight(grid);
    this.roomLight.uniforms.dayElsewhere.value.setRGB(r, g, b);
    this.renderer.toneMappingExposure = exposureFor(grid);
    this.mode = 'daylight';
    this.roomLight.uniforms.dayStrength.value = 1;
    this.hemi.intensity = 0;
    this.sun.intensity = 11;
    this.holdOutside();
    if (first) {
      this.scene.environment = this.skyMap;
      this.dress();
    }
    this.scene.environmentIntensity = 1;
    // The first time, capture twice so the second one contains lit, reflective surfaces.
    this.capture(first ? 2 : 1);
    this.options.redraw();
    this.options.status();
  }

  private capture(passes: number) {
    const { apartmentShell: shell } = this.flat.parts;
    const hidden = [...this.options.helpers].filter(h => h.visible);
    const ceiling = shell.ceilingGroup.visible, upper = this.flat.exterior.upperFloorsGroup.visible;
    shell.ceilingGroup.visible = this.flat.exterior.upperFloorsGroup.visible = true;
    hidden.forEach(h => { h.visible = false; });
    let room = this.captures[0];
    if (room) this.scene.environment = room.texture;
    for (let i = 0; i < passes; i++) {
      const next = captureRoom(this.pmrem, this.scene, PROBE);
      this.scene.environment = next.texture;
      room?.dispose();
      room = next;
    }
    const kitchen = captureRoom(this.pmrem, this.scene, KITCHEN_PROBE);
    this.kitchenReflections(kitchen.texture);
    this.captures[1]?.dispose();
    this.captures = [room, kitchen];
    shell.ceilingGroup.visible = ceiling;
    this.flat.exterior.upperFloorsGroup.visible = upper;
    hidden.forEach(h => { h.visible = true; });
  }

  dispose() {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.captures.forEach(t => t.dispose());
    this.pmrem.dispose();
    this.sky.dispose();
  }
}
