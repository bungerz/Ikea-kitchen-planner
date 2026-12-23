import { AtelierError, type ErrorCode } from './errors.ts';
import { BEST } from './models.ts';
import type { AiProvider, AiReply, AiRequest, Part } from './provider.ts';

/* The Gemini API, called from the browser with the user's own key. generateContent
 * is used rather than the newer interactions endpoint, which stores conversations
 * by default. Answers are streamed: writing a model can take minutes. */

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
const IDLE_MS = 300_000, ATTEMPTS = 3, MAX_TOKENS = 65_536;

const STATUS: Record<number, ErrorCode> = {
  400: 'request', 401: 'auth', 402: 'billing', 403: 'permission', 404: 'model', 413: 'request',
  429: 'rate', 500: 'server', 502: 'server', 503: 'overloaded', 504: 'timeout'
};

export function redact(text: string, key: string) {
  return (key ? text.split(key).join('[key]') : text).replace(/AIza[\w-]{10,}|AQ\.[\w.-]{10,}/g, '[key]').slice(0, 300);
}

interface Failure { code?: number; status?: string; message?: string; details?: { reason?: string; retryDelay?: string; violations?: { quotaId?: string }[] }[] }

function explain(error: Failure, status: number): ErrorCode {
  const message = error.message ?? '';
  if (error.details?.some(d => d.reason === 'API_KEY_INVALID') || /api key (not valid|not found|expired)/i.test(message)) return 'auth';
  if (error.status === 'FAILED_PRECONDITION' && /billing|free tier/i.test(message)) return 'plan';
  // A quota of zero: this model is not part of the free tier.
  if (status === 429 && /limit: 0\b/.test(message)) return 'plan';
  // The day's allowance: waiting a minute would not help.
  if (status === 429 && error.details?.some(d => d.violations?.some(v => /PerDay/i.test(v.quotaId ?? '')))) return 'daily';
  return STATUS[status] ?? 'server';
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const done = () => { signal?.removeEventListener('abort', stop); resolve(); };
  const timer = setTimeout(done, ms);
  const stop = () => { clearTimeout(timer); reject(signal!.reason); };
  signal?.addEventListener('abort', stop, { once: true });
});

function part(p: Part) {
  if ('text' in p) return { text: p.text };
  const [, mimeType, data] = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(p.image) ?? [];
  if (!data) throw new AtelierError('request', 'unreadable photo');
  return { inlineData: { mimeType, data } };
}

/** Another model cannot read the signatures of the one that wrote the turn. */
function modelTurn(turn: { raw: unknown; model?: string }, model: string) {
  if (!turn.model || turn.model === model) return turn.raw;
  const raw = turn.raw as { role: string; parts: any[] };
  return { ...raw, parts: raw.parts.filter(p => typeof p.text === 'string').map(p => ({ text: p.text })) };
}

export function requestBody(r: AiRequest, format = true) {
  // The deepest level of the best model can spend the whole answer on thinking.
  const thinkingLevel = r.model === BEST && r.effort === 'high' ? 'medium' : r.effort;
  return {
    systemInstruction: { parts: [{ text: r.system }] },
    contents: r.turns.map(t => t.role === 'user' ? { role: 'user', parts: t.parts.map(part) } : modelTurn(t, r.model)),
    ...(r.web ? { tools: [{ urlContext: {} }, ...(r.web.search ? [{ googleSearch: {} }] : [])] } : {}),
    generationConfig: {
      maxOutputTokens: MAX_TOKENS,
      // Summaries of its thinking show that it is still at work.
      thinkingConfig: { thinkingLevel, includeThoughts: true },
      ...(format ? { responseFormat: { text: { mimeType: 'APPLICATION_JSON', ...(r.schema ? { schema: r.schema } : {}) } } } : {})
    }
  };
}

/** Rebuilds the reply from its server-sent events. */
async function readStream(response: Response, model: string, onChunk: (characters: number) => void, key: string): Promise<AiReply> {
  if (!response.body) throw new AtelierError('network', 'empty reply');
  const reader = response.body.getReader(), decoder = new TextDecoder();
  const parts: any[] = [];
  let buffer = '', characters = 0, finish = '', blocked = false, read = false, searched = false;
  let usage = { input: 0, output: 0, cached: 0 };
  const handle = (event: any) => {
    if (event.error) throw new AtelierError(explain(event.error, event.error.code), redact(String(event.error.message ?? ''), key));
    if (event.promptFeedback?.blockReason) blocked = true;
    const u = event.usageMetadata;
    if (u) {
      const cached = u.cachedContentTokenCount ?? 0;
      usage = {
        cached, input: Math.max(0, (u.promptTokenCount ?? 0) - cached) + (u.toolUsePromptTokenCount ?? 0),
        output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)
      };
    }
    const candidate = event.candidates?.[0];
    if (!candidate) return;
    if (candidate.finishReason) finish = candidate.finishReason;
    read ||= !!candidate.urlContextMetadata?.urlMetadata?.some((m: any) => m.urlRetrievalStatus === 'URL_RETRIEVAL_STATUS_SUCCESS');
    searched ||= !!candidate.groundingMetadata?.groundingChunks?.length;
    for (const p of candidate.content?.parts ?? []) {
      characters += p.text?.length ?? 0;
      if (!p.thought) parts.push(p);
    }
    onChunk(characters);
  };
  try {
    for (;;) {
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
  if (!finish && !blocked) throw new AtelierError('network', 'the reply was cut short');
  // An unusable answer is asked for again by the caller; only the service's own refusals end here.
  const refused = blocked || ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY'].includes(finish);
  return {
    text: parts.map(p => p.text ?? '').join(''), stop: refused ? 'refusal' : finish === 'MAX_TOKENS' ? 'truncated' : 'done',
    turn: { role: 'model', raw: { role: 'model', parts }, model }, usage, model, read, searched
  };
}

export function geminiProvider(apiKey: string, fetcher: typeof fetch = (...a) => fetch(...a), wait = sleep): AiProvider {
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
        let format = true;
        for (let attempt = 1; ; attempt++) {
          awake();
          const body = JSON.stringify(requestBody(request, format));
          let response: Response;
          try {
            response = await fetcher(`${BASE}${request.model}:streamGenerateContent?alt=sse`, {
              method: 'POST', signal: controller.signal, credentials: 'omit', redirect: 'error',
              headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey }, body
            });
          } catch {
            controller.signal.throwIfAborted();
            if (attempt >= 2) throw new AtelierError('network');
            await wait(1500, controller.signal);
            continue;
          }
          if (response.ok) return await readStream(response, request.model, n => { awake(); onProgress?.(n); }, apiKey);

          const error: Failure = await response.json().then(b => (Array.isArray(b) ? b[0] : b)?.error ?? {}, () => ({}));
          const code = explain(error, response.status), detail = redact(String(error.message ?? ''), apiKey);
          // Should the answer format itself be refused, ask again with the prompt's word alone.
          if (code === 'request' && response.status === 400 && format) { format = false; attempt--; continue; }
          if (!['rate', 'server', 'overloaded'].includes(code) || attempt >= ATTEMPTS) throw new AtelierError(code, detail);
          const after = Number(response.headers.get('retry-after')) || parseFloat(error.details?.find(d => d.retryDelay)?.retryDelay ?? '');
          await wait(Math.min(30_000, after > 0 ? after * 1000 : 2000 * 2 ** (attempt - 1)), controller.signal);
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
