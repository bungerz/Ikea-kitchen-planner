import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanUrl, createModel, lookupProduct, refineModel, reviewModel } from '../src/next/atelier/ai/pipeline.ts';
import { AtelierError } from '../src/next/atelier/ai/errors.ts';

const table = () => JSON.parse(readFileSync(new URL('../src/next/furniture/table.json', import.meta.url)));
const PHOTO = 'data:image/jpeg;base64,AAAA';
const product = (extra = {}) => ({ name: 'Table', mount: 'floor', size: [1.1, .75, 1.1], lang: 'fr', photos: [PHOTO], ...extra });
const usage = { input: 1, output: 1, cacheWrite: 0, cacheRead: 0, searches: 0 };

let calls = 0;
const call = (name, input) => ({ stop: 'tool_use', content: [{ type: 'tool_use', id: `t${++calls}`, name, input }] });
const submit = (blueprint = table(), assumptions = ['Dos supposé plein.']) =>
  call('submit_model', { view: { azimuth: 25, elevation: 18 }, blueprint, assumptions });
/** The table without its top: too low for its sheet. */
const short = () => ({ ...table(), parts: table().parts.filter(p => p.shape !== 'slab') });
const broken = () => ({ ...table(), colour: 'oak' });

/** A provider that plays back the given replies and records what it was asked. */
function fake(...replies) {
  const requests = [], stages = [];
  return {
    requests, stages,
    run: {
      model: 'claude-opus-5-6',
      onStage: stage => stages.push(stage),
      provider: {
        async send(request) {
          requests.push(structuredClone(request));
          const reply = replies.shift();
          if (!reply) throw new Error('one request too many');
          return { usage, model: 'claude-opus-5-6', ...reply };
        }
      }
    }
  };
}
const lastText = request => {
  const block = request.messages.at(-1).content.at(-1);
  return block.text ?? block.content;
};
const code = expected => error => error instanceof AtelierError && error.code === expected;

test('a good answer is built at the size and place the user gave', async () => {
  const sent = { ...table(), name: 'Autre nom', mount: 'ceiling', size: [9, 9, 9] };
  const ai = fake(submit(sent));
  const model = await createModel(product(), ai.run);
  assert.equal(ai.requests.length, 1);
  assert.deepEqual([model.blueprint.name, model.blueprint.mount, model.blueprint.size], ['Table', 'floor', [1.1, .75, 1.1]]);
  assert.equal(model.problem, undefined);
  assert.deepEqual(model.view, { azimuth: 25, elevation: 18 });
  assert.deepEqual(model.assumptions, ['Dos supposé plein.']);
  const [request] = ai.requests;
  assert.deepEqual(request.tools.map(t => t.name), ['submit_model', 'keep_model']);
  assert.deepEqual(request.messages[0].content.map(c => c.type), ['text', 'image', 'text', 'text']);
  assert.equal(request.messages[0].content[1].source.data, 'AAAA');
  assert.match(request.messages[0].content[2].text, /"width":1.1,"height":0.75,"depth":1.1.*French/);
  assert.match(request.system, /is information about the product|are information about the product/);
});

test('an invalid blueprint is sent back with the reason, then repaired', async () => {
  const ai = fake(submit(broken()), submit());
  const model = await createModel(product(), ai.run);
  assert.equal(model.problem, undefined);
  assert.deepEqual(ai.stages, ['write', 'repair']);
  const [, second] = ai.requests;
  assert.deepEqual(second.messages.map(m => m.role), ['user', 'assistant', 'user']);
  const [answer] = second.messages[2].content;
  assert.deepEqual([answer.type, answer.tool_use_id, answer.is_error], ['tool_result', second.messages[1].content[0].id, true]);
  assert.match(answer.content, /Invalid blueprint: .*colour is not a known field/);
});

test('a wrong size is measured, explained and repaired', async () => {
  const ai = fake(submit(short()), submit());
  const model = await createModel(product(), ai.run);
  assert.equal(model.problem, undefined);
  assert.match(lastText(ai.requests[1]), /Wrong size\..*height .* cm.*110\.0 x 75\.0 x 110\.0 cm/);
});

test('an answer without the tool is asked for again', async () => {
  const ai = fake({ stop: 'end_turn', content: [{ type: 'text', text: 'Voici.' }] }, submit());
  await createModel(product(), ai.run);
  assert.match(lastText(ai.requests[1]), /did not call submit_model/);
});

test('after two repairs a wrong size is kept and flagged', async () => {
  const ai = fake(submit(short()), submit(short()), submit(short()));
  const model = await createModel(product(), ai.run);
  assert.equal(ai.requests.length, 3);
  assert.match(model.problem, /Wrong size/);
  assert.ok(model.error > .015);
});

test('after two repairs without a buildable model it gives up cleanly', async () => {
  const ai = fake(submit(broken()), submit(broken()), submit(broken()));
  await assert.rejects(createModel(product(), ai.run), code('invalid'));
  assert.equal(ai.requests.length, 3);
});

