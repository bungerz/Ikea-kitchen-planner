import { loadAiConfig, saveAiConfig } from '../../../ai/config.js';

/* The key lives where the planner already keeps AI settings: on this device only. */

export function readKey(): string {
  return loadAiConfig('anthropic').apiKey;
}

/** An empty key removes it. False when the browser would not keep it. */
export function writeKey(key: string): boolean {
  const active = loadAiConfig();
  const saved = saveAiConfig({ provider: 'anthropic', apiKey: key.trim(), model: loadAiConfig('anthropic').model });
  // Saving also selects the provider; leave the planner's own choice as it was.
  if (saved && active.provider !== 'anthropic') saveAiConfig(active);
  return saved;
}
