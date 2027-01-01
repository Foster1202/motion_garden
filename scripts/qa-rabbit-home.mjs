import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = resolve(process.env.QA_OUTPUT ?? '/tmp/motion-garden-rabbit-home');
const desktop = { width: 1512, height: 982 };
const compact = { width: 640, height: 360 };
const stepGapMs = 310;
const root = '.rabbit-home-ui';
const distanceSelector = `${root} [data-home-distance]`;
const report = {
  status: 'RUNNING', url, desktop, compact,
  humanWebcam: 'NOT RUN', checks: [], screenshots: [], errors: [], warnings: [],
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--use-fake-device-for-media-stream'] });
report.browser = browser.version();

let page;
let lastStepAt = -Infinity;
const action = name => page.locator(`[data-action="${name}"]`);
const hud = name => page.locator(`${root} [data-home-${name}]`);
const modal = () => page.locator('dialog[open]');
const modalAction = name => modal().locator(`[data-action="${name}"]`);
const check = name => report.checks.push(name);

async function openPage(context) {
  page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') report.errors.push(message.text());
    if (message.type() === 'warning') report.warnings.push(message.text());
  });
  await page.goto(url);
  await action('start').waitFor();
  lastStepAt = -Infinity;
}

async function capture(name) {
  const file = `${name}.png`;
  await page.screenshot({ path: resolve(output, file) });
  report.screenshots.push(file);
}

async function enterGame() {
  await action('start').click();
  for (const game of ['carrot', 'berry', 'apple', 'home-game']) {
    assert.ok(await action(game).isEnabled(), `${game} must be playable from the menu`);
  }
  await action('home-game').click();
  await modal().getByRole('heading', { name: '阿兔回家', exact: true }).waitFor();
  assert.equal(await modalAction('camera').innerText(), '開始遊戲');
  assert.doesNotMatch(await modal().innerText(), /鏡頭|鍵盤|Q.*E/);
  assert.match(await modal().innerText(), /原地踏步.*側移/s);
  assert.equal(await modal().getByRole('group', { name: '路程' }).getByRole('button', { pressed: true }).count(), 1);
  assert.equal(await modalAction('keyboard').count(), 0);
}

async function waitForPhase(phase) {
  await page.locator(`${root}[data-home-phase="${phase}"]`).waitFor();
}

async function waitForDistance(expected) {
  try {
    await page.waitForFunction(({ selector, expected }) =>
      document.querySelector(selector)?.textContent?.trim() === String(expected),
    { selector: distanceSelector, expected });
    lastStepAt = performance.now();
  } catch (error) {
    const actual = await hud('distance').textContent();
    throw new Error(`Expected distance ${expected}, saw ${actual}`, { cause: error });
  }
}

async function assertDistance(expected) {
  assert.equal((await hud('distance').innerText()).trim(), String(expected));
}

async function step(key) {
  const wait = Math.ceil(stepGapMs - (performance.now() - lastStepAt));
  if (wait > 0) await page.waitForTimeout(wait);
  await page.keyboard.press(key);
  lastStepAt = performance.now();
}

const keyForDistance = distance => distance % 2 === 1 ? 'q' : 'e';

async function walk(from, to) {
  for (let distance = from + 1; distance <= to; distance++) {
    await step(keyForDistance(distance));
    await waitForDistance(distance);
  }
}

async function move(key, lane) {
  await page.keyboard.press(key);
  await page.locator(`${root}[data-home-lane="${lane}"]`).waitFor();
}

async function reachBridge(distance, lane, arrow, direction) {
  await step(keyForDistance(distance));
  await page.locator(`${root}[data-home-blocked="true"]`).waitFor();
  assert.match(await hud('hint').innerText(), direction);
  assert.equal(await modal().count(), 0);
  await page.waitForTimeout(lane === -1 ? 500 : 4200);
  await assertDistance(distance - 1);
  const suffix = distance > 74 ? '-long' : '';
  await capture((lane === -1 ? 'bridge-wait' : 'bridge-rest') + suffix);
  await move(arrow, lane);
  await page.locator(root + '[data-home-aligned="true"]').waitFor();
  assert.match(await hud('hint').innerText(), /繼續踏步過橋/);
  await page.waitForTimeout(440);
  if (lane === 1) await capture('bridge-aligned' + suffix);
  await assertDistance(distance - 1);
  await step(keyForDistance(distance));
  await waitForDistance(distance);
  assert.notEqual(await page.locator(root).getAttribute('data-home-blocked'), 'true');
}

async function bounds(locator) {
  const box = await locator.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, `Missing visible bounds for ${locator}`);
  return box;
}

