import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = process.env.QA_OUTPUT ?? '/tmp/motion-garden-keyboard-help';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
await page.addInitScript(() => {
  navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Camera denied', 'NotAllowedError'); };
});
const action = name => page.locator(`[data-action="${name}"]`);
const button = page.getByRole('button', { name: '鍵盤操作說明' });
const panel = page.locator('#keyboard-bindings');
const games = {
  carrot: /↓.*S.*屈膝.*↑.*W.*企直/s,
  berry: /A.*D.*左右移動.*Q.*E.*伸腳.*放開收腳/s,
  apple: /A.*D.*左右移動.*Q.*E.*抬手.*放開落手/s,
  'home-game': /Q.*E.*踏步.*←.*→.*換路/s,
};
async function verifyLayout(game) {
  const frame = await page.locator('#game-frame').boundingBox();
  const icon = await button.boundingBox();
  const help = await panel.boundingBox();
  assert.ok(icon.x < frame.x + .1 * frame.width && icon.y > frame.y + .7 * frame.height);
  for (const rect of [icon, help]) {
    assert.ok(rect.x >= frame.x && rect.y >= frame.y);
    assert.ok(rect.x + rect.width < frame.x + frame.width * .45);
    assert.ok(rect.y + rect.height <= frame.y + frame.height);
  }
  if (game === 'berry' || game === 'apple') {
    assert.ok(help.x > icon.x + icon.width && help.y >= frame.y + frame.height * .82);
  }
  for (const target of await page.locator('.home-instructions, .berry-footer, .person-status:visible').all()) {
    const box = await target.boundingBox();
    assert.ok(help.x + help.width <= box.x || help.y + help.height <= box.y, JSON.stringify({ help, box }));
  }
}

try {
  await page.goto(url);
  if (process.env.QA_LOW_PERFORMANCE === '1') {
    await action('settings').click();
    await page.locator('.game-settings [name=lowPerformanceMode]').check();
    await page.locator('.game-settings [type=submit]').click();
  }
  for (const [game, keys] of Object.entries(games)) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await action('start').click();
    await action(game).click();
    const start = page.locator('dialog[open] [data-action=camera], [data-input-action=camera]');
    await start.waitFor();
    assert.ok(await button.isHidden());
    await start.click();
    await button.waitFor();
    assert.equal(await button.getAttribute('aria-expanded'), 'false');
    assert.ok(await panel.isHidden());
    if (game === 'berry') assert.ok(await page.locator('.berry-footer small').isVisible());
    await page.screenshot({ path: `${output}/${game}-closed.png` });
    for (const width of [1280, 640]) {
      await page.setViewportSize({ width, height: width * 9 / 16 });
      await button.click();
      assert.equal(await button.getAttribute('aria-expanded'), 'true');
      assert.ok(await panel.isVisible());
      assert.match(await panel.innerText(), keys);
      assert.match(await panel.innerText(), /Esc\s*暫停/);
      await verifyLayout(game);
      await page.screenshot({ path: `${output}/${game}-${width}.png` });
      await button.click();
      assert.ok(await panel.isHidden());
    }
    await button.press('Enter');
    assert.ok(await panel.isVisible());
    if (game === 'home-game') {
      await page.keyboard.press('q');
      await page.locator('[data-home-distance]').filter({ hasText: '1' }).waitFor();
    }
    await page.keyboard.press('Escape');
    await action('resume').click();
    await button.waitFor();
    assert.ok(await panel.isHidden());
    await action('pause').click();
    await page.locator('dialog[open] [data-action=home]').click();
    await action('start').waitFor();
    assert.equal(await panel.count(), 0);
    console.log('PASS', game);
  }
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: `${output}/failure.png` });
  throw error;
} finally {
  await browser.close();
}
