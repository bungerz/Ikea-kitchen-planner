import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiProvider } from '../src/next/atelier/ai/gemini.ts';
import { AtelierError } from '../src/next/atelier/ai/errors.ts';
import { readKey, writeKey } from '../src/next/atelier/ai/key.ts';
import { cost } from '../src/next/atelier/ai/models.ts';
import { loadAiConfig, saveAiConfig } from '../src/ai/config.js';

const KEY = 'AIzaTestNotARealKey';
const request = {
  model: 'gemini-helium', system: 'instructions', effort: 'high',
  turns: [{ role: 'user', parts: [{ text: 'bonjour' }, { image: 'data:image/jpeg;base64,AAAA' }] }]
};
const chunk = (parts, extra = {}) => ({ candidates: [{ content: { role: 'model', parts }, ...extra }] });
const events = [
  chunk([{ text: 'Je regarde la photo', thought: true }]),
  chunk([{ text: '{"a":' }]),
  { ...chunk([{ text: '"é"}', thoughtSignature: 'abc' }], { finishReason: 'STOP' }),
    usageMetadata: { promptTokenCount: 14, cachedContentTokenCount: 4, candidatesTokenCount: 5, thoughtsTokenCount: 15 } }
];
/** Sent in small pieces that cut lines and characters apart. */
function stream(list) {
  const bytes = new TextEncoder().encode(list.map(e => `data: ${JSON.stringify(e)}\r\n\r\n`).join(''));
  let at = 0;
  return new Response(new ReadableStream({
    pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.slice(at, at += 7)); }
  }), { status: 200 });
}
const failure = (status, message, extra = {}, headers) =>
  new Response(JSON.stringify([{ error: { code: status, message, ...extra } }]), { status, headers });
function server(...replies) {
  const seen = [], waits = [];
  const fetcher = async (url, init) => {
    seen.push({ url, init, body: JSON.parse(init.body) });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { seen, waits, provider: geminiProvider(KEY, fetcher, async ms => { waits.push(ms); }) };
}

test('a streamed reply is rebuilt, and the key travels only in its header', async () => {
  const api = server(stream(events)), progress = [];
  const reply = await api.provider.send(request, { onProgress: n => progress.push(n) });
  assert.equal(reply.text, '{"a":"é"}');
  assert.equal(reply.stop, 'done');
  assert.deepEqual(reply.usage, { input: 10, output: 20, cached: 4 });
  assert.equal(progress.at(-1), 28);
  const [{ url, init, body }] = api.seen;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:streamGenerateContent?alt=sse');
  assert.equal(init.headers['x-goog-api-key'], KEY);
  assert.ok(!init.body.includes(KEY));
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'bonjour' }, { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } }] }]);
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'high');
  assert.equal(body.generationConfig.responseFormat.text.mimeType, 'APPLICATION_JSON');
  assert.equal(body.tools, undefined);
  // A repair sends the model's turn back with its signature.
  const next = server(stream(events));
  await next.provider.send({ ...request, turns: [...request.turns, reply.turn, { role: 'user', parts: [{ text: 'encore' }] }] }, {});
  assert.deepEqual(next.seen[0].body.contents[1], { role: 'model', parts: [{ text: '{"a":' }, { text: '"é"}', thoughtSignature: 'abc' }] });
});

