import test from 'node:test';
import assert from 'node:assert/strict';
import { AtelierError } from '../src/next/atelier/ai/errors.ts';
import { forgetSpent, readSpent, withFallback } from '../src/next/atelier/ai/fallback.ts';
import { geminiProvider } from '../src/next/atelier/ai/gemini.ts';
import { BEST, LIGHT, QUICK, chain } from '../src/next/atelier/ai/models.ts';

const request = { model: QUICK, system: '', effort: 'high', turns: [{ role: 'user', parts: [{ text: 'a' }] }] };
const evening = new Date('2026-12-24T07:30:00Z'), morning = new Date('2026-12-24T08:30:00Z');

/** `fails` gives the error code of each model that cannot answer. */
function setup(fails, now = () => evening) {
  const asked = [], shown = [];
  const inner = { async send(r) {
    asked.push(r.model);
    if (fails[r.model]) throw fails[r.model] instanceof Error ? fails[r.model] : new AtelierError(fails[r.model]);
    return { model: r.model };
  } };
  return { asked, shown, provider: withFallback(inner, m => shown.push(m), now) };
}
test.beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
});
test.after(() => { delete globalThis.localStorage; });

test('a model with nothing left today hands over, and is skipped until midnight in California', async () => {
  const first = setup({ [QUICK]: 'daily' });
  assert.equal((await first.provider.send(request, {})).model, 'gemini-4-hydrogen');
  assert.deepEqual(first.shown, [QUICK, 'gemini-4-hydrogen']);
  const second = setup({});
  await second.provider.send(request, {});
  assert.deepEqual(second.asked, ['gemini-4-hydrogen']);
  const tomorrow = setup({}, () => morning);
  await tomorrow.provider.send(request, {});
  assert.deepEqual(tomorrow.asked, [QUICK]);
  forgetSpent();
  assert.deepEqual(readSpent(evening), []);
});

test('a busy model hands over for this request only', async () => {
  for (const code of ['rate', 'overloaded', 'server']) {
    const api = setup({ [QUICK]: code });
    assert.equal((await api.provider.send(request, {})).model, 'gemini-4-hydrogen');
  }
  assert.deepEqual(readSpent(evening), []);
});

test('the paid model falls back to the free ones', async () => {
  const api = setup({ [BEST]: 'plan' });
  assert.equal((await api.provider.send({ ...request, model: BEST }, {})).model, QUICK);
});

test('when every model is used up it says so, and still asks again next time', async () => {
  const all = Object.fromEntries(chain(QUICK).map(m => [m, 'daily']));
  all[LIGHT] = 'model';
  await assert.rejects(setup(all).provider.send(request, {}), { code: 'daily' });
  const again = setup({});
  await again.provider.send(request, {});
  assert.deepEqual(again.asked, [QUICK]);
});

test('other failures and a cancel do not use up more models', async () => {
  for (const error of ['auth', 'network', 'refusal', new DOMException('stop', 'AbortError')]) {
    const api = setup({ [QUICK]: error });
    await assert.rejects(api.provider.send(request, {}));
    assert.deepEqual(api.asked, [QUICK]);
  }
});

test('links are read by a light model, and a refused search marks nothing', async () => {
  const search = setup({ [LIGHT]: 'daily' });
  await assert.rejects(search.provider.send({ ...request, web: { search: true } }, {}), { code: 'daily' });
  assert.deepEqual([search.asked, readSpent(evening)], [[LIGHT], []]);
  const page = setup({});
  await page.provider.send({ ...request, web: { search: false } }, {});
  assert.deepEqual(page.asked, [LIGHT]);
});

test('Google’s daily limit is told apart from the one per minute, and is not retried', async () => {
  const limit = (quotaId, retryDelay) => new Response(JSON.stringify({ error: {
    code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded, limit: 20',
    details: [{ violations: [{ quotaId }] }, { retryDelay }]
  } }), { status: 429 });
  const run = async quotaId => {
    const waits = [];
    let calls = 0;
    const provider = geminiProvider('k', async () => { calls++; return limit(quotaId, '12.5s'); }, async ms => { waits.push(ms); });
    const code = await provider.send(request, {}).catch(e => e.code);
    return [code, calls, waits];
  };
  assert.deepEqual(await run('GenerateRequestsPerDayPerProjectPerModel-FreeTier'), ['daily', 1, []]);
  assert.deepEqual(await run('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'), ['rate', 3, [12500, 12500]]);
});

test('a turn written by another model travels without its signature', async () => {
  const bodies = [];
  const provider = geminiProvider('k', async (_, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response('data: {"candidates":[{"content":{"parts":[{"text":"{}"}]},"finishReason":"STOP"}]}\n\n');
  });
  const turn = { role: 'model', model: QUICK, raw: { role: 'model', parts: [{ text: 'x', thoughtSignature: 's' }, { thoughtSignature: 't' }] } };
  for (const model of [QUICK, LIGHT]) await provider.send({ ...request, model, turns: [turn] }, {});
  assert.deepEqual(bodies[0].contents[0], turn.raw);
  assert.deepEqual(bodies[1].contents[0], { role: 'model', parts: [{ text: 'x' }] });
});
