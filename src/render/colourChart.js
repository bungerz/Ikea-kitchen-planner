import * as THREE from 'three';
import { COLUMNS, ROWS, SWATCHES } from './colour.js';

// A deliberately separate fixture. A normal-incidence white directional source
// at pi irradiance cancels the Lambert 1/pi. The sRGB working white is D65.
// No ambient fill, environment, auto-exposure, bloom or denoising in either view.
export async function renderD65Charts(toneMapping, signal) {
  const { WebGLPathTracer } = await import('three-gpu-pathtracer');
  signal.throwIfAborted();
  const width = COLUMNS * 32, height = ROWS * 32;
  const camera = new THREE.OrthographicCamera(-COLUMNS / 2, COLUMNS / 2, ROWS / 2, -ROWS / 2, 0.1, 10);
  camera.position.set(COLUMNS / 2, ROWS / 2, 3);
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, Math.PI);
  key.position.set(0, 0, 4);
  scene.add(key, key.target);
  const geometry = new THREE.PlaneGeometry(1, 1);
  const materials = SWATCHES.map(({ hex }, i) => {
    const material = new THREE.MeshPhysicalMaterial({
      color: hex, roughness: 1, metalness: 0, specularIntensity: 0, ior: 1
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(i % COLUMNS + 0.5, ROWS - Math.floor(i / COLUMNS) - 0.5, 0);
    scene.add(mesh);
    return material;
  });
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  let tracer;
  try {
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = toneMapping;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
    const capture = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(renderer.domElement, 0, 0);
      return ctx.getImageData(0, 0, width, height);
    };

    renderer.render(scene, camera);
    const realtime = capture();
    tracer = new WebGLPathTracer(renderer);
    tracer.tiles.set(1, 1);
    tracer.textureSize.set(32, 32);
    tracer.bounces = 2;
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    tracer.minSamples = 1;
    tracer.rasterizeScene = false;
    tracer.dynamicLowRes = false;
    tracer.setScene(scene, camera);
    const deadline = performance.now() + 45000;
    do {
      await new Promise(resolve => requestAnimationFrame(resolve));
      signal.throwIfAborted();
      if (renderer.getContext().isContextLost() || performance.now() > deadline) {
        throw new Error('D65 render interrupted');
      }
      tracer.renderSample();
    } while (tracer.isCompiling || tracer.samples < 8);
    return [realtime, capture()];
  } finally {
    tracer?.dispose();
    geometry.dispose();
    materials.forEach(m => m.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
