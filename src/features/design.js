import { loadAiConfig, saveAiConfig } from '../ai/config.js';

// The provider, preview geometry and placement engine load on first use.
// Credentials are form state. Never include them in a design or an error.
export function bindDesign(api) {
  const { state } = api.store;
  const t = (fr, en) => state.locale === 'fr' ? fr : en;
  const byId = id => document.getElementById(id);
  const provider = byId('ai-provider'), key = byId('ai-api-key');
  const model = byId('ai-model'), endpoint = byId('ai-endpoint');
  const input = byId('prompt-input'), feedback = byId('prompt-feedback');
  const submit = byId('btn-prompt-submit'), stop = byId('btn-cancel-ai');
  const voice = byId('btn-voice');
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  let request, preview, recognition;
  const config = () => ({
    provider: provider.value, apiKey: key.value.trim(),
    model: model.value.trim(), endpoint: endpoint.value.trim()
  });
  const tell = message => {
    feedback.textContent = message;
    feedback.classList.toggle('hidden', !message);
  };

  function refresh() {
    const local = provider.value === 'local';
    const compatible = provider.value === 'compatible';
    endpoint.disabled = !compatible;
    endpoint.hidden = !compatible;
    document.querySelector('label[for="ai-endpoint"]').hidden = !compatible;
    key.disabled = model.disabled = local;
    const remote = !local && (compatible ? endpoint.value.trim() && model.value.trim() : key.value.trim());
    byId('ai-mode-badge').textContent = remote ? provider.selectedOptions[0].textContent : t('Hors ligne', 'Offline');
    submit.textContent = request ? t('Création…', 'Designing…') : t('Créer un aperçu', 'Preview design');
    submit.disabled = Boolean(request);
    stop.classList.toggle('hidden', !request);
    preview?.refresh();
  }

  function restoreProfile(id) {
    const cfg = loadAiConfig(id);
    provider.value = cfg.provider;
    endpoint.value = cfg.endpoint;
    model.value = cfg.model;
    key.value = cfg.apiKey;
    refresh();
  }
  restoreProfile();
  provider.addEventListener('change', () => restoreProfile(provider.value));
  endpoint.addEventListener('input', () => { key.value = ''; refresh(); });
  for (const field of [key, model]) field.addEventListener('input', refresh);
  byId('btn-ai-save').addEventListener('click', () => {
    if (saveAiConfig(config())) {
      restoreProfile();
      api.showToast(t('Profil enregistré dans ce navigateur.', 'Profile saved in this browser.'));
    } else {
      tell(t('Vérifiez l’adresse, la clé propre à ce service et le stockage local.',
        'Check the endpoint, use a separate key for this service and allow local storage.'));
    }
  });

  function cancel() {
    request?.abort();
    request = null;
    recognition?.abort();
    preview?.clear();
    tell('');
    refresh();
  }

  async function execute(text, template = null) {
    cancel();
    if (state.openDrawer !== 'prompt') api.openDrawer('prompt');
    input.value = text;
    const token = request = new AbortController();
    const { signal } = token;
    const selected = api.getSelected();
    const before = JSON.stringify(selected);
    const context = {
      activeRoom: api.getRoom(), selectedItem: selected && structuredClone(selected),
      locale: state.locale, aiConfig: config(), signal,
      onProgress: message => { if (!signal.aborted) tell(message); }
    };
    refresh();
    tell(t('Préparation du modèle…', 'Preparing design…'));
    try {
      const [{ interpretPromptAsync }, { createPreview, fromTemplate }] = await Promise.all([
        import('../promptStudio.js'), import('./preview.js')
      ]);
      signal.throwIfAborted();
      const result = template ? fromTemplate(template, context.activeRoom) : await interpretPromptAsync(text, context);
      signal.throwIfAborted();
      tell(result.message);
      if (result.type === 'spawnComponent') {
        preview ||= createPreview({ ...api, tell, execute, cancel });
        preview.show(result, before, template);
      } else if (!['noop', 'clarify'].includes(result.type)) {
        api.applyCommand(result);
      }
    } catch (error) {
      if (!signal.aborted) {
        preview?.clear();
        tell(t('Création impossible. Vérifiez le modèle et les dimensions.',
          'Could not create this design. Check the model and dimensions.'));
      }
    } finally {
      if (request === token) { request = null; refresh(); }
    }
  }

  byId('prompt-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!request) void execute(input.value.trim());
  });
  byId('panel-prompt').addEventListener('click', event => {
    const example = event.target.closest('[data-prompt-ex]');
    if (example) return void execute(example.dataset.promptEx);
    const button = event.target.closest('[data-respawn-idx]');
    const template = button && state.customLibrary[Number(button.dataset.respawnIdx)];
    if (template) void execute(template.promptSource || template.label, template);
  });
  stop.addEventListener('click', () => { cancel(); input.focus(); });
  if (Speech) {
    voice.classList.remove('hidden');
    voice.addEventListener('click', () => {
      if (recognition) { recognition.stop(); return; }
      const capture = recognition = new Speech();
      capture.lang = t('fr-FR', 'en-GB');
      capture.onresult = event => {
        input.value = event.results[0][0].transcript;
        input.focus();
        tell(t('Vérifiez le texte avant de créer.', 'Review the transcript before creating.'));
      };
      capture.onend = () => { recognition = null; voice.setAttribute('aria-pressed', 'false'); };
      capture.onerror = event => {
        if (event.error !== 'aborted') tell(t('Dictée indisponible. Saisissez votre demande.', 'Dictation unavailable. Type your request.'));
      };
      try {
        capture.start();
        voice.setAttribute('aria-pressed', 'true');
        tell(t('Écoute en cours…', 'Listening…'));
      } catch {
        capture.onend();
        tell(t('Dictée indisponible.', 'Dictation unavailable.'));
      }
    });
  }
  return { execute, cancel, refresh };
}
