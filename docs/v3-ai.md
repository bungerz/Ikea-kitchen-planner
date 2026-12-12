# AI design and placement

**Offline** is the default. Try “banc en chêne dans l’entrée, 120 × 40 × 48 cm” or “a fluted walnut sideboard, 160 cm, under the séjour window”. With an object selected, try “30 cm wider”, “pieds en laiton” or “show me a cheaper IKEA alternative”. Check the placement report before accepting. A valid model can still fail the room, window or passage checks.

Prices in the project catalogue are estimates. An IKEA search suggestion has no confirmed article number or price. A budget limits the search and never supplies a price. To identify a product yourself, paste its URL alongside a description and explicit fields such as `brand:`, `product:`, `reference:`, and `price:`. The app uses that text. It does not retrieve the product page.

## Provider choice

The active provider can change per request. The browser stores each saved profile separately. Clear the key before changing a compatible endpoint. Store keys only on a trusted device and origin. Scripts on the same origin can read local storage. Keys stay out of design exports, history and logs. A live call sends the prompt, an existing model for a free-form edit if needed, and the provider credential to the chosen service. Offline recipe generation requires no key or network request.

| Provider | Default model or setting | Response |
|---|---|---|
| Offline | 12 procedural recipes | Local geometry |
| [OpenAI](https://developers.openai.com/api/docs/models/gpt-5.4-mini) | `gpt-5.4-mini` | [Chat Completions JSON mode](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=chat) |
| [Gemini](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) | `gemini-3.5-flash-lite` | [GenerateContent](https://aistudio.google.com/api-reference/generate-content) with JSON MIME type |
| [Anthropic](https://platform.claude.com/docs/en/models/overview) | `claude-haiku-5-5` | [Forced tool input](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) for the design schema |
| OpenAI-compatible | Enter a model and full Chat Completions endpoint. Loopback HTTP is supported. | JSON mode via SSE or ordinary JSON. A key is optional for local servers. |

Check provider access and model availability before a live session. The adapter shows response progress, validates the completed model and retries malformed JSON or invalid parts once. The request budget is 45 seconds. Cancellation discards the response. A timeout, CORS denial or failed validation can produce a labelled offline draft if the text matches a recipe. A failed free-form edit leaves the selected object unchanged.

## Optional loopback relay

A provider may reject direct browser calls. The following example accepts only the local Vite origin and one fixed Chat Completions path. Save it outside the repository as `relay.mjs`, run `node relay.mjs` with Node 22, then open the planner at exactly `http://localhost:5173`. Set the compatible endpoint to `http://127.0.0.1:8787/v1/chat/completions`, enter the corresponding model, and use a credential dedicated to that endpoint. Changing the upstream requires editing the fixed URL in the script. Keep the relay private. GitHub Pages serves static files and cannot host this process.

```js
import { createServer } from 'node:http';
import { Readable } from 'node:stream';

const origin = 'http://localhost:5173';
const upstream = 'https://api.openai.com/v1/chat/completions';
createServer(async (req, res) => {
  if (req.headers.origin !== origin || req.url !== '/v1/chat/completions') {
    return res.writeHead(403).end();
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  if (req.method !== 'POST' || !req.headers.authorization?.startsWith('Bearer ')) {
    return res.writeHead(403).end();
  }
  const cancel = new AbortController();
  res.on('close', () => cancel.abort());
  try {
    const response = await fetch(upstream, {
      method: 'POST', redirect: 'error', body: req, duplex: 'half',
      signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(45000)]),
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization }
    });
    if (!response.ok) return res.writeHead(response.status).end();
    res.writeHead(200, {
      'Content-Type': response.headers.get('content-type') || 'application/json',
      'Cache-Control': 'no-store'
    });
    Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res);
  } catch {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
}).listen(8787, '127.0.0.1');
```

This example passes the credential in memory to the configured upstream. It does not persist requests. Stop the process with Ctrl+C after the session. For an organisation that blocks direct access, use its approved gateway and access policy.

## Checks

Run `node --test tests/ai.test.js tests/aiGeometry.test.js tests/stateMigration.test.js` after installing the project dependencies. The provider tests use mocked responses and no credentials. Check the browser separately for microphone permission, CORS policies, actual pricing and model availability.
