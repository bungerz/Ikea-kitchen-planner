import { AtelierError, type ErrorCode } from './errors.ts';
import { chain } from './models.ts';
import type { AiProvider } from './provider.ts';

/* Goes on with the next model when one has no requests left, is not offered to
 * this key, or is overloaded. */

const SPENT = 'atelier_spent';
/** Google counts requests per day in California. */
const day = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now);

/** Models with nothing left today. */
export function readSpent(now = new Date()): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SPENT) ?? 'null');
    return saved?.day === day(now) && Array.isArray(saved.models) ? saved.models : [];
  } catch { return []; }
}
function markSpent(model: string, now: Date) {
  try { localStorage.setItem(SPENT, JSON.stringify({ day: day(now), models: [...new Set([...readSpent(now), model])] })); } catch { /* asked again next time */ }
}
/** For a new key or another choice of quality. */
export function forgetSpent() {
  try { localStorage.removeItem(SPENT); } catch { /* nothing was kept */ }
}

const TODAY: ErrorCode[] = ['daily', 'plan', 'model'];
const NOW: ErrorCode[] = ['rate', 'overloaded', 'server'];

export function withFallback(inner: AiProvider, onModel?: (model: string) => void, now = () => new Date()): AiProvider {
  return {
    async send(request, options) {
      const all = chain(request.model, !!request.web), spent = readSpent(now());
      const left = all.filter(m => !spent.includes(m));
      // With none left, ask anyway: the allowance may have changed.
      const models = left.length ? left : all;
      let last: AtelierError | undefined;
      for (const model of models) {
        options.signal?.throwIfAborted();
        onModel?.(model);
        try {
          return await inner.send({ ...request, model }, options);
        } catch (error) {
          if (!(error instanceof AtelierError)) throw error;
          // This may be the allowance for searches, not the model's. The caller asks again without search.
          if (request.web?.search && ['plan', 'rate', 'daily'].includes(error.code)) throw error;
          const today = TODAY.includes(error.code);
          if (!today && !NOW.includes(error.code)) throw error;
          if (today) markSpent(model, now());
          // "Come back tomorrow" says more than "not offered to this key".
          if (last?.code !== 'daily') last = error;
        }
      }
      throw last!;
    }
  };
}
