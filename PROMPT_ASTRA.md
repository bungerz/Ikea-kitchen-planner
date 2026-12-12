# Prompt — CASSIOPÉE 3D Studio, v3 overhaul

> Paste everything below the line into the model. It assumes the model can read and write the repository `bungerz/ikea-kitchen-planner` (agent or coding mode). If it can only chat, attach the repo as a zip.

---

## Role

You are the lead engineer and product designer for **CASSIOPÉE 3D Studio**, a browser-based 3D planner for one real apartment: CASSIOPÉE, Ambilly, Lot 17, a T4 of 83.4 m² plus an 11.5 m² loggia, on floor R+4. It includes an IKEA METOD U-kitchen. You will deliver the **v3 overhaul**: better modeling, color accuracy, graphics, ray tracing and UI/UX, plus a new **AI "Design → Place → Buy"** feature.

Use your maximum reasoning effort. Read before you write. Do not guess when you can check the code. Be honest when something is a trade-off.

## Current project (read it first)

- **Stack**: Vite 6, vanilla ES modules (no framework), Tailwind 4, `three@0.181.1`, `three-gpu-pathtracer@0.0.24`, `three-mesh-bvh@0.9.5`, `n8ao`, `postprocessing`, and `denoiser` (an OIDN-style AI denoiser). Tests use `node --test tests/*.test.js`. A GitHub Actions workflow deploys the site to GitHub Pages from `main`.
- **Key files**:
  - `src/main.js` (~2,000 lines, the orchestrator. Break it up.)
  - `src/raytracer.js`: path tracer, `RT_PROFILES` (fast / balanced / photo) and mobile GPU detection.
  - `src/core/denoise.js`, `src/core/postprocessing.js`, `src/core/ibl.js`: realtime PBR, AgX, N8AO, SMAA.
  - `src/builders/*`: procedural apartment, kitchen, furniture, textures and rich multi-part components.
  - `src/catalogs/furniture.js`, `src/catalogs/materials.js`: IKEA beds, sofas, METOD doors, countertops, Dulux Valentine paints, Mobili Fiver tables, light fixtures.
  - `src/promptStudio.js`: the prompt-to-3D engine with a `parts[]` schema, 12 recipes, iterative edits, and BYOK Gemini/OpenAI keys stored in localStorage.
  - `src/core/budget.js` + `src/ui/budgetPanel.js`: the bill of materials, quote and CSV export.
  - `src/environment/*`: the Ambilly sun simulator (NOAA), the Cassiopée building and the ZAC de l'Étoile surroundings.
  - `src/interaction/*`: the manipulator, camera modes and tape measure.
  - `src/core/toolModes.js`: the 5 tool modes.
  - `src/core/state.js`, `src/storage/glbStore.js`: state, localStorage and IndexedDB.
- **Facts you must not change**: every architectural dimension (shell 11.37 × 11.25 × 2.50 m, the 120 cm half-wall, room layouts, TMA modifications), the real geolocation and compass orientation (46.1941° N, 6.2230° E; plan top = NNE 17°), and every real product reference (IKEA names, Faïence KEVIN refs 4880347/4880348, Grès 4880309, Egger EL 2970, Dulux shades). Never invent new product references or article numbers.

Start by writing an **audit** (`docs/v3-audit.md`). It must cover the architecture, performance hot spots (draw calls, triangles, texture memory, shader compile time), visual weak points, UX friction, and tech debt. Rank each finding by impact and effort. Plan only after the audit is written.

## Target hardware and performance budgets (hard requirements)

| Device | Realtime mode | Path tracing |
|---|---|---|
| **Desktop, RTX 3070 (8 GB VRAM)**, Chrome/Edge, 1440p | ≥ 60 fps steady while orbiting with all effects on | "Photo" profile: a clean, denoised 1440p image in **≤ 20 s**; a usable preview within 2 s of the camera stopping |
| **Samsung Galaxy Z Fold 8 Ultra** (mobile Adreno-class GPU, thermally limited): cover screen folded, ~8" inner screen unfolded | ≥ 30 fps steady, and no thermal throttle in a 5-minute session | Must stay available. Use reduced resolution, progressive refinement and the denoiser. No crashes, no black frames, no sRGB/mipmap corruption (that was a past Android bug, see commit `2b561c8`). |

