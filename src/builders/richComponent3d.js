import * as THREE from 'three';
import { validateDesignItem } from '../ai/schema.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WOOD_FINISHES } from '../catalogs/materials.js';
import { getWoodPbrTextures, getFabricPbrTextures } from './textures.js';
import { saveGlbBuffer, loadGlbBuffer } from '../storage/glbStore.js';

export { buildRecipeParts } from '../ai/recipes.js';

let gltfLoader;
const glbCache = new Map(); // glbId -> parsed GLTF scene

function buildPbrMaterial(matSpec = {}) {
  const type = matSpec.type || 'matte';
  const color = matSpec.color || '#C4B5A0';

  if (type === 'wood') {
    const fk = (matSpec.finish && WOOD_FINISHES[matSpec.finish]) ? matSpec.finish : 'walnut';
    const wf = WOOD_FINISHES[fk];
    const pbr = fk === 'white' ? null : getWoodPbrTextures(fk, 1.5, 1.2);
    return new THREE.MeshStandardMaterial({
      map: pbr ? pbr.map : null,
      normalMap: pbr ? pbr.normalMap : null,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: pbr ? pbr.roughnessMap : null,
      color: fk === 'white' ? wf.hex : '#FFFFFF',
      roughness: pbr ? 1.0 : wf.roughness,
      metalness: 0.0,
      envMapIntensity: 0.38
    });
  }
  if (type === 'fabric') {
    const pbr = getFabricPbrTextures(color, 3, 3);
    return new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: '#FFFFFF',
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.20
    });
  }
  if (type === 'metal') {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: matSpec.roughness ?? 0.24,
      metalness: 0.90,
      envMapIntensity: 0.95
    });
  }
  if (type === 'marble') {
    return new THREE.MeshStandardMaterial({
      color: color || '#F3F1EC',
      roughness: 0.16,
      metalness: 0.03,
      envMapIntensity: 0.60
    });
  }
  if (type === 'mirror') {
    return new THREE.MeshStandardMaterial({
      color: '#F0F4F6',
      roughness: 0.015,
      metalness: 1.0,
      envMapIntensity: 1.2
    });
  }
  if (type === 'glass') {
    return new THREE.MeshPhysicalMaterial({
      color: color || '#E2F1F8',
      roughness: 0.06,
      metalness: 0.0,
      transparent: true,
      opacity: 0.34,
      transmission: 0.72
    });
  }
  if (type === 'emissive') {
    return new THREE.MeshStandardMaterial({
      color: '#FFF9ED',
      emissive: color || '#FFD699',
      emissiveIntensity: 1.25,
      roughness: 0.25
    });
  }
  return new THREE.MeshStandardMaterial({
    color,
    roughness: matSpec.roughness ?? 0.65,
    metalness: 0.0
  });
}

function createPartGeometry(part) {
  const [sx, sy, sz] = part.size;

  switch (part.shape) {
    case 'cylinder':
      return new THREE.CylinderGeometry(sx / 2, part.radiusBottom ?? sx / 2, sy, 24).scale(1, 1, sz / sx);
    case 'sphere': {
      const geo = new THREE.SphereGeometry(0.5, 20, 14);
      geo.scale(sx, sy, sz);
      return geo;
    }
    case 'cone':
      return new THREE.ConeGeometry(sx / 2, sy, 20);
    case 'torus':
      return new THREE.TorusGeometry(sx / 2, Math.max(0.012, sz / 2), 12, 28, part.arc || Math.PI * 2);
    case 'arch': {
      // Rounded-top architectural panel (great for arched mirrors, headboards, niches!)
      const r = sx / 2;
      const straightH = Math.max(0.05, sy - r);
      const sh = new THREE.Shape();
      sh.moveTo(-r, -sy / 2);
      sh.lineTo(r, -sy / 2);
      sh.lineTo(r, -sy / 2 + straightH);
      sh.absarc(0, -sy / 2 + straightH, r, 0, Math.PI, false);
      sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: sz, bevelEnabled: false, curveSegments: 24 });
      geo.translate(0, 0, -sz / 2);
      return geo;
    }
    case 'box':
      if (part.bevel) return new RoundedBoxGeometry(sx, sy, sz, 1, part.bevel);
      return new THREE.BoxGeometry(sx, sy, sz);
  }
}


/** Validate before creating any meshes. Fit the complete assembly to the
 * declared bounding box, including overhangs, rotations and decorative parts. */
