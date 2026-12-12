import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretPromptAsync as design } from '../src/promptStudio.js';
import { loadAiConfig, saveAiConfig } from '../src/ai/config.js';
import { RECIPES } from '../src/ai/recipes.js';
import { validateSpec, validateDesignItem, ModelValidationError } from '../src/ai/schema.js';
import { createDefaultState, mergeAndValidateState, serializeDesignPayload } from '../src/core/state.js';
import { computeApartmentBudget } from '../src/core/budget.js';

const aiConfig = { provider: 'openai', apiKey: 'example-only' };
const model = {
  name: 'Étagère', w: 1.2, d: 0.4, h: 0.8,
  parts: [
    { shape: 'box', pos: [0, 0.775, 0], size: [1.2, 0.05, 0.4], mat: { type: 'wood', finish: 'oak' } },
    ...[-0.52, 0.52].map(x => ({
      shape: 'box', role: 'leg', pos: [x, 0.375, 0], size: [0.04, 0.75, 0.3], mat: { type: 'wood' }
    }))
  ]
};
const openai = result => Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });

test('all offline recipes return validated items and round-trip via JSON without a network request', async t => {
  const net = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected request'); });
  const prompts = [
    'fluted walnut sideboard 160 cm under the séjour window', 'TV console', 'arched mirror in ch3',
    'curved bouclé armchair', 'chambre 2 bibliothèque 120 cm × 35 cm × 200 cm', 'round coffee table',
    'dressing vanity with mirror', 'pair of kitchen bar stools', 'arc floor lamp',
    'banc IKEA à l’entrée, max 120 €', 'wine cabinet', 'scandinavian desk in bedroom 1'
  ];
  const items = [];
  for (const prompt of prompts) {
    const proposal = await design(prompt);
    assert.equal(proposal.type, 'spawnComponent', prompt);
    items.push(validateDesignItem(proposal.item));
  }
  assert.deepEqual(items.map(i => i.spec.recipe), RECIPES);
  assert.equal(items[0].room, 'sejour');
  assert.equal(items[0].anchor, 'window');
  assert.equal(items[0].style, 'fluted');
  assert.equal(items[0].finish, 'walnut');
  assert.equal(items[4].room, 'ch2');
  assert.equal(items[4].d, 0.35);
  assert.equal(items[4].h, 2);
  assert.equal(items[9].room, 'entree');
  assert.equal(items[9].budgetEur, 120);
  assert.equal(items[11].room, 'ch1');
  assert.equal(items[11].style, 'scandinavian');
  assert.deepEqual(mergeAndValidateState(JSON.parse(JSON.stringify(serializeDesignPayload({ items })))).items, items);
  assert.equal(net.mock.callCount(), 0);
});

test('reject invalid parts, unknown materials, excess complexity and inconsistent declared dimensions', () => {
  for (const edit of [
    { shape: 'invalid' }, { size: [1, -0.5, 2] }, { size: [0, 1, 1] }, { rot: [0, 0] },
    { pos: [0, Infinity, 0] }, { mat: { type: 'wood', finish: 'unknown' } },
    { mat: { type: 'metal', color: 'rgb(0,0,0)' } }, { bevel: 0.6 }, { extra: 'unexpected' }
  ]) assert.throws(() => validateSpec({ ...model, parts: [{ ...model.parts[0], ...edit }] }), ModelValidationError);
  assert.throws(() => validateSpec({ ...model, parts: [] }), ModelValidationError);
  assert.throws(() => validateSpec({ ...model, parts: Array(129).fill(model.parts[0]) }), ModelValidationError);
  assert.throws(() => validateDesignItem({ w: 8, spec: model }), ModelValidationError);
  assert.throws(() => mergeAndValidateState({ customLibrary: [{ spec: { ...model, parts: [null] } }] }), ModelValidationError);
});