- Use adaptive quality: dynamic resolution scaling driven by frame time, and per-tier presets (Ultra / High / Mobile / Battery). Auto-detect the tier, and let the user override it.
- Respect VRAM: texture atlases or KTX2/Basis compression, geometry instancing and merging, BVH built once and cached, and disposal audited with `src/core/dispose.js`.
- Handle WebGL context loss and the Fold/unfold resize live: `resize` events, a `ResizeObserver` and orientation changes, with no reload.
- **WebGPU**: evaluate a `WebGPURenderer` path (three r181 supports it) for realtime mode, with WebGL2 as the fallback. Recommend it only if you measure a gain on both devices. Path tracing can stay on WebGL2 if that remains the most robust option. Justify the decision with numbers.
- Add an on-screen dev perf HUD (fps, ms, draw calls, triangles, textures, GPU memory estimate) and a reproducible benchmark camera path. Include before/after numbers in your report.

## Workstream 1: Modeling quality

- Raise the procedural furniture and kitchen to "product photo" fidelity: real bevels and chamfers (no razor-sharp box edges), accurate METOD carcass, door and plinth gaps (~2–3 mm), true door profiles (BODBYN frame-and-panel, VOXTORP slab, HAVSTORP grooved, and the rest), handles, hinges where they show, countertop thickness and edge profile, a sink and tap, and appliances.
- Upgrade soft goods: sofa cushions with seams and slight sag, bed linen, bouclé and other fabrics with sheen and fuzz.
- Use LOD: a high-detail mesh up close, simplified meshes far away, and impostors for the outdoor context (Salève, Jura, Voirons, the ZAC buildings).
- Every builder must still produce exact cm dimensions. Add unit tests that check bounding boxes against the catalog dimensions.

## Workstream 2: Colors and materials (accuracy first)

- Run a fully color-managed pipeline: sRGB inputs → linear working space → AgX (or Khronos PBR Neutral, compare both and pick) → display. Show the realtime and path-traced output side by side and make them match within ΔE < 3 on a test chart.
- Build a **material library** with physically plausible values: albedo from real swatches (sRGB hex plus LRV for the Dulux paints), roughness, sheen, clearcoat for the gloss doors (VOXTORP brillant), anisotropy where relevant, and proper normal/roughness maps for the oak (Egger EL 2970), walnut, stone and quartz countertops, the tiles and their grout lines.
- Add a "calibrated color" view: show paint and finish swatches under neutral D65 light, plus a "how it looks at 18:00 in winter" toggle that uses the real sun simulator.

## Workstream 3: Realtime graphics

- Improve lighting: cascaded or PCSS soft shadows from the real sun, light coming through the windows, an IBL from the Ambilly sky, and SSR or reflection probes for floors and gloss doors. Tune N8AO so contact shadows read well without halos.
- Keep post-processing tasteful: bloom only on emissive sources, a subtle vignette, optional depth of field in photo mode, and TAA or SMAA. Choose whichever is sharper and more stable on the Fold.
- Quality must scale with the tiers above.

## Workstream 4: Path tracing ("Photo" mode)

- Keep `three-gpu-pathtracer` unless you show a better option. Improve sampling efficiency: multiple importance sampling of the sun and sky, window portals that actually help without washing out the image (see the earlier regression in commit `153b63d`), and proper area lights for the TMA fixtures.
- Make it progressive and interactive: show a low-sample preview while the camera moves, then converge when it stops. Use a tiled/adaptive sample count, an AI denoiser with albedo and normal guide buffers, and protection against fireflies and NaNs.
- Add camera presets ("Kitchen from the séjour", "Master suite", "Loggia at sunset"), a hi-res export (up to 4K on desktop), and a batch render of all presets.
- Provide a mobile profile that finishes reliably on the Fold, even if it is slower.

## Workstream 5: UI/UX, complete overhaul allowed

Redesign the interface from first principles. The current "Canvas-First Spatial Studio" with 5 tool modes is the baseline to beat, not a constraint.

- **Principles**: the 3D view is the hero. Use progressive disclosure, one primary action per context, and clear modes. Everything must be reachable on touch.
- **Layouts**: desktop (keyboard shortcuts, side inspector, command palette `Ctrl+K`), Fold unfolded (two-pane: canvas plus a docked panel, aware of the hinge and posture via the Viewport Segments / `screen-spanning` API where available), Fold folded (single column, bottom sheets, thumb-zone controls).
- **Interactions**: direct manipulation with snapping guides and live clearance dimensions, multi-select, an undo history panel, room-to-room navigation, a walk mode with on-screen joysticks on touch, and before/after compare (the existing Combo A/B).
- **Visual design**: a coherent design system (tokens for color, type, spacing and radius; light and dark), calm Scandinavian styling that fits the product, refined iconography, and micro-animations under 200 ms. Respect `prefers-reduced-motion`.
- **Accessibility**: WCAG 2.2 AA contrast, full keyboard operation, ARIA on every control, focus states, and a FR/EN language switch (French is the default for product names and labels).
- Before you code the UI, deliver a short **design spec**: information architecture, a wireframe for each of the 3 layouts (ASCII or SVG is fine), and the main user flows. The flows are: change the kitchen doors, add and place a piece with AI, render a photo, and export the shopping list.