test('a refusal or a cut-off answer is reported as such', async () => {
  await assert.rejects(createModel(product(), fake({ stop: 'refusal', content: [] }).run), code('refusal'));
  await assert.rejects(createModel(product(), fake({ stop: 'max_tokens', content: [] }).run), code('truncated'));
});

test('cancelling stops the loop, with no further request', async () => {
  const controller = new AbortController();
  const ai = fake(submit(broken()), submit());
  const send = ai.run.provider.send;
  ai.run.provider.send = async request => {
    const reply = await send(request);
    controller.abort();
    return reply;
  };
  ai.run.signal = controller.signal;
  await assert.rejects(createModel(product(), ai.run), { name: 'AbortError' });
  assert.equal(ai.requests.length, 1);
});

const renders = { view: PHOTO, front: PHOTO };
const first = async () => createModel(product(), fake(submit()).run);

test('the self-review keeps the better model', async () => {
  const model = await first();
  const kept = await reviewModel(product(), model, renders, fake(call('keep_model', { reason: 'close' })).run);
  assert.deepEqual([kept.changed, kept.model], [false, model]);

  const better = { ...table(), finishes: Object.fromEntries(Object.entries(table().finishes).map(([k, f]) => [k, { ...f, color: '#3b2314' }])) };
  const ai = fake(submit(better));
  const improved = await reviewModel(product(), model, renders, ai.run);
  assert.equal(improved.changed, true);
  assert.equal(ai.requests[0].messages[0].content.filter(c => c.type === 'image').length, 3);

  const worse = await reviewModel(product(), model, renders, fake(submit(short()), submit(short()), submit(short())).run);
  assert.deepEqual([worse.changed, worse.model], [false, model]);
  const unusable = await reviewModel(product(), model, renders, fake(submit(broken()), submit(broken()), submit(broken())).run);
  assert.deepEqual([unusable.changed, unusable.model], [false, model]);
});

test('a correction sends the request with the current blueprint', async () => {
  const model = await first();
  const ai = fake(submit());
  await refineModel(product(), model, 'pieds plus fins', renders, ai.run);
  const [request] = ai.requests;
  assert.match(lastText(request), /pieds plus fins/);
  assert.ok(request.messages[0].content.some(c => c.text?.startsWith('Current blueprint:\n{"view"')));
});

const fetched = (ok, data, stop = 'end_turn') => ({
  stop,
  content: [
    { type: 'server_tool_use', id: 's1', name: 'web_fetch', input: {} },
    { type: 'web_fetch_tool_result', tool_use_id: 's1', content: ok
      ? { type: 'web_fetch_result', url: 'https://shop.example/a', content: {} }
      : { type: 'web_fetch_tool_result_error', error_code: 'url_not_accessible' } },
    { type: 'text', text: JSON.stringify({ values_from: 'page', name: 'Fauteuil', price_eur: 349.9, width_cm: 74, height_cm: 77.5, depth_cm: 73, mount: 'floor', note: '', ...data }) }
  ]
});

test('a blocked link gives no values, even if the model offers some', async () => {
  const found = await lookupProduct('https://shop.example/a', 'fr', fake(fetched(false)).run);
  assert.deepEqual(found, { blocked: true, from: 'nothing', name: null, price: null, width: null, height: null, depth: null, mount: null, note: '' });
});

test('a missing price stays null and impossible figures are dropped', async () => {
  const ai = fake(fetched(true, { price_eur: null, depth_cm: -3, mount: 'unknown' }));
  const found = await lookupProduct('https://shop.example/a', 'fr', ai.run);
  assert.deepEqual([found.blocked, found.from, found.price, found.width, found.depth, found.mount], [false, 'page', null, 74, null, null]);
  const [request] = ai.requests;
  assert.deepEqual(request.tools.map(t => [t.name, t.allowed_callers]), [['web_fetch', ['direct']], ['web_search', ['direct']]]);
  assert.ok(request.schema.required.includes('price_eur'));
});

test('a paused lookup is resumed with what came so far', async () => {
  const pause = { stop: 'pause_turn', content: [{ type: 'server_tool_use', id: 's0', name: 'web_search', input: {} }] };
  const ai = fake(pause, fetched(true));
  const found = await lookupProduct('https://shop.example/a', 'en', ai.run);
  assert.equal(found.price, 349.9);
  assert.equal(ai.requests[1].messages[1].role, 'assistant');
});

test('only plain web links are read, without tracking', () => {
  assert.equal(cleanUrl(' https://shop.example/a?color=beige&utm_source=x&gclid=1#top '), 'https://shop.example/a?color=beige');
  assert.equal(cleanUrl(`https://shop.example/a?q=${'x'.repeat(300)}`), 'https://shop.example/a');
  for (const bad of ['shop.example/a', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pw@shop.example/']) assert.equal(cleanUrl(bad), null, bad);
});
