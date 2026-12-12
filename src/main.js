import './styles/main.css';
import './ui/shopping.css';
import './interaction/walk.css';
import './interaction/selection.css';
import { initWorkspace, setWorkspaceLocale } from './ui/workspace.js';
import { initCommands } from './ui/commands.js';
import { localizeDynamic } from './ui/localize.js';
import { mountStudio } from './features/studio.js';
import './features/studio.css';
import { bindCatalogue } from './features/catalogue.js';
import { createRenderer } from './render/renderer.js';
import { getFootprintBounds, getItemFootprint } from './core/floorplan.js';
import { mountColourPanel } from './render/colourPanel.js';
import { buildScene } from './scene/buildScene.js';
import { createDisplayManager } from './render/displayManager.js';
import { loadAiConfig, saveAiConfig } from './ai/config.js';
import * as THREE from 'three';

import { DULUX_PAINTS } from './catalogs/materials.js';
import {
  ROOMS,
  OVERVIEW_CAMERAS,
  IKEA_BEDS,
  IKEA_SOFAS,
} from './catalogs/furniture.js';
import { buildFurnitureItemMesh, buildLightFixtures } from './builders/furniture3d.js';
import { parseGlbFile, hydrateGlbCache } from './builders/richComponent3d.js';
import { FurnitureManipulator } from './interaction/manipulator.js';
import { CameraModeController } from './interaction/cameraModes.js';
import { TapeMeasureTool } from './interaction/tapeMeasure.js';
import {
  computeAmbillySun,
  formatHour,
  compassLabel
} from './environment/ambillySun.js';
import { DynamicSkyIBL } from './core/ibl.js';
import { clearGroupAndDispose, disposeObject3D } from './core/dispose.js';
import { TOOL_MODES } from './core/toolModes.js';
import { createDesignStore } from './core/state.js';
import { bindProjectFiles, showSaveWarning } from './ui/projectFiles.js';
import {
  renderAllPanels,
  renderTheme,
  renderTopBar,
  renderCameraModeButtons,
  renderScenarioButtons,
  renderLeftRailAndDrawer,
  renderModeDockAndSubbar,
  renderBedSection,
  renderQuickAddGrid,
  renderPaintPanel,
  renderLightsPanel,
  renderPromptPanel,
  getAddTargetRoom
} from './ui/panels.js';
import { renderBudgetPanel } from './ui/budgetPanel.js';
import { renderContextualInspector } from './ui/inspector.js';

/* =========================================================================
 * 1. STATE, SELECTION, UNDO & ON-DEMAND RENDERING ENGINE
 * ========================================================================= */
const store = createDesignStore({ onError: () => queueMicrotask(showSaveWarning) });
const { state } = store;
let colours, studio, display, exteriorLoad, tracePending = false;
let hydrationId = 0;

let renderer, scene, camera, controls;
let postPipeline, skyIBL, camModes, tapeMeasure, overlays;
let apartmentShell, cassiopeeEnv, kitchenBuilder, manipulator;
let movableGroup, fixturesGroup;
let sunLight, hemiLight, fillLight;
let dynamicFixtureLights = [];
let lastDiagnostics = null;

// Unified Contextual Selection: null | { kind: 'movable', uid } | { kind: 'kitchen' } | { kind: 'wall', roomId, isAccent }
let currentSelection = null;
let currentClearance = null;
let hoveredWallRoom = null;

let sunPlaying = false;
let lastSunAnimTs = 0;
let camTween = null;
let needsRender = true;
let lastFrameTs = performance.now();

// On-Demand GPU Ray Tracer (lazy-loaded!)
let rayTracer = null;
let rtActive = false;
let rtLastHudTs = 0;
let perfHud;

function requestRender() {
  needsRender = true;
}

function getMeasureCount() {
  return Math.floor((tapeMeasure?._linesGroup?.children?.length || 0) / 4);
}

function getDockExtra() {
  return {
    hoveredWallRoom,
    rtActive,
    measureCount: getMeasureCount()
  };
}

function refreshInspector() {
  if (currentSelection?.kind === 'movable') {
    const item = state.items.find(i => i.uid === currentSelection.uid);
    const mesh = movableGroup?.children.find(m => m.userData.uid === currentSelection.uid);
    currentClearance = item && mesh && manipulator ? manipulator.computeClearance(item, mesh) : null;
  }
  renderContextualInspector(state, currentSelection, currentClearance);
}

function updateInspectorClearanceText(clearance) {
  currentClearance = clearance;
  const subEl = document.getElementById('insp-subtitle');
  if (!subEl || !clearance) return;
  if (clearance.northCm !== undefined) {
    const snapTag = clearance.snappedWall ? ` · 🧲 ${clearance.snappedWall}` : '';
    subEl.textContent = `${clearance.roomName} · ${clearance.wCm}×${clearance.dCm} cm · N:${clearance.northCm} S:${clearance.southCm} W:${clearance.westCm} E:${clearance.eastCm}${snapTag}`;
  } else {
    subEl.textContent = `${clearance.wCm} × ${clearance.dCm} cm`;
  }
}

function setSelection(sel, clearance = null) {
  currentSelection = sel;
  currentClearance = clearance;
  renderContextualInspector(state, currentSelection, currentClearance);
}

function setToolMode(mode, { silent = false } = {}) {
  if (!TOOL_MODES[mode]) return;
  if (mode !== 'studio' && rtActive) void toggleRayTracing();
  state.toolMode = mode;

  if (camModes) camModes.setToolMode(mode);
  if (manipulator) manipulator.syncToolMode(mode);
  if (tapeMeasure) {
    tapeMeasure.setActive(mode === 'measure');
  }

  // In Studio mode, hide editing drawers/selection cleanly so the scene shines
  if (mode === 'studio') {
    state.openDrawer = null;
    if (manipulator?.selectedUid) manipulator.select(null, { silent: true });
    currentSelection = null;
  } else if (mode === 'paint') {
    if (manipulator?.selectedUid) manipulator.select(null, { silent: true });
    currentSelection = null;
  } else if (mode === 'measure') {
    if (manipulator?.selectedUid) manipulator.select(null, { silent: true });
    currentSelection = null;
  }

  renderTopBar(state);
  renderLeftRailAndDrawer(state);
  renderModeDockAndSubbar(state, getDockExtra());
  refreshInspector();
  requestRender();

  if (!silent) {
    const def = TOOL_MODES[mode];
    showToast(`${def.icon} ${def.label} — ${def.hint}`);
  }
}

function openDrawer(drawerId) {
  state.openDrawer = state.openDrawer === drawerId ? null : drawerId;
  if (state.openDrawer && state.toolMode === 'studio') {
    setToolMode('navigate', { silent: true });
  }
  renderLeftRailAndDrawer(state);
  if (state.openDrawer === 'budget') {
    renderBudgetPanel(state, lastDiagnostics);
  }
}

function getFootprintForItem(item) {
  return movableGroup?.children.find(m => m.userData.uid === item.uid)?.userData.footprint ?? getItemFootprint(item);
}

function refreshOverlaysAndDiagnostics() {
  if (!overlays) return;
  lastDiagnostics = overlays.updateDoorSwings(state.showDoorSwings, state.items, getFootprintForItem);
  overlays.updateTmaOverlay(state.showTmaOverlay, lastDiagnostics.occludedOutlets);
  renderTopBar(state);
  if (state.openDrawer === 'budget') {
    renderBudgetPanel(state, lastDiagnostics);
  }
  requestRender();
}

/* =========================================================================
 * 2. THREE.JS INITIALIZATION (AgX + N8AO + DYNAMIC SKY IBL + SHADOWS)
 * ========================================================================= */
