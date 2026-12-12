import * as THREE from 'three';
import { buildApartmentShell } from '../builders/apartment.js';
import { KitchenBuilder } from '../builders/kitchen.js';
import { ArchitecturalOverlays } from '../builders/overlays.js';

export function buildScene(scene, kitchen) {
  // Base Architectural Lighting with apartment-fitted shadow frustum & normalBias
  const hemiLight = new THREE.HemisphereLight(0xFFFDF8, 0xCCC5BA, 0.68);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xFFF3E2, 2.0);
  sunLight.position.set(-4.5, 11.5, 13.5);
  sunLight.target.position.set(5.6, 0.6, 5.6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 42;
  sunLight.shadow.camera.left = -8.2;
  sunLight.shadow.camera.right = 8.2;
  sunLight.shadow.camera.top = 8.2;
  sunLight.shadow.camera.bottom = -8.2;
  sunLight.shadow.bias = -0.0003;
  sunLight.shadow.normalBias = 0.022;
  scene.add(sunLight, sunLight.target);

  const fillLight = new THREE.DirectionalLight(0xE8F0FA, 0.42);
  fillLight.position.set(14, 7, -4);
  scene.add(fillLight);

  // Build Architectural Shell + Exact IKEA METOD Kitchen
  const apartmentShell = buildApartmentShell(scene);
  const kitchenBuilder = new KitchenBuilder(scene);
  kitchenBuilder.applyAll(kitchen);

  const movableGroup = new THREE.Group();
  movableGroup.name = 'movable-furniture';
  scene.add(movableGroup);

  const fixturesGroup = new THREE.Group();
  fixturesGroup.name = 'tma-light-fixtures';
  scene.add(fixturesGroup);

  const overlays = new ArchitecturalOverlays(scene);

  return { hemiLight, fillLight, sunLight, apartmentShell, kitchenBuilder, movableGroup, fixturesGroup, overlays };
}
