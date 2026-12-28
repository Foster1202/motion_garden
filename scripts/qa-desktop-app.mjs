import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import { createRequire } from 'node:module';
const asar = createRequire(import.meta.url)('@electron/asar');

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-mac-app');
await mkdir(output, { recursive: true });
const profile = await realpath(await mkdtemp(path.join(tmpdir(), 'motion-garden-electron-qa-')));
const executable = process.env.QA_APP ?? path.join(root, 'release/mac-arm64/動態花園.app/Contents/MacOS/動態花園');
const { ELECTRON_RUN_AS_NODE, ...environment } = process.env;
const report = { status: 'RUNNING', executable, checks: [], errors: [], warnings: [], diagnostics: [], requests: [],
  camera: 'Chromium virtual camera; real local MediaPipe WASM/model, no human camera capture.', screenshots: [] };
let application;
let page;
const check = (name, detail) => report.checks.push({ name, detail });
const action = name => page.locator(`[data-action="${name}"]`);
const modalAction = name => page.locator(`dialog[open] [data-action="${name}"]`);
async function capture(name) {
  const filename = `${name}.png`;
  await page.screenshot({ path: path.join(output, filename) });
  report.screenshots.push(filename);
}
async function returnHome() {
  await action('pause').click();
  await modalAction('home').click();
  await action('start').waitFor();
}
try {
  const archive = path.resolve(path.dirname(executable), '../Resources/app.asar');
  assert.ok(!asar.listPackage(archive).some(entry => entry.includes('/node_modules/')),
    'The packaged renderer already contains its bundled libraries; runtime node_modules must be excluded');
  check('Package excludes unused runtime node_modules');
  const voices = (await readdir(path.join(root, 'public/assets/audio/voice'))).filter(name => name.endsWith('.wav'));
  assert.equal(voices.length, 45);
  for (const relative of [...voices.map(name => `audio/voice/${name}`),
    'demos/carrot-pull-demo.mp4', 'demos/berry-kick-demo.mp4',
    'demos/apple-harvest-demo.mp4', 'demos/rabbit-home-demo.mp4',
    'fonts/garden-lettering.woff2', 'fonts/chiron-menu.woff2', 'fonts/fredoka-menu.woff2']) {
    const source = await readFile(path.join(root, 'public/assets', relative));
    assert.ok(source.equals(asar.extractFile(archive, `dist/assets/${relative}`)), `Packaged asset mismatch: ${relative}`);
  }
  check('All 45 narration WAVs and four demo videos and menu fonts byte-match the current source assets');
  application = await electron.launch({ executablePath: executable, env: environment, args: [
    `--user-data-dir=${profile}`, '--use-fake-device-for-media-stream',
  ], timeout: 30000 });
  const observed = new WeakSet();
  const observe = window => {
    if (observed.has(window)) return;
    observed.add(window);
    window.on('pageerror', error => report.errors.push(String(error)));
    window.on('console', message => {
      if (message.type() === 'warning') report.warnings.push(message.text());
      if (message.type() === 'error') {
        const text = message.text();
        const blockedExternal = text.includes('Content Security Policy')
          && (text.includes('https://example.com/') || text.includes('https://odml.pa.googleapis.com/v1/log'));
        if (text.includes('XNNPACK') || blockedExternal) report.diagnostics.push(text);
        else report.errors.push(text);
      }
    });
    window.on('request', request => report.requests.push(request.url()));
  };
  application.on('window', observe);
  page = await application.firstWindow();
  observe(page);
  page.setDefaultTimeout(20000);
  await action('start').waitFor();
  assert.equal(new URL(page.url()).protocol, 'garden:');
  const native = await application.evaluate(({ app, BrowserWindow, Menu }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const preferences = window.webContents.getLastWebPreferences();
    return { packaged: app.isPackaged, version: app.getVersion(), name: app.name, userData: app.getPath('userData'),
      sandbox: preferences.sandbox, nodeIntegration: preferences.nodeIntegration, contextIsolation: preferences.contextIsolation,
      menus: Menu.getApplicationMenu().items.map(item => item.label) };
  });
  assert.equal(native.packaged, true);
  assert.equal(native.userData, profile);
  assert.equal(native.nodeIntegration, false);
  assert.equal(native.contextIsolation, true);
  assert.equal(native.sandbox, true);
  assert.equal(await page.evaluate(() => window.isSecureContext && typeof window.require === 'undefined'), true);
  check('Packaged native app opens the local secure game with an isolated renderer', native);
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => ['Garden Lettering', 'Chiron Menu', 'Fredoka Menu']
    .every(family => [...document.fonts].some(font => font.family.replaceAll('"', '') === family && font.status === 'loaded'))));
  check('All three bundled menu fonts load in the offline native app');
  await capture('01-mac-home');

  await action('settings').click();
  assert.ok(await page.locator('#game-settings-title').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await page.locator('[name=carrotDurationSeconds]').evaluate(el => el === document.activeElement));
  assert.equal(await page.locator('[name=carrotDurationSeconds]').inputValue(), '120');
  await page.locator('[name=carrotDurationSeconds]').selectOption('90');
  check('Settings focuses its heading and preserves keyboard field order');
  await page.locator('[name=showPerformanceMetrics]').check();
  await page.locator('.game-settings [type=submit]').click();
  await page.reload();
  await action('settings').click();
  assert.equal(await page.locator('[name=showPerformanceMetrics]').isChecked(), true);
  assert.equal(await page.locator('[name=carrotDurationSeconds]').inputValue(), '90');
  await page.locator('.game-settings').getByRole('button', { name: '取消', exact: true }).click();
  check('Settings persist across a packaged-app page reload');

  const duration = await page.evaluate(async () => {
    const audio = new Audio('/assets/audio/click.wav');
    return await new Promise(resolve => {
      audio.onloadedmetadata = () => resolve(audio.duration);
      audio.onerror = () => resolve(null);
      audio.load();
    });
  });
  assert.ok(duration > .1);
  check('Bundled audio decodes locally', duration);
  for (const game of ['carrot', 'berry', 'apple', 'home-game']) {
    await action('start').click();
    if (game === 'carrot') assert.match(await action(game).innerText(), /90 秒/);
    await action(game).click();
    {
      await page.waitForFunction(() => document.querySelector('.game-intro-video')?.readyState >= 2);
      check(`${game} bundled introduction video decodes locally`);
    }
    if (game === 'carrot') {
      await page.locator('[data-input-action=camera]').click();
      await page.keyboard.down('ArrowDown');
      await page.locator('#game-ui[data-round-state=GRABBED]').waitFor();
      await page.keyboard.up('ArrowDown');
      await page.keyboard.down('ArrowUp');
      await page.locator('#score').filter({ hasText: /^1$/ }).waitFor();
      await page.keyboard.up('ArrowUp');
      await page.locator('[data-carrot-time]').filter({ hasText: /^01:[0-2]\d$/ }).waitFor({ timeout: 5000 });
      check('Carrot harvest scores one and the selected 90-second timer counts down');
    } else await modalAction('camera').click();
    if (game === 'berry') {
      const skip = page.locator('[data-action=skip-practice]');
      if (await skip.isVisible()) await skip.click();
    }
    await page.waitForTimeout(1200);
    if (game === 'home-game') {
      await page.keyboard.press('q'); await page.waitForTimeout(350); await page.keyboard.press('e');
      await page.waitForFunction(() => Number(document.querySelector('[data-home-distance]')?.textContent) >= 2);
    } else if (game === 'apple' || game === 'berry') {
      await page.keyboard.down('a'); await page.waitForTimeout(500); await page.keyboard.up('a');
      await page.keyboard.down('q'); await page.waitForTimeout(350); await page.keyboard.up('q');
    }
    await capture(`02-game-${game}`);
    await returnHome();
    check(`${game} opens in the packaged app, accepts keyboard input and returns Home`);
  }

  await action('start').click(); await action('berry').click(); await modalAction('camera').click();
  await page.locator('.berry-camera-source').waitFor({ state: 'attached' });
  await page.waitForFunction(() => {
    const text = document.querySelector('.performance-panel')?.textContent ?? '';
    return /Pose \d+\.\d+ FPS/.test(text);
  }, undefined, { timeout: 45000 });
  const camera = await page.locator('.berry-camera-source').evaluate(video => ({
    width: video.videoWidth, height: video.videoHeight,
    tracks: video.srcObject.getTracks().map(track => track.readyState),
  }));
  assert.ok(camera.width > 0 && camera.height > 0);
  assert.deepEqual(camera.tracks, ['live']);
  await capture('03-local-camera-model');
  check('Real bundled MediaPipe starts inference on a virtual camera through the native permission gate', camera);
  await page.evaluate(() => { window.qaCameraStream = document.querySelector('.berry-camera-source').srcObject; });
  await returnHome();
  assert.deepEqual(await page.evaluate(() => window.qaCameraStream.getTracks().map(track => track.readyState)), ['ended']);
  check('Leaving the camera game ends capture tracks');

  const mic = await page.evaluate(async () => {
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.getTracks().forEach(track => track.stop()); return 'allowed'; }
    catch (error) { return error.name; }
  });
  assert.equal(mic, 'NotAllowedError');
  check('Microphone access is denied');
  const offline = await page.evaluate(async () => {
    try { await fetch('https://example.com/'); return false; } catch { return true; }
  });
  assert.equal(offline, true);
  report.requests = [...new Set([...report.requests, ...await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name))])];
  assert.ok(!report.requests.some(url => /^https?:/.test(url) && !url.startsWith('https://example.com/')));
  assert.ok(report.requests.some(url => url.endsWith('.wasm')));
  assert.ok(report.requests.some(url => url.endsWith('.task')));
  assert.ok(report.requests.some(url => url.endsWith('rabbit_rounded.glb')));
  assert.ok(report.requests.some(url => url.endsWith('rabbit_berry_rounded.glb')));
  check('All game/model/media loads stay local and external fetch is blocked');
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(true));
  await page.waitForTimeout(1000);
  assert.equal(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()), true);
  await capture('04-fullscreen');
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(false));
  await page.waitForTimeout(900);
  check('Native fullscreen enters and exits');
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.failure = String(error);
  if (page) await capture('failure').catch(() => {});
  throw error;
} finally {
  await application?.close();
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)+'\n');
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, failure: report.failure, output }, null, 2));
}
