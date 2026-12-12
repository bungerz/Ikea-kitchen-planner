# CASSIOPÉE v3 · implementation and release checks

12 December 2026 · Ambilly, Lot 17 · [Setup and controls](../README.md) · [Audit](v3-audit.md) · [Design](v3-design.md) · [Plan](v3-plan.md) · [Baseline](v3-baseline.md)

**Release status — local implementation, hardware sign-off open.** The repeatable CPU orbit sees 33–38% fewer triangles across the three viewports. The entry bench fits with 81 cm of front clearance. The default shopping list has 34 lines and a project estimate of €13,270. The final offline estimate of initial JavaScript is 5.5% larger than v2. The production build, v3 browser captures and all target-device speed and colour gates remain unverified.

## Progress by phase

The middle columns compare adjacent checkpoints. JavaScript is the sum of individually gzipped static entry chunks in an isolated esbuild comparison. The three triangle columns are mean visible triangles in thousands on the same 120-position CPU orbit. These are geometry estimates at each aspect ratio. They cannot establish GPU frame time or actual WebGL draw calls.

| Phase and checkpoint | Initial JS in bytes, before → after | 2560 × 1440 | 360 × 800 | 884 × 800 |
|---|---:|---:|---:|---:|
| 1 · Audit and HUD, 32e92f4 | 289,702 baseline | 93.3 → 93.3 | 72.6 → 72.6 | 91.8 → 91.8 |
| 2 · Architecture, 5257a7a | 289,702 → 270,297 | 93.3 → 93.3 | 72.6 → 72.6 | 91.8 → 91.8 |
| 3 · Materials and modelling, 704b00d | 270,297 → 278,851 | 93.3 → 57.5 | 72.6 → 48.9 | 91.8 → 56.7 |
| 4 · Realtime and Photo, cd3553b | 278,851 → 283,677 | 57.5 → 57.5 | 48.9 → 48.9 | 56.7 → 56.7 |
| 5 · Workspace, af40998 | 283,677 → 300,418 | 57.5 → 57.5 | 48.9 → 48.9 | 56.7 → 56.7 |
| 6 · Design and purchases, acf0b55 | 300,418 → 311,294 | 57.5 → 57.5 | 48.9 → 48.9 | 56.7 → 56.7 |
| 7 · Polish and checks, e7b338c | 311,294 → 305,737 | 57.5 → 57.5 | 48.9 → 48.9 | 56.7 → 56.7 |

The scene inventory uses the unchanged catalogue camera path. Unchanged rows carry forward the same builders and default layout. The interactive overview now fits the apartment to the viewport separately. The inventory excludes editing overlays, screen-space passes, additional lights and the Ultra reflection capture. The JavaScript comparison uses minified ESM splitting with esbuild 0.28.2, cached Three.js r180, no CSS, and external postprocessing, N8AO, path tracer, BVH and denoiser packages. Production Vite output and transfer sizes will differ. The app defers external context, GLTFLoader, provider inference, placement, shopping editor, workbook, colour charts, tracing and denoising until needed.

### Geometry and memory

| CPU inventory | Original fe370ab | v3 | Difference |
|---|---:|---:|---:|
| Desktop mean meshes / triangles | 826.9 / 93,254 | 743.3 / 57,489 | −38.4% triangles |
| Fold cover mean meshes / triangles | 541.5 / 72,629 | 501.7 / 48,928 | −32.6% triangles |
| Fold inner mean meshes / triangles | 794.8 / 91,767 | 716.6 / 56,712 | −38.2% triangles |
| Unique geometry arrays | 5.80 MiB | 4.21 MiB | −1.59 MiB |
| Texture estimate with mipmaps | 33.00 MiB | 29.33 MiB | −3.67 MiB |
| Arrays and textures together | 38.80 MiB | 33.54 MiB | −13.5% |
| Default kitchen meshes / triangles | 105 / 28,676 | 111 / 20,160 | +6 meshes, −8,516 triangles |
| STENSUND front meshes / triangles | 284 / 20,400 | 59 / 4,900 | −225 meshes, −15,500 triangles |

The script uses placeholder canvas pixels at the requested dimensions. Whole instanced batches, draw groups, shadow passes, render targets, materials, acceleration structures and denoiser working memory affect actual costs. A full-resolution RGBA32F radiance buffer plus two RGBA8 guides requires 24 bytes per pixel of readback, compared with 48 for three RGBA32F buffers. This is 168.75 → 84.38 MiB at 1440p and 379.69 → 189.84 MiB at 4K. These calculations describe transfer volumes. Peak GPU and CPU allocations need profiling.

## What changed and where to verify it

