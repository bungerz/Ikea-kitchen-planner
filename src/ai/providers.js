import { DEFAULT_MODELS, validateEndpoint } from './config.js';
import { MODEL_SCHEMA, ModelValidationError, validateSpec } from './schema.js';

const instructions = [
  'Design one piece of furniture. Return a JSON object only.',
  'Use metres and XYZ vectors. Centre the piece on the XZ plane with its base at y=0.',
  'Use role leg for feet. Use wood finish IDs, hex colours and optional box bevel in metres.',
  'Keep positions and dimensions inside the declared bounds. Use 8 to 36 parts where possible.',
  'No product references, URLs, prices, HTML or personal information.',
  'Satisfy this JSON Schema exactly: ' + JSON.stringify(MODEL_SCHEMA)
].join('\n');

export function canGenerate(config) {
  if (config.provider === 'compatible') return Boolean(config.endpoint && config.model);
  return ['gemini', 'openai', 'anthropic'].includes(config.provider) && Boolean(config.apiKey?.trim());
}

function request(config, message) {
  const { provider, apiKey } = config;
  const model = config.model || DEFAULT_MODELS[provider];
  const headers = { 'Content-Type': 'application/json' };
  const stream = config.stream !== false;
  const messages = [{ role: 'user', content: message }];
  if (provider === 'gemini') {
    headers['x-goog-api-key'] = apiKey;
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    return {
      url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':' + method,
      headers, body: {
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [{ role: 'user', parts: [{ text: message }] }],
        generationConfig: { responseMimeType: 'application/json' }
      }
    };
  }
  if (provider === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    headers['x-api-key'] = apiKey;
    return {
      url: 'https://api.anthropic.com/v1/messages', headers,
      body: {
        model, stream, messages, system: instructions, max_tokens: 8192,
        tools: [{ name: 'design', description: 'Describe a furniture model', input_schema: MODEL_SCHEMA }],
        tool_choice: { type: 'tool', name: 'design' }
      }
    };
  }
  if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
  return {
    url: provider === 'compatible' ? validateEndpoint(config.endpoint) : 'https://api.openai.com/v1/chat/completions',
    headers, body: {
      model, stream, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: instructions }, ...messages]
    }
  };
}

function extract(data, provider) {
  if (!data || data.error) throw new Error('Provider response error');
  if (provider === 'gemini') {
    return data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text).join('') || '';
  }
  if (provider === 'anthropic') {
    const tool = data.content?.find(block => block.type === 'tool_use' && block.name === 'design');
    return tool ? JSON.stringify(tool.input) : data.delta?.partial_json ?? data.delta?.text ?? data.content?.[0]?.text ?? '';
  }
  const choice = data.choices?.[0];
  return choice?.delta?.content ?? choice?.message?.content ?? '';
}

async function parseResponse(response, provider, onProgress) {
  if (!response.ok) throw new Error('Provider HTTP ' + response.status);
  if (!response.headers?.get('content-type')?.includes('text/event-stream')) {
    return extract(await response.json(), provider);
  }
  // An SSE line or UTF-8 code point can straddle network chunks.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', json = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      if (buffer.length + json.length > 512000) throw new Error('Response too large');
      const lines = buffer.split(/\r?\n/);
      buffer = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return json;
        if (!data) continue;
        const fragment = extract(JSON.parse(data), provider);
        if (!fragment) continue;
        json += fragment;
        onProgress?.('JSON · ' + json.length);
      }
      if (done) return json;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function decodeModel(raw) {
  const result = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, ''));
  // Ignore unsolicited commercial claims even when the shape is usable.
  const { name, w, d, h, parts } = result ?? {};
  return validateSpec({ ...(name ? { name } : {}), w, d, h, parts }, MODEL_SCHEMA);
}

export async function generateModel(prompt, config, { selectedItem, signal, onProgress, timeoutMs = 45000 } = {}) {
  if (!canGenerate(config)) throw new Error('Provider is not configured');
  signal?.throwIfAborted();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), timeoutMs);
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const message = selectedItem?.spec
    ? JSON.stringify({ edit: prompt, existing: selectedItem.spec })
    : prompt;
  try {
    let correction = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      controller.signal.throwIfAborted();
      onProgress?.(config.provider + ' · ' + (attempt + 1) + '/2');
      const { url, headers, body } = request(config, message + correction);
      try {
        const response = await fetch(url, {
          method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal,
          credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
        });
        const raw = await parseResponse(response, config.provider, onProgress);
        controller.signal.throwIfAborted();
        return decodeModel(raw);
      } catch (error) {
        controller.signal.throwIfAborted();
        if (attempt || !(error instanceof SyntaxError || error instanceof ModelValidationError)) throw error;
        correction = '\nThe previous result was invalid. Regenerate complete, schema-compliant JSON. ' +
          (error instanceof ModelValidationError ? error.message : 'Check JSON syntax.');
      }
    }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}
