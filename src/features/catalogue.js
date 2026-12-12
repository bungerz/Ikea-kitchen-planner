import { DOORS, DULUX_PAINTS } from '../catalogs/materials.js';
import { ROOMS, IKEA_BEDS, IKEA_SOFAS, QUICK_ADD_ITEMS } from '../catalogs/furniture.js';
import {
  getAddTargetRoom, renderBedSection, renderKitchenPanel, renderLeftRailAndDrawer,
  renderPaintPanel, renderSofaSection, renderTableSection, renderTopBar
} from '../ui/panels.js';

export function bindCatalogue({
    store, manipulator, kitchenBuilder, movableGroup, applyAllRoomPaints, refreshInspector,
    rebuildSingleMovable, notifyRayTracerGeometryChange, notifyRayTracerMaterialChange, requestRender,
    showToast, flyToView, flyToCustomCamera, setToolMode, setSelection, rotateSelected, duplicateSelected,
    deleteSelected, executePrompt, findFreeSpotInRoom
}) {
  const { state } = store;
  function applyKitchenAction(target) {
    const dBtn = target.closest('[data-door-id]');
    if (dBtn) {
      state.kitchen.doorId = dBtn.dataset.doorId;
      kitchenBuilder.applyDoor(state.kitchen.doorId);
      renderKitchenPanel(state);
      refreshInspector();
      renderTopBar(state);
      store.commit('Façades'); notifyRayTracerGeometryChange(); requestRender();
      return true;
    }
    const cBtn = target.closest('[data-ct-id]');
    if (cBtn) {
      state.kitchen.countertopId = cBtn.dataset.ctId;
      kitchenBuilder.applyCountertop(state.kitchen.countertopId);
      renderKitchenPanel(state);
      refreshInspector();
      renderTopBar(state);
      store.commit('Plan de travail'); notifyRayTracerGeometryChange(); requestRender();
      return true;
    }
    const clH = target.closest('[data-cl-h]');
    if (clH) {
      state.kitchen.claustraHeight = clH.dataset.clH;
      kitchenBuilder.applyClaustra(state.kitchen.claustraHeight, state.kitchen.claustraFinish);
      renderKitchenPanel(state);
      refreshInspector();
      renderTopBar(state);
      store.commit('Claustra'); notifyRayTracerGeometryChange(); requestRender();
      return true;
    }
    const clF = target.closest('[data-cl-f]');
    if (clF) {
      state.kitchen.claustraFinish = clF.dataset.clF;
      kitchenBuilder.applyClaustra(state.kitchen.claustraHeight, state.kitchen.claustraFinish);
      renderKitchenPanel(state);
      refreshInspector();
      store.commit('Claustra'); notifyRayTracerMaterialChange(); requestRender();
      return true;
    }
    const bs = target.closest('[data-bs]');
    if (bs) {
      state.kitchen.backsplash = bs.dataset.bs;
      kitchenBuilder.applyBacksplash(state.kitchen.backsplash);
      renderKitchenPanel(state);
      refreshInspector();
      store.commit('Crédence'); notifyRayTracerMaterialChange(); requestRender();
      return true;
    }
    const hw = target.closest('[data-hw]');
    if (hw) {
      state.kitchen.hardware = hw.dataset.hw;
      kitchenBuilder.applyHardware(state.kitchen.hardware);
      renderKitchenPanel(state);
      refreshInspector();
      store.commit('Poignées'); notifyRayTracerMaterialChange(); requestRender();
      return true;
    }
    return false;
  }

  function applySofaOrTableAction(target) {
    const extBtn = target.closest('[data-ext]');
    if (extBtn) {
      const tb = state.items.find(i => i.kind === 'diningTable');
      if (!tb) return true;
      tb.extensionStep = Number(extBtn.dataset.ext);
      rebuildSingleMovable(tb.uid);
      renderTableSection(state);
      refreshInspector();
      store.commit('Table'); notifyRayTracerGeometryChange();
      return true;
    }
    const tbFin = target.closest('[data-tb-fin]');
    if (tbFin) {
      const tb = state.items.find(i => i.kind === 'diningTable');
      if (!tb) return true;
      tb.finish = tbFin.dataset.tbFin;
      rebuildSingleMovable(tb.uid);
      renderTableSection(state);
      refreshInspector();
      store.commit('Table'); notifyRayTracerMaterialChange();
      return true;
    }
    const tbModel = target.closest('[data-tb-model]');
    if (tbModel) {
      const tb = state.items.find(i => i.kind === 'diningTable');
      if (!tb) return true;
      tb.modelId = tbModel.dataset.tbModel;
      rebuildSingleMovable(tb.uid);
      renderTableSection(state);
      refreshInspector();
      store.commit('Table'); notifyRayTracerGeometryChange();
      return true;
    }
    const chaiseBtn = target.closest('[data-chaise]');
    if (chaiseBtn) {
      const sofa = state.items.find(i => i.kind === 'sofa');
      if (!sofa) return true;
      sofa.chaise = chaiseBtn.dataset.chaise;
      rebuildSingleMovable(sofa.uid);
      renderSofaSection(state);
      refreshInspector();
      store.commit('Canapé'); notifyRayTracerGeometryChange();
      return true;
    }
    const sofaFab = target.closest('[data-sofa-fab]');
    if (sofaFab) {
      const sofa = state.items.find(i => i.kind === 'sofa');
      if (!sofa) return true;
      sofa.fabric = sofaFab.dataset.sofaFab;
      rebuildSingleMovable(sofa.uid);
      renderSofaSection(state);
      refreshInspector();
      store.commit('Canapé'); notifyRayTracerMaterialChange();
      return true;
    }
    const sofaModel = target.closest('[data-sofa-model]');
    if (sofaModel) {
      const sofa = state.items.find(i => i.kind === 'sofa');
      if (!sofa) return true;
      const def = IKEA_SOFAS.find(s => s.id === sofaModel.dataset.sofaModel);
      if (!def) return true;
      sofa.modelId = def.id;
      if (!def.supportsChaise) sofa.chaise = 'none';
      rebuildSingleMovable(sofa.uid);
      renderSofaSection(state);
      refreshInspector();
      store.commit('Mobilier'); notifyRayTracerGeometryChange();
      showToast(`Living Sofa → IKEA ${def.name}`);
      return true;
    }
    return false;
  }

  // ---- RIGHT FLOATING CONTEXTUAL INSPECTOR ----
  document.getElementById('btn-close-inspector').addEventListener('click', () => {
    manipulator.select(null);
    setSelection(null);
  });

  const inspBody = document.getElementById('insp-body');
  inspBody.addEventListener('click', (e) => {
    if (e.target.closest('#insp-move-btn')) {
      const next = state.toolMode === 'arrange' ? 'navigate' : 'arrange';
      setToolMode(next);
      return;
    }
    const rotBtn = e.target.closest('[data-insp-rot]');
    if (rotBtn) {
      const deg = Number(rotBtn.dataset.inspRot);
      rotateSelected(deg === 15 ? Math.PI / 12 : Math.PI / 2);
      return;
    }
    const actBtn = e.target.closest('[data-insp-action]');
    if (actBtn) {
      if (actBtn.dataset.inspAction === 'dup') duplicateSelected();
      else if (actBtn.dataset.inspAction === 'del') deleteSelected();
      return;
    }
    const openDrBtn = e.target.closest('[data-open-drawer]');
    if (openDrBtn) {
      state.openDrawer = openDrBtn.dataset.openDrawer;
      renderLeftRailAndDrawer(state);
      return;
    }

    // Wall Inspector paint & coverage controls
    const inspCov = e.target.closest('[data-insp-cov]');
    if (inspCov) {
      const rid = inspCov.dataset.inspRoom;
      if (state.roomPaints[rid]) {
        state.roomPaints[rid].coverage = inspCov.dataset.inspCov;
        state.activeBrushCoverage = inspCov.dataset.inspCov;
        applyAllRoomPaints();
        renderPaintPanel(state);
        refreshInspector();
        renderTopBar(state);
        store.commit('Peinture'); notifyRayTracerMaterialChange();
      }
      return;
    }
    const inspPaint = e.target.closest('[data-insp-paint]');
    if (inspPaint) {
      const rid = inspPaint.dataset.inspRoom;
      const pid = inspPaint.dataset.inspPaint;
      if (state.roomPaints[rid]) {
        state.roomPaints[rid].paintId = pid;
        state.activeBrushPaintId = pid;
        applyAllRoomPaints();
        renderPaintPanel(state);
        refreshInspector();
        renderTopBar(state);
        store.commit('Peinture'); notifyRayTracerMaterialChange();
      }
      return;
    }

    // Bed Inspector controls
    const inspBedFin = e.target.closest('[data-insp-bed-fin]');
    if (inspBedFin) {
      const bed = state.items.find(i => i.uid === inspBedFin.dataset.inspUid);
      if (bed) {
        bed.finish = inspBedFin.dataset.inspBedFin;
        rebuildSingleMovable(bed.uid);
        renderBedSection(state);
        refreshInspector();
        store.commit('Mobilier'); notifyRayTracerMaterialChange();
      }
      return;
    }
    const inspBedModel = e.target.closest('[data-insp-bed-model]');
    if (inspBedModel) {
      const bed = state.items.find(i => i.uid === inspBedModel.dataset.inspUid);
      const def = IKEA_BEDS.find(b => b.id === inspBedModel.dataset.inspBedModel);
      if (bed && def) {
        bed.modelId = def.id;
        bed.finish = def.defaultFinish;
        rebuildSingleMovable(bed.uid);
        renderBedSection(state);
        refreshInspector();
        store.commit('Mobilier'); notifyRayTracerGeometryChange();
      }
      return;
    }

    // Kitchen / Sofa / Dining Table shared actions inside Inspector
    if (applyKitchenAction(e.target)) return;
    if (applySofaOrTableAction(e.target)) return;
  });

  inspBody.addEventListener('input', (e) => {
    if (e.target.id === 'insp-y-slider') {
      const item = state.items.find(i => i.uid === manipulator.selectedUid);
      if (!item) return;
      const cm = parseInt(e.target.value, 10) || 0;
      item.y = cm / 100;
      const valEl = document.getElementById('insp-y-val');
      if (valEl) valEl.textContent = `${cm}cm`;
      const mesh = movableGroup.children.find(m => m.userData.uid === item.uid);
      if (mesh) mesh.position.y = item.y;
      requestRender();
      notifyRayTracerGeometryChange();
    }
  });
  inspBody.addEventListener('change', (e) => {
    if (e.target.id === 'insp-y-slider') {
      store.commit('Mobilier');
    }
  });
  inspBody.addEventListener('submit', (e) => {
    if (e.target.id === 'insp-refine-form') {
      e.preventDefault();
      const inp = document.getElementById('insp-refine-input');
      const val = inp?.value?.trim();
      if (val) {
        inp.value = '';
        executePrompt(val);
      }
    }
  });

  // ---- DRAWER 1: CATALOG (FURNITURE) ----
  document.getElementById('btn-focus-table').addEventListener('click', () => {
    const tb = state.items.find(i => i.kind === 'diningTable');
    state.activeView = 'sejour';
    renderTopBar(state);
    if (tb) {
      manipulator.select(tb.uid);
      flyToCustomCamera([0.45, 2.25, 8.40], [tb.x + 0.15, 0.72, tb.z - 0.15], true);
    } else flyToView('sejour');
  });
  document.getElementById('btn-focus-sofa').addEventListener('click', () => {
    const sf = state.items.find(i => i.kind === 'sofa');
    state.activeView = 'sejour';
    renderTopBar(state);
    if (sf) {
      manipulator.select(sf.uid);
      flyToCustomCamera([2.15, 1.95, 8.42], [sf.x + 0.85, 0.72, sf.z - 0.10], true);
    } else flyToView('sejour');
  });

  document.getElementById('panel-catalog').addEventListener('click', (e) => {
    if (applySofaOrTableAction(e.target)) return;

    const bedRoomBtn = e.target.closest('[data-bed-room]');
    if (bedRoomBtn) {
      state.activeBedRoom = bedRoomBtn.dataset.bedRoom;
      renderBedSection(state);
      flyToView(state.activeBedRoom);
      return;
    }
    const bedFinBtn = e.target.closest('[data-bed-fin]');
    if (bedFinBtn) {
      const bed = state.items.find(i => i.kind === 'bed' && i.room === state.activeBedRoom);
      if (!bed) return;
      bed.finish = bedFinBtn.dataset.bedFin;
      rebuildSingleMovable(bed.uid);
      renderBedSection(state);
      refreshInspector();
      store.commit('Mobilier'); notifyRayTracerMaterialChange();
      return;
    }
    const bedModelBtn = e.target.closest('[data-bed-model]');
    if (bedModelBtn) {
      const modelId = bedModelBtn.dataset.bedModel;
      const def = IKEA_BEDS.find(b => b.id === modelId);
      let bed = state.items.find(i => i.kind === 'bed' && i.room === state.activeBedRoom);
      if (!bed) {
        const rm = ROOMS.find(r => r.id === state.activeBedRoom);
        bed = {
          uid: `bed-${state.activeBedRoom}-${Date.now().toString(36)}`,
          kind: 'bed',
          room: state.activeBedRoom,
          label: `Queen Bed (${rm.shortName})`,
          modelId,
          finish: def.defaultFinish,
          x: (rm.bounds.minX + rm.bounds.maxX) / 2,
          z: (rm.bounds.minZ + rm.bounds.maxZ) / 2,
          rotY: 0
        };
        state.items.push(bed);
      } else {
        bed.modelId = modelId;
        bed.finish = def.defaultFinish;
      }
      rebuildSingleMovable(bed.uid);
      manipulator.select(bed.uid);
      renderBedSection(state);
      store.commit('Mobilier'); notifyRayTracerGeometryChange();
      showToast(`${state.activeBedRoom.toUpperCase()} → IKEA ${def.name}`);
      return;
    }
    const qBtn = e.target.closest('[data-quick-add]');
    if (qBtn) {
      const tpl = QUICK_ADD_ITEMS.find(q => q.id === qBtn.dataset.quickAdd);
      if (!tpl) return;
      const rId = getAddTargetRoom(state);
      const r = ROOMS.find(rm => rm.id === rId) || ROOMS[0];
      const spot = findFreeSpotInRoom(rId, tpl.w, tpl.d);
      if (!spot) return;
      const newItem = {
        uid: `${tpl.kind}-${Date.now().toString(36)}`,
        kind: tpl.kind,
        room: rId,
        label: tpl.label.split('(')[0].trim(),
        w: tpl.w, d: tpl.d, h: tpl.h, finish: tpl.finish,
        x: spot.x, z: spot.z, rotY: spot.rotY || 0
      };
      state.items.push(newItem);
      rebuildSingleMovable(newItem.uid);
      manipulator.select(newItem.uid);
      store.commit('Mobilier'); notifyRayTracerGeometryChange();
      showToast(`Added ${newItem.label} to ${r.shortName}`);
    }
  });

  // ---- DRAWER 2: IKEA METOD KITCHEN ----
  document.getElementById('btn-focus-kitchen').addEventListener('click', () => flyToView('kitchen'));
  document.getElementById('btn-pin-combo').addEventListener('click', () => {
    if (state.kitchen.comboA) {
      state.kitchen.comboA = null;
      showToast('Unpinned Kitchen Combo A');
    } else {
      state.kitchen.comboA = { doorId: state.kitchen.doorId, countertopId: state.kitchen.countertopId };
      showToast('Pinned Combo A — press Space to compare!');
    }
    renderKitchenPanel(state);
    store.commit('Repère A');
  });
  const swapKitchenAB = () => {
    if (!state.kitchen.comboA) return;
    const prev = { doorId: state.kitchen.doorId, countertopId: state.kitchen.countertopId };
    state.kitchen.doorId = state.kitchen.comboA.doorId;
    state.kitchen.countertopId = state.kitchen.comboA.countertopId;
    state.kitchen.comboA = prev;
    store.commit('Comparaison A/B');
    kitchenBuilder.applyDoor(state.kitchen.doorId);
    kitchenBuilder.applyCountertop(state.kitchen.countertopId);
    renderKitchenPanel(state);
    refreshInspector();
    notifyRayTracerGeometryChange();
    requestRender();
    showToast(`Swapped → ${DOORS.find(d => d.id === state.kitchen.doorId)?.shortName}`);
  };
  document.getElementById('btn-swap-combo').addEventListener('click', swapKitchenAB);
  document.getElementById('panel-kitchen').addEventListener('click', (e) => {
    applyKitchenAction(e.target);
  });

  // ---- DRAWER 3: DULUX WALL PAINTS ----
  document.getElementById('btn-paint-reset-all').addEventListener('click', () => {
    Object.keys(state.roomPaints).forEach(k => { state.roomPaints[k] = { paintId: 'original-white', coverage: 'all' }; });
    applyAllRoomPaints();
    renderPaintPanel(state);
    renderTopBar(state);
    refreshInspector();
    store.commit('Peinture'); notifyRayTracerMaterialChange();
    showToast('All rooms reset to Original Promoteur White');
  });
  document.getElementById('btn-paint-curated').addEventListener('click', () => {
    state.roomPaints.ch3    = { paintId: 'dv-taupe-clair', coverage: 'accent' };
    state.roomPaints.ch1    = { paintId: 'dv-lin-naturel', coverage: 'all' };
    state.roomPaints.ch2    = { paintId: 'dv-beige-cachemire', coverage: 'all' };
    state.roomPaints.wc     = { paintId: 'dv-vert-sauge', coverage: 'all' };
    state.roomPaints.sejour = { paintId: 'original-white', coverage: 'all' };
    applyAllRoomPaints();
    renderPaintPanel(state);
    renderTopBar(state);
    refreshInspector();
    store.commit('Peinture'); notifyRayTracerMaterialChange();
    showToast('Applied Curated Dulux Mix');
  });
  document.getElementById('panel-paint').addEventListener('click', (e) => {
    const rBtn = e.target.closest('[data-paint-room]');
    if (rBtn) {
      state.activePaintRoom = rBtn.dataset.paintRoom;
      renderPaintPanel(state);
      flyToView(state.activePaintRoom);
      return;
    }
    const covBtn = e.target.closest('[data-cov]');
    if (covBtn) {
      state.roomPaints[state.activePaintRoom].coverage = covBtn.dataset.cov;
      state.activeBrushCoverage = covBtn.dataset.cov;
      applyAllRoomPaints();
      renderPaintPanel(state);
      renderTopBar(state);
      refreshInspector();
      store.commit('Peinture'); notifyRayTracerMaterialChange();
      return;
    }
    const pBtn = e.target.closest('[data-paint-id]');
    if (pBtn) {
      const pid = pBtn.dataset.paintId;
      state.roomPaints[state.activePaintRoom].paintId = pid;
      state.activeBrushPaintId = pid;
      applyAllRoomPaints();
      renderPaintPanel(state);
      renderTopBar(state);
      refreshInspector();
      store.commit('Peinture'); notifyRayTracerMaterialChange();
      const pDef = DULUX_PAINTS.find(p => p.id === pid);
      showToast(`${state.activePaintRoom.toUpperCase()} → ${pDef.name}`);
    }
  });

  return { swapKitchenAB };
}
