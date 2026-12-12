import * as THREE from 'three';
import { captureRoomProbe } from '../core/ibl.js';
import { glowPower, installSolarShadows, solarShadowChunk } from './realtimePolicy.js';

// This low-detail capture has the actual painted wall openings of the living
// room. Furniture, the exterior model and editor overlays never enter it.
// The probe is fixed in the kitchen aisle. It has no parallax correction.
export class KitchenLighting {
  constructor(scene) {
    this.restoreShaders = [];
    this.room = new THREE.Scene();
    this.position = new THREE.Vector3(3.55, 1.48, 4.52);
    this.paints = new Map();
    this.receivers = new Set();
    this.probeMaterials = new Set();
    const shell = scene.getObjectByName('apartment-shell');
    const kitchen = scene.getObjectByName('ikea-metod-kitchen');
    const ceiling = scene.getObjectByName('apartment-ceilings');
    const sun = scene.children.find(light => light.isDirectionalLight && light.castShadow);

    const include = mesh => {
      mesh.updateWorldMatrix(true, false);
      const source = mesh.material;
      if (!this.paints.has(source)) this.paints.set(source, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const proxy = new THREE.Mesh(mesh.geometry, this.paints.get(source));
      proxy.matrixAutoUpdate = false;
      proxy.matrix.copy(mesh.matrixWorld);
      this.room.add(proxy);
    };
    shell?.traverse(mesh => {
      if (!mesh.isMesh || !mesh.receiveShadow || !mesh.material.isMeshStandardMaterial) return;
      if (mesh.userData.paintRoom || mesh.name.startsWith('floor-')) this.receivers.add(mesh.material);
      if (mesh.userData.paintRoom === 'sejour') include(mesh);
      if (mesh.name === 'floor-4880309' && mesh.position.x < 5.5) {
        this.probeMaterials.add(mesh.material);
        include(mesh);
      }
    });
    ceiling?.children.forEach(mesh => {
      if (mesh.position.x < 5.5 && mesh.position.z > 3.08) include(mesh);
    });
    kitchen?.traverse(mesh => {
      if (!mesh.isMesh || !mesh.material.isMeshPhysicalMaterial) return;
      this.probeMaterials.add(mesh.material);
      this.receivers.add(mesh.material);
    });
    const chunk = solarShadowChunk(THREE.ShaderChunk.shadowmap_pars_fragment, sun?.shadow.camera);
    if (chunk) {
      for (const mat of this.receivers) this.restoreShaders.push(installSolarShadows(mat, chunk));
    }
  }

  apply(scene) {
    const sky = scene.environment;
    if (!sky || !this.room.children.length) return;
    const signature = [sky.id, ...Array.from(this.paints.keys(), mat => mat.color.getHex())].join('/');
    if (signature !== this.signature) {
      this.room.background = sky;
      for (const [source, proxy] of this.paints) {
        proxy.color.copy(source.color).multiplyScalar(scene.environmentIntensity);
        // A map-only floor has a white tint. Keep its actual base colour map.
        proxy.map = source.map;
      }
      const next = captureRoomProbe(sky, this.room, this.position);
      this.target?.dispose();
      this.target = next;
      this.signature = signature;
    }
    if (!this.target) return;
    for (const mat of this.probeMaterials) {
      if (!mat.envMap && (!mat.isMeshPhysicalMaterial || mat.clearcoat > 0.7)) mat.envMap = this.target.texture;
    }
  }

  release() {
    if (!this.target) return;
    for (const mat of this.probeMaterials) {
      if (mat.envMap === this.target.texture) mat.envMap = null;
    }
  }

  dispose() {
    this.release();
    this.target?.dispose();
    this.restoreShaders.forEach(restore => restore());
    this.paints.forEach(mat => mat.dispose());
    // Proxy meshes only borrow the architectural geometry and maps.
    this.room.clear();
  }
}

// Depth-tested, scene-linear lamp glow. No full-frame luminance threshold:
// white walls, sunlight, specular highlights and UI never seed the effect.
export class FixtureGlow {
  constructor(scene) {
    this.fixtures = scene.getObjectByName('tma-light-fixtures');
    this.group = new THREE.Group();
    this.group.userData.hideInRT = true;
    const size = 32;
    const data = new Uint8Array(size * size * 4).fill(255);
    for (let i = 0; i < size * size; i++) {
      const x = ((i % size) + 0.5) / size - 0.5;
      const y = (Math.floor(i / size) + 0.5) / size - 0.5;
      data[4 * i + 3] = 255 * Math.exp(-26 * (x * x + y * y));
    }
    this.map = new THREE.DataTexture(data, size, size);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.map.needsUpdate = true;
    this.direction = new THREE.Vector3();
  }

  apply(scene, camera) {
    let active = 0;
    this.fixtures?.traverseVisible(mesh => {
      const power = glowPower(mesh.material);
      if (!power) return;
      let sprite = this.group.children[active++];
      if (!sprite) {
        sprite = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.map, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true
        }));
        this.group.add(sprite);
      }
      sprite.visible = true;
      sprite.material.color.copy(mesh.material.emissive);
      sprite.material.opacity = power;
      mesh.getWorldPosition(sprite.position);
      const { radius = 0.09 } = mesh.geometry.parameters;
      this.direction.subVectors(camera.position, sprite.position).normalize();
      sprite.position.addScaledVector(this.direction, radius);
      sprite.scale.setScalar(radius * 6);
    });
    for (let i = active; i < this.group.children.length; i++) this.group.children[i].visible = false;
    if (active) scene.add(this.group);
  }

  release() { this.group.removeFromParent(); }

  dispose() {
    this.release();
    this.group.children.forEach(sprite => sprite.material.dispose());
    this.map.dispose();
  }
}