function assertInside(box, frame) {
  const epsilon = 2;
  assert.ok(box.x >= frame.x - epsilon && box.y >= frame.y - epsilon
    && box.x + box.width <= frame.x + frame.width + epsilon
    && box.y + box.height <= frame.y + frame.height + epsilon, JSON.stringify({ box, frame }));
}

async function verifyCompactIntro() {
  const frame = await bounds(page.locator('#game-frame'));
  const media = await bounds(modal().locator('.game-intro-media'));
  const copy = await bounds(modal().locator('.game-intro-copy'));
  assert.ok(Math.abs(frame.width / frame.height - 16 / 9) < .01);
  assert.ok(media.x + media.width < copy.x);
  assertInside(media, frame);
  assertInside(copy, frame);
  for (const name of ['camera', 'home']) assertInside(await bounds(modalAction(name)), frame);
}

async function keyboardRun() {
  const context = await browser.newContext({ viewport: desktop });
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
  });
  await openPage(context);
  assert.equal(new URL(page.url()).origin, new URL(url).origin);
  assert.match(await page.title(), /動態花園/);
  assert.match(await action('start').innerText(), /開始遊戲/);
  assert.equal(await page.locator('vite-error-overlay').count(), 0);
  check('Page identity, rendered home and no Vite error overlay');

  await enterGame();
  await modal().locator('.game-intro-video.is-playing').waitFor();
  await modal().locator('.home-demo').waitFor({ state: 'hidden' });
  assert.match(await modal().innerText(), /踏步/);
  assert.match(await modal().innerText(), /左.*右|左右/s);
  const video = await modal().locator('.game-intro-video').elementHandle();
  assert.ok(await video.evaluate(element => element.loop && element.muted && !element.paused));
  await capture('intro');
  await modalAction('camera').click();
  await waitForPhase('camera-starting');
  await action('pause').click();
  await waitForPhase('paused');
  await page.keyboard.press('q');
  await modalAction('resume').click();
  await waitForPhase('camera-starting');
  assert.ok(await video.evaluate(element => !element.isConnected && element.paused && !element.hasAttribute('src')));
  await video.dispose();
  await assertDistance(0);
  assert.equal(await hud('stage').innerText(), '森林小徑');
  assert.ok(await page.getByRole('button', { name: '鍵盤操作說明' }).isVisible());
  assert.ok(await page.locator('#keyboard-bindings').isHidden());
  check('One start button releases the intro video. Keys remain available while camera permission is pending');

  await page.keyboard.down('q');
  await waitForPhase('playing');
  await waitForDistance(1);
  await page.waitForTimeout(stepGapMs);
  await assertDistance(1);
  await step('e');
  await waitForDistance(2);
  await page.waitForTimeout(stepGapMs);
  await page.keyboard.down('q');
  await page.waitForTimeout(stepGapMs);
  await assertDistance(2);
  await page.keyboard.up('q');
  await step('e');
  await page.waitForTimeout(stepGapMs);
  await assertDistance(2);
  await walk(2, 18);
  assert.equal(await hud('lanterns').innerText(), '1');
  assert.equal(await page.locator(root).getAttribute('data-home-lit'), 'true');
  assert.equal(await page.locator(root).getAttribute('data-home-foot'), 'right');
  assert.match(await hud('hint').innerText(), /點亮咗一盞燈籠/);
  await capture('lantern');
  check('Held and repeated keys add no extra steps. Alternating feet advance and light a lantern');

  assert.equal(await page.locator('.home-lantern-icon[data-lit]').count(), 1);
  await hud('hint').filter({ hasText: '抖一抖' }).waitFor();
  await page.waitForTimeout(1100);
  await capture('resting');
  await assertDistance(18);
  assert.equal(await modal().count(), 0);
  await page.keyboard.press('Escape');
  await modalAction('resume').waitFor();
  assert.equal(await modalAction('keyboard').count(), 0);
  await step('q');
  await page.waitForTimeout(stepGapMs);
  await assertDistance(18);
  await modalAction('restart').click();
  await modalAction('confirm-restart').waitFor();
  await modalAction('cancel-restart').click();
  await modalAction('resume').click();
  await waitForPhase('playing');
  await assertDistance(18);
  await walk(18, 19);
  check('Rest preserves progress, Escape pauses input, and canceling restart resumes the same journey');

  await action('pause').click();
  await modalAction('restart').click();
  await modalAction('confirm-restart').click();
  await modal().getByRole('heading', { name: '阿兔回家', exact: true }).waitFor();
  await modalAction('camera').click();
  await waitForPhase('camera-starting');
  await assertDistance(0);
  assert.equal(await hud('lanterns').innerText(), '0');
  assert.equal(await page.locator(root).getAttribute('data-home-lane'), '0');
  check('Pause button and confirmed restart return to the intro and reset route, progress and lanterns');

  await walk(0, 30);
  await page.locator('.home-praise').filter({ hasText: '30 步' }).waitFor();
  await capture('milestone');
  await walk(30, 40);
  assert.equal(await page.locator('.home-lantern-icon[data-lit]').count(), 1);
  check('At the end of the forest only the first lantern is lit');
  await hud('stage').filter({ hasText: '小溪與木橋' }).waitFor();
  await walk(40, 49);
  assert.equal(await hud('lanterns').innerText(), '2');
  await reachBridge(50, -1, 'ArrowLeft', /左/);
  await capture('bridge');
  await walk(50, 73);
  await reachBridge(74, 1, 'ArrowRight', /右/);
  await walk(74, 82);
  assert.equal(await hud('lanterns').innerText(), '3');
  await hud('stage').filter({ hasText: '星光歸途' }).waitFor();
  await walk(82, 113);
  assert.equal(await page.locator('.home-lantern-icon[data-lit]').count(), 4);
  await capture('starlight');
  check('All four lanterns light. Both bridges hold progress in the wrong lane and accept a single arrow press before retry');

  await walk(113, 120);
  await waitForPhase('arrival');
  await page.locator('.home-welcome').waitFor();
  assert.ok(await page.locator('.rabbit-home-hud').isHidden());
  assert.equal(await page.locator('.home-ending').count(), 0);
  await page.waitForTimeout(2000);
  await capture('cottage');
  await page.getByText('返到屋企啦！', { exact: true }).waitFor();
  await page.locator('.home-ending:not([inert])').waitFor();
  assert.equal(await page.locator('[data-home-result-steps]').innerText(), '120');
  assert.equal(await page.locator('[data-home-result-lanterns]').innerText(), '4');
  assert.ok(await page.locator('.home-ending [data-action=home]').isEnabled());
  await capture('result');
  const voices = await page.evaluate(async () =>
    (await import('/src/main.ts')).game.scene.getScene('RabbitHome').audio.snapshot().playedVoices);
  assert.equal(voices.complete, 1);
  assert.equal(voices.half, 1);
  assert.equal(voices.near, 1);
  check('Journey narration includes halfway, final approach and arrival once', voices);
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'restart');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('data-action'), 'home');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await modal().getByRole('heading', { name: '阿兔回家', exact: true }).waitFor();
  await modalAction('camera').click();
  await waitForPhase('camera-starting');
  await assertDistance(0);
  await walk(0, 1);
  await action('home').click();
  await action('start').waitFor();
  await page.locator(root).waitFor({ state: 'detached' });
  check('All 120 native-key steps complete the three stages. The result reports 120 steps and four lanterns, and replay and Home work');
  await context.close();
}