export function buildRichComponentMesh(item) {
  const { w, d, h, spec } = validateDesignItem(item);
  const group = new THREE.Group();
  for (const part of spec.parts) {
    const mesh = new THREE.Mesh(createPartGeometry(part), buildPbrMaterial(part.mat));
    mesh.position.fromArray(part.pos);
    if (part.rot) mesh.rotation.set(...part.rot);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const bounds = new THREE.Box3().setFromObject(group, true);
  const size = bounds.getSize(new THREE.Vector3());
  const offset = bounds.getCenter(new THREE.Vector3());
  offset.y = bounds.min.y;
  for (const mesh of group.children) mesh.position.sub(offset);
  group.scale.set(w / size.x, h / size.y, d / size.z);
  group.userData.footprint = { w, d };
  return group;
}

async function parseGlbArrayBuffer(buf, cacheId) {
  gltfLoader ??= new (await import('three/examples/jsm/loaders/GLTFLoader.js')).GLTFLoader();
  return new Promise((resolve, reject) => {
    gltfLoader.parse(buf, '', (gltf) => {
      const root = gltf.scene;
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      let scale = 1.0;
      const maxDim = Math.max(size.x, size.y, size.z);
      if (maxDim > 8) scale = 1.0 / (maxDim > 80 ? 100 : 10);
      else if (maxDim > 0 && maxDim < 0.08) scale = 1.0 / maxDim * 0.85;

      root.scale.multiplyScalar(scale);
      root.updateMatrixWorld(true);
      const box2 = new THREE.Box3().setFromObject(root);
      const size2 = new THREE.Vector3();
      const center2 = new THREE.Vector3();
      box2.getSize(size2);
      box2.getCenter(center2);

      root.position.x -= center2.x;
      root.position.z -= center2.z;
      root.position.y -= box2.min.y;

      root.traverse(obj => {
        if (obj.geometry) obj.geometry.userData.shared = true;
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of materials) if (mat) mat.userData.shared = true;
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });

      glbCache.set(cacheId, root);
      resolve({
        glbId: cacheId,
        w: Math.max(0.25, Math.round(size2.x * 100) / 100),
        d: Math.max(0.25, Math.round(size2.z * 100) / 100),
        h: Math.max(0.15, Math.round(size2.y * 100) / 100)
      });
    }, reject);
  });
}

/**
 * Loads a user-imported .GLB / .GLTF file and persists its binary buffer in IndexedDB!
 */
export async function parseGlbFile(file) {
  const buf = await file.arrayBuffer();
  const cacheId = `glb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const meta = await parseGlbArrayBuffer(buf.slice(0), cacheId);
  const persisted = await saveGlbBuffer(cacheId, buf);
  return { ...meta, persisted };
}

/**
 * Rehydrates persisted .GLB models from IndexedDB on page boot.
 */
export async function hydrateGlbCache(items = [], onMissing) {
  const ids = new Set(items.filter(it => it?.kind === 'customGlb').map(it => it.glbId));
  let loaded = 0;
  for (const id of ids) {
    if (!id || glbCache.has(id)) continue;
    try {
      const buf = await loadGlbBuffer(id);
      if (buf) {
        await parseGlbArrayBuffer(buf, id);
        loaded++;
      }
    } catch (_) {}
  }
  onMissing?.([...ids].filter(id => !glbCache.has(id)));
  return loaded;
}

export function buildGlbItemMesh(item) {
  const g = new THREE.Group();
  const cached = glbCache.get(item.glbId);
  if (cached) {
    const clone = cached.clone(true);
    if (item.scaleFactor && item.scaleFactor !== 1) {
      clone.scale.multiplyScalar(item.scaleFactor);
    }
    g.add(clone);
  } else {
    g.userData.missingAsset = true;
    const ph = new THREE.Mesh(
      new THREE.BoxGeometry(item.w || 0.8, item.h || 0.8, item.d || 0.6),
      new THREE.MeshStandardMaterial({ color: '#B5A898', roughness: 0.7 })
    );
    ph.position.y = (item.h || 0.8) / 2;
    ph.scale.setScalar(item.scaleFactor || 1);
    ph.position.y *= item.scaleFactor || 1;
    g.add(ph);
  }
  const s = item.scaleFactor || 1;
  g.userData.footprint = { w: (item.w || 0.8) * s, d: (item.d || 0.6) * s };
  return g;
}
