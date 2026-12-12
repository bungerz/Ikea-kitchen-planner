import { createDefaultState } from '../core/state.js';

export function showSaveWarning() {
  if (document.querySelector('[data-save-warning]')) return;
  const warning = document.createElement('div');
  warning.dataset.saveWarning = '';
  warning.setAttribute('role', 'alert');
  warning.style.cssText = 'position:fixed;bottom:1rem;left:1rem;right:1rem;z-index:100;padding:1rem;background:#572819;color:white;border-radius:12px';
  const fr = document.documentElement.lang === 'fr';
  warning.append(fr ? 'Sauvegarde locale indisponible. Gardez une copie JSON. ' : 'Local save unavailable. Keep a JSON backup. ');
  for (const [label, action] of [
    ['↓ JSON', () => document.getElementById('btn-export-json').click()],
    [fr ? 'Fermer' : 'Dismiss', () => warning.remove()]
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.cssText = 'margin-inline-start:.5rem;min-height:44px;text-decoration:underline';
    button.textContent = label;
    button.onclick = action;
    warning.append(button);
  }
  document.body.append(warning);
}

export function bindProjectFiles({ store, refreshDesign, renderScenarioButtons, showToast, resetTools }) {
  const { state } = store;
  const text = (fr, en) => state.locale === 'fr' ? fr : en;
  function save(slot) {
    if (!store.saveScenario(slot)) return;
    state.activeScenario = slot;
    renderScenarioButtons(state);
    showToast(text('Scénario enregistré · ', 'Scenario saved · ') + slot);
  }
  for (const button of document.querySelectorAll('.scenario-btn')) {
    button.addEventListener('click', () => {
      const slot = button.dataset.scenario;
      const scenario = store.scenarios()[slot];
      if (!scenario) return save(slot);
      // Loading an existing slot must never silently overwrite its contents.
      store.restore(scenario.payload, 'Scénario ' + slot);
      state.activeScenario = slot;
      refreshDesign();
      showToast(text('Scénario chargé · ', 'Scenario loaded · ') + slot);
    });
  }
  document.getElementById('btn-save-scenario').onclick = () => save(state.activeScenario);
  document.getElementById('btn-export-json').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' }));
    a.download = 'cassiopee-ambilly-lot17-v3.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  document.getElementById('json-import-input').onchange = async ({ target }) => {
    const file = target.files?.[0];
    if (!file) return;
    target.value = '';
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('Large file');
      store.restore(JSON.parse(await file.text()));
    } catch {
      return showToast(text('Fichier invalide ou incompatible', 'Invalid or incompatible layout'));
    }
    refreshDesign();
    showToast(text('Plan importé', 'Layout imported'));
  };
  document.getElementById('btn-reset-layout').onclick = () => {
    const { locale, theme, qualityTier } = state;
    Object.assign(state, createDefaultState(), { locale, theme, qualityTier });
    store.commit('Réinitialisation');
    resetTools();
    refreshDesign();
    showToast(text('Plan réinitialisé · Annuler avec Ctrl+Z', 'Layout reset · Ctrl+Z to undo'));
  };
}