async function cameraFallbackRun() {
  const context = await browser.newContext({ viewport: compact, reducedMotion: 'reduce' });
  await openPage(context);
  const client = await context.newCDPSession(page);
  const { targetInfo } = await client.send('Target.getTargetInfo');
  await client.send('Browser.setPermission', {
    origin: new URL(url).origin, permission: { name: 'camera' }, setting: 'denied',
    browserContextId: targetInfo.browserContextId,
  });
  const permission = await page.evaluate(async () => (await navigator.permissions.query({ name: 'camera' })).state);
  assert.equal(permission, 'denied');

  await action('settings').click();
  const settings = page.locator('.game-settings');
  await settings.locator('[name=homeSteps]').selectOption('180');
  await settings.locator('[name=lowPerformanceMode]').check();
  await settings.locator('[type=submit]').click();
  await settings.waitFor({ state: 'detached' });

  await enterGame();
  await verifyCompactIntro();
  assert.ok(await modal().getByRole('button', { name: '180 步', pressed: true }).isVisible());
  assert.equal(await page.locator(root + ' progress').getAttribute('max'), '180');
  assert.equal(await modal().locator('.home-demo').evaluate(element => element.getAnimations({ subtree: true }).length), 0);
  assert.equal(await modal().locator('.game-intro-video').count(), 0);
  await capture('intro-640x360');
  await modalAction('camera').click();
  await waitForPhase('playing');
  assert.equal(await modal().count(), 0);
  assert.match(await hud('tracking').getAttribute('title'), /未獲相機權限/);
  await capture('camera-denied');
  await walk(0, 2);
  assert.ok(await page.getByRole('button', { name: '鍵盤操作說明' }).isVisible());
  assert.ok(await page.locator('#keyboard-bindings').isHidden());
  assert.equal(await page.locator('.home-camera, .home-camera-source').count(), 0);
  const frame = await bounds(page.locator('#game-frame'));
  for (const target of [hud('stage'), hud('hint'), hud('tracking'), action('pause'), action('home')]) {
    assertInside(await bounds(target), frame);
  }
  await capture('low-mode-640x360');
  if (process.env.QA_LONG === '1') {
    await walk(2, 74);
    await reachBridge(75, -1, 'ArrowLeft', /左/);
    await walk(75, 110);
    await reachBridge(111, 1, 'ArrowRight', /右/);
    await walk(111, 180);
    await waitForPhase('arrival');
    await page.waitForTimeout(1500);
    await capture('long-arrival');
    await waitForPhase('result');
    assert.equal(await page.locator('[data-home-result-steps]').innerText(), '180');
    assert.equal(await page.locator('[data-home-result-lanterns]').innerText(), '4');
    check('Reduced-motion, low-performance keyboard journey completes 180 steps');
    await page.locator('.home-ending [data-action=home]').click();
  } else await action('home').click();
  await action('start').waitFor();
  await page.locator(root).waitFor({ state: 'detached' });
  check('At 640×360, the demo honors reduced motion. In Low Performance Mode, Chrome camera permission denial falls back to usable keyboard controls');
  await context.close();
}