function initThree() {
  const host = document.getElementById('canvas-host');
  ({ renderer, scene, camera, controls, skyIBL, postPipeline } = createRenderer(host));
  ({ hemiLight, fillLight, sunLight, apartmentShell, kitchenBuilder, movableGroup, fixturesGroup, overlays } =
    buildScene(scene, state.kitchen));

  controls.addEventListener('start', () => { camTween = null; requestRender(); });
  controls.addEventListener('change', () => {
    requestRender();
    if (rtActive && rayTracer) rayTracer.notifyCameraChanged();
  });

  // Multi-mode Camera Controller (3D Orbit / True 2D Ortho Plan / 1.65m Walk)
  camModes = new CameraModeController({
    domElement: renderer.domElement,
    perspCamera: camera,
    controls,
    apartmentShell,
    onCameraMove: () => {
      requestRender();
      if (rtActive && rayTracer) rayTracer.notifyCameraChanged();
    },
    onModeChange: (mode) => {
      state.cameraMode = mode;
      postPipeline.setCamera(camModes.activeCamera);
      overlays.setPlanLabelsVisible(mode === 'plan2d');
      document.getElementById('walk-hint')?.classList.toggle('hidden', mode !== 'walk');
      if (mode === 'plan2d') {
        setCeilingsVisible(false);
        state.activeView = 'plan2d';
      } else if (mode === 'walk') {
        setCeilingsVisible(true);
      }
      renderCameraModeButtons(state);
      renderTopBar(state);
      requestRender();
    }
  });
  camModes.attachWalkControls(document.getElementById('walk-controls'));
  camModes.setToolMode(state.toolMode);

  // 3D Tape Measure Tool (Mode 4 / M)
  tapeMeasure = new TapeMeasureTool({
    domElement: renderer.domElement,
    getCamera: () => camModes.activeCamera,
    scene,
    onChange: (msg) => {
      renderModeDockAndSubbar(state, getDockExtra());
      requestRender();
      if (msg) showToast(msg);
    }
  });

  // Mode-Aware Direct 3D Furniture Manipulator & Paint Brush Picker
  manipulator = new FurnitureManipulator({
    domElement: renderer.domElement,
    getCamera: () => camModes.activeCamera,
    getControls: () => camModes.activeControls,
    getToolMode: () => state.toolMode,
    scene,
    movableGroup,
    getItems: () => state.items,
    isBlocked: () => camModes.mode === 'walk',
    onSelect: (item, clearance) => {
      if (item) {
        if (item.kind === 'bed' && ['ch3', 'ch1', 'ch2'].includes(item.room)) {
          state.activeBedRoom = item.room;
          renderBedSection(state);
        }
        setSelection({ kind: 'movable', uid: item.uid }, clearance);
      } else if (currentSelection?.kind === 'movable') {
        setSelection(null);
      }
      requestRender();
    },
    onSelectContext: (ctx) => {
      if (!ctx) {
        setSelection(null);
        return;
      }
      if (ctx.kind === 'wall' && state.roomPaints[ctx.roomId]) {
        state.activePaintRoom = ctx.roomId;
        renderPaintPanel(state);
        setSelection(ctx);
      } else if (ctx.kind === 'kitchen') {
        setSelection({ kind: 'kitchen' });
      }
      requestRender();
    },
    onPaintWall: (roomId) => {
      if (!state.roomPaints[roomId]) return;
      state.activePaintRoom = roomId;
      state.roomPaints[roomId] = {
        paintId: state.activeBrushPaintId,
        coverage: state.activeBrushCoverage
      };
      applyAllRoomPaints();
      renderPaintPanel(state);
      renderTopBar(state);
      if (state.openDrawer === 'budget') renderBudgetPanel(state, lastDiagnostics);
      store.commit('Peinture');
      notifyRayTracerMaterialChange();
      const pDef = DULUX_PAINTS.find(p => p.id === state.activeBrushPaintId);
      const rm = ROOMS.find(r => r.id === roomId);
      showToast(`🎨 Painted ${rm?.shortName || roomId} → ${pDef?.shortName || state.activeBrushPaintId}`);
    },
    onHoverWall: (roomId) => {
      if (hoveredWallRoom !== roomId) {
        hoveredWallRoom = roomId;
        if (state.toolMode === 'paint') {
          renderModeDockAndSubbar(state, getDockExtra());
        }
      }
    },
    onTransformLive: () => {
      requestRender();
    },
    onTransformEnd: (item, action) => {
      const en = state.locale === 'en';
      store.commit(action === 'rotate' ? (en ? 'Rotate' : 'Rotation') : (en ? 'Move' : 'Déplacement'));
      refreshOverlaysAndDiagnostics();
      notifyRayTracerGeometryChange();
    },
    onLiveClearance: (clearance) => {
      updateInspectorClearanceText(clearance);
    }
  });
  manipulator.attachSelectionControls(document.getElementById('workspace-tools'), () => setToolMode('arrange', { silent: true }));
  manipulator.syncToolMode(state.toolMode);

  rebuildAllMovables();
  applyAllRoomPaints();
  setBuildingContextVisible(state.showBuilding);
  setCurtainsVisible(state.showCurtains);
  setCeilingsVisible(state.showCeilings);
  applyAmbillySun();
  refreshOverlaysAndDiagnostics();

  display = createDisplayManager({
    renderer, viewport: document.getElementById('viewport'), postPipeline, sunLight,
    setAspect: (w, h) => camModes.setAspect(w, h),
    getTracer: () => rayTracer?.active ? rayTracer : null,
    requestRender, tier: state.qualityTier, effects: state.postFxQuality,
    onLost() {
      studio?.cancel();
      rtActive = false;
      perfHud?.traceStopped();
      document.getElementById('rt-hud').classList.add('hidden');
      renderModeDockAndSubbar(state, getDockExtra());
      const previous = rayTracer;
      rayTracer = null;
      try { previous?.dispose?.(); } catch { /* Context is unavailable. */ }
      showToast('WebGL interrompu · WebGL interrupted');
    },
    onRestored() {
      skyIBL.dispose();
      skyIBL = new DynamicSkyIBL(renderer);
      applyAmbillySun();
      requestRender();
      showToast('Vue restaurée · View restored');
    }
  });

}

function rebuildAllMovables() {
  clearGroupAndDispose(movableGroup);
  for (const item of state.items) {
    movableGroup.add(buildFurnitureItemMesh(item));
  }
  if (manipulator) manipulator.updateSelectionVisual();
  requestRender();
}

function rebuildSingleMovable(uid) {
  const old = movableGroup.children.find(m => m.userData.uid === uid);
  if (old) {
    movableGroup.remove(old);
    disposeObject3D(old);
  }
  const item = state.items.find(i => i.uid === uid);
  if (item) {
    const mesh = buildFurnitureItemMesh(item);
    movableGroup.add(mesh);
    if (manipulator && manipulator.selectedUid === uid) {
      manipulator.updateSelectionVisual();
      currentClearance = manipulator.computeClearance(item, mesh);
      renderContextualInspector(state, currentSelection, currentClearance);
    }
  }
  refreshOverlaysAndDiagnostics();
  requestRender();
}

function rebuildLights() {
  dynamicFixtureLights = buildLightFixtures(fixturesGroup, state.roomFixtures, state.lightingMode);
  if (rayTracer) Object.assign(rayTracer.lightRefs, { pendantLights: dynamicFixtureLights, roomFixtures: state.roomFixtures });
  requestRender();
}

