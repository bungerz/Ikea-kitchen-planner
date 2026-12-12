// Run against a local Vite development or preview origin. A fresh context
// deliberately has no saved designs, network model credentials or permissions.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const url = new URL(process.argv[2] || 'http://localhost:5173/');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['https:', 'http:'].includes(url.protocol)) {
  throw new Error('Provide a local Vite URL.');
}
const out = resolve(process.argv[3] || 'node_modules/.cache/cassiopee-captures');
await mkdir(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const browser = await chromium.launch(executablePath ? { executablePath }
  : process.platform === 'win32' ? { channel: 'msedge' } : {});
const errors = [];
try {
  for (const [name, width, height] of [['desktop', 2560, 1440], ['folded', 360, 800], ['unfolded', 884, 800]]) {
    const mobile = name !== 'desktop';
    const page = await browser.newPage({
      viewport: { width, height }, hasTouch: mobile, isMobile: mobile, acceptDownloads: true,
      reducedMotion: 'reduce', deviceScaleFactor: 1
    });
    const get = selector => page.locator(selector);
    const press = selector => mobile ? get(selector).tap() : get(selector).click();
    const shot = step => page.screenshot({ path: resolve(out, name + '-' + step + '.png') });
    page.on('pageerror', e => errors.push(name + ' · ' + e.message));
    try {
      await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await get('#app[data-workspace-ready="1"]').waitFor();
      if (!mobile) {
        await page.keyboard.press('Control+k');
        await get('#command-palette[open]').waitFor();
        await page.keyboard.press('Escape');
        await press('#settings-menu > summary');
        await get('#locale-select').selectOption('en');
        await get('html[lang="en"]').waitFor();
        await page.keyboard.press('Escape');
      }
      await press('#left-rail [data-drawer="kitchen"]');
      const door = get('#panel-kitchen [data-door-id]:not(.studio-card-active)').first();
      const id = await door.getAttribute('data-door-id');
      await (mobile ? door.tap() : door.click());
      assert.equal(await get('#panel-kitchen [data-door-id].studio-card-active').getAttribute('data-door-id'), id);
      await shot('kitchen');
      await press('#left-rail [data-drawer="prompt"]');
      await get('#prompt-input').fill('Banc IKEA dans l’entrée, max 120 €');
      await press('#btn-prompt-submit');
      const place = '#ai-preview button[data-control="place"]:enabled';
      await get(place).waitFor();
      assert.match(await get('.draft-status').innerText(), /80 cm/);
      if (name === 'folded') {
        await page.setViewportSize({ width: 884, height: 800 });
        await get(place).waitFor();
        await page.setViewportSize({ width, height });
        await get(place).waitFor();
      }
      await shot('placement');
      await press(place);
      await get('#ai-preview button').first().waitFor({ state: 'detached' });
      await press('#left-rail [data-drawer="budget"]');
      await get('[data-filter="room"]').selectOption('entree');
      const row = get('.shop-scroll tbody tr').filter({ hasText: /IKEA/i }).filter({ hasText: /120\s*×\s*40/ });
      await row.waitFor();
      assert.equal(await row.locator('td').count(), 13);
      await shot('shopping');
      for (const type of ['csv', 'xlsx']) {
        const [download] = await Promise.all([
          page.waitForEvent('download'), press('.shop-export [data-action="' + type + '"]')
        ]);
        assert.ok(download.suggestedFilename().endsWith('.' + type));
        await download.saveAs(resolve(out, name + '-shopping.' + type));
      }
      await press('#btn-close-drawer');
      await press('#btn-undo');
      await press('#left-rail [data-drawer="budget"]');
      await get('.shop-scroll').waitFor();
      assert.equal(await row.count(), 0);
      console.log(name, 'doors, AI, placement, exports, undo');
    } catch (error) {
      errors.push(name + ' · ' + error.message);
      await shot('workspace-error').catch(() => {});
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
