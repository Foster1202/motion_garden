import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const url = process.env.QA_URL ?? 'http://127.0.0.1:5360/';
const output = process.env.QA_OUTPUT ?? '/private/tmp/mg-touch-controls';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: [] });
await context.addInitScript(() => { window.Capacitor = { getPlatform: () => 'android' }; });
const page = await context.newPage();
const report = { status: 'RUNNING', checks: [], errors: [], emulation: 'Desktop Chrome with Android platform adapter; separate native emulator QA required.' };
page.on('pageerror', error => report.errors.push(String(error)));
const action = name => page.locator(`[data-action="${name}"]`);
const panel = page.locator('.native-touch-controls');
const check = name => report.checks.push(name);
async function enter(game) {
  await action('start').click(); await action(game).click();
  const start = page.locator('dialog[open] [data-action=camera], [data-input-action=camera]');
  await start.waitFor();
  assert.equal(await page.locator('[data-action=keyboard], [data-input-action=keyboard]').count(), 0);
  assert.ok(await panel.isHidden());
  await start.click();
  await panel.waitFor({ state: 'visible' });
  assert.equal(await page.locator('.keyboard-hints:visible, .apple-footer:visible, .home-control-hint:visible, [data-berry-controls]:visible').count(), 0);
  if (game === 'berry') assert.ok(await page.locator('.berry-footer small').isVisible());
}
async function down(code) {
  const box = await page.locator(`[data-touch-code="${code}"]`).boundingBox();
  assert.ok(box); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
}
async function hold(code, ms) { await down(code); await page.waitForTimeout(ms); await page.mouse.up(); }
async function home() {
  await action('pause').click(); assert.ok(await panel.isHidden());
  await page.locator('dialog[open] [data-action=home]').click(); await action('start').waitFor();
  assert.ok(await panel.isHidden());
}
const snapshot = scene => page.evaluate(async name => (await import('/src/main.ts')).game.scene.getScene(name).snapshot(), scene);
async function until(scene, predicate) {
  for (let i = 0; i < 160; i++) { const value = await snapshot(scene); if (predicate(value)) return value; await page.waitForTimeout(65); }
  throw new Error(`Timed out: ${JSON.stringify(await snapshot(scene))}`);
}
try {
  await page.goto(url); await action('start').waitFor(); assert.ok(await panel.isHidden());
  await enter('carrot');
  await down('ArrowDown'); await page.locator('#game-ui[data-round-state=GRABBED]').waitFor(); await page.mouse.up();
  await down('ArrowUp'); await page.locator('#score').filter({ hasText: /1/ }).waitFor(); await page.mouse.up();
  await page.screenshot({ path: `${output}/carrot.png` }); await home();
  check('Touch bend/stand completes one real Carrot harvest and hides on pause/Home');

  await enter('berry'); await action('skip-practice').click();
  const berry = await until('BerryKick', state => state.active);
  const side = berry.target; await down(side === 'left' ? 'KeyA' : 'KeyD');
  await until('BerryKick', state => side === 'left' ? state.rootX < 505 : state.rootX > 1095); await page.mouse.up();
  await hold(side === 'left' ? 'KeyQ' : 'KeyE', 800);
  await until('BerryKick', state => state.score === 3);
  await page.screenshot({ path: `${output}/berry.png` }); await home();
  check('Touch travel and same-side kick harvest three berries through real collision rules');

  await enter('apple'); const apple = await until('AppleHarvest', state => state.active);
  await down(apple.target === 'left' ? 'ArrowLeft' : 'ArrowRight');
  await until('AppleHarvest', state => apple.target === 'left' ? state.playerX < -.7 : state.playerX > .7); await page.mouse.up();
  await hold(apple.target === 'left' ? 'KeyQ' : 'KeyE', 700);
  await until('AppleHarvest', state => Boolean(state.carrying));
  await page.screenshot({ path: `${output}/apple.png` }); await home();
  check('Touch travel and raise/release picks an apple');

  await enter('home-game');
  await hold('KeyQ', 70); await page.waitForTimeout(350); await hold('KeyE', 70);
  await page.waitForFunction(() => Number(document.querySelector('[data-home-distance]')?.textContent) >= 2);
  await hold('ArrowRight', 70); await page.locator('[data-home-lane="1"]').waitFor();
  await down('KeyQ'); await page.evaluate(() => window.dispatchEvent(new Event('motiongarden:native-pause')));
  await page.mouse.up(); assert.ok(await panel.isHidden());
  assert.equal(await page.locator('.native-touch-controls .is-held').count(), 0);
  await page.locator('dialog[open] [data-action=resume]').click(); await panel.waitFor({ state: 'visible' });
  await page.setViewportSize({ width: 800, height: 600 });
  for (const button of await panel.locator('button').all()) {
    const box = await button.boundingBox(); assert.ok(box.width >= 42 && box.height >= 44); assert.ok(box.x >= 0 && box.x + box.width <= 800);
  }
  await page.screenshot({ path: `${output}/home-compact.png` }); await home();
  check('Touch alternating steps, lane changes, blur release/resume and compact target sizes');
  assert.deepEqual(report.errors, []); report.status = 'PASS';
} catch (error) { report.status = 'FAIL'; report.failure = String(error); await page.screenshot({ path: `${output}/failure.png` }); throw error; }
finally { await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)+'\n'); await browser.close(); console.log(JSON.stringify(report, null, 2)); }