function applyAllRoomPaints() {
  const whiteDef = DULUX_PAINTS[0];
  for (const [roomId, cfg] of Object.entries(state.roomPaints)) {
    const mats = apartmentShell.roomPaintMaterials[roomId];
    if (!mats) continue;
    const pDef = DULUX_PAINTS.find(p => p.id === cfg.paintId) || whiteDef;
    if (cfg.coverage === 'accent') {
      mats.main.color.set(whiteDef.hex);
      mats.main.roughness = whiteDef.roughness;
      mats.accent.color.set(pDef.hex);
      mats.accent.roughness = pDef.roughness;
    } else {
      mats.main.color.set(pDef.hex);
      mats.main.roughness = pDef.roughness;
      mats.accent.color.set(pDef.hex);
      mats.accent.roughness = pDef.roughness;
    }
    mats.main.needsUpdate = true;
    mats.accent.needsUpdate = true;
  }
  requestRender();
}

// An import already in flight is shared across switches. Read the current
// state when it resolves so an older scenario cannot re-enable the exterior.
function loadExterior() {
  if (!state.showBuilding || cassiopeeEnv) return Promise.resolve();
  return exteriorLoad ??= import('./environment/cassiopeeBuilding.js').then(({ buildCassiopeeEnvironment }) => {
    if (!state.showBuilding) return;
    cassiopeeEnv = buildCassiopeeEnvironment(scene);
    cassiopeeEnv.setUpperFloorsVisible(state.showCeilings);
    cassiopeeEnv.updateSky(computeAmbillySun(state.sunSeason, state.sunHour), state.d65Override);
    apartmentShell.studioGroundPlane.visible = false;
    notifyRayTracerGeometryChange();
    requestRender();
  }).catch(() => {
    showToast('Extérieur indisponible · Exterior unavailable');
  }).finally(() => { exteriorLoad = null; });
}

function setBuildingContextVisible(visible) {
  state.showBuilding = Boolean(visible);
  if (cassiopeeEnv) cassiopeeEnv.setVisible(state.showBuilding);
  apartmentShell.studioGroundPlane.visible = !state.showBuilding || !cassiopeeEnv;
  if (display && state.showBuilding) void loadExterior();
  const lbl = document.getElementById('lbl-building');
  if (lbl) lbl.textContent = state.showBuilding ? 'ON' : 'Plinth';
  notifyRayTracerGeometryChange();
  requestRender();
}

function setCurtainsVisible(visible) {
  state.showCurtains = Boolean(visible);
  if (apartmentShell?.curtainGroup) apartmentShell.curtainGroup.visible = state.showCurtains;
  const lbl = document.getElementById('lbl-curtains');
  if (lbl) lbl.textContent = state.showCurtains ? 'ON' : 'OFF';
  notifyRayTracerGeometryChange();
  requestRender();
}

function setCeilingsVisible(visible) {
  state.showCeilings = Boolean(visible);
  if (apartmentShell?.ceilingGroup) apartmentShell.ceilingGroup.visible = state.showCeilings;
  if (cassiopeeEnv?.setUpperFloorsVisible) cassiopeeEnv.setUpperFloorsVisible(state.showCeilings);
  const lbl = document.getElementById('lbl-roof');
  if (lbl) lbl.textContent = state.showCeilings ? 'ON' : 'Cutaway';
  notifyRayTracerGeometryChange();
  requestRender();
}

function applyAmbillySun() {
  const sunData = computeAmbillySun(state.sunSeason, state.sunHour);
  const prevLightingMode = state.lightingMode;
  fillLight.color.setHex(state.d65Override ? 0xffffff : 0xE8F0FA);
  hemiLight.color.setHex(state.d65Override ? 0xffffff : 0xFFFDF8);
  hemiLight.groundColor.setHex(state.d65Override ? 0xffffff : 0xCCC5BA);

  if (state.d65Override) {
    state.lightingMode = 'daylight';
    scene.background = new THREE.Color('#ECECE9');
    scene.environmentIntensity = 0.65;
    hemiLight.intensity = 0.85;
    sunLight.color.set('#FFFFFF');
    sunLight.intensity = 1.45;
    sunLight.position.set(2.0, 14.0, 8.0);
    fillLight.intensity = 0.55;
    renderer.toneMappingExposure = 1.00;
  } else {
    state.lightingMode = sunData.lightsRecommendedOn ? 'evening' : 'morning';
    scene.background = sunData.skyHorizon.clone();
    scene.environmentIntensity = sunData.envIntensity * 1.15;
    hemiLight.intensity = sunData.hemiIntensity;
    sunLight.color.copy(sunData.sunColor);
    sunLight.intensity = sunData.sunIntensity * 1.08;
    sunLight.position.set(
      5.6 + sunData.dir.x * 24,
      Math.max(2.2, sunData.dir.y * 24),
      5.6 + sunData.dir.z * 24
    );
    fillLight.intensity = sunData.isNight ? 0.14 : 0.38;
    renderer.toneMappingExposure = sunData.isNight ? 1.08 : 1.02;
  }

  // Update dynamic sky-synced IBL reflections (when not in RT mode)
  if (!rtActive && skyIBL && !display?.lost) {
    scene.environment = skyIBL.update(sunData, state.d65Override, display?.tier);
  }

  if (cassiopeeEnv) cassiopeeEnv.updateSky(sunData, state.d65Override);

  if (prevLightingMode !== state.lightingMode || !fixturesGroup.children.length) {
    rebuildLights();
  }

  const timeStr = formatHour(state.sunHour);
  const dirLbl = compassLabel(sunData.azimuthDeg);
  const tVal = document.getElementById('sun-time-val');
  if (tVal) tVal.textContent = timeStr;
  const subTime = document.getElementById('sub-sun-time');
  if (subTime) subTime.textContent = timeStr;
  const subSlider = document.getElementById('sub-sun-slider');
  if (subSlider && Number(subSlider.value) !== state.sunHour) subSlider.value = String(state.sunHour);
  const aVal = document.getElementById('sun-angles-val');
  if (aVal) aVal.textContent = `Az ${Math.round(sunData.azimuthDeg)}° (${dirLbl}) · Elev ${Math.round(sunData.elevationDeg)}°`;
  const srLbl = document.getElementById('sun-sunrise-lbl');
  if (srLbl) srLbl.textContent = `Sunrise ${formatHour(sunData.sunriseHour)}`;
  const ssLbl = document.getElementById('sun-sunset-lbl');
  if (ssLbl) ssLbl.textContent = `Sunset ${formatHour(sunData.sunsetHour)}`;
  const slider = document.getElementById('sun-hour-slider');
  if (slider && Number(slider.value) !== state.sunHour) slider.value = String(state.sunHour);

  if (rtActive && rayTracer) rayTracer.syncAmbillySun(sunData, state.d65Override);
  requestRender();
}

function flyToView(viewKey) {
  state.activeView = viewKey;
  if (viewKey === 'plan2d') {
    camTween = null;
    if (rtActive) toggleRayTracing();
    camModes.setMode('plan2d');
    renderTopBar(state);
    return;
  }

  if (camModes.mode !== 'orbit') {
    camModes.setMode('orbit');
  }

  let camSpec;
  let wantCeilings = false;

  if (viewKey === 'cutaway') {
    camSpec = OVERVIEW_CAMERAS.cutaway;
    wantCeilings = false;
  } else {
    const r = ROOMS.find(rm => rm.id === viewKey);
    if (!r) return;
    camSpec = r.camera;
    wantCeilings = true;
    if (['ch3', 'ch1', 'ch2'].includes(viewKey)) state.activeBedRoom = viewKey;
    if (state.roomPaints[viewKey]) state.activePaintRoom = viewKey;
  }

  setCeilingsVisible(wantCeilings);
  camTween = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...camSpec.pos),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...camSpec.target),
    t: 0
  };
  renderTopBar(state);
  renderQuickAddGrid(state);
  renderPaintPanel(state);
  renderBedSection(state);
  requestRender();
}

function flyToCustomCamera(pos, target, ceilings = true) {
  if (camModes.mode !== 'orbit') camModes.setMode('orbit');
  setCeilingsVisible(ceilings);
  camTween = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...pos),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...target),
    t: 0
  };
  requestRender();
}

