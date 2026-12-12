// node benchmarks/capture.mjs [local Vite URL] [output directory] [--plain]
// Optional Playwright installation. Touch viewports exercise layout, not mobile GPU hardware.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const plain = args.includes('--plain');
const [base = 'http://localhost:5173/', destination = 'node_modules/.cache/cassiopee-captures'] =
  args.filter(arg => arg !== '--plain');
const url = new URL(base);
const thermal = url.searchParams.get('thermal') === '1';
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol)) {
  throw new Error('Provide a local Vite URL.');
}
url.searchParams.delete('perf');
if (plain) url.searchParams.delete('benchmark');
else url.searchParams.set('benchmark', '1');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  throw new Error('Playwright is optional. See docs/v3-baseline.md for the capture setup.');
}
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const launch = executablePath ? { executablePath } : process.platform === 'win32' ? { channel: 'msedge' } : {};
const output = resolve(destination);
await mkdir(output, { recursive: true });

async function saveOrbit(page, file) {
  const hud = page.locator('#perf-hud');
  await page.locator('#perf-hud:is([data-status="complete"],[data-status="cancelled"],[data-status="blocked"])')
    .waitFor({ timeout: thermal ? 390000 : 90000 });
  if (await hud.getAttribute('data-status') !== 'complete') {
    throw new Error(await hud.locator('[data-state]').innerText());
  }
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    hud.locator('[data-export]').click()
  ]);
  await download.saveAs(file);
  const report = JSON.parse(await readFile(file, 'utf8'));
  if (report.path !== 'cutaway-orbit-v1' || !(report.summary?.fps > 0) ||
      !Array.isArray(report.samples) || report.samples.length !== report.summary.frames ||
      !(report.width > 0 && report.height > 0)) {
    throw new Error('Incomplete orbit report');
  }
  if (thermal && !(report.durationMs === 300000 && report.summary.firstMinute?.frames > 0 &&
      report.summary.lastMinute?.frames > 0)) throw new Error('Incomplete five-minute report');
  return report;
}

// v3 moves the subbar from scene tools into the Photo panel. Retain the
// original dock flow for independently served v2 / instrumented baselines.
async function studioControls(page) {
  if (await page.locator('#photo-panel').count()) {
    await page.locator('#app[data-workspace-ready="1"]').waitFor();
    return {
      studio: page.locator('#left-rail #btn-studio'),
      panel: page.locator('#app[data-task="photo"] #photo-panel'),
      toggle: page.locator('#photo-panel #studio-actions #sub-launch-rt'),
      close: page.locator('#photo-panel #btn-close-photo')
    };
  }
  return {
    studio: page.locator('#mode-dock [data-tool-mode="studio"]'),
    toggle: page.locator('#sub-launch-rt')
  };
}

async function inspectCanvas(canvas) {
  return canvas.evaluate(el => {
    const gl = el.getContext('webgl2');
    if (!gl || gl.isContextLost()) throw new Error('WebGL2 unavailable');
    if (!el.width || !el.height || !el.clientWidth || !el.clientHeight) throw new Error('Empty viewport');
    return { buffer: [el.width, el.height], css: [el.clientWidth, el.clientHeight] };
  });
}

async function capture(name, width, height) {
  const mobile = name !== 'desktop';
  const file = suffix => resolve(output, name + (plain ? '-plain' : '') + '-' + suffix);
  const result = { name, width, height, dpr: 1, touch: mobile, plain, errors: [], warnings: [] };
  const fail = error => result.errors.push(String(error));
  let browser, page;
  try {
    browser = await chromium.launch(launch);
    result.browser = browser.version();
    const context = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile, acceptDownloads: true
    });
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', fail);
    page.on('crash', () => fail('Page crashed'));
    page.on('console', message => {
      const text = message.text();
      if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(message.location().url)) result.warnings.push(text);
      else if (message.type() === 'error' || /fall(?:ing)? ?back|context lost|context_lost_webgl/i.test(text)) fail(text);
      else if (message.type() === 'warning') result.warnings.push(text);
    });
    await page.addInitScript(() => {
      window.addEventListener('webglcontextlost', () => console.error('WebGL context lost'), true);
    });
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const { studio, panel, toggle, close } = await studioControls(page);
    result.ui = panel ? 'workspace' : 'legacy';
    await studio.waitFor();
    const canvas = page.locator('#canvas-host > canvas');
    await canvas.waitFor();
    if (plain) {
      // The app registers its first draw after the panel bindings are ready.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    } else {
      const report = await saveOrbit(page, file('orbit.json'));
      result.orbit = { gpu: report.gpu, tier: report.tier, quality: report.quality, scale: report.scale,
        width: report.width, height: report.height, durationMs: report.durationMs, ...report.summary };
      if (/fallback/i.test(report.quality)) fail('Realtime effects fell back to direct rendering');
    }
    result.realtime = await inspectCanvas(canvas);
    result.canvas = result.realtime.buffer;
    await page.screenshot({ path: file('realtime.png') });
    if (!plain) await page.locator('#perf-hud details[open] > summary').click();

    const activate = locator => mobile ? locator.tap() : locator.click();
    await activate(studio);
    await panel?.waitFor();
    await activate(toggle);
    const trace = (panel ?? page).locator('#rt-hud');
    await trace.waitFor({ timeout: 90000 });
    const samples = trace.locator('#rt-samples-text').filter({ hasText: /^\s*[1-9]\d*\s*\/\s*[1-9]\d*/ });
    await samples.waitFor({ timeout: 120000 });
    if (panel) await samples.scrollIntoViewIfNeeded();
    result.samples = await samples.innerText();
    result.tracing = await inspectCanvas(canvas);
    result.traceMessage = await trace.locator('#rt-status-text').textContent();
    if (!plain) result.traceStatus = await page.locator('#perf-hud [data-state]').textContent();
    await page.screenshot({ path: file('trace.png') });
    await activate(toggle);
    await trace.waitFor({ state: 'hidden' });
    if (panel) {
      await activate(close);
      await page.locator('#photo-panel').waitFor({ state: 'hidden' });
      await studio.waitFor();
    }
    if (!plain) await page.locator('#perf-hud:not([data-tracing])').waitFor();
    result.restored = await inspectCanvas(canvas);
    result.exitedTrace = true;
  } catch (error) {
    fail(error);
    if (page && !page.isClosed()) {
      result.lastMessage = await page.locator('#toast').textContent({ timeout: 1500 }).catch(() => null);
      await page.screenshot({ path: file('failure.png'), timeout: 5000 }).catch(fail);
    }
  } finally {
    if (browser) await browser.close().catch(fail);
    await writeFile(file('status.json'), JSON.stringify(result, null, 2) + '\n');
  }
  if (result.errors.length) {
    process.exitCode = 1;
    console.error(name, result.errors);
  } else console.log(name, result.orbit?.fps ?? 'plain', result.samples);
}

await capture('desktop', 2560, 1440);
await capture('folded', 360, 800);
await capture('unfolded', 884, 800);
