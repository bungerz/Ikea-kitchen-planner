// Photography uses the same scene as the editor. Only a batch needs a temporary
// camera tour. Neither camera jumps nor temporary lighting create a saved edit.
export const PHOTO_VIEWS = [
  { id: 'kitchen', fr: 'Cuisine depuis le séjour', en: 'Kitchen from the living room' },
  { id: 'ch3', fr: 'Suite parentale', en: 'Master suite' },
  { id: 'loggia', fr: 'Loggia au coucher du soleil', en: 'Loggia at sunset' }
];

export function photoName(id, result) {
  const { width, height, denoised } = result;
  return `cassiopee-${id}-${width}x${height}-${denoised ? 'clean' : 'raw'}.png`;
}

function snapshot({ store, camera, controls }) {
  const { activeView, sunSeason, sunHour, d65Override, showCeilings } = store.state;
  return {
    state: { activeView, sunSeason, sunHour, d65Override, showCeilings },
    position: camera.position.clone(), rotation: camera.quaternion.clone(),
    target: controls.target.clone()
  };
}

function capturePng(canvas) {
  // An exhausted mobile GPU may leave a zeroed WebGL canvas without throwing.
  // Reject that export before starting the PNG encoder or the next preset.
  if (canvas.ownerDocument) {
    const probe = canvas.ownerDocument.createElement('canvas');
    probe.width = probe.height = 16;
    const ctx = probe.getContext('2d');
    if (ctx) {
      ctx.drawImage(canvas, 0, 0, 16, 16);
      const pixels = ctx.getImageData(0, 0, 16, 16).data;
      if (!pixels.some((value, i) => i % 4 !== 3 && value > 0)) throw new Error('Empty frame');
    }
  }
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob?.size ? resolve(blob) : reject(new Error('PNG')), 'image/png'
  ));
}

// Keep a single active photo. In particular, do not advance to another preset
// until PNG encoding has finished and the interactive viewport is restored.
export async function renderViews(api, { views, batch, width, signal, progress }) {
  const { store, camera, controls, getTracer, renderer, requestRender, syncDisplay } = api;
  signal.throwIfAborted();
  if (!getTracer()) await api.startTrace();
  signal.throwIfAborted();
  const tracer = getTracer();
  if (!tracer) throw new Error('WebGL');
  const saved = batch ? snapshot(api) : null;
  const enabled = controls.enabled;
  const results = [];
  const check = () => {
    signal.throwIfAborted();
    if (getTracer() !== tracer) throw new DOMException('Stopped', 'AbortError');
  };
  const interrupt = () => tracer.cancelPhoto();
  signal.addEventListener('abort', interrupt, { once: true });
  controls.enabled = false;
  try {
    for (const [index, id] of views.entries()) {
      check();
      progress(id, index);
      if (batch) {
        await api.jump(id, id === 'loggia');
        check();
      }
      requestRender();
      const info = await tracer.renderPhoto({ width, height: width * 9 / 16 });
      check();
      const blob = await capturePng(renderer.domElement);
      check();
      results.push({ info, name: photoName(id, info), blob });
      tracer.endPhoto();
    }
    return results;
  } finally {
    signal.removeEventListener('abort', interrupt);
    controls.enabled = enabled;
    if (tracer.photoActive) tracer.endPhoto();
    if (saved) {
      Object.assign(store.state, saved.state);
      controls.target.copy(saved.target);
      camera.position.copy(saved.position);
      camera.quaternion.copy(saved.rotation);
      camera.updateMatrixWorld(true);
      api.restoreScene();
      getTracer()?.notifyCameraChanged();
    }
    syncDisplay();
    requestRender();
  }
}

async function pack(results, signal) {
  const { zipSync } = await import('three/addons/libs/fflate.module.js');
  signal.throwIfAborted();
  const files = {};
  for (const { name, blob } of results) {
    files[name] = new Uint8Array(await blob.arrayBuffer());
    signal.throwIfAborted();
  }
  // PNG data is compressed already. Store the files without recompression.
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
}