/* =========================================================================
 * 3. UNDO / REDO / SCENARIOS / FULL STATE APPLY
 * ========================================================================= */
function refreshDesign() {
  manipulator.select(null, { silent: true });
  setSelection(null);
  display.setTier(state.qualityTier);
  const tier = document.querySelector('#quality-select');
  if (tier) tier.value = state.qualityTier;
  setBuildingContextVisible(state.showBuilding);
  setCurtainsVisible(state.showCurtains);
  rebuildAllMovables();
  applyAllRoomPaints();
  kitchenBuilder.applyAll(state.kitchen);
  rebuildLights();
  applyAmbillySun();
  refreshOverlaysAndDiagnostics();
  renderAllPanels(state, lastDiagnostics, getDockExtra());
  refreshInspector();
  syncLocale();
  notifyRayTracerGeometryChange();
  void hydrateAssets();
}

async function hydrateAssets() {
  const request = ++hydrationId;
  const items = state.items;
  const loaded = await hydrateGlbCache(items, missing => {
    if (request === hydrationId && missing.length) showToast('GLB manquant · Missing GLB (' + missing.length + ')');
  });
  if (request !== hydrationId || items !== state.items || !loaded) return;
  rebuildAllMovables();
  notifyRayTracerGeometryChange();
  requestRender();
}

function undo() {
  if (!store.undo()) return showToast('Nothing to undo');
  refreshDesign();
  showToast('Undone');
}

function redo() {
  if (!store.redo()) return showToast('Nothing to redo');
  refreshDesign();
  showToast('Redone');
}

/* =========================================================================
 * 4. ON-DEMAND PHOTO RENDER (OVERHAULED WEBGL2 GPU PATH TRACER)
 * ========================================================================= */
function notifyRayTracerGeometryChange() {
  if (rtActive && rayTracer) rayTracer.notifyGeometryChanged();
}

function notifyRayTracerMaterialChange() {
  if (rtActive && rayTracer) rayTracer.notifyMaterialsChanged();
}

function renderAndSavePhoto() {
  return studio.savePhoto();
}

function mountPhotography() {
  const root = document.getElementById('studio-extras');
  return mountStudio(root, {
    renderer, store, camera, controls, getTracer: () => rtActive ? rayTracer : null,
    startTrace: toggleRayTracing, requestRender, syncDisplay: () => display.sync(), showToast,
    jump(id, sunset) {
      sunPlaying = false;
      camTween = null;
      if (camModes.mode !== 'orbit') camModes.setMode('orbit');
      const view = ROOMS.find(r => r.id === id).camera;
      state.activeView = id;
      controls.target.set(...view.target);
      camera.position.set(...view.pos);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld(true);
      camModes.updateAutoHideWalls();
      if (sunset) {
        state.d65Override = false;
        state.sunHour = computeAmbillySun(state.sunSeason, state.sunHour).sunsetHour - 0.15;
      }
      setCeilingsVisible(true);
      applyAmbillySun();
      renderTopBar(state);
      rayTracer?.notifyCameraChanged();
      requestRender();
    },
    restoreScene() {
      setCeilingsVisible(state.showCeilings);
      applyAmbillySun();
      renderTopBar(state);
      requestRender();
    }
  });
}

function saveViewportPng() {
  const a = document.createElement('a');
  a.download = `cassiopee-ambilly-render-${Date.now()}.png`;
  a.href = renderer.domElement.toDataURL('image/png');
  a.click();
  showToast('Saved high-res PNG render!');
}

async function toggleRayTracing() {
  const hud = document.getElementById('rt-hud');
  const launchBtn = document.getElementById('sub-launch-rt');

  if (tracePending || display.lost) return;
  if (rtActive && rayTracer) {
    studio?.cancel();
    rayTracer.disable();
    perfHud?.traceStopped();
    rtActive = false;
    hud.classList.add('hidden');
    renderModeDockAndSubbar(state, getDockExtra());
    applyAmbillySun();
    display.sync();
    studio?.refresh();
    showToast('Realtime');
    return;
  }

  sunPlaying = false;
  document.getElementById('btn-sun-play').textContent = state.locale === 'fr' ? '▶ Lire' : '▶ Play';
  if (state.toolMode !== 'studio') setToolMode('studio', { silent: true });
  // Ensure Perspective camera for Path Tracing
  if (camModes.mode === 'plan2d') camModes.setMode('orbit');
  if (launchBtn) launchBtn.textContent = '⏳ Building BVH…';
  perfHud?.traceRequested();

  try {
    tracePending = true;
    const [mod] = await Promise.all([import('./raytracer.js'), loadExterior()]);
    if (display.lost || state.toolMode !== 'studio') return;
    if (!rayTracer) {
      rayTracer = new mod.KitchenRayTracer({
        renderer,
        scene,
        camera,
        controls,
        lightRefs: {
          sunLight,
          fillLight,
          rimLight: hemiLight,
          underCabLights: [],
          roomFixtures: state.roomFixtures, pendantLights: dynamicFixtureLights
        },
        constants: { WALL_CAB_BOT: 1.48, BACK_WALL_Z: 3.13, LEFT_WALL_X: 0.26, CEILING_Y: 2.50 }
      });
      document.getElementById('sidebar-rt-gpu').textContent = rayTracer.gpuLabel;
      if (display.preferredTraceProfile === 'fast') rayTracer.setProfile('fast');
    }

    rayTracer.lightRefs.pendantLights = dynamicFixtureLights;
    if (manipulator.selectedUid) manipulator.select(null);
    setSelection(null);

    const sunData = computeAmbillySun(state.sunSeason, state.sunHour);
    await rayTracer.enable({ sunData, d65Override: state.d65Override }, () => {});
    if (!rayTracer || display.lost || state.toolMode !== 'studio') {
      rayTracer?.disable();
      return;
    }
    rtActive = true;
    display.sync();
    hud.classList.remove('hidden');
    renderModeDockAndSubbar(state, getDockExtra());
    updateRtHudControls();
    requestRender();
    showToast(`Photo Path Tracing active (${rayTracer.gpuLabel} · ${rayTracer.profileKey.toUpperCase()})`);
  } catch (err) {
    perfHud?.traceStopped();
    try { rayTracer?.dispose?.(); } catch {}
    rayTracer = null;
    rtActive = false;
    applyAmbillySun();
    display.sync();
    renderModeDockAndSubbar(state, getDockExtra());
    showToast(`Ray tracing failed: ${err?.message || err}`);
  } finally {
    tracePending = false;
    if (!rtActive) {
      perfHud?.traceStopped();
      renderModeDockAndSubbar(state, getDockExtra());
    }
  }
}

function updateRtHudControls() {
  studio?.refresh();
  if (!rayTracer) return;
  document.querySelectorAll('.rt-prof-btn').forEach(btn => {
    const active = btn.dataset.rtProf === rayTracer.profileKey;
    btn.className = `rt-prof-btn py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
      active ? 'bg-amber-400 text-amber-950' : 'bg-white/10 hover:bg-white/20 text-white'
    }`;
  });
  const dLabels = { off: 'Off', ai: 'AI' };
  document.getElementById('btn-rt-denoise').textContent = `Denoise: ${dLabels[rayTracer.denoiseMode]}`;
  const lLabels = { auto: 'Auto', on: 'ON', off: 'OFF' };
  document.getElementById('btn-rt-lamps').textContent = `Lamps: ${lLabels[rayTracer.lampsMode]}`;
  document.getElementById('rt-ev-slider').value = String(rayTracer.exposureEv);
  document.getElementById('rt-ev-val').textContent = `${rayTracer.exposureEv >= 0 ? '+' : ''}${rayTracer.exposureEv.toFixed(1)} EV`;
}

