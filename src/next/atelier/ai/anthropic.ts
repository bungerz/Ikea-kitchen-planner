import { AtelierError, type ErrorCode } from './errors.ts';
import type { AiProvider, AiReply, AiRequest, Block } from './provider.ts';

/* The Claude API, called from the browser with the user's own key. Answers are
 * streamed: writing a model takes longer than a plain request may wait. */

const URL_MESSAGES = 'https://api.anthropic.com/v1/messages';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const IDLE_MS = 180_000, ATTEMPTS = 3;

const STATUS: Record<number, ErrorCode> = {
  400: 'request', 401: 'auth', 402: 'billing', 403: 'permission', 404: 'model', 413: 'request',
  429: 'rate', 500: 'server', 502: 'server', 503: 'server', 504: 'timeout', 529: 'overloaded'
};
const STREAM_ERRORS: Record<string, ErrorCode> = {
  authentication_error: 'auth', billing_error: 'billing', permission_error: 'permission', not_found_error: 'model',
  rate_limit_error: 'rate', overloaded_error: 'overloaded', invalid_request_error: 'request', timeout_error: 'timeout'
};

export function redact(text: string, key: string) {
  return (key ? text.split(key).join('[key]') : text).replace(/sk-ant-[\w-]+/g, '[key]').slice(0, 300);
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const done = () => { signal?.removeEventListener('abort', stop); resolve(); };
  const timer = setTimeout(done, ms);
  const stop = () => { clearTimeout(timer); reject(signal!.reason); };
  signal?.addEventListener('abort', stop, { once: true });
});

export function requestBody(r: AiRequest, fallbacks: boolean) {
  const clientTools = r.tools?.some(t => 'input_schema' in t);
  return {
    model: r.model,
    max_tokens: r.maxTokens,
    stream: true,
    system: [{ type: 'text', text: r.system, cache_control: { type: 'ephemeral' } }],
    messages: r.messages,
    ...(r.tools ? { tools: r.tools } : {}),
    // Forcing a tool is refused by these models, so the prompt asks for it.
    ...(clientTools ? { tool_choice: { type: 'auto', disable_parallel_tool_use: true } } : {}),
    output_config: { effort: r.effort, ...(r.schema ? { format: { type: 'json_schema', schema: r.schema } } : {}) },
    ...(fallbacks ? { fallbacks: 'default' } : {})
  };
}

/** Rebuilds the reply from its server-sent events. */
async function readStream(response: Response, onChunk: (characters: number) => void, key: string): Promise<AiReply> {
  if (!response.body) throw new AtelierError('network', 'empty reply');
  const reader = response.body.getReader(), decoder = new TextDecoder();
  const reply: AiReply = { content: [], stop: '', model: '', usage: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, searches: 0 } };
  const json: string[] = [];
  let buffer = '', characters = 0, finished = false;
  const count = (u: any) => {
    if (!u) return;
    const usage = reply.usage;
    usage.input = u.input_tokens ?? usage.input;
    usage.output = u.output_tokens ?? usage.output;
    usage.cacheWrite = u.cache_creation_input_tokens ?? usage.cacheWrite;
    usage.cacheRead = u.cache_read_input_tokens ?? usage.cacheRead;
    usage.searches = u.server_tool_use?.web_search_requests ?? usage.searches;
  };
  const handle = (event: any) => {
    if (event.type === 'message_start') {
      reply.model = event.message?.model ?? '';
      count(event.message?.usage);
    } else if (event.type === 'content_block_start') {
      reply.content[event.index] = { ...event.content_block } as Block;
    } else if (event.type === 'content_block_delta') {
      const block = reply.content[event.index], d = event.delta;
      if (!block) return;
      if (d.type === 'text_delta') block.text = (block.text ?? '') + d.text;
      else if (d.type === 'thinking_delta') block.thinking = (block.thinking ?? '') + d.thinking;
      else if (d.type === 'signature_delta') block.signature = d.signature;
      else if (d.type === 'citations_delta') block.citations = [...(block.citations ?? []), d.citation];
      else if (d.type === 'input_json_delta') json[event.index] = (json[event.index] ?? '') + d.partial_json;
      characters += (d.text ?? d.partial_json ?? d.thinking ?? '').length;
      onChunk(characters);
    } else if (event.type === 'content_block_stop') {
      const block = reply.content[event.index];
      if (block && json[event.index]) {
        try { block.input = JSON.parse(json[event.index]); } catch { block.input = {}; }
      }
    } else if (event.type === 'message_delta') {
      reply.stop = event.delta?.stop_reason ?? reply.stop;
      count(event.usage);
    } else if (event.type === 'message_stop') {
      finished = true;
    } else if (event.type === 'error') {
      throw new AtelierError(STREAM_ERRORS[event.error?.type] ?? 'server', redact(String(event.error?.message ?? ''), key));
    }
  };
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      onChunk(characters);
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        let event;
        try { event = JSON.parse(line.slice(5)); } catch { throw new AtelierError('network', 'unreadable reply'); }
        handle(event);
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!finished) throw new AtelierError('network', 'the reply was cut short');
  reply.content = reply.content.filter(Boolean);
  return reply;
}

export function anthropicProvider(apiKey: string, fetcher: typeof fetch = (...a) => fetch(...a), wait = sleep): AiProvider {
  return {
    async send(request, { signal, onProgress }) {
      signal?.throwIfAborted();
      const controller = new AbortController();
      const cancel = () => controller.abort(signal!.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      let timer: ReturnType<typeof setTimeout>;
      const awake = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(new AtelierError('timeout')), IDLE_MS);
      };
      try {
        let fallbacks = true;
        for (let attempt = 1; ; attempt++) {
          awake();
          let response: Response;
          try {
            response = await fetcher(URL_MESSAGES, {
              method: 'POST', signal: controller.signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
              headers: {
                'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01',
                'anthropic-dangerous-direct-browser-access': 'true',
                ...(fallbacks ? { 'anthropic-beta': FALLBACK_BETA } : {})
              },
              body: JSON.stringify(requestBody(request, fallbacks))
            });
          } catch {
            controller.signal.throwIfAborted();
            if (attempt >= 2) throw new AtelierError('network');
            await wait(1500, controller.signal);
            continue;
          }
          if (response.ok) {
            return await readStream(response, n => { awake(); onProgress?.(n); }, apiKey);
          }
          const code = STATUS[response.status] ?? 'server';
          const detail = redact(await response.json().then(b => String(b?.error?.message ?? ''), () => ''), apiKey);
          // Should the fallback option itself be refused, ask again without it.
          if (response.status === 400 && fallbacks) { fallbacks = false; attempt--; continue; }
          if (!['rate', 'server', 'overloaded'].includes(code) || attempt >= ATTEMPTS) throw new AtelierError(code, detail);
          const after = Number(response.headers.get('retry-after'));
          await wait(Math.min(30_000, after > 0 ? after * 1000 : 2000 * attempt), controller.signal);
        }
      } catch (error) {
        // An abort while reading surfaces as a stream error: report its real reason.
        if (controller.signal.aborted) throw controller.signal.reason;
        if (error instanceof AtelierError) throw error;
        throw new AtelierError('network');
      } finally {
        clearTimeout(timer!);
        signal?.removeEventListener('abort', cancel);
      }
    }
  };
}
