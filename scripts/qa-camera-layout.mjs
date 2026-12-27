import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-camera-layout';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: [
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
] });
const errors = [];
const cameras = { carrot: '.pose-preview canvas', berry: '.berry-camera', apple: '.apple-camera', 'home-game': '.home-camera' };
const sizes = [[1440, 900], [1024, 768], [640, 360]];
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({ hasTouch: mobile });
    page.on('pageerror', e => errors.push(e.message));
    if (mobile) await page.addInitScript(() => { window.Capacitor = { getPlatform: () => 'android' }; });
    await page.goto(url);
    const click = name => page.locator(`[data-action="${name}"]:visible`).first().click();
    if (mobile) {
      await click('settings');
      await page.locator('[name=lowPerformanceMode]').check();
      await page.locator('.game-settings [type=submit]').click();
    }
    for (const [game, selector] of Object.entries(cameras)) {
      await click('start');
      await click(game);
      await page.locator('dialog[open] [data-action=camera], [data-input-action=camera]').click();
      await page.locator(selector).waitFor();
      await page.locator('.person-status:visible').waitFor();
      if (mobile) {
        await page.locator('.native-touch-controls:visible').waitFor();
        await page.locator('video.camera-preview-active').waitFor();
      }
      if (game === 'carrot') {
        await page.locator('.instruction .motion-status').filter({ hasText: /未偵測到人物/ }).waitFor();
        assert.equal(await page.locator('.motion-controls, .rabbit-tools, .preview-toggle, #prompt:visible').count(), 0);
      }
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const result = await page.evaluate(selector => {
          const rect = query => document.querySelector(query)?.getBoundingClientRect();
          const frame = rect('#game-frame');
          const preview = rect(selector);
          const status = rect('.person-status');
          const video = rect('video.camera-preview-active');
          const controls = rect('.native-touch-controls:not([hidden])');
          const hint = rect('.instruction');
          const header = document.querySelector('.game-hud');
          const overlap = (a, b) => b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          return {
            ratio: preview.width / frame.width, right: (frame.right - preview.right) / frame.width,
            aligned: !video || ['left', 'top', 'width', 'height'].every(key => Math.abs(video[key] - preview[key]) < 1),
            clear: preview.bottom < status.top && !overlap(status, controls) && !overlap(preview, controls),
            topHint: !hint || (header.scrollWidth <= header.clientWidth && hint.top > frame.top && hint.bottom < frame.top + frame.height * .17
              && !overlap(hint, rect('.score-panel')) && !overlap(hint, rect('.game-hud h1'))),
          };
        }, selector);
        const label = `${game}-${mobile ? 'touch' : 'web'}-${width}`;
        await page.screenshot({ path: `${output}/${label}.png` });
        assert.ok(Math.abs(result.ratio - .13) < .001 && Math.abs(result.right - .025) < .001
          && result.aligned && result.clear && result.topHint, label + JSON.stringify(result));
      }
      await click('pause');
      const pause = page.locator('dialog.pause-dialog[open]');
      await pause.waitFor();
      await page.screenshot({ path: `${output}/${game}-paused-${mobile}.png` });
      assert.ok(await pause.evaluate(dialog => dialog.scrollHeight <= dialog.clientHeight
        && dialog.scrollWidth <= dialog.clientWidth
        && document.activeElement === dialog.querySelector('[data-action=resume]')), game);
      await click('resume');
      if (game === 'carrot') {
        for (const visible of [false, true]) {
          await click('pause');
          await page.locator('.preview-toggle input').setChecked(visible);
          await click('resume');
          assert.equal(await page.locator(selector).isVisible(), visible);
        }
        await click('leave');
      } else await click('home');
      await page.locator('[data-action=start]').waitFor();
      assert.equal(await page.locator(selector).count(), 0);
      console.log('PASS', game, mobile ? 'Android adapter, low performance' : 'Web', sizes.length);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