/* =========================================================================
 * 5. TOAST, ITEM ACTIONS & PROMPT EXECUTION
 * ========================================================================= */
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = '0'; }, 2400);
}

function rotateSelected(rad) {
  manipulator.rotateSelected(rad);
}

function duplicateSelected() {
  const ids = new Set(manipulator.selectedUids);
  if (!ids.size) return;
  const clones = state.items.filter(item => ids.has(item.uid)).map((item, index) => ({
    ...structuredClone(item), uid: 'dup-' + Date.now().toString(36) + '-' + index,
    x: item.x + 0.35, z: item.z + 0.35
  }));
  state.items.push(...clones);
  for (const clone of clones) rebuildSingleMovable(clone.uid);
  manipulator.selectMany(clones.map(item => item.uid));
  store.commit(state.locale === 'en' ? 'Copy' : 'Copie');
  notifyRayTracerGeometryChange();
  showToast(state.locale === 'en' ? 'Copied · ' + clones.length : 'Copie · ' + clones.length);
}

function deleteSelected() {
  const ids = new Set(manipulator.selectedUids);
  if (!ids.size) return;
  manipulator.select(null);
  state.items = state.items.filter(item => !ids.has(item.uid));
  for (const uid of ids) delete state.purchases['item:' + uid];
  setSelection(null);
  rebuildAllMovables();
  store.commit(state.locale === 'en' ? 'Delete' : 'Suppression');
  refreshOverlaysAndDiagnostics();
  renderAllPanels(state, lastDiagnostics, getDockExtra());
  notifyRayTracerGeometryChange();
  showToast(state.locale === 'en' ? 'Removed · ' + ids.size : 'Suppression · ' + ids.size);
}

function findFreeSpotInRoom(roomId, w, d) {
  const room = ROOMS.find(r => r.id === roomId) || ROOMS[0];
  const b = room.bounds;

  const collides = (cx, cz, fw, fd) => {
    if (roomId === 'sejour' && (cx + fw / 2 > 1.85) && (cz - fd / 2 < 5.52)) return true;
    for (const it of state.items) {
      if (it.kind === 'rug') continue;
      const b = getFootprintBounds(it, getFootprintForItem(it));
      if (Math.abs(cx - b.centerX) < fw / 2 + b.halfX + 0.06 && Math.abs(cz - b.centerZ) < fd / 2 + b.halfZ + 0.06) return true;
    }
    return false;
  };

  if (roomId === 'sejour') {
    const priority = [
      { x: b.minX + d / 2 + 0.06, z: 4.55, rotY: Math.PI / 2, fw: d, fd: w },
      { x: 4.25, z: 5.52 + d / 2 + 0.04, rotY: 0, fw: w, fd: d },
      { x: 2.30, z: b.maxZ - d / 2 - 0.08, rotY: 0, fw: w, fd: d }
    ];
    for (const p of priority) {
      if (p.x - p.fw / 2 >= b.minX && p.x + p.fw / 2 <= b.maxX && p.z - p.fd / 2 >= b.minZ && p.z + p.fd / 2 <= b.maxZ) {
        if (!collides(p.x, p.z, p.fw, p.fd)) {
          return { x: Math.round(p.x * 20) / 20, z: Math.round(p.z * 20) / 20, rotY: p.rotY };
        }
      }
    }
  }

  for (const ori of [{ rotY: 0, fw: w, fd: d }, { rotY: Math.PI / 2, fw: d, fd: w }]) {
    const padX = ori.fw / 2 + 0.06;
    const padZ = ori.fd / 2 + 0.06;
    for (let z = b.minZ + padZ; z <= b.maxZ - padZ; z += 0.25) {
      for (let x = b.minX + padX; x <= b.maxX - padX; x += 0.25) {
        if (!collides(x, z, ori.fw, ori.fd)) {
          return { x: Math.round(x * 20) / 20, z: Math.round(z * 20) / 20, rotY: ori.rotY };
        }
      }
    }
  }
  return { x: Math.round(((b.minX + b.maxX) / 2) * 20) / 20, z: Math.round(((b.minZ + b.maxZ) / 2) * 20) / 20, rotY: 0 };
}

async function executePrompt(text) {
  const submitBtn = document.getElementById('btn-prompt-submit');
  const fb = document.getElementById('prompt-feedback');
  const selectedItem = state.items.find(i => i.uid === manipulator?.selectedUid) || null;
  const { interpretPromptAsync, applyLocalEditPatch } = await import('./promptStudio.js');
  const aiConfig = loadAiConfig();

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = aiConfig.provider !== 'local' && aiConfig.apiKey ? '✨ LLM Modelising 3D…' : '✨ Modelising…';
  }

  let res;
  try {
    res = await interpretPromptAsync(text, { activeRoom: getAddTargetRoom(state), selectedItem, aiConfig });
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '✨ Modelise & Apply';
    }
  }

  if (fb) {
    fb.textContent = res.message;
    fb.classList.remove('hidden');
  }
  if (res.type === 'noop') {
    showToast(res.message);
    return;
  }

  if (res.type === 'setSun') {
    state.d65Override = false;
    if (res.season) state.sunSeason = res.season;
    if (res.hour !== null) state.sunHour = Math.max(5.5, Math.min(22.5, res.hour));
    applyAmbillySun();
  } else if (res.type === 'editSelected') {
    const item = state.items.find(i => i.uid === res.uid);
    if (item) {
      applyLocalEditPatch(item, res.patch);
      rebuildSingleMovable(item.uid);
      manipulator.select(item.uid);
      notifyRayTracerGeometryChange();
    }
  } else if (res.type === 'replaceCustomSpec') {
    const item = state.items.find(i => i.uid === res.uid);
    if (item) {
      item.label = res.label;
      item.w = res.w; item.d = res.d; item.h = res.h;
      item.spec = res.spec;
      rebuildSingleMovable(item.uid);
      manipulator.select(item.uid);
      notifyRayTracerGeometryChange();
    }
  } else if (res.type === 'paintRoom') {
    state.roomPaints[res.roomId] = { paintId: res.paintId, coverage: res.accentOnly ? 'accent' : 'all' };
    state.activePaintRoom = res.roomId;
    applyAllRoomPaints();
    flyToView(res.roomId);
    notifyRayTracerMaterialChange();
  } else if (res.type === 'updateTable') {
    const tb = state.items.find(i => i.kind === 'diningTable');
    if (tb) {
      if (res.modelId) tb.modelId = res.modelId;
      if (res.extensionStep !== null) tb.extensionStep = res.extensionStep;
      rebuildSingleMovable(tb.uid);
      manipulator.select(tb.uid);
      flyToView('sejour');
      notifyRayTracerGeometryChange();
    }
  } else if (res.type === 'updateBed') {
    const bed = state.items.find(i => i.kind === 'bed' && i.room === res.roomId);
    if (bed) {
      bed.modelId = res.modelId;
      const def = IKEA_BEDS.find(b => b.id === res.modelId);
      if (def) bed.finish = def.defaultFinish;
      rebuildSingleMovable(bed.uid);
      manipulator.select(bed.uid);
      flyToView(res.roomId);
      notifyRayTracerGeometryChange();
    }
  } else if (res.type === 'updateSofa') {
    const sofa = state.items.find(i => i.kind === 'sofa');
    if (sofa) {
      sofa.modelId = res.modelId;
      rebuildSingleMovable(sofa.uid);
      manipulator.select(sofa.uid);
      flyToView('sejour');
      notifyRayTracerGeometryChange();
    }
  } else if (res.type === 'updateKitchenDoor') {
    state.kitchen.doorId = res.doorId;
    kitchenBuilder.applyDoor(res.doorId);
    flyToView('kitchen');
    notifyRayTracerGeometryChange();
  } else if (res.type === 'spawnComponent') {
    const spot = findFreeSpotInRoom(res.item.room, res.item.w, res.item.d);
    res.item.x = spot.x;
    res.item.z = spot.z;
    res.item.rotY = spot.rotY || 0;
    state.items.push(res.item);
    state.customLibrary.unshift({ label: res.item.label, promptSource: res.item.promptSource, spec: res.item.spec, w: res.item.w, d: res.item.d, h: res.item.h });
    rebuildSingleMovable(res.item.uid);
    manipulator.select(res.item.uid);
    flyToView(res.item.room);
    notifyRayTracerGeometryChange();
  }

  store.commit('Création');
  renderAllPanels(state, lastDiagnostics, getDockExtra());
  refreshInspector();
  showToast(res.message);
}