export function mountStudio(root, api) {
  const { store, getTracer, requestRender, showToast } = api;
  const en = () => store.state.locale === 'en';
  const t = (fr, eng) => en() ? eng : fr;
  const viewName = id => PHOTO_VIEWS.find(v => v.id === id)?.[en() ? 'en' : 'fr']
    || t('Vue actuelle', 'Current view');
  const find = id => root.querySelector('#photo-' + id);
  let running = null;
  let preferredWidth = 2560;
  let lastUrl;

  root.innerHTML = `
    <label><span id="photo-view-title"></span>
      <select id="photo-view">
        <option value="current"></option>
        ${PHOTO_VIEWS.map(view => `<option value="${view.id}"></option>`).join('')}
      </select>
    </label>
    <label><span id="photo-lens-title"></span>
      <select id="photo-lens" aria-describedby="photo-focus">
        <option value="0"></option><option value="5.6">ƒ/5.6</option><option value="2.8">ƒ/2.8</option>
      </select>
    </label>
    <p id="photo-focus"></p>
    <label><span id="photo-size-title"></span>
      <select id="photo-size" aria-describedby="photo-limit">
        <option value="1280">HD · 1280 × 720</option>
        <option value="2560">QHD · 2560 × 1440</option>
        <option value="3840">4K · 3840 × 2160</option>
      </select>
    </label>
    <p id="photo-limit"></p>
    <button type="button" id="photo-batch"></button>
    <button type="button" id="photo-cancel" hidden></button>
    <p id="photo-export-status" role="status" aria-atomic="true"></p>
    <a id="photo-download" hidden></a>`;

  const view = find('view'), lens = find('lens'), size = find('size');
  const batchButton = find('batch'), cancelButton = find('cancel');
  const status = find('export-status'), link = find('download');
  const singleButton = document.getElementById('btn-rt-photo');
  const controls = [view, lens, size, batchButton, singleButton];
  const locked = new Set();

  function refresh() {
    const tracer = getTracer();
    const limited = tracer?.limited || tracer?.profileKey === 'fast';
    const busy = Boolean(running);
    find('view-title').textContent = t('Point de vue', 'Viewpoint');
    for (const option of view.options) option.textContent = viewName(option.value);
    find('lens-title').textContent = t('Profondeur de champ', 'Depth of field');
    lens.options[0].textContent = t('Désactivée', 'Off');
    find('focus').textContent = lens.value === '0' ? '' : t(
      'Mise au point sur la cible de la caméra.', 'Focus follows the camera target.'
    );
    if (!busy) tracer?.setDepthOfField(Number(lens.value));
    find('size-title').textContent = t('Résolution du PNG', 'PNG resolution');
    for (const option of size.options) option.disabled = Boolean(limited && Number(option.value) > 1280);
    size.value = String(limited ? 1280 : preferredWidth);
    find('limit').textContent = limited ? t(
      'Sortie HD pour le profil Rapide ou mobile.', 'HD output for Fast or mobile.'
    ) : '';
    singleButton.textContent = t('Calculer et enregistrer le PNG', 'Render and save PNG');
    batchButton.textContent = t('Exporter les 3 vues en ZIP', 'Export all 3 views as ZIP');
    cancelButton.textContent = t('Annuler le rendu', 'Cancel render');
    for (const control of controls) control.disabled = busy;
    if (busy) {
      for (const control of document.querySelectorAll(
        '.rt-prof-btn, #rt-ev-slider, #btn-rt-denoise, #btn-rt-lamps, #sub-sun-slider, #sub-snap-png'
      )) {
        if (!control.disabled) locked.add(control);
        control.disabled = true;
      }
    } else {
      for (const control of locked) control.disabled = false;
      locked.clear();
    }
    cancelButton.hidden = !busy;
    batchButton.hidden = busy;
    link.textContent = t('Télécharger à nouveau', 'Download again');
  }

  function cancel() {
    running?.abort();
  }

  async function savePhoto(batch = false) {
    if (running) return;
    running = new AbortController();
    const { signal } = running;
    const all = batch === true;
    const views = all ? PHOTO_VIEWS.map(v => v.id) : [view.value];
    const width = Number(size.value);
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    link.hidden = true;
    status.textContent = t('Préparation…', 'Preparing…');
    refresh();
    cancelButton.focus();
    try {
      const results = await renderViews(api, {
        views, batch: all, width, signal,
        progress(id, i) {
          status.textContent = `${i + 1} / ${views.length} · ${viewName(id)}`;
          getTracer().setDepthOfField(Number(lens.value));
        }
      });
      signal.throwIfAborted();
      const blob = all ? await pack(results, signal) : results[0].blob;
      signal.throwIfAborted();
      lastUrl = URL.createObjectURL(blob);
      const raw = results.filter(r => !r.info.denoised).length;
      const failed = results.some(r => r.info.denoiseState === 'failed');
      const info = results[0].info;
      link.href = lastUrl;
      link.download = all ? `cassiopee-3-${raw ? 'raw-included' : 'clean'}.zip` : results[0].name;
      link.hidden = false;
      link.click();
      const note = raw ? t(`${raw} sans débruitage`, `${raw} raw`) : t('Débruitage IA', 'AI denoised');
      status.textContent = `${info.width} × ${info.height} · ${note}` +
        (failed ? t(' · Échec de l’IA', ' · AI failed') : '');
      showToast(status.textContent);
    } catch (error) {
      const stopped = signal.aborted || error.name === 'AbortError';
      status.textContent = stopped ? t('Rendu annulé.', 'Render cancelled.') :
        t('Rendu interrompu. Vérifiez la vue et réessayez en HD.', 'Render interrupted. Check the view and retry in HD.');
      showToast(status.textContent);
    } finally {
      running = null;
      const returnFocus = document.activeElement === cancelButton;
      refresh();
      if (returnFocus) (all ? batchButton : singleButton).focus();
    }
  }

  view.addEventListener('change', () => {
    if (view.value !== 'current') api.jump(view.value, view.value === 'loggia');
  });
  api.controls.addEventListener('start', () => { if (!running) view.value = 'current'; });
  size.addEventListener('change', () => { preferredWidth = Number(size.value); });
  lens.addEventListener('change', () => { refresh(); requestRender(); });
  batchButton.addEventListener('click', () => savePhoto(true));
  cancelButton.addEventListener('click', cancel);
  refresh();
  return { savePhoto, refresh, cancel };
}
