import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = resolve(process.env.QA_OUTPUT ?? '/tmp/motion-garden-home-cover');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = { status: 'RUNNING', browser: browser.version(), url, checks: [], screenshots: [],
  errors: [], legacyRequests: [] };
const desktop = { width: 1600, height: 900 };
const compact = { width: 640, height: 360 };
const frameSelector = '#game-frame[data-home-cover]';
const artSelector = '.home-cover-art';
const parts = ['rabbit', 'rabbit-arm', 'rabbit-ear', 'branch', 'butterfly', 'cloud', 'leaf', 'foreground', 'flower'];
const partSelector = parts.map(part => `.cover-${part}`).join(',');
const action = (page, name) => page.locator(`button[data-action=${name}]`);
const art = page => page.locator(artSelector);
const settingsDialog = page => page.locator('dialog.game-settings[open]');
let page;

async function open(viewport, reducedMotion = 'no-preference') {
  page = await browser.newPage({ viewport, reducedMotion });
  await page.addInitScript(() => {
    window.coverCanvasClears = 0;
    for (const [prototype, method] of [
      [WebGLRenderingContext.prototype, 'clear'], [WebGL2RenderingContext.prototype, 'clear'],
      [CanvasRenderingContext2D.prototype, 'clearRect'],
    ]) {
      const clear = prototype[method];
      prototype[method] = function (...args) {
        if (this.canvas.parentElement?.id === 'phaser-stage') window.coverCanvasClears++;
        return clear.apply(this, args);
      };
    }
  });
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') report.errors.push(message.text());
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/\/home-cover(?:-[\w-]{8})?\.png$|\/home-cover(?:-web|-video)?(?:-[\w-]{8})?\.mp4$/i.test(path)) {
      report.legacyRequests.push(path);
    }
  });
  await page.goto(url);
  assert.equal(new URL(page.url()).origin, new URL(url).origin);
  assert.match(await page.title(), /動態花園/);
}

async function capture(name) {
  const file = `${name}.png`;
  await page.screenshot({ path: resolve(output, file) });
  report.screenshots.push(file);
}

async function focusIs(locator) {
  assert.ok(await locator.evaluate(element => document.activeElement === element), `Expected focus on ${locator}`);
}

async function home() {
  const frame = page.locator(frameSelector);
  const content = frame.locator('.home-cover-content');
  await content.getByRole('heading', { level: 1, name: /^(?=.*動態花園)(?=.*Motion Garden)/ }).waitFor();
  const text = await content.innerText();
  assert.match(text, /阿兔\s*AI\s*小教練/);
  assert.match(text, /準備好未？/);
  assert.equal(await frame.locator('video').count(), 0);
  assert.equal(await page.locator('vite-error-overlay').count(), 0);
  assert.equal(await frame.locator('#home-cover-still').count(), 1);
  const bounds = await frame.boundingBox();
  assert.ok(bounds && Math.abs(bounds.width / bounds.height - 16 / 9) < .005);
  for (const name of ['start', 'settings']) {
    const button = action(page, name);
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `Missing a usable ${name} button`);
    assert.ok(box.x >= bounds.x && box.y >= bounds.y &&
      box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= bounds.y + bounds.height);
    assert.ok(await button.evaluate(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [.3, .5, .7].every(fraction =>
        element.contains(document.elementFromPoint(x + fraction * width, y + height / 2)));
    }), `Homepage art must leave the ${name} button clickable`);
  }
}

async function liveArt() {
  await page.locator(`${artSelector}[data-ready]`).waitFor();
  assert.equal(await art(page).count(), 1);
  for (const part of parts) {
    await art(page).locator(`.cover-${part}`).first().waitFor();
  }
  const images = await art(page).locator('img').evaluateAll(async layers => {
    await Promise.all(layers.map(image => image.decode()));
    return layers.map(image => ({ src: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight }));
  });
  assert.ok(new Set(images.map(image => image.src)).size >= 6, 'The cover needs independent illustrated layers');
  assert.ok(images.every(image => image.width > 0 && image.height > 0));
}

async function staticArt() {
  await art(page).waitFor({ state: 'detached' });
  const still = page.locator('#home-cover-still');
  assert.ok(await still.isVisible());
  assert.ok(await still.evaluate(async image => {
    await image.decode();
    return image.naturalWidth > 0 && Number(getComputedStyle(image).opacity) > 0;
  }), 'Static cover must be decoded and visible');
}