/* =========================================================================
 * WORKSPACE EVENTS
 * ========================================================================= */
function bindEvents() {
  // ---- TOP HEADER BAR ----
  document.getElementById('room-jump-select').addEventListener('change', (e) => {
    flyToView(e.target.value);
  });

  document.querySelectorAll('.cam-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (rtActive && btn.dataset.camMode === 'plan2d') toggleRayTracing();
      camModes.setMode(btn.dataset.camMode);
      showToast(
        btn.dataset.camMode === 'plan2d'
          ? 'True 2D Orthographic Blueprint mode'
          : btn.dataset.camMode === 'walk'
            ? 'Eye-Level Walkthrough (1.65 m) — use WASD + drag to look'
            : '3D Orbit mode'
      );
    });
  });

  document.getElementById('btn-undo').addEventListener('click', undo);
  document.getElementById('btn-redo').addEventListener('click', redo);

  bindProjectFiles({ store, refreshDesign, renderScenarioButtons, showToast, resetTools() {
    setToolMode('navigate', { silent: true });
    camModes.setMode('orbit');
    flyToView('cutaway');
  } });
  const tierControl = document.getElementById('quality-select');
  tierControl.value = state.qualityTier;
  tierControl.addEventListener('change', () => {
    state.qualityTier = tierControl.value;
    display.setTier(state.qualityTier);
    applyAmbillySun();
    store.save();
    showToast(display.tier.toUpperCase());
  });
  document.getElementById('locale-select').addEventListener('change', event => {
    state.locale = event.currentTarget.value;
    store.save();
    renderAllPanels(state, lastDiagnostics, getDockExtra());
    refreshInspector();
    syncLocale();
    manipulator.updateSelectionVisual();
  });

  document.getElementById('budget-content').addEventListener('shopping-change', () => {
    store.commit(state.locale === 'fr' ? 'Achats' : 'Shopping');
    renderTopBar(state);
  });
  document.getElementById('top-budget-pill').addEventListener('click', () => openDrawer('budget'));

  document.getElementById('btn-theme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    renderTheme(state);
    store.save();
    showToast(state.theme === 'dark' ? '🌙 Dark ArchViz Obsidian Studio' : '☀️ Warm Alabaster Light Studio');
  });

  const shortcutsModal = document.getElementById('shortcuts-modal');
  document.getElementById('btn-shortcuts').addEventListener('click', () => {
    shortcutsModal.classList.toggle('hidden');
  });
  document.getElementById('btn-close-shortcuts').addEventListener('click', () => {
    shortcutsModal.classList.add('hidden');
  });
  shortcutsModal.addEventListener('click', (e) => {
    if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden');
  });

  // ---- LAYERS & DISPLAY OVERLAYS POPOVER ----
  document.getElementById('btn-roof').addEventListener('click', () => setCeilingsVisible(!state.showCeilings));
  document.getElementById('btn-building').addEventListener('click', () => {
    setBuildingContextVisible(!state.showBuilding);
    store.save();
    showToast(state.showBuilding ? '4th Floor (R+4) Ambilly view ON' : 'Studio Plinth mode');
  });
  document.getElementById('btn-curtains').addEventListener('click', () => {
    setCurtainsVisible(!state.showCurtains);
    store.save();
  });
  document.getElementById('btn-autowalls').addEventListener('click', () => {
    state.autoHideWalls = !state.autoHideWalls;
    camModes.setAutoHideWalls(state.autoHideWalls);
    document.getElementById('lbl-autowalls').textContent = state.autoHideWalls ? 'ON' : 'OFF';
    requestRender();
    showToast(state.autoHideWalls ? 'Auto-Hide exterior walls ON' : 'Auto-Hide exterior walls OFF');
  });
  document.getElementById('btn-door-swings').addEventListener('click', () => {
    state.showDoorSwings = !state.showDoorSwings;
    document.getElementById('lbl-door-swings').textContent = state.showDoorSwings ? 'ON' : 'OFF';
    refreshOverlaysAndDiagnostics();
    showToast(state.showDoorSwings ? 'Door & Appliance Swing Overlay ON' : 'Door Swings OFF');
  });
  document.getElementById('btn-tma-overlay').addEventListener('click', () => {
    state.showTmaOverlay = !state.showTmaOverlay;
    document.getElementById('lbl-tma-overlay').textContent = state.showTmaOverlay ? 'ON' : 'OFF';
    refreshOverlaysAndDiagnostics();
    showToast(state.showTmaOverlay ? 'TMA Electrical & Plumbing Plan ON' : 'TMA Overlay OFF');
  });
  document.getElementById('btn-snap').addEventListener('click', () => {
    manipulator.snapEnabled = !manipulator.snapEnabled;
    manipulator.wallSnapEnabled = manipulator.snapEnabled;
    document.getElementById('lbl-snap').textContent = manipulator.snapEnabled ? 'ON' : 'OFF';
    showToast(manipulator.snapEnabled ? '5 cm Grid & Magnetic Wall Snap ON' : 'Free Dragging ON');
  });
  document.getElementById('btn-postfx').addEventListener('click', () => {
    const order = ['high', 'fast', 'off'];
    const next = order[(order.indexOf(state.postFxQuality) + 1) % order.length];
    state.postFxQuality = next;
    display.setEffects(next);
    document.getElementById('lbl-postfx').textContent = next.toUpperCase();
    requestRender();
    showToast(`Realtime AO & Bloom FX: ${next.toUpperCase()}`);
  });

  // ---- LEFT ICON RAIL & LIBRARY DRAWER ----
  document.getElementById('left-rail').addEventListener('click', (e) => {
    const btn = e.target.closest('.rail-btn');
    if (btn?.dataset.drawer) openDrawer(btn.dataset.drawer);
  });
  document.getElementById('btn-close-drawer').addEventListener('click', () => {
    state.openDrawer = null;
    renderLeftRailAndDrawer(state);
  });

  // ---- BOTTOM 5-MODE DOCK & CONTEXTUAL SUB-BAR ----
  document.getElementById('mode-dock').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tool-mode]');
    if (btn?.dataset.toolMode) setToolMode(btn.dataset.toolMode);
  });

  const subbar = document.getElementById('mode-subbar');
  subbar.addEventListener('click', (e) => {
    const paintBtn = e.target.closest('[data-brush-paint]');
    if (paintBtn) {
      state.activeBrushPaintId = paintBtn.dataset.brushPaint;
      renderModeDockAndSubbar(state, getDockExtra());
      return;
    }
    const covBtn = e.target.closest('[data-brush-cov]');
    if (covBtn) {
      state.activeBrushCoverage = covBtn.dataset.brushCov;
      renderModeDockAndSubbar(state, getDockExtra());
      return;
    }
    if (e.target.closest('#sub-measure-clear')) {
      tapeMeasure.clearAll();
      showToast('Cleared measurements');
      return;
    }
    if (e.target.closest('#sub-photo-grid')) {
      state.showPhotoGrid = !state.showPhotoGrid;
      renderModeDockAndSubbar(state, getDockExtra());
      return;
    }
    if (e.target.closest('#sub-launch-rt')) {
      toggleRayTracing();
      return;
    }
    if (e.target.closest('#sub-snap-png')) {
      if (rtActive) renderAndSavePhoto(); else saveViewportPng();
    }
  });
  subbar.addEventListener('input', (e) => {
    if (e.target.id === 'sub-sun-slider') {
      state.d65Override = false;
      state.sunHour = parseFloat(e.target.value);
      applyAmbillySun();
      store.save();
    }
  });

  // ---- PHOTO RENDER (RT) FLOATING HUD CONTROLS ----
  document.querySelectorAll('.rt-prof-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!rayTracer) return;
      rayTracer.setProfile(btn.dataset.rtProf);
      updateRtHudControls();
      requestRender();
    });
  });
  document.getElementById('rt-ev-slider').addEventListener('input', (e) => {
    if (!rayTracer) return;
    rayTracer.setExposureEv(parseFloat(e.target.value));
    updateRtHudControls();
  });
  document.getElementById('btn-rt-denoise').addEventListener('click', () => {
    if (!rayTracer) return;
    rayTracer.setDenoiseMode(rayTracer.denoiseMode === 'ai' ? 'off' : 'ai');
    requestRender();
    updateRtHudControls();
  });
  document.getElementById('btn-rt-photo').addEventListener('click', () => {
    renderAndSavePhoto();
  });
  document.getElementById('btn-rt-lamps').addEventListener('click', () => {
    if (!rayTracer) return;
    const modes = ['auto', 'on', 'off'];
    const next = modes[(modes.indexOf(rayTracer.lampsMode) + 1) % modes.length];
    rayTracer.setLampsMode(next);
    updateRtHudControls();
    requestRender();
  });

  const { swapKitchenAB } = bindCatalogue({
    store, manipulator, kitchenBuilder, movableGroup, applyAllRoomPaints, refreshInspector,
    rebuildSingleMovable, notifyRayTracerGeometryChange, notifyRayTracerMaterialChange, requestRender,
    showToast, flyToView, flyToCustomCamera, setToolMode, setSelection, rotateSelected, duplicateSelected,
    deleteSelected, executePrompt, findFreeSpotInRoom
  });

  // ---- DRAWER 4: AMBILLY SUN & TMA LIGHTS ----
  document.getElementById('sun-hour-slider').addEventListener('input', (e) => {
    state.d65Override = false;
    state.sunHour = parseFloat(e.target.value);
    applyAmbillySun();
    store.save();
  });
  document.getElementById('btn-sun-play').addEventListener('click', () => {
    sunPlaying = !sunPlaying;
    state.d65Override = false;
    document.getElementById('btn-sun-play').textContent = sunPlaying ? '⏸ Pause' : '▶ Play';
    requestRender();
  });
  document.getElementById('btn-d65-toggle').addEventListener('click', () => {
    state.d65Override = !state.d65Override;
    sunPlaying = false;
    document.getElementById('btn-sun-play').textContent = '▶ Play';
    renderLightsPanel(state);
    applyAmbillySun();
    store.commit('D65');
  });
  document.getElementById('panel-lights').addEventListener('click', (e) => {
    const sBtn = e.target.closest('[data-sun-season]');
    if (sBtn) {
      state.d65Override = false;
      state.sunSeason = sBtn.dataset.sunSeason;
      renderLightsPanel(state);
      applyAmbillySun();
      store.save();
      return;
    }
    const qSun = e.target.closest('[data-sun-quick]');
    if (qSun) {
      state.d65Override = false;
      sunPlaying = false;
      document.getElementById('btn-sun-play').textContent = '▶ Play';
      state.sunHour = parseFloat(qSun.dataset.sunQuick);
      applyAmbillySun();
      store.save();
      return;
    }
    const fBtn = e.target.closest('[data-fix-room]');
    if (fBtn) {
      state.roomFixtures[fBtn.dataset.fixRoom] = fBtn.dataset.fixStyle;
      rebuildLights();
      renderLightsPanel(state);
      renderTopBar(state);
      store.commit('Éclairage'); notifyRayTracerGeometryChange();
      showToast(`Updated ${fBtn.dataset.fixRoom.toUpperCase()} light fixture`);
    }
  });

  // ---- DRAWER 5: PROMPT STUDIO & INDEXEDDB GLB IMPORT ----
  document.getElementById('prompt-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('prompt-input');
    const val = inp.value;
    inp.value = '';
    executePrompt(val);
  });

  document.getElementById('glb-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast(`Importing & saving ${file.name}…`);
      const parsed = await parseGlbFile(file);
      const rId = getAddTargetRoom(state);
      const spot = findFreeSpotInRoom(rId, parsed.w, parsed.d);
      const item = {
        uid: `glb-${Date.now().toString(36)}`,
        kind: 'customGlb',
        glbId: parsed.glbId,
        room: rId,
        label: file.name.replace(/\.(glb|gltf)$/i, ''),
        w: parsed.w, d: parsed.d, h: parsed.h,
        scaleFactor: 1.0,
        x: spot.x, z: spot.z, rotY: spot.rotY || 0
      };
      state.items.push(item);
      rebuildSingleMovable(item.uid);
      manipulator.select(item.uid);
      flyToView(rId);
      store.commit('Mobilier'); notifyRayTracerGeometryChange();
      showToast(parsed.persisted ? 'GLB · ' + item.label : 'GLB en mémoire seulement · GLB only available in this tab');
    } catch (err) {
      console.error('GLB import error:', err);
      showToast('Could not parse .glb/.gltf file');
    }
    e.target.value = '';
  });

  document.getElementById('btn-ai-save').addEventListener('click', () => {
    const cfg = {
      provider: document.getElementById('ai-provider').value,
      apiKey: document.getElementById('ai-api-key').value.trim(),
      model: document.getElementById('ai-model').value.trim() || 'gemini-2.5-flash'
    };
    saveAiConfig(cfg);
    renderPromptPanel(state);
    showToast(cfg.provider === 'local' ? 'Using Built-in Designer Modeliser' : `Saved ${cfg.provider.toUpperCase()} Live 3D Engine`);
  });

  document.getElementById('panel-prompt').addEventListener('click', (e) => {
    const exBtn = e.target.closest('[data-prompt-ex]');
    if (exBtn) { executePrompt(exBtn.dataset.promptEx); return; }
    const spBtn = e.target.closest('[data-respawn-idx]');
    if (spBtn) {
      const tpl = state.customLibrary[Number(spBtn.dataset.respawnIdx)];
      if (!tpl) return;
      const rId = getAddTargetRoom(state);
      const r = ROOMS.find(rm => rm.id === rId) || ROOMS[0];
      const spot = findFreeSpotInRoom(rId, tpl.w, tpl.d);
      const item = {
        uid: `prompt-${Date.now().toString(36)}`,
        kind: 'customParametric',
        room: rId,
        label: tpl.label,
        promptSource: tpl.promptSource,
        w: tpl.w, d: tpl.d, h: tpl.h,
        x: spot.x, z: spot.z, rotY: spot.rotY || 0,
        spec: tpl.spec
      };
      state.items.push(item);
      rebuildSingleMovable(item.uid);
      manipulator.select(item.uid);
      store.commit('Mobilier'); notifyRayTracerGeometryChange();
      showToast(`Spawned ${item.label} in ${r.shortName}`);
    }
  });

  // ---- GLOBAL KEYBOARD SHORTCUTS ----
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.target.closest?.('input,textarea,select,[contenteditable],dialog')) return;
    const key = e.key.toLowerCase();

    if ((e.ctrlKey || e.metaKey) && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    } else if ((e.ctrlKey || e.metaKey) && key === 'y') {
      e.preventDefault();
      redo();
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && ['1', '2', '3', '4', '5'].includes(e.key)) {
      const map = { '1': 'navigate', '2': 'arrange', '3': 'paint', '4': 'measure', '5': 'studio' };
      setToolMode(map[e.key]);
    } else if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    } else if (key === 'm') {
      setToolMode(state.toolMode === 'measure' ? 'navigate' : 'measure');
    } else if (key === 'r' && manipulator.selectedUid) {
      e.preventDefault();
      rotateSelected(e.shiftKey ? Math.PI / 12 : Math.PI / 2);
    } else if (key === 'g') {
      document.getElementById('btn-snap').click();
    } else if (e.key === '?') {
      shortcutsModal.classList.toggle('hidden');
    } else if (e.key === 'Escape') {
      if (!shortcutsModal.classList.contains('hidden')) {
        shortcutsModal.classList.add('hidden');
      } else if (currentSelection) {
        manipulator.select(null);
        setSelection(null);
      } else if (state.openDrawer) {
        state.openDrawer = null;
        renderLeftRailAndDrawer(state);
      } else if (state.toolMode !== 'navigate') {
        setToolMode('navigate');
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && manipulator.selectedUid) {
      deleteSelected();
    } else if (e.code === 'Space' && e.target === renderer.domElement && state.kitchen.comboA) {
      e.preventDefault();
      swapKitchenAB();
    }
  });
}

