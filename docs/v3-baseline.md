# Phase 1 · What the planner draws today

**12 December 2026** · [Ranked audit](v3-audit.md) · [Design and wireframes](v3-design.md) · [Seven-phase plan](v3-plan.md)

The original scene and the instrumented checkout produced **identical CPU inventories**. The exterior accounts for 584 of the 1,265 visible meshes before camera culling. Start with save integrity and recovery in Phase 2, then measure the effect of simplifying distant buildings. There is no evidence yet for a WebGPU speedup or a change to the default renderer.

Phase 1 adds an optional performance display, a repeatable camera orbit, JSON export and benchmark checks. The room geometry, TMA details, sun model, product data, rendering profiles and saved designs are unchanged. The design proposal is for review. Phase 2 has not started.

## Before and after

**Provisional estimates** · The same [inventory script](../benchmarks/scene.mjs) ran against the builders from a clean archive of `fe370ab` and the working tree. Only the measurement helpers were supplied to the archive. Both used an isolated copy of cached Three.js r180 because the pinned 0.181.1 package was unavailable. Placeholder canvas pixels preserve dimensions. A frustum test at 120 evenly spaced angles uses the app's 42° perspective camera, exterior, curtains, default kitchen, fixtures and 19 items. Each column gives the mean per position.

| Viewport at DPR 1 | Meshes before → after | Triangles before → after | Two composer colour buffers before → after |
|---|---:|---:|---:|
| Desktop · 2560 × 1440 | 826.9 → 826.9 | 93,254 → 93,254 | 56.25 → 56.25 MiB |
| Cover · 360 × 800 | 541.5 → 541.5 | 72,629 → 72,629 | 4.39 → 4.39 MiB |
| Inner · 884 × 800 | 794.8 → 794.8 | 91,767 → 91,767 | 10.79 → 10.79 MiB |

This models one scene pass with whole instanced batches. Draw groups, double-sided transparency, shadows, overlays and screen passes change actual submissions. The last column assumes two RGBA16F surfaces at 8 bytes per pixel each. Doubling DPR quadruples that cost. Neither identical geometry nor identical target dimensions establish the HUD's frame-time overhead.

| Before camera culling | Visible meshes | Triangles including instances | Shadow casters |
|---|---:|---:|---:|
| Exterior | 584 | 44,088 | 6 |
| Shell | 303 | 4,006 | 64 |
| Curtains | 45 | 840 | 0 |
| Kitchen | 105 | 28,676 | 45 |
| Furniture | 193 | 31,192 | 129 |
| Fixtures | 35 | 6,032 | 0 |
| **Both checkouts** | **1,265** | **114,834** | **244** |

Both inventories estimate **5.80 MiB of geometry + 33.00 MiB of maps = 38.80 MiB** including hidden groups. This counts unique source arrays and images and their mip levels. The live HUD also includes the scene environment when available. Driver copies, unused caches, shadow and post targets, tracing buffers, BVHs, denoising and MSAA are outside that estimate. The audit quantifies some of these separately.

### Hardware evidence

| Target | Before | After | Open check |
|---|---|---|---|
| RTX 3070 8 GB | Unavailable | Unavailable | 60 fps with all effects at 1440p, usable preview within 2 s and clean denoised Photo within 20 s |
| Galaxy Z Fold 8 Ultra · cover | Unavailable | Unavailable | 30 fps over five minutes, thermal state, progressive tracing and recovery |
| Galaxy Z Fold 8 Ultra · inner | Unavailable | Unavailable | Same checks, plus live folding, rotation, hinge layout and black frames |

Neither target device was available. Actual calls, texture count, frame percentiles, startup latency, shader-only timings and paired WebGPU measurements remain open. No fps extrapolation was made from another GPU or from triangle counts.