test('links and searches are reported only when they gave something', async () => {
  const status = s => ({ urlContextMetadata: { urlMetadata: [{ retrievedUrl: 'https://a.example', urlRetrievalStatus: s }] } });
  const ask = async (extra, search = true) => {
    const api = server(stream([chunk([{ text: '{}' }], { ...extra, finishReason: 'STOP' })]));
    const { read, searched } = await api.provider.send({ ...request, web: { search } }, {});
    return [read, searched, api.seen[0].body.tools];
  };
  assert.deepEqual(await ask(status('URL_RETRIEVAL_STATUS_SUCCESS'), false), [true, false, [{ urlContext: {} }]]);
  assert.deepEqual(await ask(status('URL_RETRIEVAL_STATUS_ERROR')), [false, false, [{ urlContext: {} }, { googleSearch: {} }]]);
  assert.equal((await ask({ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://b.example' } }] } }))[1], true);
});

test('errors are typed and never carry the key, in the message or the console', async t => {
  const logged = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, name, (...a) => logged.push(a.join(' ')));
  const invalid = { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] };
  for (const [status, code, extra, words = 'bad key'] of [
    [400, 'auth', invalid], [401, 'auth'], [402, 'billing'], [403, 'permission'], [404, 'model'], [413, 'request'],
    [400, 'plan', { status: 'FAILED_PRECONDITION' }, 'Gemini API free tier is not available in your country. Please enable billing'],
    [429, 'plan', { status: 'RESOURCE_EXHAUSTED' }, 'Quota exceeded for free_tier_requests, limit: 0, model: gemini-4-carbon']
  ]) {
    const api = server(failure(status, `${words} ${KEY} and AIzaSomeOtherKey123`, extra));
    await assert.rejects(api.provider.send(request, {}), error => {
      assert.ok(error instanceof AtelierError);
      assert.equal(error.code, code);
      assert.ok(!`${error.message}${error.detail}${error.stack}`.includes('AIza'), error.message);
      return true;
    });
    assert.equal(api.seen.length, 1);
  }
  const thrown = server(new TypeError(`cannot send ${KEY}`), new TypeError(`cannot send ${KEY}`));
  await assert.rejects(thrown.provider.send(request, {}), error => error.code === 'network' && !error.message.includes('AIza'));
  const midway = server(stream([events[0], { error: { code: 503, message: `busy ${KEY}` } }]));
  await assert.rejects(midway.provider.send(request, {}), error => error.code === 'overloaded' && !error.detail.includes('AIza'));
  assert.deepEqual(logged, []);
});

test('busy replies are retried, and a refused answer format is dropped', async () => {
  const busy = server(failure(503, 'busy'), failure(429, 'slow', {}, { 'retry-after': '2' }), stream(events));
  assert.equal((await busy.provider.send(request, {})).stop, 'done');
  assert.deepEqual(busy.waits, [2000, 2000]);
  const tired = server(failure(503, 'busy'), failure(503, 'busy'), failure(503, 'busy'));
  await assert.rejects(tired.provider.send(request, {}), { code: 'overloaded' });
  const strict = server(failure(400, 'schema not supported'), stream(events));
  await strict.provider.send(request, {});
  assert.equal(strict.seen[1].body.generationConfig.responseFormat, undefined);
  const wrong = server(failure(400, 'bad'), failure(400, 'bad'));
  await assert.rejects(wrong.provider.send(request, {}), { code: 'request' });
});

test('blocked and cut-off answers are told apart, and the best model is not sent to its deepest level', async () => {
  const stop = async reason => (await server(stream([chunk([], { finishReason: reason })])).provider.send(request, {})).stop;
  assert.deepEqual([await stop('SAFETY'), await stop('MAX_TOKENS'), await stop('OTHER')], ['refusal', 'truncated', 'done']);
  assert.equal((await server(stream([{ promptFeedback: { blockReason: 'OTHER' } }])).provider.send(request, {})).stop, 'refusal');
  const best = server(stream(events));
  await best.provider.send({ ...request, model: 'gemini-4-carbon' }, {});
  assert.equal(best.seen[0].body.generationConfig.thinkingConfig.thinkingLevel, 'medium');
});

test('a cut stream is an error, and a cancel is a cancel', async () => {
  await assert.rejects(server(stream(events.slice(0, 2))).provider.send(request, {}), { code: 'network' });
  const controller = new AbortController();
  controller.abort();
  const api = server(stream(events));
  await assert.rejects(api.provider.send(request, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(api.seen.length, 0);
});

test('the key is kept beside the planner settings without changing them', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  try {
    saveAiConfig({ provider: 'openai', apiKey: 'o-test', model: 'some-model' });
    assert.equal(writeKey(` ${KEY} `), true);
    assert.equal(readKey(), KEY);
    assert.equal(loadAiConfig().provider, 'openai');
    assert.equal(loadAiConfig('openai').apiKey, 'o-test');
    assert.equal(writeKey(''), true);
    assert.equal(readKey(), '');
    assert.ok(![...store.values()].join().includes(KEY));
  } finally {
    delete globalThis.localStorage;
  }
});

test('cost follows the published prices and is unknown for other models', () => {
  const usage = { input: 1e6, output: 1e6, cached: 1e6 };
  assert.equal(cost(usage, 'gemini-4-carbon'), 24.2);
  assert.equal(cost(usage, 'gemini-helium'), 9.075);
  assert.equal(cost(usage, 'something-else'), null);
});
