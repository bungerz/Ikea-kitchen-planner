import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OVERVIEW_CAMERAS } from '../catalogs/furniture.js';
import { DynamicSkyIBL } from '../core/ibl.js';
import { RealtimePostPipeline } from '../core/postprocessing.js';

export function createRenderer(host) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#E6E2DA');

  const skyIBL = new DynamicSkyIBL(renderer);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 560);
  camera.position.set(...OVERVIEW_CAMERAS.cutaway.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.minDistance = 0.85;
  controls.maxDistance = 72;
  controls.target.set(...OVERVIEW_CAMERAS.cutaway.target);
  controls.update();

  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', 'CASSIOPÉE · 3D');
  const postPipeline = new RealtimePostPipeline(renderer, scene, camera);
  return { renderer, scene, camera, controls, skyIBL, postPipeline };
}
