import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = resolve(process.env.QA_OUTPUT ?? '/tmp/motion-garden-desktop-layout');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
const report = { status: 'RUNNING', browser: browser.version(), cases: [], selectionCases: [], errors: [] };
page.on('pageerror', error => report.errors.push(String(error)));

const games = [
  { key: 'carrot', title: '拔蘿蔔', introTitle: '體感模式', introHome: '[data-input-action=home]', demo: 'carrot-pull' },
  { key: 'berry', title: '莓果大豐收', introTitle: '準備好啦！', introHome: '[data-action=home]', demo: 'berry-kick' },
  { key: 'apple', title: '摘蘋果', introTitle: '同阿兔摘蘋果', introHome: '[data-action=home]', demo: 'apple-harvest' },
  { key: 'home-game', title: '阿兔回家', introTitle: '阿兔回家', introHome: '[data-action=home]', demo: 'rabbit-home' },
];
const viewports = [
  { width: 1512, height: 982 }, { width: 950, height: 500 }, { width: 640, height: 360 },
  { width: 390, height: 844, selectionOnly: true },
];
const action = name => page.locator(`[data-action=${name}]`);
const bounds = async locator => {
  const box = await locator.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, `Missing visible bounds for ${locator}`);
  return box;
};

function inside(box, frame) {
  const epsilon = 2;
  assert.ok(box.x >= frame.x - epsilon && box.y >= frame.y - epsilon
    && box.x + box.width <= frame.x + frame.width + epsilon
    && box.y + box.height <= frame.y + frame.height + epsilon, JSON.stringify({ box, frame }));
}

async function assertHit(locator, message, ownerSelector = null) {
  const hit = await locator.evaluate((element, ownerSelector) => {
    const owner = ownerSelector ? element.closest(ownerSelector) : element;
    const rect = element.getBoundingClientRect();
    return owner?.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  }, ownerSelector);
  assert.ok(hit, message);
}

async function assertFocus(locator) {
  assert.ok(await locator.evaluate(element => element === document.activeElement), `Expected focus on ${locator}`);
}

async function decodedSize(locator) {
  const size = await locator.evaluate(async image => {
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  });
  assert.ok(size.width > 0 && size.height > 0, `Artwork has no decoded dimensions for ${locator}`);
  return size;
}

function overlaps(a, b) {
  return Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x)
    && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
}

async function checkSelection(size, frame) {
  await action('start').click();
  const selection = page.locator('.selection-screen:visible');
  const backdrop = selection.locator('img.selection-art');
  const home = selection.locator('button[data-action=home]');
  await selection.waitFor();
  await page.mouse.move(0, 0);
  await assertFocus(action('carrot'));
  assert.equal(await selection.locator('button.game-card').count(), games.length);
  const background = await decodedSize(backdrop);
  const cards = [];
  for (const { key, title } of games) {
    const card = selection.locator(`button.game-card[data-action=${key}]`);
    const art = card.locator('.card-art img');
    const label = card.locator('.card-title');
    const box = await bounds(card);
    inside(box, frame);
    assert.ok(await card.isEnabled(), `Selection card ${key} must be enabled`);
    assert.equal((await label.textContent())?.trim(), title);
    inside(await bounds(label), box);
    inside(await bounds(art), box);
    await assertHit(card, `Selection card ${key} is covered`);
    await assertHit(label, `Selection title ${key} is covered`, 'button.game-card');
    await assertHit(art, `Selection artwork ${key} is covered`, 'button.game-card');
    for (const previous of cards) {
      assert.ok(!overlaps(box, previous.box), `Selection cards ${previous.key} and ${key} overlap`);
    }
    cards.push({ key, box, artwork: await decodedSize(art) });
  }
  inside(await bounds(home), frame);
  await assertHit(home, 'Selection return is covered');
  await page.screenshot({ path: resolve(output, `selection-${size.width}x${size.height}.png`) });
  for (const { key } of games.slice(1)) {
    await page.keyboard.press('Tab');
    await assertFocus(action(key));
  }
  await home.click();
  await action('start').waitFor();
  await assertFocus(action('start'));
  report.selectionCases.push({ size, frame, background, cards });
}

try {
  for (const { selectionOnly, ...size } of viewports) {
    await page.setViewportSize(size);
    await page.goto(url);
    await action('start').waitFor();
    assert.equal(await page.locator('.orientation-note').count(), 0);
    const frame = await bounds(page.locator('#game-frame'));
    if (!selectionOnly) assert.ok(Math.abs(frame.width / frame.height - 16 / 9) < .005, JSON.stringify(frame));
    inside(frame, { x: 0, y: 0, ...size });
    inside(await bounds(action('start')), frame);
    await checkSelection(size, frame);
    if (selectionOnly) continue;
    for (const { key: game, introTitle, introHome, demo } of games) {
      await action('start').click();
      if (game === 'berry') {
        await page.keyboard.press('Tab');
        await assertFocus(action(game));
        await page.keyboard.press('Enter');
      } else {
        await action(game).click();
      }
      const layout = page.locator('.game-intro-layout:visible');
      await layout.getByRole('heading', { name: introTitle, exact: true }).waitFor();
      assert.equal(await layout.locator('[data-action=keyboard], [data-input-action=keyboard]').count(), 0);
      assert.equal(await layout.locator('[data-action=camera], [data-input-action=camera]').innerText(), '開始遊戲');
      await page.waitForFunction(() => {
        const video = document.querySelector('.game-intro-video.is-playing');
        return video && !video.paused && video.currentTime > 0;
      });
      const video = await layout.locator('.game-intro-video').elementHandle();
      const playback = await video.evaluate(element => ({
        path: new URL(element.currentSrc).pathname,
        ratio: element.videoWidth / element.videoHeight,
        muted: element.muted,
        loop: element.loop,
      }));
      assert.ok(playback.path.endsWith(`/assets/demos/${demo}-demo.mp4`), playback.path);
      assert.equal(playback.ratio, 9 / 16);
      assert.ok(playback.muted && playback.loop);
      const media = await bounds(layout.locator('.game-intro-media'));
      const copy = await bounds(layout.locator('.game-intro-copy'));
      assert.ok(Math.abs(media.width / media.height - 9 / 16) < .02, JSON.stringify(media));
      assert.ok(media.x + media.width < copy.x, `Demo and instructions must stay side by side for ${game}`);
      inside(media, frame);
      inside(copy, frame);
      inside(await bounds(layout.locator('.game-intro-actions')), frame);
      for (const control of await layout.locator('.game-intro-copy h2, .game-intro-copy p, .game-intro-copy li, .game-intro-actions button').all()) {
        await assertHit(control, `Intro text or controls are covered for ${game}`);
      }
      report.cases.push({ game, size, frame, media, copy });
      await page.screenshot({ path: resolve(output, `${game}-${size.width}x${size.height}.png`) });
      await layout.locator(introHome).click();
      await action('start').waitFor();
      assert.ok(await video.evaluate(element => !element.isConnected && element.paused && !element.hasAttribute('src')));
      await video.dispose();
    }
  }
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = String(error);
  await page.screenshot({ path: resolve(output, 'failure.png') });
  throw error;
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, cases: report.cases.length,
    selectionCases: report.selectionCases.length, errors: report.errors, output }, null, 2));
  await browser.close();
}
