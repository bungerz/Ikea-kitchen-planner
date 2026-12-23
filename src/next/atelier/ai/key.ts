import { loadAiConfig, saveAiConfig } from '../../../ai/config.js';

/* The key lives where the previous app already kept it: on this device only. */

export function readKey(): string {
  return loadAiConfig('gemini').apiKey;
}

/** An empty key removes it. False when the browser would not keep it. */
export function writeKey(key: string): boolean {
  const active = loadAiConfig();
  const saved = saveAiConfig({ provider: 'gemini', apiKey: key.trim(), model: loadAiConfig('gemini').model });
  // Saving also selects the provider; leave the previous app's own choice as it was.
  if (saved && active.provider !== 'gemini') saveAiConfig(active);
  return saved;
}
