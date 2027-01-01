import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = process.env.QA_OUTPUT ?? '/tmp/motion-garden-intro-options';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ hasTouch: true });
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
await page.addInitScript(() => {
  window.cameraRequests = 0;
  navigator.mediaDevices.getUserMedia = async () => {
    window.cameraRequests++;
    throw new DOMException('Camera denied', 'NotAllowedError');
  };
});

const action = name => page.locator(`[data-action="${name}"]`);
const intro = page.locator('.game-intro-layout:visible');
const selected = intro.locator('[aria-pressed=true]');
const choice = value => intro.locator(`[data-intro-choice="${value}"]`);
const cases = [
  ['carrot', [60, 90, 120], 60],
  ['berry', [60, 90, 120, 'free'], 'free'],
  ['berry', [60, 90, 120, 'free'], 90],
  ['apple', [90, 120, 180], 180],
  ['home-game', [60, 120, 180], 60],
  ['home-game', [60, 120, 180], 180],
];

async function open(game, goal) {
  await action('start').tap();
  if (goal) {
    const label = goal === 'free' ? '不限時' : `${goal} ${game === 'home-game' ? '步' : '秒'}`;
    assert.ok((await page.locator(`#card-description-${game}`).innerText()).includes(label));
  }
  await action(game).tap();
  await intro.waitFor();
  assert.ok(await intro.locator('.primary').evaluate(button => button === document.activeElement));
}

try {
  for (const [game, options, goal] of cases) {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(url);
    await open(game);
    assert.equal(await selected.count(), 1);
    assert.equal(await intro.locator('li').count(), 3);
    assert.doesNotMatch(await intro.innerText(), /鏡頭|鍵盤|上傳|唔計時|秒挑戰/);
    assert.deepEqual(await intro.locator('[data-intro-choice]').evaluateAll(nodes => nodes.map(n => n.dataset.introChoice)), options.map(String));
    const video = await intro.locator('video.is-playing').elementHandle();
    for (const [width, height] of [[1024, 768], [768, 1024], [390, 844], [320, 568], [568, 320], [640, 360]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await intro.evaluate(element => {
        const dialog = element.parentElement;
        const buttons = [...element.querySelectorAll('button')].map(button => button.getBoundingClientRect());
        return {
          fits: dialog.scrollWidth <= dialog.clientWidth + 1 && dialog.scrollHeight <= dialog.clientHeight + 1,
          reachable: buttons.every(b => b.width >= 44 && b.height >= 44 && b.top >= 0 && b.bottom <= innerHeight
            && b.left >= 0 && b.right <= innerWidth && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('button')),
        };
      });
      await page.screenshot({ path: `${output}/${game}-${width}.png` });
      assert.ok(layout.fits && layout.reachable, JSON.stringify({ game, width, ...layout }));
    }
    for (const value of [...options, goal]) {
      await choice(value).tap();
      assert.equal(await selected.getAttribute('data-intro-choice'), String(value));
      assert.ok(await selected.evaluate(button => {
        const other = button.parentElement.querySelector('[aria-pressed=false]');
        return getComputedStyle(button).backgroundColor !== getComputedStyle(other).backgroundColor
          && Number(getComputedStyle(button).fontWeight) > Number(getComputedStyle(other).fontWeight);
      }));
    }
    await choice(120).press('Space');
    assert.equal(await selected.getAttribute('data-intro-choice'), '120');
    await choice(goal).press('Space');
    assert.equal(await selected.getAttribute('data-intro-choice'), String(goal));
    assert.equal(await selected.count(), 1);
    assert.equal(await page.evaluate(() => window.cameraRequests), 0);
    assert.ok(await video.evaluate(v => v.isConnected && !v.paused));
    await intro.locator('.primary').tap();
    await intro.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.cameraRequests > 0);
    if (game === 'home-game') {
      assert.equal(await page.locator('.home-progress progress').getAttribute('max'), String(goal));
      await page.keyboard.press('q');
      await page.locator('[data-home-distance]').filter({ hasText: '1' }).waitFor();
    } else {
      if (game === 'berry') {
        await page.keyboard.press('a');
        if (goal === 'free') {
          await action('skip-practice').tap();
          await action('finish').waitFor();
          assert.ok(await page.locator('[data-berry-timer]').isHidden());
        }
      }
      if (goal !== 'free') {
        const timer = page.locator(`[data-${game}-time]`);
        await timer.waitFor();
        const [minutes, seconds] = (await timer.innerText()).split(':').map(Number);
        assert.ok(Math.abs(minutes * 60 + seconds - goal) <= 2, `${game} timer ${minutes}:${seconds}`);
      }
    }
    await page.reload();
    await open(game, goal);
    assert.equal(await selected.getAttribute('data-intro-choice'), String(goal));
    console.log('PASS', game, goal);
  }
  await page.goto(url);
  await page.setViewportSize({ width: 1024, height: 768 });
  await action('settings').tap();
  const settings = page.locator('.game-settings');
  assert.equal(await settings.locator('[name=appleDurationSeconds]').inputValue(), '180');
  assert.equal(await settings.locator('[name=berryDurationSeconds]').inputValue(), '90');
  assert.equal(await settings.locator('[name=berryUntimed]').isChecked(), false);
  assert.equal(await settings.locator('[name=carrotDurationSeconds]').inputValue(), '60');
  assert.equal(await settings.locator('[name=homeSteps]').inputValue(), '180');
  await settings.locator('[name=appleEasyMode]').check();
  await settings.locator('[type=submit]').tap();
  await open('apple');
  assert.match(await intro.locator('li').last().innerText(), /自動入籃/);
  await choice(90).tap();
  assert.match(await intro.locator('li').last().innerText(), /自動入籃/);
  console.log('PASS settings and easy mode');
  assert.deepEqual(errors, []);
} catch (error) {
  await page.screenshot({ path: `${output}/failure.png` });
  throw error;
} finally {
  await browser.close();
}
