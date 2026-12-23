import test from 'node:test';
import assert from 'node:assert/strict';
import { anthropicProvider } from '../src/next/atelier/ai/anthropic.ts';
import { AtelierError } from '../src/next/atelier/ai/errors.ts';
import { readKey, writeKey } from '../src/next/atelier/ai/key.ts';
import { cost } from '../src/next/atelier/ai/models.ts';
import { loadAiConfig, saveAiConfig } from '../src/ai/config.js';

const KEY = 'sk-ant-test-not-a-real-key';
const request = {
  model: 'claude-opus-5-6', system: 'instructions', effort: 'high', maxTokens: 100,
  messages: [{ role: 'user', content: [{ type: 'text', text: 'bonjour' }] }],
  tools: [{ name: 'submit_model', input_schema: { type: 'object' } }]
};
const events = [
  { type: 'message_start', message: { model: 'claude-opus-5-6', usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 4 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'abc' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'submit_model', input: {} } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"a":' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"é"}' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } },
  { type: 'message_stop' }
];
/** Sent in small pieces that cut lines and characters apart. */
function stream(list) {
  const bytes = new TextEncoder().encode(list.map(e => `event: ${e.type}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join(''));
  let at = 0;
  return new Response(new ReadableStream({
    pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.slice(at, at += 7)); }
  }), { status: 200 });
}
const failure = (status, message, headers) => new Response(JSON.stringify({ error: { message } }), { status, headers });
function server(...replies) {
  const seen = [], waits = [];
  const fetcher = async (url, init) => {
    seen.push({ url, init, body: JSON.parse(init.body) });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { seen, waits, provider: anthropicProvider(KEY, fetcher, async ms => { waits.push(ms); }) };
}

test('a streamed reply is rebuilt, and the key travels only in its header', async () => {
  const api = server(stream(events));
  const reply = await api.provider.send(request, {});
  assert.deepEqual(reply.content, [
    { type: 'thinking', thinking: '', signature: 'abc' },
    { type: 'tool_use', id: 't1', name: 'submit_model', input: { a: 'é' } }
  ]);
  assert.equal(reply.stop, 'tool_use');
  assert.deepEqual(reply.usage, { input: 10, output: 20, cacheWrite: 0, cacheRead: 4, searches: 0 });
  const [{ url, init, body }] = api.seen;
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.headers['x-api-key'], KEY);
  assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.ok(!init.body.includes(KEY));
  assert.deepEqual(body.tool_choice, { type: 'auto', disable_parallel_tool_use: true });
  assert.deepEqual(body.output_config, { effort: 'high' });
  assert.equal(body.fallbacks, 'default');
  assert.equal(body.stream, true);
});

test('errors are typed and never carry the key, in the message or the console', async t => {
  const logged = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, name, (...a) => logged.push(a.join(' ')));
  for (const [status, code] of [[401, 'auth'], [402, 'billing'], [404, 'model'], [413, 'request']]) {
    const api = server(failure(status, `bad key ${KEY} and sk-ant-other-123`));
    await assert.rejects(api.provider.send(request, {}), error => {
      assert.ok(error instanceof AtelierError);
      assert.equal(error.code, code);
      assert.ok(!`${error.message}${error.detail}${error.stack}`.includes('sk-ant-'), error.message);
      return true;
    });
    assert.equal(api.seen.length, 1);
  }
  const thrown = server(new TypeError(`cannot send ${KEY}`), new TypeError(`cannot send ${KEY}`));
  await assert.rejects(thrown.provider.send(request, {}), error => error.code === 'network' && !error.message.includes('sk-ant-'));
  const midway = server(stream([events[0], { type: 'error', error: { type: 'overloaded_error', message: `busy ${KEY}` } }]));
  await assert.rejects(midway.provider.send(request, {}), error => error.code === 'overloaded' && !error.detail.includes('sk-ant-'));
  assert.deepEqual(logged, []);
});

test('busy replies are retried, and a refused fallback option is dropped', async () => {
  const busy = server(failure(529, 'busy'), failure(429, 'slow', { 'retry-after': '2' }), stream(events));
  assert.equal((await busy.provider.send(request, {})).stop, 'tool_use');
  assert.deepEqual(busy.waits, [2000, 2000]);
  const tired = server(failure(529, 'busy'), failure(529, 'busy'), failure(529, 'busy'));
  await assert.rejects(tired.provider.send(request, {}), { code: 'overloaded' });
  const old = server(failure(400, 'fallbacks: unknown'), stream(events));
  await old.provider.send(request, {});
  assert.equal(old.seen[1].body.fallbacks, undefined);
  assert.equal(old.seen[1].init.headers['anthropic-beta'], undefined);
});

test('a cut stream is an error, and a cancel is a cancel', async () => {
  await assert.rejects(server(stream(events.slice(0, 6))).provider.send(request, {}), { code: 'network' });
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
    saveAiConfig({ provider: 'gemini', apiKey: 'g-test', model: 'gemini-x' });
    assert.equal(writeKey(` ${KEY} `), true);
    assert.equal(readKey(), KEY);
    assert.equal(loadAiConfig().provider, 'gemini');
    assert.equal(loadAiConfig('gemini').apiKey, 'g-test');
    assert.equal(writeKey(''), true);
    assert.equal(readKey(), '');
    assert.ok(![...store.values()].join().includes(KEY));
  } finally {
    delete globalThis.localStorage;
  }
});

test('cost follows the published prices and is unknown for other models', () => {
  const usage = { input: 1e6, output: 1e6, cacheWrite: 0, cacheRead: 0, searches: 2 };
  assert.equal(cost(usage, 'claude-opus-5-6'), 24.02);
  assert.equal(cost(usage, 'claude-sonnet-5-6'), 12.02);
  assert.equal(cost(usage, 'something-else'), null);
});