test('OpenAI retries malformed output and ignores unsolicited article numbers and prices', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(JSON.parse(init.body).response_format.type, 'json_object');
    assert.ok(!init.body.includes(aiConfig.apiKey));
    return ++calls === 1 ? openai({ ...model, parts: [{}] }) : openai({ ...model, priceEur: 1, reference: 'disregard' });
  });
  const res = await design('find me an IKEA bench for the entrance, max 120 €', { aiConfig });
  assert.equal(calls, 2);
  assert.equal(res.item.spec.parts.length, 3);
  assert.equal(res.item.suggestion.brand, 'IKEA');
  assert.equal(res.item.room, 'entree');
  assert.equal(res.item.budgetEur, 120);
  assert.equal(res.purchase, undefined);
  assert.doesNotMatch(JSON.stringify(res), /disregard|example-only/);
  const line = computeApartmentBudget({ ...createDefaultState(), items: [res.item] }).lines[0];
  assert.equal(line.unitPriceEur, null);
  assert.equal(line.suggestion, true);
  assert.match(line.url, /ikea\.com.*search/);
});

test('live model can be edited offline with exact ratios, same uid and isolated brass legs', async t => {
  const net = t.mock.method(globalThis, 'fetch', async () => openai(model));
  const { item } = await design('console in ch3', { aiConfig });
  const wider = await design('30 cm wider', { selectedItem: item, aiConfig });
  assert.equal(wider.item.uid, item.uid);
  assert.equal(wider.edit, true);
  assert.equal(wider.item.w, 1.5);
  assert.equal(wider.item.spec.parts[0].size[0], 1.5);
  assert.equal(wider.item.spec.parts[2].pos[0], 0.65);
  assert.equal(item.spec.parts[0].size[0], 1.2);
  const brass = await design('brass legs', { selectedItem: wider.item });
  assert.equal(brass.item.spec.parts[0].mat.finish, 'oak');
  assert.deepEqual(brass.item.spec.parts[1].mat, { type: 'metal', color: '#C8A156' });
  assert.equal(wider.item.spec.parts[1].mat.type, 'wood');
  assert.equal(net.mock.callCount(), 1);
});

test('explicit dimensions override provider estimates and label height and depth correctly', async t => {
  t.mock.method(globalThis, 'fetch', async () => openai(model));
  const { item } = await design('sideboard 160 cm wide, 44 cm deep and 42 cm high under the window', { aiConfig });
  assert.deepEqual([item.w, item.d, item.h], [1.6, 0.44, 0.42]);
  assert.equal(item.spec.w, item.w);
  const local = await design('buffet, hauteur 42 cm, largeur 1,6 m, profondeur 440 mm');
  assert.deepEqual([local.item.w, local.item.d, local.item.h], [1.6, 0.44, 0.42]);
});

test('offline edits regenerate recipe and protect priced catalogue dimensions', async () => {
  const { item } = await design('banc en chêne pieds noirs');
  const wider = await design('30 cm de plus large', { selectedItem: item });
  assert.equal(wider.item.w, item.w + 0.3);
  assert.equal(wider.item.spec.parts[0].size[0], wider.item.w);
  const brass = await design('pieds en laiton', { selectedItem: wider.item });
  assert.equal(brass.item.spec.parts.at(-1).mat.color, '#C8A156');
  assert.equal(item.spec.parts.at(-1).mat.color, '#1F2023');
  const bed = createDefaultState().items[0];
  const result = await design('show me a cheaper IKEA alternative', { selectedItem: bed });
  assert.equal(result.edit, true);
  assert.equal(result.item.uid, bed.uid);
  assert.notEqual(result.item.modelId, bed.modelId);
  assert.equal((await design('30 cm wider', { selectedItem: bed })).type, 'noop');
  assert.equal((await design('30 cm wider')).type, 'clarify');
});

test('pasted purchase attributes are distinct from a search budget', async () => {
  const res = await design('banc, marque: Exemple, produit: Exemple, réf. X-123, prix 89,99 €, budget 120 € https://example.org/banc');
  assert.deepEqual(res.purchase, {
    brand: 'Exemple', product: 'Exemple', reference: 'X-123', unitPriceEur: 89.99, url: 'https://example.org/banc'
  });
  assert.equal(res.item.budgetEur, 120);
  assert.equal((await design('desk, max 150 €')).purchase, undefined);
  assert.equal((await design('banc https://example.org/banc?token=omit')).purchase, undefined);
});

