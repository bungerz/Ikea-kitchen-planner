# CASSIOPÉE 3D Studio v3

Plan Lot 17 in Ambilly, compare finishes, place furniture and prepare a shopping list. The French interface opens by default. Change the language and light or dark theme from the settings menu.

[Release checks and known limits](docs/v3-report.md) · [AI and privacy](docs/v3-ai.md) · [Performance baseline](docs/v3-baseline.md) · [Design](docs/v3-design.md)

## Start on Windows

Use Node.js 22 and a browser with WebGL2. From PowerShell, call the Windows npm launcher explicitly if PowerShell blocks `npm.ps1`. No execution-policy change is needed.

```powershell
Set-Location 'D:\Projects\Ikea-kitchen-planner'
npm.cmd ci
npm.cmd run dev
```

Open the local URL printed by Vite. In another terminal, run the checks and build.

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run preview
```

On macOS or Linux use `npm` in place of `npm.cmd`. The first install needs registry access or a complete npm cache. An `ENOTFOUND registry.npmjs.org` error means npm ran but could not resolve the registry. Check DNS or your configured network proxy. Keep the lockfile.

## Four things to try

1. **Compare kitchen finishes.** Open Kitchen, choose a front and worktop, pin Combo A, then choose another pairing. Use the compare button or press Space with focus in the scene. The catalogue keeps smooth HAVSTORP slabs and grooved STENSUND.
2. **Design a piece.** Open the AI panel and try “Banc IKEA dans l’entrée, max 120 €”. The offline engine proposes a 120 × 40 × 48 cm bench. The default entrance leaves 81 cm facing the closet. The price remains unknown. Review wall gaps, try another position, rotate or nudge by 5 cm, then accept. Redo or undo the model and purchase together. To refine a selected custom piece, try “pieds en laiton” or “30 cm wider”.
3. **Render a photo.** In Photo, choose the kitchen, main bedroom or sunset loggia. Start tracing and select a profile. Choose the output size and depth of field, then save one PNG or all three views as a ZIP. Keep the camera still. Fast and constrained devices cap exports at 1280 × 720. Desktop presets include 2560 × 1440 and 3840 × 2160 when supported. Check the actual dimensions and the clean or raw label. Cancelling returns control to the editor.
4. **Prepare a quote.** Open Shopping, filter by room, brand or status, then choose an item to edit its purchase details. Select all rows or the current view before exporting CSV, XLSX or printing. Choose Save as PDF in the browser print dialog for a PDF. Unpriced entries stay visible and are excluded from totals. Shared paint is counted once. A product suggestion links to a search and stays unverified until you supply details.

An accepted AI placement preserves an 80 cm route inside the target room using conservative footprints and doorway landings. Some existing furnished rooms have no such route. Clear obstructions or try a different room if placement fails. The check cannot certify access through doorways or compliance with building regulations. Manual dragging is still available for exploring layouts.

## Controls

| Action | Keyboard or touch |
|---|---|
| Find an action or jump to a room | Ctrl+K or Cmd+K, menu or room selector |
| Explore, move, paint, measure, photograph | 1 to 5 or the corresponding tool |
| Select multiple items | Shift-click or open Items and tick several rows |
| Move a selection with focus in the scene | Arrow keys for 5 cm, Shift+arrow for 1 cm |
| Rotate, snap, measure | R for 90°, Shift+R for 15°, G for snap, M for measure |
| Walk | WASD, ZQSD or the two on-screen controls |
| Undo and redo | Ctrl+Z and Ctrl+Y, Cmd+Z and Cmd+Shift+Z, or History |
| Open help or dismiss a panel | ? or Escape |

Use the sheet handle to change its height on a small screen. On a continuous wide screen the editor docks alongside the scene. A reported fold reserves space for the hinge. In Lighting, compare D65 with the Ambilly winter sun at 18:00. AgX is the default tone mapper. The colour chart can also compare Khronos PBR Neutral and calculate per-patch ΔE00 for matched realtime and traced charts.

## Projects and privacy

Autosave, JSON, history and scenario slots share schema 3. Earlier unversioned layouts and v2 saves are validated on load. The old storage keys remain available. Export a JSON backup before switching computers. Imported GLB assets use IndexedDB on the current origin. A JSON export includes their references and dimensions, so keep the original model files separately.

Offline recipes work without an API key. Live requests support OpenAI, Gemini, Anthropic and compatible Chat Completions endpoints. Provider credentials saved on the current origin are accessible to scripts there. Use a trusted browser and site. A live call sends the request to the selected provider. Browser dictation may use a remote speech service. Review the transcript before submitting. See [provider setup, model validation and a local proxy](docs/v3-ai.md).

## Rendering and tests

Automatic quality considers the GPU, touch capabilities, memory and data-saving preferences. Override it in settings. Frame-time feedback adjusts the realtime resolution while moving. The values below are policy ceilings and targets.

| Tier | Realtime target | Pixel ceiling | Maximum DPR | Initial trace policy |
|---|---:|---:|---:|---|
| Ultra | 60 fps | 3840 × 2160 | 2 | Balanced |
| High | 60 fps | 2560 × 1440 | 1.5 | Balanced |
| Mobile | 30 fps | 1440 × 1000 | 1.25 | Fast |
| Battery | 30 fps | 1024 × 768 | 1 | Fast |

Use `?perf=1` for the developer HUD, `?benchmark=1` for a repeatable orbit, or `?benchmark=1&thermal=1` for five minutes. Export JSON for comparisons. Run `node benchmarks/scene.mjs` for a CPU-only scene inventory. For the separate browser checks, start Vite preview on port 4173 and use a second PowerShell terminal.

```powershell
$runner = Join-Path $env:TEMP 'cassiopee-playwright'
npm.cmd install --prefix $runner --no-save --package-lock=false playwright
$env:NODE_PATH = Join-Path $runner 'node_modules'
node benchmarks/workspace.mjs http://localhost:4173/
node benchmarks/capture.mjs http://localhost:4173/ node_modules/.cache/cassiopee-captures --plain
node benchmarks/capture.mjs http://localhost:4173/
```

The runner uses Edge on Windows. On other platforms install Chromium through Playwright or set `PLAYWRIGHT_EXECUTABLE_PATH`. The optional **Check v3 and capture browser flows** workflow runs a build and captures desktop, cover and inner-screen layouts under a Pages-style subpath. The existing deploy workflow still publishes `dist` from `main` with Vite's relative base. Browser emulation cannot measure Fold thermal behavior or determine the RTX 3070 photo time.

## Apartment reference

CASSIOPÉE, Ambilly, Lot 17, R+4, T4 of 83.4 m² and an 11.5 m² loggia. The reference plan is the 16 June 2026 TMA, the signed finish selection and the METOD drawings. The 11.37 × 11.25 × 2.50 m shell, 120 cm return, TMA layout, 46.1941° N / 6.2230° E position and plan north at NNE 17° are retained. The plan includes the expanded third bedroom, twin sconces, future WC hand basin and U-shaped kitchen. Finishes include KEVIN 4880347 and 4880348, Grès 4880309, Egger EL 2970 and the project’s Dulux Valentine shades.

The catalogue contains 12 bed frames, eight sofas and six extendable dining tables. Dimensions and prices come from the project data. Confirm current stock, price, finishes and installation clearances before ordering.