/* =========================================================================
 * 8. ON-DEMAND ANIMATION LOOP (0% IDLE GPU USAGE!) & BOOT
 * ========================================================================= */
function animate(now) {
  requestAnimationFrame(animate);
  if (display.lost) return;
  const dtSec = Math.min(0.1, (now - lastFrameTs) / 1000);
  lastFrameTs = now;

  // Ambilly Solar Timelapse
  const frozen = rayTracer?.photoActive;
  if (!frozen && sunPlaying && now - lastSunAnimTs > 45) {
    lastSunAnimTs = now;
    state.sunHour += 0.08;
    if (state.sunHour > 22.5) state.sunHour = 5.5;
    applyAmbillySun();
  }

  // Smooth Camera Tween
  if (!frozen && camTween) {
    camTween.t = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, camTween.t + dtSec * 4);
    const k = 1 - Math.pow(1 - camTween.t, 3);
    camera.position.lerpVectors(camTween.startPos, camTween.endPos, k);
    controls.target.lerpVectors(camTween.startTarget, camTween.endTarget, k);
    if (camTween.t >= 1) camTween = null;
    needsRender = true;
    if (rtActive && rayTracer) rayTracer.notifyCameraChanged();
  }

  const benchmarking = !frozen && perfHud?.advance(now);
  if (benchmarking || (!frozen && camModes.update(dtSec))) needsRender = true;
  display.frame(now, !rtActive && !benchmarking && needsRender);

  if (rtActive && rayTracer) {
    if (!rayTracer.paused || needsRender || rayTracer.hudDirty) {
      needsRender = false;
      let info;
      try {
        info = perfHud ? perfHud.measure(now, () => rayTracer.renderFrame()) : rayTracer.renderFrame();
      } catch {
        studio?.cancel();
        perfHud?.traceStopped();
        rtActive = false;
        try { rayTracer.dispose(); } catch { /* WebGL may already have been lost. */ }
        rayTracer = null;
        document.getElementById('rt-hud').classList.add('hidden');
        renderModeDockAndSubbar(state, getDockExtra());
        display.sync();
        applyAmbillySun();
        requestRender();
        showToast(state.locale === 'fr' ? 'Rendu interrompu, retour au temps réel.' : 'Render stopped, back to realtime.');
        return;
      }
      if (info && (info.paused || now - rtLastHudTs > 140)) {
        rtLastHudTs = now;
        const pct = Math.min(100, Math.round((info.samples / info.targetSamples) * 100));
        const rateStr = info.samplesPerSec > 0 && !info.converged ? ` (${info.samplesPerSec}/s)` : '';
        document.getElementById('rt-samples-text').textContent = info.isCompiling
          ? 'Compiling…'
          : `${info.samples} / ${info.targetSamples}${rateStr}`;
        document.getElementById('rt-progress-bar').style.width = `${pct}%`;
        const denoiseLabel = {
          running: 'AI Denoising…',
          done: `Clean Render Ready ✓ (AI ${Math.max(0.1, info.denoiseMs / 1000).toFixed(1)}s)`,
          failed: 'Ready (AI denoise failed, raw)',
          off: 'Render Ready ✓',
          idle: 'AI Denoising…'
        };
        document.getElementById('rt-status-text').textContent = info.isCompiling
          ? 'Compiling GPU Shader…'
          : info.converged
            ? denoiseLabel[info.denoiseState] || 'Render Ready ✓'
            : (info.photo ? 'Rendering Photo…' : 'Path Tracing…');
      }
    }
    return;
  }

  // On-demand realtime render (skips GPU work completely when idle!)
  if (needsRender) {
    needsRender = false;
    if (perfHud) perfHud.measure(now, () => postPipeline.render());
    else postPipeline.render();
  }
}

