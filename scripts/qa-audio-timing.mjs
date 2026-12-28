import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5186/';
const output = resolve(process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-audio-timing');
const report = {
  status: 'RUNNING', url, checks: [], errors: [],
  limitations: 'Desktop Chrome and synthetic main-thread load; no physical Android audio-output or listening validation.',
};
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
page.on('pageerror', error => report.errors.push(String(error)));
try {
  report.browser = browser.version();
  await page.goto(url);
  await page.locator('[data-action=start]').click();
  await page.evaluate(async () => {
    const { game } = await import('/src/main.ts');
    for (let attempt = 0; attempt < 100 && !game.scene.getScene('Menu')?.audio; attempt++) {
      await new Promise(done => setTimeout(done, 50));
    }
    game.scene.getScene('Menu')?.audio.pause();
    const { AudioManager } = await import('/src/game/systems/AudioManager.ts');
    const audio = new AudioManager();
    window.__audioTiming = { audio };
    await audio.preload();
    await audio.registerBgm('garden', '/assets/audio/bgm/garden-morning.flac');
    await audio.unlock();
    audio.playBgm('garden');
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await page.evaluate(() => window.__audioTiming.audio.snapshot().active.bgm === 1)) break;
    await page.waitForTimeout(50);
  }
  const initial = await page.evaluate(() => window.__audioTiming.audio.snapshot());
  assert.equal(initial.active.bgm, 1);
  assert.equal(initial.bgmPlaybackRate, 1);
  report.initial = initial;

  report.samples = await page.evaluate(async () => {
    const { audio } = window.__audioTiming;
    const context = audio.context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    audio.master.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const measure = async busyMs => {
      const start = { wall: performance.now(), audio: context.currentTime, output: context.getOutputTimestamp?.() };
      let peak = 0;
      let blocks = 0;
      while (performance.now() - start.wall < 3000) {
        const until = performance.now() + busyMs;
        while (performance.now() < until) { /* Simulate synchronous camera work. */ }
        analyser.getFloatTimeDomainData(samples);
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        blocks++;
        await new Promise(done => setTimeout(done, busyMs ? 20 : 100));
      }
      const output = context.getOutputTimestamp?.();
      return {
        busyMs, blocks, peak,
        wallSeconds: (performance.now() - start.wall) / 1000,
        audioSeconds: context.currentTime - start.audio,
        outputSeconds: output?.contextTime && start.output?.contextTime
          ? output.contextTime - start.output.contextTime : undefined,
        snapshot: audio.snapshot(),
      };
    };
    const results = [await measure(0), await measure(80)];
    analyser.disconnect();
    return results;
  });
  for (const sample of report.samples) {
    assert.ok(Math.abs(sample.audioSeconds - sample.wallSeconds) < .15,
      `Audio clock drift: ${JSON.stringify(sample)}`);
    if (sample.outputSeconds !== undefined) {
      assert.ok(Math.abs(sample.outputSeconds - sample.wallSeconds) < .2, 'Output clock continues during load');
    }
    assert.ok(sample.peak > .001, 'The supplied BGM produces nonzero native PCM');
    assert.equal(sample.snapshot.bgmStarts, 1);
    assert.equal(sample.snapshot.bgmInterruptions, 0);
    assert.equal(sample.snapshot.bgmPlaybackRate, 1);
    report.checks.push({ name: sample.busyMs ? '80ms main-thread stalls preserve native music speed' : 'Baseline music clock and output', result: 'PASS' });
  }

  report.trackingChurn = await page.evaluate(async () => {
    const audio = window.__audioTiming.audio;
    const before = audio.snapshot();
    for (let interruption = 0; interruption < 5; interruption++) {
      audio.playSfx('grab');
      audio.stopTransientAudio();
      await new Promise(done => setTimeout(done, 100));
    }
    return { before, after: audio.snapshot() };
  });
  assert.equal(report.trackingChurn.after.bgmStarts, 1);
  assert.equal(report.trackingChurn.after.bgmInterruptions, 0);
  assert.ok(report.trackingChurn.after.bgmPosition - report.trackingChurn.before.bgmPosition > .4);
  assert.equal(report.trackingChurn.after.active.sfx, 0);
  report.checks.push({ name: 'Repeated tracking waits preserve continuous music while cancelling effects', result: 'PASS' });

  report.pause = await page.evaluate(async () => {
    const audio = window.__audioTiming.audio;
    audio.pause();
    const before = audio.snapshot();
    await new Promise(done => setTimeout(done, 300));
    const after = audio.snapshot();
    audio.resume();
    await new Promise(done => setTimeout(done, 100));
    return { before, after, resumed: audio.snapshot() };
  });
  assert.equal(report.pause.before.bgmPosition, report.pause.after.bgmPosition);
  assert.equal(report.pause.resumed.bgmStarts, 2);
  assert.equal(report.pause.resumed.bgmInterruptions, 1);
  assert.ok(report.pause.resumed.bgmPosition > report.pause.after.bgmPosition);
  report.checks.push({ name: 'Tracking-style pauses stop the music playhead without changing playback rate', result: 'PASS' });
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await page.evaluate(() => window.__audioTiming?.audio.destroy()).catch(() => {});
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report, null, 2));