**Observed separately on an RTX 4070.** The [deployed planner](https://bungerz.github.io/Ikea-kitchen-planner/) ran in a background browser on Windows. The exact deployed revision was unverified. In a separate 2560 × 1440 cutaway run, after Balanced had started, the clock began at selection of Studio Photo. The visible counter showed 24/256 at 6.1 s, 40 at 19.0 s, 126 at 105.6 s and 245 at 225.1 s. The first observed completion at 252.4 s reported **AI denoise failed, raw**. The browser also logged a WebGL context loss. Its relationship to denoising is unknown. Background scheduling and intermittent observation make this run unsuitable for estimating hardware throughput. It did not deliver a clean photo. The first usable preview and isolated compile time were not observed reliably.

## Baseline screenshots

These six original captures show the deployed app at summer 16:00. In each size, Studio entered Balanced tracing, displayed a positive sample count and returned to realtime. All three used the same desktop GPU. The mobile sizes test layout only. The desktop canvas reported 2560 × 1440, while the browser captured 2560 × 1376 and clipped the controls along the edges. The local HUD build still needs a browser pass.

![Same apartment at three viewport sizes in realtime and with Balanced tracing](screenshots/comparison.jpg)

| Original captures | Realtime | Balanced path tracing |
|---|---|---|
| Desktop | [Cutaway](screenshots/desktop-realtime.jpg) | [Early sampling](screenshots/desktop-trace.jpg) |
| Inner | [Cutaway](screenshots/unfolded-realtime.jpg) | [During sampling](screenshots/unfolded-trace.jpg) |
| Cover | [Cutaway](screenshots/folded-realtime.jpg) | [After denoising](screenshots/folded-trace.jpg) |

The cover header overlaps the room selector and cuts off much of the apartment. The inner screen keeps the desktop rail without a hinge gap. The cover-sized Balanced run reached 96/96 and reported 3.8 s **for denoising alone**. It used fewer pixels and samples than the separate Studio Photo run.

## Reproduce the baseline

Use Node 22 as in Pages CI, in the project root. PowerShell can select a blocked `npm.ps1` launcher. The Windows `npm.cmd` wrapper works without changing execution policy.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
node benchmarks/scene.mjs
npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open a fresh browser profile with default High, summer 16:00, HAVSTORP Beige, exterior and curtains on, ceiling and auto-hide off. Keep the tab visible. Use the same build mode, device, power state, DPR, render size and settings on both revisions. Preserve the user's existing profile. No benchmark clears storage.

- [Monitor only](http://127.0.0.1:4173/?perf=1) shows fps and frame interval during rendering, calls, triangles, renderer texture and program counts, and estimated scene memory. It shows Idle when rendering stops.
- [One orbit](http://127.0.0.1:4173/?benchmark=1) warms up for 2 s and runs one 12 s circuit from the catalog cutaway around its target. The path uses elapsed time. Input outside the panel, Escape, resize, a hidden tab or a lost context cancels it. Completion and cancellation both restore the camera.
- [Five-minute orbit](http://127.0.0.1:4173/?benchmark=1&thermal=1) runs 25 continuous laps after warm-up. Save JSON on each real screen and compare first and last minute. Record thermal telemetry separately. A falling frame rate alone cannot identify throttling.
- **Save JSON** exports the browser and GPU labels, settings, canvas and CSS dimensions, frame samples, mean calls and triangles, peak textures, fps, median, p95 and worst frame interval. It uses renderer counters across all passes. Browser frame intervals include scheduling delays. First submission is measured from the page time origin. Repeat the short run three times after a cold launch and keep all files. Compare the median warm run.
- In Studio, measure first sample from the launch click. The HUD's observed compile interval runs from the first compiling indication to the first finished sample and includes other work. Record visual preview, denoise status, completion, saved dimensions and any errors separately.

### Optional browser smoke test

With the preview running, use a second terminal. The [capture script](../benchmarks/capture.mjs) uses Edge on Windows and Playwright Chromium elsewhere. Set `PLAYWRIGHT_EXECUTABLE_PATH` to choose another installed Chromium executable. Playwright can be installed separately from the project dependencies.

```powershell
$runner = Join-Path $env:TEMP 'cassiopee-playwright'
npm.cmd install --prefix $runner --no-save --package-lock=false playwright
$env:NODE_PATH = Join-Path $runner 'node_modules'
node benchmarks/capture.mjs http://127.0.0.1:4173/ .\node_modules\.cache\captures --plain
node benchmarks/capture.mjs http://127.0.0.1:4173/ .\node_modules\.cache\captures
```

Use `--plain` for the production UI without instrumentation, including an independently served v2 checkout. The second command validates the orbit report. Each run captures three clean DPR 1 viewports, enters tracing through Studio, waits for samples and checks exit. Review the PNGs and per-view status files, including fallback, console and context errors. Automated runs do not establish device performance.

## Verification status

**15 tests passed** in the project without external packages, including the orbit, five-minute windows, renderer counter restoration, memory estimates, JSON export, cancellation and trace timing. An isolated r180 check passed **23 of 26 tests** with the remaining three requiring the missing tracing dependencies. This includes the same 15 tests. Syntax and whitespace checks passed.

The project install could not reach npm here. The full test command stopped on missing Three.js imports, Vite was unavailable for the production build and the local Playwright browser launch timed out. The deployed-page checks above do not establish that the local build passes. Rerun the pinned suite, build and capture before release.