function syncLocale() {
  setWorkspaceLocale(state.locale);
  localizeDynamic(state.locale);
  studio?.refresh();
  colours?.refresh();
  if (rtActive) updateRtHudControls();
}

async function boot() {
  document.documentElement.lang = state.locale;
  initThree();
  renderAllPanels(state, lastDiagnostics, getDockExtra());
  refreshInspector();
  bindEvents();
  initWorkspace();
  initCommands({ store, refreshDesign, flyToView, setToolMode, openDrawer });
  display.sync();
  studio = mountPhotography();
  const colourRoot = document.getElementById('lighting-extras');
  colours = mountColourPanel(colourRoot, {
    renderer, getLocale: () => state.locale,
    canMeasure: () => !rtActive && !display.lost && !tracePending,
    onToneChange() { rayTracer?.redrawDisplayOnly?.(); requestRender(); },
    setLighting(mode) {
      sunPlaying = false;
      document.getElementById('btn-sun-play').textContent = '▶ Play';
      state.d65Override = mode === 'd65';
      if (mode === 'winter') { state.sunSeason = 'winter'; state.sunHour = 18; }
      renderLightsPanel(state);
      applyAmbillySun();
      store.commit('Éclairage');
    }
  });
  syncLocale();
  const query = new URLSearchParams(location.search);
  const autoRun = query.get('benchmark') === '1';
  if (autoRun) await Promise.all([loadExterior(), hydrateAssets()]);
  if (autoRun || query.get('perf') === '1') {
    try {
      const { createPerfHud } = await import('./dev/index.js');
      perfHud = createPerfHud({
        renderer, scene, camera, cutaway: OVERVIEW_CAMERAS.cutaway, requestRender, autoRun,
        thermal: query.get('thermal') === '1',
        settings: () => ({
          tier: display.tier, scale: display.scale,
          quality: postPipeline._failed ? 'direct fallback' : postPipeline.quality,
          season: state.sunSeason, hour: state.sunHour, d65: state.d65Override,
          exterior: state.showBuilding, curtains: state.showCurtains,
          door: state.kitchen.doorId, items: state.items.length, lighting: state.lightingMode,
          swings: state.showDoorSwings, tma: state.showTmaOverlay,
          blocked: rtActive || tracePending || (state.showBuilding && !cassiopeeEnv) || rayTracer?.active || sunPlaying || camTween ||
            camModes.mode !== 'orbit' || state.showCeilings || state.autoHideWalls
            ? 'Use realtime 3D Cutaway with a still sun and auto-hide off.' : null
        })
      });
    } catch (error) {
      console.warn('Performance monitor unavailable', error);
    }
  }
  requestRender();
  requestAnimationFrame(animate);

  if (!autoRun) requestAnimationFrame(() => {
    void loadExterior();
    void hydrateAssets();
  });
}

boot();