1. **Baseline.** The [ranked audit](v3-audit.md) precedes the [wireframes and flows](v3-design.md). The HUD records frame times, calls, triangles, texture counts, estimated scene bytes and trace milestones. The only screenshots available are the [six earlier captures and comparison](v3-baseline.md) from the deployed site. The exact deployed revision was unknown. That separate RTX 4070 run ended with raw output and a reported context loss.
2. **Architecture.** Scene creation, renderer, adaptive tier manager, project files, store and feature controllers are separate modules. Autosave, scenarios, JSON import, undo and redo use versioned validation. Legacy data remains available. The manager handles context loss, resize, orientation, posture and effects budgets. CPU tests cover state and recovery callbacks. Browser restoration with real GPU objects remains open.
3. **Geometry and colour.** Cabinet gaps, fitted worktops, sink and appliance openings, pulls, mouldings, fabrics, seams, surface variation and near/far geometry were revised. The project catalogue assigns grooves to STENSUND and smooth surfaces to HAVSTORP. The implementation retains that distinction. Distant buildings use a shared atlas and horizon silhouettes. Catalogue dimensions are tested across bed, sofa and table variants. Materials use project swatches and LRVs. Physical samples, every hardware detail and photographic fidelity are unverified. AgX remains the existing default pending a measured comparison with Neutral. The 7 × 5 D65 fixture displays both render paths, calculates ΔE00 by patch and accepts matched PNGs. No device chart pair was measured.
4. **Graphics and tracing.** Ultra adds material-local soft solar shadows when the shader layout matches, with native filtering otherwise. The fixed kitchen reflection probe captures the room envelope and paint, omitting movable furniture and parallax correction. High tiers use SMAA, contact AO and selective fixture glow. Mobile uses half-resolution AO. The tracer retains sun and sky MIS, a scene signature for acceleration reuse, progressive tiling, 12 TMA light locations, exposure, depth of field, bounded guide transfers and a guarded PNG/ZIP export. The mobile sample ceiling is 64. Empty PNG captures are rejected and fallback photos carry a raw label. No new window portal sampler was enabled. A portal benefit without exposure regression has yet to be demonstrated.
5. **Workspace.** The French-first shell supports English, two themes, a command palette, a named timeline, touch walking, grouped movement and keyboard nudging. A narrow screen uses a bottom sheet. Wide screens dock the active panel and reserve a reported hinge. The code checks reduced motion, accessibility names and contrast tokens. Full WCAG 2.2 AA conformance, assistive technology behavior and live posture transitions require a browser review.
6. **Design → Place → Buy.** Twelve offline recipes, four provider adapters, structured validation, retry, timeout and cancellation feed a temporary mesh. Pasted purchase fields remain separate from suggestions. The 120 × 40 × 48 cm entrance example leaves 2 cm at the wall and 81 cm opposite the closet. The furnished séjour rejects the window-sideboard example because circulation is already obstructed. The empty room accepts the low version. Conservative rotated footprints and an 80 cm square check paths between in-room landings and an accessible side of the piece, with independent swing and outlet checks. This does not certify door widths, inter-room travel or installation. Acceptance, placement, template and purchase form one undo record. The table supports 13 columns, sorting, filters, edits, room and brand totals. CSV has one row per item and a grand total. XLSX and printable quotes also include subtotals. Product searches remain unverified. Live stock, voice, provider access, price accuracy and print layout have not been tested.
7. **Polish.** The overview and plan fit the shell on narrow screens. Placement returns the sheet to half height. Preview tests protect against stale edits, accidental acceptance and partial undo. The [manual validation workflow](../.github/workflows/validate-v3.yml) exercises the built Pages subpath without changing the existing deploy workflow. No branch was pushed and no deployment was started.

## Verification record

| Check | Result |
|---|---|
| Project npm installation | PowerShell selects a blocked npm.ps1. The npm.cmd launcher works. The local execution environment could not resolve registry.npmjs.org. |
| Normal npm test | 95 passed, 12 test files failed to load due to missing Three.js. This is a partial run. |
| Isolated CPU tests | 127 passed against cached Three.js 0.180.0, excluding the three unavailable tracer-dependent groups. |
| Tracer lifecycle and imports | Eight additional checks ran with an import-only tracer substitute whose GPU constructor throws. All 135 checks passed under those conditions. No substitute is included in the repository. |
| Production build | Vite unavailable after the failed dependency installation. The isolated ESM structural bundle succeeded. |
| Browser captures | Windows denied local Edge startup. Phases 2–7 have no new screenshots. The Playwright scripts and manual workflow are included and syntax-checked, with no successful v3 browser run. |
| Release hardware | No RTX 3070 or physical Fold measurements. No verified deployment. |

## Hardware checks still required

Run the [documented checks](../README.md) on the pinned dependencies. Compare the same state and viewport with the original instrumented build. Record the browser, GPU, actual pixel ratio, dynamic resolution, cold and warm runs, shader compile time, frame-time percentiles, calls, triangles and texture counts. Measure time to a usable preview and a saved, denoised image from the last camera movement.

| Gate | Evidence still needed |
|---|---|
| RTX 3070 8 GB, Chrome or Edge | At least 60 fps at 1440p with full effects, preview within 2 s and clean 1440p Photo within 20 s. Inspect 4K and batch exports for artifacts. |
| Fold cover and inner displays | At least 30 fps through five minutes per display, first versus last minute and thermal telemetry. Exercise folding, tracing, AI denoising, resize, cancellation and repeated saves. Inspect for black frames and sRGB or mip corruption. |
| Colour | Record every D65 patch under both tone mappers and require ΔE00 below 3 on each matched pair. Compare the same room in winter at 18:00. |
| WebGPU | Zero paired measurements out of two required devices. Retain WebGL2. A recommendation to switch needs measured improvements on both devices with matched effects. |

Run the [workspace flows](../benchmarks/workspace.mjs) for door selection, offline placement, CSV/XLSX and undo. Use [the capture runner](../benchmarks/capture.mjs) for realtime and traced screenshots. The five-minute camera path measures frame timing, while identifying thermal throttling requires device telemetry.