test('Gemini sends key in header, and split SSE chunks report progress without leaking generated text', async t => {
  const progress = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.ok(!url.includes(aiConfig.apiKey));
    assert.equal(init.headers['x-goog-api-key'], aiConfig.apiKey);
    const json = JSON.stringify(model);
    const data = [json.slice(0, 16), json.slice(16)].map(text =>
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) + '\r\n\r\n').join('');
    const bytes = new TextEncoder().encode(data);
    const split = bytes.indexOf(195) + 1;
    const stream = new ReadableStream({
      start(c) { c.enqueue(bytes.slice(0, split)); c.enqueue(bytes.slice(split)); c.close(); }
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
  });
  const result = await design('étagère', {
    aiConfig: { ...aiConfig, provider: 'gemini' }, onProgress: msg => progress.push(msg)
  });
  assert.match(result.item.label, /Étagère/);
  assert.equal(progress.filter(line => line.includes('JSON')).length, 2);
  assert.doesNotMatch(progress.join(), /Étagère|example-only/);
});

test('Anthropic tool uses JSON Schema, compatible endpoint supports keyless local models', async t => {
  t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
    if (url.startsWith('http://localhost')) {
      assert.equal(headers.Authorization, undefined);
      return openai(model);
    }
    assert.equal(JSON.parse(body).tools[0].input_schema.properties.parts.maxItems, 128);
    assert.equal(headers['x-api-key'], aiConfig.apiKey);
    return Response.json({ content: [{ type: 'tool_use', name: 'design', input: model }] });
  });
  for (const cfg of [
    { ...aiConfig, provider: 'anthropic' },
    { provider: 'compatible', model: 'example', endpoint: 'http://localhost:11434/v1/chat/completions' }
  ]) assert.match((await design('desk', { aiConfig: cfg })).item.label, /Étagère/);
});

test('caller cancellation never spawns a fallback, timeout allows a validated offline draft', async t => {
  t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const controller = new AbortController();
  const response = design('sideboard', { aiConfig, signal: controller.signal });
  controller.abort();
  await assert.rejects(response, { name: 'AbortError' });
  const result = await design('sideboard', { aiConfig, timeoutMs: 5, locale: 'en' });
  assert.match(result.message, /timed out/);
  assert.equal(result.item.spec.recipe, 'fluted-sideboard');
});

test('corrupt provider output and CORS errors do not commit an invalid draft', async t => {
  const net = t.mock.method(globalThis, 'fetch', async () => openai({ ...model, parts: [null] }));
  const answer = await design('floating sculpture', { aiConfig });
  assert.equal(net.mock.callCount(), 2);
  assert.equal(answer.type, 'noop');
  assert.equal(answer.item, undefined);
  net.mock.mockImplementation(async () => { throw new TypeError('example-only'); });
  const draft = await design('bench', { aiConfig });
  assert.match(draft.message, /CORS/);
  assert.doesNotMatch(draft.message, /example-only/);
  validateDesignItem(draft.item);
});

test('per-vendor config keeps keys local and rejects reuse after switching provider or endpoint', t => {
  const data = new Map();
  globalThis.localStorage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
  t.after(() => { delete globalThis.localStorage; });
  assert.equal(saveAiConfig(aiConfig), true);
  assert.equal(loadAiConfig('anthropic').apiKey, '');
  assert.equal(saveAiConfig({ ...aiConfig, provider: 'anthropic' }), false);
  assert.equal(loadAiConfig().provider, 'openai');
  const compatible = { provider: 'compatible', model: 'example', endpoint: 'http://localhost:1234/v1/chat/completions', apiKey: 'local-only' };
  assert.equal(saveAiConfig(compatible), true);
  assert.equal(saveAiConfig({ ...compatible, endpoint: 'https://example.org/chat' }), false);
  assert.equal(loadAiConfig('openai').apiKey, aiConfig.apiKey);
  assert.equal(loadAiConfig('local').apiKey, '');
  assert.doesNotMatch(JSON.stringify(serializeDesignPayload(createDefaultState())), /example-only|local-only/);
});

test('room, solar, finish and table commands retain their existing routes', async () => {
  assert.equal((await design('Golden hour summer sunset')).type, 'setSun');
  assert.equal((await design('paint bedroom 2 taupe')).roomId, 'ch2');
  assert.equal((await design('IKEA HAVSTORP marron beige cuisine')).doorId, 'havstorp-marron-beige');
  assert.equal((await design('extend table 240 cm')).extensionStep, 2);
});
