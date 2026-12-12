const AI_CFG_KEY = 'cassiopee_ai_config_v1';

export function loadAiConfig() {
  try {
    const raw = localStorage.getItem(AI_CFG_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return { provider: 'local', apiKey: '', model: 'gemini-2.5-flash', endpoint: '' };
}

export function saveAiConfig(cfg) {
  try { localStorage.setItem(AI_CFG_KEY, JSON.stringify(cfg)); return true; } catch (_) { return false; }
}