async function cameraRun() {
  const context = await browser.newContext({ viewport: desktop, permissions: ['camera'] });
  await openPage(context);
  await action('settings').click();
  const settings = page.locator('.game-settings');
  await settings.locator('[name=homeSteps]').selectOption('120');
  if (process.env.QA_LOW_PERFORMANCE === '1') await settings.locator('[name=lowPerformanceMode]').check();
  await settings.locator('[type=submit]').click();
  await settings.waitFor({ state: 'detached' });
  await page.evaluate(async () => {
    const { PoseEstimator } = await import('/src/game/vision/PoseEstimator.ts');
    const initialize = PoseEstimator.prototype.initialize;
    window.homePose = { lost: true, shift: 0, lift: 0 };
    PoseEstimator.prototype.initialize = function () {
      this.options.createLandmarker = async () => ({
        close() {},
        detectForVideo() {
          const { lost, shift, lift } = window.homePose;
          if (lost) return { landmarks: [] };
          const points = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0, visibility: 1, presence: 1 }));
          for (const [index, width, height] of [[11, .075, .26], [23, .045, .49], [25, .05, .685], [27, .055, .885]]) {
            points[index].x += width + shift;
            points[index + 1].x += shift - width;
            points[index].y = height - (index >= 25 ? Math.max(lift, 0) : 0);
            points[index + 1].y = height - (index >= 25 ? Math.max(-lift, 0) : 0);
          }
          return { landmarks: [points] };
        },
      });
      return initialize.call(this);
    };
  });
  const pose = changes => page.evaluate(changes => Object.assign(window.homePose, changes), changes);
  const disconnect = () => page.locator('.home-camera-source').evaluate(video =>
    video.srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended')));
  await enterGame();
  assert.ok(await modal().getByRole('button', { name: '120 步', pressed: true }).isVisible());
  await modal().getByRole('button', { name: '60 步' }).click();
  await modalAction('camera').click();
  await waitForPhase('camera-ready');
  await assertDistance(0);
  await pose({ lost: false });
  await waitForPhase('playing');
  assert.equal(await page.locator('.camera-countdown').count(), 0);
  await assertDistance(0);
  check('Camera starts directly after standing calibration without counting a step');

  await pose({ shift: .034 });
  await page.locator(root + '[data-home-lane="-1"]').waitFor();
  await pose({ shift: -.034 });
  await page.locator(root + '[data-home-lane="1"]').waitFor();
  await assertDistance(0);
  assert.equal(await page.locator(root + ' progress').getAttribute('max'), '60');
  for (let distance = 1; distance <= 60; distance++) {
    const lift = distance % 2 ? .03 : -.03;
    if (distance === 31) {
      await pose({ lift: 0 });
      await action('pause').click();
      await modalAction('resume').click();
      await waitForPhase('playing');
      await hud('tracking').filter({ hasText: '鏡頭追蹤正常' }).waitFor();
      await page.waitForTimeout(550);
      await assertDistance(30);
      assert.equal(await page.locator(root).getAttribute('data-home-lane'), '-1');
    }
    if (distance === 25 || distance === 37) {
      await pose({ lift });
      await page.locator(root + '[data-home-blocked="true"]').waitFor();
      await assertDistance(distance - 1);
      if (distance === 37) {
        const checkBridge = async () => {
          await assertDistance(36);
          assert.equal(await hud('lanterns').innerText(), '2');
          assert.equal(await page.locator(root).getAttribute('data-home-lane'), '-1');
          assert.equal(await page.locator(root).getAttribute('data-home-blocked'), 'true');
        };
        await disconnect();
        await waitForPhase('disconnected');
        await page.keyboard.press('ArrowRight');
        await step('q');
        await checkBridge();
        await capture('camera-disconnected');
        await pose({ lift: 0, shift: 0, lost: true });
        await page.evaluate(() => {
          const open = navigator.mediaDevices.getUserMedia;
          navigator.mediaDevices.getUserMedia = async () => {
            navigator.mediaDevices.getUserMedia = open;
            throw new DOMException('Camera unplugged', 'NotFoundError');
          };
        });
        await modalAction('camera-retry').click();
        await waitForPhase('disconnected');
        await checkBridge();
        await modalAction('camera-retry').click();
        await waitForPhase('camera-ready');
        await pose({ lost: false });
        await waitForPhase('playing');
        await checkBridge();
        assert.equal(await page.locator('.home-camera-source').count(), 1);
        check('Disconnect and failed retry keep steps, lanterns, lane and a blocked second bridge through reconnection');
      }
      await pose({ lift: 0, shift: distance === 25 ? .034 : -.034 });
      await page.locator(root + '[data-home-aligned="true"]').waitFor();
      await page.waitForTimeout(350);
      await assertDistance(distance - 1);
      if (distance === 37) await capture('camera-aligned');
    }
    await pose({ lift });
    await waitForDistance(distance);
    if (distance < 60) {
      // Lower the foot between steps, including after a dropped video frame.
      await pose({ lift: 0 });
      await page.waitForTimeout(350);
    }
  }
  await waitForPhase('arrival');
  assert.equal(await page.locator('.home-camera, .home-camera-source').count(), 0);
  await waitForPhase('result');
  await page.locator('.home-ending:not([inert])').waitFor();
  assert.equal(await page.locator('[data-home-result-steps]').innerText(), '60');
  assert.equal(await page.locator('[data-home-result-lanterns]').innerText(), '4');
  await page.locator('.home-ending [data-action=home]').click();
  await action('start').waitFor();
  check('Synthetic camera completes 60 steps. Both bridges allow one direct body shift and a retry with the rejected foot');
  await pose({ lost: true, lift: 0, shift: 0 });
  await enterGame();
  await modalAction('camera').click();
  await waitForPhase('camera-ready');
  await walk(0, 1);
  await waitForPhase('playing');
  await pose({ lost: false });
  await hud('tracking').filter({ hasText: '鏡頭追蹤正常' }).waitFor();
  await page.waitForTimeout(350);
  await pose({ lift: .03 });
  await page.waitForTimeout(400);
  await assertDistance(1);
  await pose({ lift: -.03 });
  await waitForDistance(2);
  await pose({ lift: 0 });
  await page.waitForTimeout(400);
  await walk(2, 3);
  await page.waitForTimeout(stepGapMs);
  await pose({ lift: -.03 });
  await waitForDistance(4);
  await pose({ lost: true, lift: 0 });
  await hud('tracking').filter({ hasText: '正在尋找動作' }).waitFor();
  await move('ArrowLeft', -1);
  await walk(4, 5);
  assert.ok(await page.locator('.home-camera-source').evaluate(video => video.srcObject.active));
  await action('pause').click();
  await disconnect();
  await waitForPhase('paused');
  await modalAction('camera-retry').click();
  await waitForPhase('camera-ready');
  await pose({ lost: false });
  await waitForPhase('playing');
  await assertDistance(5);
  await disconnect();
  await modalAction('manual').click();
  await walk(5, 6);
  assert.equal(await page.locator('.home-camera-source').count(), 0);
  await action('home').click();
  await action('start').waitFor();
  check('Keys, lost tracking and camera alternate in one round without double steps or replacing the pause dialog');
  await context.close();
}

try {
  if (process.env.QA_CAMERA === '1' || process.env.QA_CAMERA_ONLY === '1') await cameraRun();
  if (process.env.QA_CAMERA_ONLY !== '1') {
    await keyboardRun();
    await cameraFallbackRun();
  }
  assert.deepEqual(report.errors, []);
  check('No browser errors across sessions');
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = String(error);
  if (page) await capture('failure').catch(() => undefined);
  throw error;
} finally {
  await writeFile(resolve(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
  console.log(JSON.stringify({ ...report, output }, null, 2));
}