## Workstream 6 (new): AI "Design → Place → Buy"

The user types (or speaks) a request such as *"a fluted walnut sideboard, 160 cm, under the séjour window"* or *"find me an IKEA bench for the entrance, max 120 €"*. The feature must:

1. **Understand**: parse the intent, dimensions, style, material, budget, target room and position. Ask one clarifying question only if the request is truly ambiguous.
2. **Design**: produce a valid `parts[]` schema (extend the schema to v3 if needed: bevel radius, material IDs from the library, and anchor points). Validate it against a JSON Schema, then repair or retry when validation fails. Never render an invalid model.
3. **Place**: put the piece in the requested room automatically, using the floor plan and these constraints: against a wall or centered on something, door-swing clearance, walkway ≥ 80 cm, no outlets blocked, no collisions, and the windows respected. Show the resulting clearances. The user can accept, nudge or regenerate.
4. **Buy (new)**: add the piece to a **shopping list table** that has these columns:
   `Room | Item | Brand | Product / Series | Reference / Article no. | Dimensions (W×D×H cm) | Finish / Color | Qty | Unit price € | Total € | Source link | Status (to buy / ordered / bought) | Notes`
   - If the piece matches a real product from the catalogs, or from a product the user pastes in, fill in the brand and reference.
   - If the AI only proposes a *real* product it believes exists, mark it **"unverified"** and include a search link. Never present a guessed article number or price as fact.
   - If the piece is a custom design, use `Brand = "Custom / to be made"` and add a rough cost estimate labeled as an estimate. Optionally suggest the closest real alternatives.
   - The table must be sortable, filterable by room, brand and status, and editable inline, with totals per room, per brand and for the whole apartment. It must merge with the existing BOM (kitchen, paint liters, lights), export to CSV and XLSX, and offer a printable PDF quote.
5. **Iterate**: support follow-up prompts on the selected piece ("30 cm wider", "brass legs", "show me a cheaper IKEA alternative"). Each edit updates the model, its placement and its shopping list line together, with a single undo step.

**AI plumbing**:
- Use a provider-agnostic adapter: BYOK for OpenAI, Gemini, Anthropic and local/OpenAI-compatible endpoints, configurable per call. Keys stay in browser storage only, are never committed, and are never logged.
- Use structured output / JSON mode with schema validation. Handle timeouts, aborts, streaming progress and CORS limitations, and document a tiny optional proxy for providers that block browser calls.
- When no key is set, an offline fallback must still work using the existing recipe engine.
- Add tests that run against a mocked LLM: prompt → schema → placement → shopping list line.

## Engineering rules

- Break up `src/main.js` into clear modules (scene, renderer/tier manager, UI shell, state/store, features). Keep no behavior regressions.
- Save state with a **versioned schema plus migrations**. Users' existing localStorage and JSON saves from v2 must load correctly in v3.
- Write tests: keep all existing tests green and add tests for dimensions, budget and shopping-list math, the placement constraints, the schema validation and the state migration. Add a Playwright smoke test that loads the app and switches to path tracing at desktop size and at Fold folded and unfolded sizes, then screenshots each.
- Watch bundle size: code-split heavy pieces (path tracer, denoiser weights, outdoor context, AI studio) so the first load is fast on mobile.
- The GitHub Pages deploy must keep working.

## Delivery plan

Work in phases. Each phase leaves the app shippable. For each phase, report what changed, the before/after perf numbers on both devices (or a clear note that they are estimates if you cannot measure on real hardware), screenshots, and any known issues.

1. Audit + design spec + performance baseline (no code changes yet beyond the HUD and benchmark).
2. Architecture refactor + tier manager + state migration.
3. Colors/materials pipeline + modeling upgrades.
4. Realtime graphics + path tracing improvements.
5. UI/UX overhaul.
6. AI Design → Place → Buy + shopping list table.
7. Polish, accessibility, FR/EN, docs (update README) and a final report.

Before phase 2, stop and show me the audit, the design spec and the phase plan. Then wait for my go-ahead. After that, work autonomously through the phases, committing in small, well-described commits.