function motion() {
  return art(page).evaluate((root, selector) => ({
    clocks: root.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation &&
      animation.effect.getTiming().iterations === Infinity).map(animation => Number(animation.currentTime)),
    transforms: [...root.querySelectorAll(selector)].map(layer => getComputedStyle(layer).transform),
  }), partSelector);
}

function assertAdvanced(before, after) {
  assert.ok(before.clocks.length && before.clocks.length === after.clocks.length, 'The illustrated cover needs repeating CSS motion');
  assert.ok(after.clocks.some((clock, index) => clock > before.clocks[index] + 35), 'CSS animation clocks did not advance');
  assert.ok(after.transforms.some((transform, index) => transform !== before.transforms[index]), 'Layer transforms did not move');
}

async function sampleMotion() {
  const before = await motion();
  await page.waitForTimeout(220);
  assertAdvanced(before, await motion());
}

async function setHidden(hidden) {
  await page.evaluate(value => {
    if (value) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    } else {
      delete document.hidden;
      delete document.visibilityState;
    }
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function setLowPerformance(enabled) {
  await action(page, 'settings').click();
  const dialog = settingsDialog(page);
  await dialog.locator('[name=lowPerformanceMode]').setChecked(enabled);
  await dialog.getByRole('button', { name: '儲存', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await focusIs(action(page, 'settings'));
}

try {
  await open(desktop);
  await home();
  await liveArt();
  const canvasClears = await page.evaluate(() => window.coverCanvasClears);
  await sampleMotion();
  assert.equal(await page.evaluate(() => window.coverCanvasClears), canvasClears);
  await capture('home-animated-1600x900');
  report.checks.push('Desktop CSS art animates without rendering Phaser frames and leaves both controls usable');

  await setHidden(true);
  await page.locator(`${artSelector}[data-paused]`).waitFor({ state: 'attached' });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const suspended = await motion();
  await page.waitForTimeout(220);
  assert.deepEqual(await motion(), suspended);
  await setHidden(false);
  await page.locator(`${artSelector}[data-paused]`).waitFor({ state: 'detached' });
  await sampleMotion();
  report.checks.push('Visibility fixture freezes and resumes the animated cover');

  await action(page, 'settings').click();
  await settingsDialog(page).getByRole('heading', { name: '設置', exact: true }).waitFor();
  await settingsDialog(page).getByRole('button', { name: '取消', exact: true }).click();
  await focusIs(action(page, 'settings'));
  await page.keyboard.press('Enter');
  await settingsDialog(page).waitFor();
  await page.keyboard.press('Escape');
  await settingsDialog(page).waitFor({ state: 'detached' });
  await focusIs(action(page, 'settings'));
  report.checks.push('Settings opens with pointer and keyboard, and closes with Cancel or Escape and restores focus');

  await action(page, 'start').focus();
  await page.keyboard.press('Enter');
  const selection = page.locator('.selection-screen');
  await selection.waitFor();
  await page.waitForFunction(before => window.coverCanvasClears > before, canvasClears);
  assert.equal(await page.locator(frameSelector).count(), 0);
  assert.equal(await art(page).count(), 0);
  assert.equal(await page.locator('#home-cover-still').isVisible(), false);
  await focusIs(action(page, 'carrot'));
  await selection.locator('button[data-action=home]').click();
  await home();
  await liveArt();
  await focusIs(action(page, 'start'));
  report.checks.push('Start opens the game selection; its return rebuilds one art root and focuses Start');

  await setLowPerformance(true);
  await staticArt();
  await capture('home-low-performance-1600x900');
  await page.reload();
  await home();
  await staticArt();
  await setLowPerformance(false);
  await liveArt();
  report.checks.push('Low Performance Mode applies immediately, persists across reload, and restores motion when disabled');

  await page.setViewportSize(compact);
  await home();
  await capture('home-animated-640x360');
  await page.close();
  await open(compact, 'reduce');
  await home();
  await staticArt();
  await capture('home-reduced-motion-640x360');
  report.checks.push('Compact layout keeps both buttons usable and reduced motion uses one static illustration');

  assert.deepEqual(report.legacyRequests, []);
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = String(error);
  if (page && !page.isClosed()) await capture('failure');
  throw error;
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}
