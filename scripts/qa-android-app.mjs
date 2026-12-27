import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { chromium } from 'playwright';
const root = process.cwd();
const sdk = process.env.ANDROID_HOME ?? (await readFile('.tooling/android-sdk-path.txt', 'utf8')).trim();
const serial = process.env.QA_ANDROID_SERIAL ?? 'emulator-5556';
const adb = (...args) => execFileSync(path.join(sdk, 'platform-tools/adb'), ['-s', serial, ...args], { encoding: 'utf8', timeout: 45000 }).trim();
assert.equal(adb('shell', 'getprop', 'ro.kernel.qemu'), '1', 'This synthetic-camera QA only runs on an emulator');
const output = process.env.QA_OUTPUT ?? '/private/tmp/mg-android-native';
await mkdir(output, { recursive: true });
const report = { status: 'RUNNING', checks: [], errors: [], diagnostics: [], system: adb('shell', 'getprop', 'ro.build.version.release'),
  api: adb('shell', 'getprop', 'ro.build.version.sdk'), webview: adb('shell', 'dumpsys', 'webviewupdate'), humanCamera: 'NOT RUN; emulator camera only' };
let browser, page, cdp;
const check = name => report.checks.push(name);
const action = name => page.locator(`[data-action="${name}"]`);
const panel = () => page.locator('.native-touch-controls');
const capture = async name => {
  const bytes = execFileSync(path.join(sdk, 'platform-tools/adb'), ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 32 * 1024 * 1024 });
  await writeFile(path.join(output, `${name}.png`), bytes);
};
async function press(code, durationOrTarget = 90) {
  const box = await page.locator(`[data-touch-code="${code}"]`).boundingBox(); assert.ok(box);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }] });
  if (typeof durationOrTarget === 'number') await page.waitForTimeout(durationOrTarget);
  else await durationOrTarget.waitFor();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function grantCameraPermission() {
  let allowed = false;
  for (let attempt = 0; attempt < 10 && !allowed; attempt++) {
    try {
      adb('shell', 'uiautomator', 'dump', '/sdcard/mg-permission.xml');
      const xml = adb('shell', 'cat', '/sdcard/mg-permission.xml');
      const node = xml.match(/<node\b[^>]*resource-id="com\.android\.permissioncontroller:id\/permission_allow_foreground_only_button"[^>]*>/)?.[0];
      const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
      if (bounds) { adb('shell', 'input', 'tap', String((+bounds[1] + +bounds[3]) / 2 | 0), String((+bounds[2] + +bounds[4]) / 2 | 0)); allowed = true; }
    } catch {}
    if (!allowed) await page.waitForTimeout(700);
  }
  assert.ok(allowed, 'Expected the real Android CAMERA permission prompt');
  const permissionResume = page.locator('dialog[open] [data-action=resume]');
  if (await permissionResume.isVisible()) await permissionResume.click();
}
async function enter(game) {
  await action('start').click(); await action(game).click();
  await page.waitForFunction(() => document.querySelector('.game-intro-video')?.readyState >= 2);
  await page.locator('dialog[open] [data-action=camera], [data-input-action=camera]').click();
  if (game === 'carrot') await grantCameraPermission();
  await panel().waitFor({ state: 'visible' });
}
async function home() {
  await action('pause').click(); await page.locator('dialog[open] [data-action=home]').click();
  await action('start').waitFor(); assert.ok(await panel().isHidden());
}
try {
  adb('install', '-r', path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk'));
  adb('shell', 'am', 'force-stop', 'com.motiongarden.game');
  adb('shell', 'pm', 'revoke', 'com.motiongarden.game', 'android.permission.CAMERA');
  adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed');
  adb('shell', 'am', 'start', '-n', 'com.motiongarden.game/.MainActivity');
  let pid;
  for (let i = 0; i < 60; i++) {
    try { pid = adb('shell', 'pidof', 'com.motiongarden.game'); } catch { pid = ''; }
    if (pid && adb('shell', 'cat', '/proc/net/unix').includes(`webview_devtools_remote_${pid}`)) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  adb('forward', 'tcp:9224', `localabstract:webview_devtools_remote_${pid}`);
  browser = await chromium.connectOverCDP('http://127.0.0.1:9224', { noDefaults: true });
  page = browser.contexts()[0].pages()[0]; page.setDefaultTimeout(60000);
  cdp = await page.context().newCDPSession(page);
  page.on('pageerror', error => report.errors.push(String(error)));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    if (/XNNPACK|odml\.pa\.googleapis\.com|https:\/\/example\.com/.test(message.text())) report.diagnostics.push(message.text());
    else report.errors.push(message.text());
  });
  await action('start').waitFor();
  assert.equal(page.url(), 'https://localhost/');
  assert.ok(await page.evaluate(() => isSecureContext && window.Capacitor.getPlatform() === 'android'));
  await capture('01-home'); check('Android native HTTPS game opens with the real Capacitor bridge');

  await enter('carrot');
  await press('ArrowDown', page.locator('#game-ui[data-round-state=GRABBED]'));
  await press('ArrowUp', page.locator('#score').filter({ hasText: /1/ }));
  await capture('02-carrot'); await home();
  check('Bundled Carrot video decodes and real touch bend/stand earns one carrot');
  await enter('berry'); const skip = action('skip-practice'); if (await skip.isVisible()) await skip.click();
  await press('KeyA', 650); await press('KeyQ', 450); await capture('03-berry'); await home();
  check('Bundled Berry video, 3D character and touch movement/kick run natively');
  await enter('apple'); await press('ArrowLeft', 650); await press('KeyQ', 450); await capture('04-apple'); await home();
  check('Bundled Apple video, 3D orchard and touch movement/raise run natively');
  await enter('home-game'); await press('KeyQ'); await page.waitForTimeout(350); await press('KeyE');
  await page.waitForFunction(() => Number(document.querySelector('[data-home-distance]')?.textContent) >= 2);
  await press('ArrowRight'); await page.locator('[data-home-lane="1"]').waitFor();
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  adb('shell', 'am', 'start', '-n', 'com.motiongarden.game/.MainActivity');
  await page.locator('dialog[open] [data-action=resume]').waitFor(); assert.ok(await panel().isHidden());
  await page.locator('dialog[open] [data-action=resume]').click(); await capture('05-home-resume'); await home();
  check('Native touch steps/lane shifts and Android background/resume preserve the journey');

  await action('settings').click();
  await page.locator('[name=lowPerformanceMode]').check();
  await page.locator('[name=showPerformanceMetrics]').check(); await page.locator('.game-settings [type=submit]').click();
  await action('start').click(); await action('berry').click(); await page.locator('dialog[open] [data-action=camera]').click();
  await page.waitForFunction(() => document.querySelector('.berry-camera-source')?.srcObject?.getVideoTracks().some(track => track.readyState === 'live'), undefined, { timeout: 90000 });
  await page.evaluate(() => { window.qaAndroidStream = document.querySelector('.berry-camera-source').srcObject; });
  await page.waitForFunction(() => /相機\s+\d+×\d+/.test(document.querySelector('.performance-panel')?.textContent ?? ''), undefined, { timeout: 90000 });
  report.inferenceMetrics = await page.locator('.performance-panel').innerText();
  await capture('06-camera');
  await home();
  assert.ok(await page.evaluate(() => window.qaAndroidStream.getTracks().every(track => track.readyState === 'ended')));
  check('Actual Android CAMERA prompt grants a virtual video stream; bundled model loads and Home releases tracks');
  assert.equal(await page.evaluate(async () => { try { await navigator.mediaDevices.getUserMedia({ audio: true }); return 'allowed'; } catch (error) { return error.name; } }), 'NotAllowedError');
  assert.ok(await page.evaluate(async () => { try { await fetch('https://example.com/'); return false; } catch { return true; } }));
  const cameraGranted = adb('shell', 'dumpsys', 'package', 'com.motiongarden.game');
  assert.ok(!cameraGranted.includes('android.permission.RECORD_AUDIO: granted=true'));
  check('Native microphone and external network requests remain denied');
  assert.deepEqual(report.errors, []); report.status = 'PASS';
} catch (error) { report.status = 'FAIL'; report.failure = String(error); await page?.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {}); throw error; }
finally { await browser?.close(); await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)+'\n'); console.log(JSON.stringify({ status: report.status, checks: report.checks.length, failure: report.failure, output }, null, 2)); }
