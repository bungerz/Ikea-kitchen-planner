// Keys are stored outside the design and scoped to the selected provider.
// Compatible servers also bind their key to the exact endpoint.
const KEY = 'cassiopee_ai_config_v2';
const LEGACY_KEY = 'cassiopee_ai_config_v1';
export const DEFAULT_MODELS = {
  local: '', compatible: '', openai: 'gpt-5.4-mini', gemini: 'gemini-3.5-flash-lite',
  anthropic: 'claude-haiku-5-5'
};

function configFor(provider, input = {}) {
  if (!Object.hasOwn(DEFAULT_MODELS, provider)) provider = 'local';
  const read = key => typeof input[key] === 'string' ? input[key].trim() : '';
  return {
    provider,
    apiKey: provider === 'local' ? '' : read('apiKey'),
    model: provider === 'local' ? '' : read('model') || DEFAULT_MODELS[provider],
    endpoint: provider === 'compatible' ? read('endpoint') : ''
  };
}

function readProfiles() {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved?.profiles) return saved;
  const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
  if (!legacy?.provider || legacy.provider === 'local') return { active: 'local', profiles: {} };
  const active = legacy.provider === 'openai' && legacy.endpoint ? 'compatible' : legacy.provider;
  const profile = configFor(active, legacy);
  if (active === 'openai' && profile.model.startsWith('gemini-')) profile.model = DEFAULT_MODELS.openai;
  return { active, profiles: { [active]: profile } };
}

export function loadAiConfig(provider) {
  try {
    const { active, profiles } = readProfiles();
    const id = provider ?? active;
    const profile = profiles[id];
    return configFor(id, profile?.provider === id ? profile : {});
  } catch {
    return configFor(provider ?? 'local');
  }
}

export function validateEndpoint(value) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error('Use HTTPS or a local endpoint without credentials or query parameters.');
  }
  return url.href;
}

export function saveAiConfig(input) {
  try {
    const { profiles } = readProfiles();
    const cfg = configFor(input.provider, input);
    if (cfg.provider === 'compatible' && cfg.endpoint) validateEndpoint(cfg.endpoint);
    const entries = Object.values(profiles);
    if (cfg.apiKey && entries.some(other => other.apiKey === cfg.apiKey &&
        (other.provider !== cfg.provider || other.endpoint !== cfg.endpoint))) return false;
    profiles[cfg.provider] = cfg;
    localStorage.setItem(KEY, JSON.stringify({ active: cfg.provider, profiles }));
    localStorage.removeItem?.(LEGACY_KEY);
    return true;
  } catch {
    return false;
  }
}
