import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const production = process.env.QA_PRODUCTION === '1';
const lowPerformance = process.env.QA_LOW_PERFORMANCE === '1';
const frontal = process.env.QA_FRONTAL_ONLY === '1';
const base = process.env.QA_URL ?? (production ? 'http://127.0.0.1:5179/' : 'http://127.0.0.1:5178/');
const output = process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-4d2-qa';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
const report = {
  status: 'RUNNING', browser: browser.version(), url: base,
  browserPlugin: 'Browser plugin not available; installed Chrome through Playwright',
  input: 'Virtual camera with deterministic Landmarker output through the existing PoseEstimator scheduler, classifier, mocap and CarrotRound.',
  humanWebcamQA: 'NOT VERIFIED',
  lowPerformance, checks: [], screenshots: [], rounds: [], resources: [], errors: [], expectedDiagnostics: [], warnings: [], requests: [],
};
const expectedFailureUrls = new Set();
page.on('pageerror', error => report.errors.push(String(error)));
page.on('console', message => {
  if (message.type() === 'error') {
    const detail = { message: message.text(), url: message.location().url };
    const engineInfo = detail.url.endsWith('/mediapipe/wasm/vision_wasm_internal.js')
      && detail.message === 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.';
    if (engineInfo || (detail.message.includes('net::ERR_FAILED') && expectedFailureUrls.has(detail.url))) {
      report.expectedDiagnostics.push(detail);
    } else report.errors.push(detail);
  }
  if (message.type() === 'warning') report.warnings.push(message.text());
});
page.on('request', request => {
  if (/\.glb(?:\?|$)/.test(request.url())) report.requests.push(request.url());
});
const check = (name, detail) => report.checks.push({ name, result: 'PASS', detail });
const snapshot = () => page.evaluate(async () =>
  (await import('/src/main.ts')).game.scene.getScene('CarrotPull').getDebugSnapshot());
const fixture = value => page.evaluate(value => Object.assign(window.__carrotGameFixture, value), value);
async function waitSnapshot(predicate, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await snapshot();
    if (predicate(last)) return last;
    await page.waitForTimeout(30);
  }
  throw new Error(`Gameplay snapshot timeout ${JSON.stringify(last)}`);
}
async function capture(name) {
  await page.screenshot({ path: `${output}/${name}.png` });
  report.screenshots.push(`${name}.png`);
}
async function enter(search = '?carrotGameDebug=1', duration) {
  await page.goto(`${base}${search}`);
  if (lowPerformance || duration) {
    await page.locator('[data-action=settings]').click();
    if (duration) await page.locator('[name=carrotDurationSeconds]').selectOption(String(duration));
    if (lowPerformance) {
      await page.locator('[name=lowPerformanceMode]').check();
      await page.locator('[name=showPerformanceMetrics]').check();
    }
    await page.locator('.game-settings [type=submit]').click();
  }
  await page.locator('[data-action=start]').click();
  await page.locator('[data-action=carrot]').click();
}

async function expireRound() {
  await page.evaluate(async () => {
    const scene = (await import('/src/main.ts')).game.scene.getScene('CarrotPull');
    scene.model.remainingMs = 100;
  });
  const result = await waitSnapshot(value => value.state === 'COMPLETE');
  assert.equal(result.remainingMs, 0);
  assert.equal(await page.locator('[data-carrot-time]').textContent(), '00:00');
  assert.equal(await page.locator('[data-carrot-result]').textContent(), String(result.score));
  assert.equal(await page.locator('[data-carrot-duration]').textContent(), result.durationMs / 1000 + ' 秒');
  return result;
}

async function denyCamera() {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
}
async function installFixture(compiled = false) {
  await page.evaluate(async compiled => {
    const PoseEstimator = compiled ? undefined : (await import('/src/game/vision/PoseEstimator.ts')).PoseEstimator;
    window.__carrotGameFixture = { left: 0, right: 0, knee: 170, lean: 0, shift: 0,
      lost: true, leftHidden: false, forward: false, leftForward: false, rightForward: false,
      leftElbow: 0, rightElbow: 0, wristsHidden: false, wristsMissing: false };
    window.__carrotGameStats = { models: 0, inferences: 0, closed: 0, streams: 0, timestamps: [] };
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async options => {
      const stream = await getMedia(options);
      window.__carrotGameStream = stream;
      window.__carrotGameStats.streams++;
      return stream;
    };
    window.__createCarrotGameLandmarker = async () => {
      window.__carrotGameStats.models++;
      return {
        close() { window.__carrotGameStats.closed++; },
        detectForVideo(video, timestamp) {
          const value = window.__carrotGameFixture;
          const stats = window.__carrotGameStats;
          stats.inferences++;
          stats.timestamps.push(timestamp);
          if (value.lost) return { landmarks: [] };
          const width = video.videoWidth;
          const height = video.videoHeight;
          const center = width * (.5 + value.shift);
          const hipDrop = value.partialHipMotion ? (170 - value.knee) * .0013 : 0;
          const shoulderY = height * (.28 + hipDrop);
          const hipY = height * (.52 + hipDrop);
          const lean = Math.tan(value.lean * Math.PI / 180) * (hipY - shoulderY);
          const point = (x, y, visibility = .99) =>
            ({ x: x / width, y: y / height, z: 0, visibility, presence: .99 });
          const points = Array.from({ length: 33 }, () => point(center, height * .5));
          for (const [shoulder, elbow, wrist, hip, knee, ankle, sign, angle] of [
            [11, 13, 15, 23, 25, 27, 1, value.left],
            [12, 14, 16, 24, 26, 28, -1, value.right],
          ]) {
            const x = center + sign * height * .12;
            const armRadians = angle * Math.PI / 180;
            const kneeRadians = (180 - (value.frontFacing ? 170 : value.knee)) * Math.PI / 180;
            const bendRadians = (shoulder === 11 ? value.leftElbow : value.rightElbow) * Math.PI / 180;
            const forward = value.forward || (shoulder === 11 ? value.leftForward : value.rightForward);
            points[shoulder] = point(x + lean, shoulderY);
            points[elbow] = point(x + lean + sign * Math.sin(armRadians) * height * .13,
              shoulderY + Math.cos(armRadians) * height * .13);
            points[wrist] = point(points[elbow].x * width + sign * Math.sin(armRadians + bendRadians) * height * .12,
              points[elbow].y * height + Math.cos(armRadians + bendRadians) * height * .12);
            if (forward) {
              points[elbow] = { ...point(x + lean, shoulderY + Math.cos(armRadians) * height * .13),
                z: -Math.sin(armRadians) * height * .13 / width };
              points[wrist] = { ...point(x + lean, points[elbow].y * height + Math.cos(armRadians + bendRadians) * height * .12),
                z: points[elbow].z - Math.sin(armRadians + bendRadians) * height * .12 / width };
            }
            points[hip] = point(x, hipY);
            points[knee] = point(x, height * .69);
            points[ankle] = point(x + Math.sin(kneeRadians) * height * .17,
              height * .69 + Math.cos(kneeRadians) * height * .17);
          }
          if (value.headCropped) for (let index = 0; index < 11; index++) points[index] = point(center, -height * .1);
          if (value.armsCropped) for (const index of [13, 14, 15, 16]) points[index] = point(center, height * 1.1);
          if (value.anklesCropped) for (const index of [27, 28]) points[index] = point(center, height * 1.1);
          if (value.kneesHidden) for (const index of [25, 26]) points[index].visibility = .1;
          if (value.leftHidden) for (const index of [13, 15]) points[index].visibility = .1;
          if (value.wristsHidden) for (const index of [15, 16]) points[index].visibility = .1;
          if (value.wristsMissing) for (const index of [15, 16]) points[index] = undefined;
          return { landmarks: [points] };
        },
      };
    };
    if (PoseEstimator) {
      const initialize = PoseEstimator.prototype.initialize;
      PoseEstimator.prototype.initialize = function () {
        this.options.createLandmarker = window.__createCarrotGameLandmarker;
        return initialize.call(this);
      };
    }
  }, compiled);
}

async function waitForCountdown(interrupt = false) {
  const countdown = page.locator('.camera-countdown:not([hidden])');
  if (interrupt) {
    await countdown.filter({ hasText: '2' }).waitFor();
    await fixture({ lost: true });
    await countdown.waitFor({ state: 'hidden' });
    await waitSnapshot(value => value.input.suspended);
    await fixture({ lost: false });
  }
  for (const digit of ['3', '2', '1']) {
    await countdown.filter({ hasText: digit }).waitFor();
    assert.equal(await page.locator('#game-ui').getAttribute('data-round-state'), 'READY');
    if (!production) {
      const before = await snapshot();
      assert.equal(before.remainingMs, before.durationMs);
      assert.equal(before.clockStarted, false);
    }
    if (interrupt && digit === '3') {
      await capture('countdown-restarted');
      await fixture({ knee: 149 });
    }
  }
  if (interrupt) {
    assert.equal((await snapshot()).progress, 0);
    await fixture({ knee: 170 });
    check('Tracking loss restarts the countdown and early bending cannot advance the round');
  }
  await countdown.waitFor({ state: 'hidden' });
}

async function checkCameraReleased() {
  assert.equal(await page.evaluate(() => window.__carrotGameStream.getTracks().every(track => track.readyState === 'ended')), true);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.closed), 1);
  assert.equal(await page.locator('.pose-preview').count(), 0);
  check('The results screen has already released the stream, inference model and camera preview');
}

async function calibrationProfile() {
  return page.evaluate(async () =>
    (await import('/src/main.ts')).game.scene.getScene('CarrotPull').motion.active.getCalibration());
}
async function startStanding() {
  await fixture({ lost: false, knee: 170 });
  assert.equal(await page.locator('[data-input-action=keyboard],[data-input-action=recalibrate],.calibration-panel').count(), 0);
  await waitSnapshot(value => value.rabbit3d.mocap?.trackingState === 'tracking' && value.input.ready);
  await waitForCountdown();
  const profile = await calibrationProfile();
  assert.equal(profile.standingThreshold, 160);
  assert.equal(profile.bendingThreshold, 150);
  assert.equal(profile.timestamp, 0);
  return profile;
}
async function resourceSnapshot() {
  return page.evaluate(async () => {
    const { game } = await import('/src/main.ts');
    const scene = game.scene.getScene('CarrotPull');
    const preview = scene.rabbit3d;
    let carrotModels = 0;
    preview.overlay?.scene.traverse(object => { if (object.name === 'Carrot3D') carrotModels++; });
    return { stats: { ...window.__carrotGameStats, timestamps: undefined },
      carrotModels, legacyCharacter: 'rabbit' in scene, legacyPlant: 'carrot' in scene,
      platformLoaded: scene.textures.exists('carrot-pull-platform'),
      oldAtlases: game.textures.getTextureKeys().filter(key => ['rabbit_pull', 'rabbit_grab', 'rabbit_return'].includes(key)),
      textures: game.textures.getTextureKeys().filter(key => key.startsWith('rabbit-three-')),
      geometries: preview.overlay?.renderer.info.memory.geometries,
      gpuTextures: preview.overlay?.renderer.info.memory.textures,
      canvasCount: document.querySelectorAll('#phaser-stage canvas').length };
  });
}
async function pauseAndResume(label) {
  await page.locator('[data-action=pause]').click();
  const before = await snapshot();
  const inferences = await page.evaluate(() => window.__carrotGameStats.inferences);
  await page.waitForTimeout(350);
  const after = await snapshot();
  assert.equal(after.rabbit3d.renderedFrames, before.rabbit3d.renderedFrames, label);
  assert.equal(after.state, before.state, label);
  assert.equal(after.progress, before.progress, label);
  assert.equal(after.score, before.score, label);
  assert.equal(after.remainingMs, before.remainingMs, label);
  assert.deepEqual(after.rabbit3d.gameplay, before.rabbit3d.gameplay, label);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.inferences), inferences, label);
  await page.locator('[data-action=resume]').click();
  await waitSnapshot(value => !value.paused && value.input.ready && !value.input.suspended);
  check(`Pause preserves ${label} and resumes its original state`);
}
async function pauseDuringTrackingLoss() {
  await fixture({ lost: true });
  const lost = await waitSnapshot(value => value.trackingSuspended && value.audio.active.bgm > 0);
  await page.locator('[data-action=pause]').click();
  assert.equal((await snapshot()).audio.paused, true);
  await page.locator('[data-action=resume]').click();
  const resumed = await waitSnapshot(value => !value.paused && value.trackingSuspended);
  assert.equal(resumed.audio.paused, false);
  await waitSnapshot(value => value.audio.active.bgm > 0);
  assert.equal((await snapshot()).remainingMs, lost.remainingMs);
  await fixture({ lost: false });
  const recovered = await waitSnapshot(value => !value.trackingSuspended && value.remainingMs < lost.remainingMs);
  assert.equal(recovered.audio.paused, false);
  check('Resume restores music during tracking loss and timer only after recovery');
}
async function lossAndRecovery(label) {
  await fixture({ lost: true });
  await waitSnapshot(value => value.input.suspended);
  const before = await snapshot();
  await page.waitForTimeout(700);
  const after = await snapshot();
  assert.equal(after.state, before.state, label);
  assert.equal(after.progress, before.progress, label);
  assert.equal(after.score, before.score, label);
  assert.equal(after.remainingMs, before.remainingMs, label);
  assert.equal(after.rabbit3d.gameplay.phase, before.rabbit3d.gameplay.phase, label);
  assert.equal(after.rabbit3d.gameplay.pullProgress, before.rabbit3d.gameplay.pullProgress, label);
  assert.equal(after.rabbit3d.gameplay.transferElapsed, before.rabbit3d.gameplay.transferElapsed, label);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await fixture({ lost: false });
  await waitSnapshot(value => value.input.ready && !value.input.suspended);
  check(`Tracking loss freezes ${label} without a modal and reliable recovery resumes`);
}
async function beginRoundCapture(targetScore) {
  await page.evaluate(async targetScore => {
    const { game } = await import('/src/main.ts');
    const scene = game.scene.getScene('CarrotPull');
    const canvas = document.createElement('canvas');
    canvas.width = 800; canvas.height = 486;
    const context = canvas.getContext('2d');
    window.__carrotGameFrames = [];
    let ticks = 0;
    let completedTicks = 0;
    window.__carrotGameFrameListener = () => {
      ticks++;
      if (ticks % 6 !== 0) return;
      const state = scene.getDebugSnapshot();
      context.fillStyle = '#f5f3e9'; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(game.canvas, 0, 36, 800, 450);
      context.fillStyle = '#294d3a'; context.font = '18px sans-serif';
      context.fillText(`${state.state} / ${state.rabbit3d.gameplay.phase} / Score ${state.score}`, 14, 25);
      window.__carrotGameFrames.push({ image: canvas.toDataURL('image/png'), state: state.state,
        phase: state.rabbit3d.gameplay.phase, score: state.score, atMs: performance.now(),
        pullProgress: state.rabbit3d.gameplay.pullProgress,
        error: state.rabbit3d.gameplay.attachmentError });
      if (state.score >= targetScore) completedTicks++;
      if (completedTicks >= 8 || window.__carrotGameFrames.length >= 100) {
        game.events.off('postrender', window.__carrotGameFrameListener);
        delete window.__carrotGameFrameListener;
      }
    };
    game.events.on('postrender', window.__carrotGameFrameListener);
  }, targetScore);
}
async function saveRoundCapture() {
  const frames = await page.evaluate(async () => {
    const { game } = await import('/src/main.ts');
    if (window.__carrotGameFrameListener) game.events.off('postrender', window.__carrotGameFrameListener);
    delete window.__carrotGameFrameListener;
    return window.__carrotGameFrames;
  });
  assert.ok(frames.length >= 20, `Full-round frame count ${frames.length}`);
  const directory = `${output}/full-round-frames`;
  await mkdir(directory, { recursive: true });
  for (let index = 0; index < frames.length; index++) {
    await writeFile(`${directory}/frame-${String(index).padStart(3, '0')}.png`,
      Buffer.from(frames[index].image.split(',')[1], 'base64'));
  }
  const gif = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '10', '-i', `${directory}/frame-%03d.png`,
    '-vf', 'split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse', '-loop', '0', `${output}/full-round.gif`], { encoding: 'utf8' });
  assert.equal(gif.status, 0, String(gif.error ?? gif.stderr));
  const firstPull = frames.find(frame => frame.pullProgress > .01);
  const fullyPulled = frames.find(frame => frame.pullProgress >= .99);
  report.visualSequence = { frames: frames.length, seconds: frames.length / 10,
    observedPullSeconds: firstPull && fullyPulled ? (fullyPulled.atMs - firstPull.atMs) / 1000 : null,
    states: [...new Set(frames.map(frame => frame.state))],
    phases: [...new Set(frames.map(frame => frame.phase))],
    kind: 'Actual Phaser postrender frames during a synthetic-camera round, observational state caption',
    path: 'full-round.gif' };
  check('A continuous camera-driven full-round GIF records actual rendering', report.visualSequence);
}

const quaternionDegrees = (first, second) => {
  const dot = Math.abs(first.reduce((sum, value, index) => sum + value * second[index], 0));
  const norm = Math.hypot(...first) * Math.hypot(...second);
  return 2 * Math.acos(Math.min(1, dot / norm)) * 180 / Math.PI;
};
async function shoulderArmChecks() {
  await fixture({ lost: false, knee: 170, left: 0, right: 0, lean: 0, shift: 0,
    forward: false, leftForward: false, rightForward: false, leftElbow: 0, rightElbow: 0,
    wristsHidden: false, wristsMissing: false, leftHidden: false });
  await page.waitForTimeout(800);
  const rest = await snapshot();
  assert.equal(rest.rabbit3d.armControl, 'shoulder');
  report.armRestQuaternions = Object.fromEntries(['L', 'R'].map(side => [side, rest.rabbit3d.quaternions[`forearm.${side}`]]));
  await capture('carrot-rest-game');
  const mirror = await page.locator('.pose-preview canvas').evaluate(canvas => getComputedStyle(canvas).transform);
  assert.match(mirror, /^matrix\(-1,/);
  const cases = [
    { name: 'anatomical-left', left: 60, right: 0 },
    { name: 'anatomical-right', left: 0, right: 60 },
    { name: 'both-shoulders', left: 75, right: 75 },
    { name: 'lower-both', left: 0, right: 0 },
    { name: 'left-forward', left: 60, right: 0, leftForward: true },
    { name: 'right-forward', left: 0, right: 60, rightForward: true },
    { name: 'lower-after-forward', left: 0, right: 0 },
    { name: 'shoulder-only-reference', left: 45, right: 30 },
    { name: 'elbow-only-change', left: 45, right: 30, leftElbow: 100, rightElbow: 90 },
    { name: 'hidden-wrists', left: 45, right: 30, leftElbow: 100, rightElbow: 90, wristsHidden: true },
    { name: 'missing-wrists', left: 45, right: 30, wristsMissing: true },
  ];
  report.armCases = [];
  let previous = { left: 0, right: 0 };
  let shoulderReference;
  for (const value of cases) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(value.left - previous.left), Math.abs(value.right - previous.right)) / 25));
    for (let index = 1; index <= steps; index++) {
      await fixture({ left: previous.left + (value.left - previous.left) * index / steps,
        right: previous.right + (value.right - previous.right) * index / steps,
        forward: false, leftForward: value.leftForward ?? false, rightForward: value.rightForward ?? false,
        leftElbow: value.leftElbow ?? 0, rightElbow: value.rightElbow ?? 0,
        wristsHidden: value.wristsHidden ?? false, wristsMissing: value.wristsMissing ?? false });
      await page.waitForTimeout(100);
    }
    previous = value;
    await page.waitForTimeout(750);
    const actual = await snapshot();
    assert.equal(actual.rabbit3d.mocap.trackingState, 'tracking', value.name);
    assert.equal(actual.state, 'READY', value.name);
    assert.equal(actual.score, 0, value.name);
    const measured = {};
    for (const [side, requested] of [['L', value.left], ['R', value.right]]) {
      measured[side] = quaternionDegrees(rest.rabbit3d.quaternions[`upper_arm.${side}`], actual.rabbit3d.quaternions[`upper_arm.${side}`]);
      assert.ok(Math.abs(measured[side] - requested) < 3, `${value.name} anatomical ${side}: ${measured[side]} vs ${requested}`);
      const elbow = quaternionDegrees(rest.rabbit3d.quaternions[`forearm.${side}`], actual.rabbit3d.quaternions[`forearm.${side}`]);
      assert.ok(elbow < 1e-4, `${value.name} forearm.${side} must retain Rest, actual ${elbow}`);
      measured[`elbow${side}`] = elbow;
    }
    const handPositions = Object.fromEntries(['L', 'R'].map(side => {
      const position = actual.rabbit3d.finalWorldBonePositions[`hand.${side}`];
      assert.ok(position.every(Number.isFinite));
      const logical = { x: 894 + position[0] * actual.rabbit3d.pixelsPerUnit,
        y: 681 - position[1] * actual.rabbit3d.pixelsPerUnit };
      const viewport = actual.rabbit3d.viewport;
      assert.ok(logical.x >= viewport.x && logical.x <= viewport.x + viewport.width
        && logical.y >= viewport.y && logical.y <= viewport.y + viewport.height, `${value.name} ${side} hand is clipped`);
      return [side, { world: position, logical }];
    }));
    if (value.leftForward) {
      assert.ok(handPositions.L.world[2] > rest.rabbit3d.finalWorldBonePositions['hand.L'][2] + .05, 'Left hand moves forward');
      assert.ok(actual.rabbit3d.mocap.smoothed.leftArmPlane > 75, 'Left forward plane');
    }
    if (value.rightForward) {
      assert.ok(handPositions.R.world[2] > rest.rabbit3d.finalWorldBonePositions['hand.R'][2] + .05, 'Right hand moves forward');
      assert.ok(actual.rabbit3d.mocap.smoothed.rightArmPlane > 75, 'Right forward plane');
    }
    if (value.name === 'shoulder-only-reference') shoulderReference = actual;
    if (['elbow-only-change', 'hidden-wrists', 'missing-wrists'].includes(value.name)) {
      for (const side of ['L', 'R']) assert.ok(quaternionDegrees(shoulderReference.rabbit3d.quaternions[`upper_arm.${side}`],
        actual.rabbit3d.quaternions[`upper_arm.${side}`]) < .1, `${value.name} wrist must not move ${side} shoulder`);
    }
    report.armCases.push({ requested: value, measured, handPositions, raw: actual.rabbit3d.mocap.raw,
      mapped: actual.rabbit3d.mocap.mapped, armControl: actual.rabbit3d.armControl });
    if (['anatomical-left', 'anatomical-right', 'both-shoulders', 'left-forward'].includes(value.name)) await capture(value.name);
  }
  await fixture({ left: 0, right: 0, leftForward: false, rightForward: false, leftElbow: 0, rightElbow: 0,
    wristsHidden: false, wristsMissing: false });
  await page.waitForTimeout(800);
  check('Anatomical shoulders independently follow shoulder-to-elbow side/forward motion; wrist-only changes and missing wrists leave both elbow joints at Rest',
    { cases: report.armCases, mirroredPreviewTransform: mirror });
}

async function measurePerformance() {
  const before = await snapshot();
  const started = performance.now();
  const samples = [];
  const inferenceBefore = await page.evaluate(() => window.__carrotGameStats.inferences);
  for (let index = 0; index < 60; index++) {
    await page.waitForTimeout(50);
    const value = await snapshot();
    samples.push({ threeFps: value.rabbit3d.fps, mediaPipeFps: value.rabbit3d.mocap.mediaPipeFps,
      ikMs: value.rabbit3d.ik.solverTimeMs, grabError: value.rabbit3d.gameplay.attachmentError,
      gameplayMs: value.rabbit3d.gameplay.updateMs });
  }
  const after = await snapshot();
  const elapsedMs = performance.now() - started;
  const inferenceAfter = await page.evaluate(() => window.__carrotGameStats.inferences);
  const summary = key => {
    const values = samples.map(sample => sample[key]).filter(Number.isFinite).sort((a, b) => a - b);
    return values.length ? { samples: values.length, mean: values.reduce((sum, value) => sum + value, 0) / values.length,
      p95: values[Math.floor((values.length - 1) * .95)], maximum: values.at(-1) } : null;
  };
  report.performance = { elapsedMs,
    observedRenderFps: (after.rabbit3d.renderedFrames - before.rabbit3d.renderedFrames) * 1000 / elapsedMs,
    observedInferenceFps: (inferenceAfter - inferenceBefore) * 1000 / elapsedMs,
    threeFps: summary('threeFps'), mediaPipeFps: summary('mediaPipeFps'), ikMs: summary('ikMs'), gameplayMs: summary('gameplayMs'),
    inferenceKind: 'Synthetic model output through the existing real camera and PoseEstimator scheduler',
    viewport: after.rabbit3d.viewport };
  if (lowPerformance) {
    assert.ok(report.performance.observedRenderFps >= 20 && report.performance.observedRenderFps <= 32, JSON.stringify(report.performance));
    assert.ok(report.performance.observedInferenceFps >= 8 && report.performance.observedInferenceFps <= 10.7, JSON.stringify(report.performance));
  } else {
    assert.ok(report.performance.observedRenderFps > 35);
  }
  check('The real game render clock and shared inference scheduler remain live', report.performance);
}
async function visualFacts() {
  return page.evaluate(async () => {
    const scene = (await import('/src/main.ts')).game.scene.getScene('CarrotPull');
    const preview = scene.rabbit3d;
    const overlay = preview.overlay;
    const gameplay = preview.snapshot().gameplay;
    overlay.renderer.render(overlay.scene, overlay.camera);
    const canvas = document.createElement('canvas');
    canvas.width = overlay.viewport.width; canvas.height = overlay.viewport.height;
    const context = canvas.getContext('2d');
    context.drawImage(overlay.renderer.domElement, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const soilRow = 681 - gameplay.soilWorldY * overlay.rabbit.pixelsPerUnit - overlay.viewport.y;
    let orangePixels = 0;
    let orangeBelowSoil = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, green, blue, alpha] = pixels.subarray(index, index + 4);
      if (alpha < 100 || red < 130 || green < 35 || green > 190 || blue > 80 || red < green * 1.25) continue;
      orangePixels++;
      if (Math.floor(index / 4 / canvas.width) > soilRow + 2) orangeBelowSoil++;
    }
    const materials = [];
    preview.carrot.model.traverse(object => {
      if (!object.isMesh) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.push({ name: material.name, planes: material.clippingPlanes?.map(plane =>
          ({ normal: plane.normal.toArray(), constant: plane.constant })) ?? [] });
      }
    });
    return { soilRow, orangePixels, orangeBelowSoil, localClipping: overlay.renderer.localClippingEnabled,
      materials, gameplay,
      environment: preview.snapshot().environment,
      dataRenderMode: document.querySelector('#game-ui').dataset.carrotRender };
  });
}

async function waitDom(predicate, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await page.evaluate(() => ({
      renderMode: document.querySelector('#game-ui')?.dataset.carrotRender,
      state: document.querySelector('#game-ui')?.dataset.roundState,
      score: document.querySelector('#score')?.textContent,
      time: document.querySelector('[data-carrot-time]')?.textContent,
      tracking: document.querySelector('.person-status')?.dataset.trackingMode,
      prompting: !document.querySelector('#prompt').hidden,
    }));
    if (predicate(last)) return last;
    await page.waitForTimeout(30);
  }
  throw new Error(`Production DOM timeout ${JSON.stringify(last)}`);
}

async function productionGame() {
  report.input = 'Built production player with virtual camera. Only the dynamically loaded MediaPipe module is replaced by deterministic inference output; the camera, existing scheduler, classifier and game execute normally.';
  await page.route('**/assets/vision_bundle-*.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: `export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const PoseLandmarker = { createFromOptions: async () => window.__createCarrotGameLandmarker() };`,
  }));
  await enter('?rabbit3dDebug=1&mocapDebug=1&carrotGrabDebug=1&carrotGameDebug=1&carrotGameSim=1', 60);
  assert.equal(await page.locator('[data-carrot-time]').textContent(), '01:00');
  await installFixture(true);
  await page.locator('[data-input-action=camera]').click();
  await waitDom(value => value.renderMode === '3d-game');
  assert.match(await page.title(), /動態花園/);
  assert.equal(await page.locator('vite-error-overlay').count(), 0);
  assert.equal(await page.locator('.rabbit-tools,.rabbit-3d-debug,.rabbit-ik-debug,.mocap-debug,.carrot-grab-debug,.carrot-game-debug,[data-carrot-grab-action]').count(), 0);
  assert.equal(await page.getByRole('combobox', { name: '阿兔渲染模式' }).count(), 0);
  assert.ok(!(await page.locator('body').innerText()).includes('開發預覽'));
  check('Built camera player enters real 3D gameplay and all developer query flags retain player-only controls');
  await fixture({ lost: false, knee: 170 });
  assert.equal(await page.locator('.calibration-panel,[data-input-action=keyboard]').count(), 0);
  await waitDom(value => value.tracking === 'full' && value.prompting);
  await waitForCountdown();
  const started = Date.now();
  await capture('production-ready');
  check('Production camera uses the default thresholds and standing reference');
  await productionShoulderVisuals();
  for (let round = 1; round <= 6; round++) {
    await fixture({ knee: 149 });
    await waitDom(value => value.state === 'GRABBED');
    await fixture({ knee: 170 });
    const value = await waitDom(value => value.score === String(round));
    report.rounds.push({ production: true, round, ...value });
    await waitDom(value => value.state === 'READY');
  }
  assert.equal(await page.locator('[data-carrot-result]').count(), 0);
  await waitDom(value => value.time === '00:10', 55000);
  assert.equal(await page.locator('[data-carrot-timer]').getAttribute('data-urgent'), 'true');
  await capture('production-final-seconds');
  const completed = await waitDom(value => value.state === 'COMPLETE' && value.time === '00:00');
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 59000 && elapsed < 63000, `Expected one minute, measured ${elapsed}ms`);
  assert.equal(await page.locator('[data-carrot-result]').textContent(), '6');
  assert.equal(await page.locator('[data-carrot-duration]').textContent(), '60 秒');
  await checkCameraReleased();
  await capture('production-complete');
  const inferences = await page.evaluate(() => window.__carrotGameStats.inferences);
  await fixture({ knee: 149 });
  await page.waitForTimeout(1000);
  assert.equal((await waitDom(() => true)).score, '6');
  assert.equal(await page.evaluate(() => window.__carrotGameStats.inferences), inferences);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.streams), 1);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.models), 1);
  assert.equal(report.requests.filter(url => /rabbit_rounded\.glb/.test(url)).length, 1);
  assert.equal(report.requests.filter(url => /carrot_realtime\.glb/.test(url)).length, 1);
  check('Built player scores six harvests in one minute with one stream and one model load', { ...completed, elapsed });
  await page.locator('[data-action=home]').click();
  await page.locator('[data-action=start]').waitFor();
  assert.equal(await page.evaluate(() => window.__carrotGameStream.getTracks().every(track => track.readyState === 'ended')), true);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.closed), 1);
  check('Returning Home leaves the stream stopped and model closed exactly once');
  await page.locator('[data-action=start]').click();
  await page.locator('[data-action=carrot]').click();
  await fixture({ knee: 170 });
  await page.locator('[data-input-action=camera]').click();
  await waitDom(value => value.renderMode === '3d-game');
  await waitForCountdown();
  assert.equal(await page.locator('.rabbit-tools,[data-carrot-grab-action]').count(), 0);
  await page.keyboard.down('ArrowDown');
  await waitDom(value => value.state === 'GRABBED');
  await page.keyboard.up('ArrowDown');
  await page.waitForTimeout(800);
  assert.equal((await waitDom(() => true)).state, 'GRABBED');
  await page.keyboard.down('ArrowUp');
  await waitDom(value => value.state === 'SUCCESS');
  await page.keyboard.up('ArrowUp');
  await waitDom(value => value.score === '1');
  check('Keyboard completes one 3D pull while a live camera stays standing');
  assert.deepEqual(report.errors, []);
  check('Production page and console errors remain clear');

  const failCarrot = route => {
    expectedFailureUrls.add(route.request().url());
    return route.abort('failed');
  };
  await page.route('**/assets/carrot3d/carrot_realtime.glb', failCarrot);
  await enter('?rabbit3dDebug=1&mocapDebug=1&carrotGrabDebug=1&carrotGameDebug=1&carrotGameSim=1');
  await installFixture(true);
  await page.locator('[data-input-action=camera]').click();
  await page.getByRole('heading', { name: '暫時未能顯示立體阿兔' }).waitFor();
  await waitDom(value => value.renderMode === 'error');
  assert.equal(await page.locator('.rabbit-tools,[data-carrot-grab-action],.rabbit-render-mode').count(), 0);
  await capture('production-render-error');
  await page.unroute('**/assets/carrot3d/carrot_realtime.glb', failCarrot);
  await page.locator('[data-action=retry]').click();
  await page.locator('[data-input-action=camera]').click();
  await waitDom(value => value.renderMode === '3d-game');
  await page.keyboard.down('ArrowDown');
  await waitDom(value => value.state === 'GRABBED');
  await page.keyboard.up('ArrowDown');
  await page.waitForTimeout(800);
  assert.equal((await waitDom(() => true)).state, 'GRABBED');
  await page.keyboard.down('ArrowUp');
  await waitDom(value => value.state === 'SUCCESS');
  await page.keyboard.up('ArrowUp');
  await waitDom(value => value.score === '1');
  check('Production model failure offers a fresh 3D start and the retried game scores normally');
  assert.deepEqual(report.errors, []);
}

async function productionShoulderVisuals() {
  const cases = [
    { name: 'left', left: 60, right: 0 }, { name: 'right', left: 0, right: 60 },
    { name: 'both', left: 75, right: 75 }, { name: 'lower', left: 0, right: 0 },
    { name: 'forward', left: 60, right: 0, leftForward: true },
    { name: 'elbow-only', left: 60, right: 0, leftForward: true, leftElbow: 100, rightElbow: 90 },
    { name: 'missing-wrists', left: 60, right: 0, leftForward: true, wristsMissing: true },
  ];
  let previous = { left: 0, right: 0 };
  report.productionShoulderVisuals = [];
  for (const value of cases) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(value.left - previous.left), Math.abs(value.right - previous.right)) / 25));
    for (let index = 1; index <= steps; index++) {
      await fixture({ left: previous.left + (value.left - previous.left) * index / steps,
        right: previous.right + (value.right - previous.right) * index / steps,
        leftForward: value.leftForward ?? false, rightForward: false,
        leftElbow: value.leftElbow ?? 0, rightElbow: value.rightElbow ?? 0,
        wristsMissing: value.wristsMissing ?? false });
      await page.waitForTimeout(100);
    }
    previous = value;
    await page.waitForTimeout(750);
    const state = await waitDom(current => current.tracking === 'full' && current.prompting);
    assert.equal(state.state, 'READY');
    assert.equal(state.score, '0');
    const name = `production-shoulder-${value.name}`;
    await capture(name);
    report.productionShoulderVisuals.push({ requested: value, screenshot: `${name}.png`,
      validation: 'Rendered built player and active tracking; numerical bone assertions run in the development suite' });
  }
  await fixture({ left: 0, right: 0, leftForward: false, leftElbow: 0, rightElbow: 0, wristsMissing: false });
  await page.waitForTimeout(800);
  check('Built player renders independent anatomical shoulder/forward/lowering and wrist-independent fixtures with no scoring or developer controls',
    report.productionShoulderVisuals);
}

async function berryRestVisual() {
  await page.setViewportSize({ width: 1512, height: 982 });
  await page.goto(base);
  await page.locator('[data-action=start]').click();
  await page.locator('[data-action=berry]').click();
  await page.locator('[data-action=camera]').click();
  await page.waitForFunction(async () => (await import('/src/main.ts')).game.scene.getScene('BerryKick')?.view?.fps > 0);
  const result = await page.evaluate(async () => {
    const scene = (await import('/src/main.ts')).game.scene.getScene('BerryKick');
    const rabbit = scene.view.rabbit;
    return { version: rabbit.rig.version,
      armBounds: ['L', 'R'].map(side => {
        const mesh = rabbit.model.getObjectByName(`Rabbit_Arm_${side}`);
        return { side, vertices: mesh.geometry.getAttribute('position').count };
      }), note: 'Actual Berry V2 rest game; camera and lighting are its existing game settings' };
  });
  await capture('berry-rest-game');
  report.berryRestVisual = result;
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '返回主頁', exact: true }).click();
  await page.locator('[data-action=start]').waitFor();
  check('Captured the unchanged Berry V2 rest rabbit for comparison with the Carrot rest screenshot', result);
}

async function developmentLifecycle() {
  await page.evaluate(async () => {
    const scene = (await import('/src/main.ts')).game.scene.getScene('CarrotPull');
    window.__retiredCarrotPreview = scene.rabbit3d;
  });
  await page.locator('[data-action=again]').click();
  await page.locator('[data-input-action=camera]').waitFor();
  await waitSnapshot(value => value.input.mode === null && value.score === 0);
  assert.equal(await page.evaluate(() => window.__carrotGameStream.getTracks().every(track => track.readyState === 'ended')), true);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.closed), 1);
  const retired = await page.evaluate(() => {
    const preview = window.__retiredCarrotPreview;
    return { destroyed: preview.destroyed, textureExists: preview.snapshot().textureExists };
  });
  assert.equal(retired.destroyed, true);
  assert.equal(retired.textureExists, false);
  await page.locator('[data-input-action=camera]').click();
  await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game' && value.score === 0);
  check('Restart clears completed 3D resources and starts a fresh shared round', retired);
  await page.locator('[data-action=pause]').click();
  await page.locator('[data-action=home]').click();
  await page.locator('[data-action=start]').waitFor();
  assert.equal(await page.locator('.rabbit-tools,.carrot-game-debug').count(), 0);

  await enter('?carrotGameDebug=1&carrotGameSim=1');
  await denyCamera();
  await page.locator('[data-input-action=camera]').click();
  await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game' && value.rabbit3d.gameplayReady);
  assert.equal(await page.getByRole('slider').count(), 0);
  await page.keyboard.down('ArrowDown');
  await waitSnapshot(value => value.state === 'GRABBED' && value.rabbit3d.gameplay.phase === 'ATTACHED');
  await page.keyboard.up('ArrowDown');
  await page.keyboard.down('ArrowUp');
  await waitSnapshot(value => value.state === 'SUCCESS' && value.rabbit3d.gameplay.phase === 'TRANSFERRING');
  await page.keyboard.up('ArrowUp');
  await page.evaluate(async () => {
    const preview = (await import('/src/main.ts')).game.scene.getScene('CarrotPull').rabbit3d;
    window.__failedCarrotCoordinator = preview.coordinator;
    preview.overlay.renderer.forceContextLoss();
  });
  const failed = await waitSnapshot(value => value.rabbit3d.mode === 'error' && value.rabbit3d.status.includes('WebGL context lost'));
  assert.equal(failed.rabbit3d.textureExists, false);
  await page.locator('dialog[open] [data-action=retry]').waitFor();
  await page.waitForTimeout(1200);
  assert.equal((await snapshot()).score, 0);
  assert.equal(await page.evaluate(() => window.__failedCarrotCoordinator.snapshot().disposed), true);
  check('WebGL loss during transfer stops play and prevents a cancelled delivery from scoring');
  await page.locator('[data-action=home]').click();
  await page.locator('[data-action=start]').waitFor();

  const failureRequests = [];
  const failCarrot = route => {
    failureRequests.push(route.request().url());
    expectedFailureUrls.add(route.request().url());
    return route.abort('failed');
  };
  await page.route('**/assets/carrot3d/carrot_realtime.glb', failCarrot);
  await enter('?carrotGameDebug=1&carrotGameSim=1');
  await denyCamera();
  await page.locator('[data-input-action=camera]').click();
  const unavailable = await waitSnapshot(value => value.rabbit3d.mode === 'error' && value.rabbit3d.status.startsWith('error:'));
  assert.equal(unavailable.rabbit3d.textureExists, false);
  assert.equal(await page.locator('.carrot-game-debug').count(), 0);
  assert.equal(failureRequests.length, 1);
  await page.waitForTimeout(700);
  assert.equal((await snapshot()).rabbit3d.mode, 'error');
  await page.unroute('**/assets/carrot3d/carrot_realtime.glb', failCarrot);
  check('Failed Carrot GLB loading disposes partial resources and offers Home');
  await page.locator('[data-action=home]').click();
  await page.locator('[data-action=start]').waitFor();

  const delayCarrot = async route => {
    await new Promise(resolve => setTimeout(resolve, 1500));
    await route.continue().catch(() => {});
  };
  await page.route('**/assets/carrot3d/carrot_realtime.glb', delayCarrot);
  await enter('?carrotGameDebug=1&carrotGameSim=1');
  const pending = page.waitForRequest('**/assets/carrot3d/carrot_realtime.glb');
  await denyCamera();
  await page.locator('[data-input-action=camera]').click();
  await pending;
  await page.locator('[data-action=pause]').click();
  await page.locator('[data-action=home]').click();
  await page.locator('[data-action=start]').waitFor();
  await page.waitForTimeout(1700);
  const remaining = await page.evaluate(async () => ({
    textures: (await import('/src/main.ts')).game.textures.getTextureKeys().filter(key => key.startsWith('rabbit-three-')),
    controls: document.querySelectorAll('.carrot-game-debug,.rabbit-tools').length,
    canvases: document.querySelectorAll('#phaser-stage canvas').length,
  }));
  assert.deepEqual(remaining, { textures: [], controls: 0, canvases: 1 });
  await page.unroute('**/assets/carrot3d/carrot_realtime.glb', delayCarrot);
  check('Home during pending Carrot loading rejects late work and leaves no texture, duplicate canvas or game controls', remaining);
}

async function partialBodyGameplay() {
  const ready = item => item.rabbit3d?.gameplayReady && !item.input.suspended;
  const grabbed = item => item.state === 'GRABBED' && item.rabbit3d.gameplay.phase === 'ATTACHED';
  async function startWithVisibleThighs(anklesCropped) {
    await enter();
    await installFixture();
    await fixture({ lost: false, partialHipMotion: true, headCropped: true, armsCropped: true,
      anklesCropped, frontFacing: frontal, knee: 170 });
    await page.locator('[data-input-action=camera]').click();
    const initial = await waitSnapshot(ready);
    const profile = await calibrationProfile();
    assert.ok(profile.partial.range > .04);
    assert.equal(profile.timestamp, 0);
    assert.equal(profile.standingAngle, 160);
    assert.equal(await page.locator('.calibration-panel').count(), 0);
    await waitForCountdown(frontal);
    assert.equal(initial.input.trackingMode, anklesCropped ? 'partial' : 'full');
    assert.equal(initial.rabbit3d.mocap.raw.headYaw, undefined);
    assert.equal(initial.rabbit3d.mocap.raw.leftArmElevation, undefined);
    return profile;
  }

  const profile = await startWithVisibleThighs(!frontal);
  assert.match(await page.locator('.person-status').innerText(), frontal ? /鏡頭追蹤正常/ : /局部追蹤中/);
  if (lowPerformance) {
    await measurePerformance();
    const view = await snapshot();
    assert.deepEqual(view.rabbit3d.renderSize, { width: 650, height: 360 });
    assert.match(await page.locator('.performance-panel').innerText(), /相機 320×240/);
  }
  await capture('partial-ready');
  check('Cropped head, arms and ankles permit automatic standing reference and real 3D control', profile);
  await fixture({ shift: .018 });
  await page.waitForTimeout(800);
  assert.equal((await snapshot()).state, 'READY');
  await fixture({ shift: 0 });
  await pauseAndResume('cropped standing pose');
  await fixture({ kneesHidden: true });
  const lost = await waitSnapshot(value => value.input.trackingMode === 'lost');
  assert.equal(lost.input.suspended, true);
  assert.match(await page.locator('.motion-status:visible').innerText(), /膝頭/);
  assert.equal(await page.locator('.person-status:visible').innerText(), '正在尋找動作');
  await capture('tracking-lost');
  await page.waitForTimeout(300);
  assert.equal((await snapshot()).score, 0);
  await fixture({ kneesHidden: false });
  await waitSnapshot(ready);
  check('Translation, pause and missing required knees cannot award points and tracking recovers');

  for (let score = 1; score <= 5; score++) {
    await waitSnapshot(value => value.state === 'READY');
    await fixture({ knee: 149 });
    const bend = await waitSnapshot(grabbed);
    assert.equal(bend.score, score - 1);
    assert.equal(bend.input.trackingMode, 'partial');
    assert.equal(bend.rabbit3d.mocap.raw.activeKneeAngle, undefined);
    assert.ok(bend.rabbit3d.mocap.raw.estimatedBendAmount > .9);
    if (score === 1 && !frontal) {
      await capture('partial-grabbed');
      await fixture({ anklesCropped: false });
      await page.waitForTimeout(450);
      const restored = await snapshot();
      assert.equal(restored.input.trackingMode, 'partial');
      assert.equal(restored.state, 'GRABBED');
      assert.equal(restored.score, 0);
      await fixture({ anklesCropped: true });
    }
    await fixture({ knee: 170 });
    const harvest = await waitSnapshot(value => value.score === score);
    assert.equal(harvest.score, score);
    report.rounds.push({ score, trackingMode: harvest.input.trackingMode, state: harvest.state });
  }
  await waitSnapshot(value => value.state === 'READY' && value.score === 5);
  await expireRound();
  await checkCameraReleased();
  await capture('partial-complete');
  check('Thigh tracking retains its metric when ankles appear and completes five normal 3D harvests');
  if (frontal) {
    await page.locator('[data-action=again]').click();
    await page.locator('[data-input-action=camera]').waitFor();
    assert.equal(await page.evaluate(() => window.__carrotGameStats.streams), 1);
    await page.locator('[data-input-action=camera]').click();
    await waitSnapshot(value => value.input.cameraStatus === 'running' && value.score === 0);
    assert.equal(await page.evaluate(() => window.__carrotGameStats.streams), 2);
    await page.locator('[data-action=pause]').click();
    check('Replay starts at zero and only opens a fresh stream once camera input is selected');
  }
  await page.locator('[data-action=home]').click();
  await page.locator('[data-action=start]').waitFor();
  assert.equal(await page.evaluate(() => window.__carrotGameStream.getTracks().every(track => track.readyState === 'ended')), true);

  if (frontal) {
    check('Visible ankles with an unchanged 170-degree projected knee angle use thigh projection and complete five 3D harvests');
    return;
  }
  const paired = await startWithVisibleThighs(false);
  const badge = page.locator('.person-status:visible');
  assert.equal(await badge.innerText(), '鏡頭追蹤正常');
  const prompt = await page.locator('#prompt:visible').innerText();
  const changes = await page.locator('#prompt').evaluateHandle(element => {
    let hiddenChanges = 0;
    const observer = new MutationObserver(() => hiddenChanges++);
    observer.observe(element, { attributes: true, attributeFilter: ['hidden'] });
    return () => { observer.disconnect(); return hiddenChanges; };
  });
  await fixture({ knee: 149, anklesCropped: true });
  await waitSnapshot(value => value.input.trackingMode === 'partial' && value.input.suspended);
  await page.waitForTimeout(400);
  const unconfirmed = await snapshot();
  assert.equal(unconfirmed.state, 'READY');
  assert.equal(unconfirmed.score, 0);
  assert.equal(unconfirmed.input.suspended, true);
  assert.equal(await badge.innerText(), '局部追蹤中');
  assert.equal(await page.locator('#prompt:visible').innerText(), prompt);
  await capture('tracking-switch');
  await fixture({ knee: 170 });
  await waitSnapshot(ready);
  assert.equal(await changes.evaluate(stop => stop()), 0, 'Mode switching and recovery keep the game prompt visible');
  await changes.dispose();
  await fixture({ knee: 149 });
  await waitSnapshot(grabbed);
  await fixture({ anklesCropped: false });
  await page.waitForTimeout(350);
  assert.equal((await snapshot()).input.trackingMode, 'partial');
  await fixture({ knee: 170 });
  await waitSnapshot(value => value.score === 1 && value.input.trackingMode === 'full');
  await page.waitForTimeout(400);
  assert.equal((await snapshot()).score, 1);
  assert.equal(await badge.innerText(), '鏡頭追蹤正常');
  assert.deepEqual(await calibrationProfile(), paired);
  check('Paired metric switches wait for stable standing and retain the same profile and one score');
  await page.evaluate(() => window.__carrotGameStream.getTracks()[0].dispatchEvent(new Event('ended')));
  await page.locator('.person-status[data-tracking-mode=unavailable]').waitFor();
  await page.locator('[data-action=pause]').click();
  await page.locator('dialog [data-action=camera-retry]').waitFor();
  assert.equal(await page.evaluate(() => window.__carrotGameStream.getTracks().every(track => track.readyState === 'ended')), true);
  check('Cropped camera disconnect offers a retry and releases the video track');
  await page.locator('dialog [data-action=camera-retry]').click();
  await waitSnapshot(ready);
  assert.equal((await snapshot()).score, 1);
  assert.equal(await page.evaluate(() => window.__carrotGameStats.streams), 2);
  check('Reopening the camera retains the harvest and establishes a fresh standing reference');
}

async function maximumScaleLayout() {
  await enter('?carrotGameSim=1');
  await page.evaluate(async () => {
    const { DEFAULT_GAME_SETTINGS, saveGameSettings } = await import('/src/game/settings/gameSettings.ts');
    saveGameSettings({ ...DEFAULT_GAME_SETTINGS, rabbitScale: 1.5 });
  });
  await page.reload();
  await page.locator('[data-action=start]').click();
  await page.locator('[data-action=carrot]').click();
  await denyCamera();
  await page.locator('[data-input-action=camera]').click();
  await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game');
  report.layoutCases = [];
  for (const viewport of [{ width: 1512, height: 982 }, { width: 950, height: 500 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(200);
    const result = await page.evaluate(async () => {
      const scene = (await import('/src/main.ts')).game.scene.getScene('CarrotPull');
      const overlay = scene.rabbit3d.overlay;
      const stage = document.querySelector('#phaser-stage canvas').getBoundingClientRect();
      const rect = element => {
        const value = element.getBoundingClientRect();
        return { left: value.left, right: value.right, top: value.top, bottom: value.bottom };
      };
      const instruction = rect(document.querySelector('.instruction'));
      const point = overlay.rabbit.pivot.position.clone();
      const meshes = [];
      overlay.scene.updateMatrixWorld(true);
      overlay.rabbit.model.traverse(mesh => {
        if (!mesh.isMesh || !/^Rabbit_(Ear|Head)/.test(mesh.name)) return;
        let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
        const positions = mesh.geometry.getAttribute('position');
        for (let index = 0; index < positions.count; index++) {
          mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
          const x = stage.left + (894 + point.x * overlay.rabbit.pixelsPerUnit) * stage.width / 1600;
          const y = stage.top + (681 - point.y * overlay.rabbit.pixelsPerUnit) * stage.height / 900;
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
        meshes.push({ name: mesh.name, left, right, top, bottom });
      });
      return { instruction, meshes, score: rect(document.querySelector('.score-panel')), timer: rect(document.querySelector('[data-carrot-timer]')),
        pause: rect(document.querySelector('[data-action=pause]')),
        headingFits: document.querySelector('.instruction').scrollWidth <= document.querySelector('.instruction').clientWidth,
        legacyPanel: !!document.querySelector('.steps, .motion-controls') };
    });
    const overlaps = (left, right) => left.left < right.right && left.right > right.left
      && left.top < right.bottom && left.bottom > right.top;
    assert.ok(result.meshes.length >= 3);
    for (const mesh of result.meshes) assert.equal(overlaps(mesh, result.instruction), false, mesh.name);
    assert.equal(overlaps(result.score, result.instruction), false, 'Score and instructions');
    assert.equal(overlaps(result.timer, result.instruction), false, 'Timer and instructions');
    assert.equal(overlaps(result.timer, result.score), false, 'Timer and score');
    assert.equal(overlaps(result.pause, result.instruction), false, 'Pause and instructions');
    assert.equal(result.headingFits, true);
    assert.equal(result.legacyPanel, false);
    report.layoutCases.push({ viewport, ...result });
    await capture(`layout-scale1.5-${viewport.width}`);
  }
  await page.evaluate(async () => (await import('/src/game/settings/gameSettings.ts')).resetGameSettings());
  await page.locator('[data-action=pause]').click();
  await page.locator('[data-action=home]').click();
  check('Maximum rabbit scale keeps ears, head, score, pause and instructions clear at desktop and narrow viewports', report.layoutCases);
}

async function harvestFeedback(renderer, count) {
  const camera = renderer === 'camera';
  const prefix = renderer + '-' + count;
  await enter('', camera ? 90 : 120);
  if (camera) await installFixture();
  else await denyCamera();
  await page.locator('[data-input-action=camera]').click();
  await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game');
  if (camera) await startStanding();
  assert.equal(await page.locator('#game-ui').getAttribute('data-carrot-render'), '3d-game');
  assert.equal(await page.locator('#score').innerText(), '0');
  assert.equal(await page.locator('[data-carrot-time]').innerText(), camera ? '01:30' : '02:00');
  assert.equal(await page.locator('#progress-label').count(), 0);
  const faces = new Set();
  const scales = new Set();
  for (let score = 0; score < count; score++) {
    await waitSnapshot(value => value.state === 'READY' && value.input.ready);
    const plant = await page.evaluate(async () => {
      const scene = (await import('/src/main.ts')).game.scene.getScene('CarrotPull');
      return { face: scene.variety.face, portrait: document.querySelector('.score-panel canvas').toDataURL(), scale: scene.rabbit3d.carrot.root.scale.x };
    });
    faces.add(plant.portrait);
    scales.add(plant.scale);
    const golden = score % 8 === 7;
    assert.equal(plant.face === 'star', golden);
    if (golden) assert.match(await page.locator('#prompt:visible').innerText(), /金蘿蔔/);
    if (golden || score === 0 || score === 8) await capture(prefix + '-ready-' + score);
    if (camera) await fixture({ knee: 149 });
    else await page.keyboard.down('ArrowDown');
    await waitSnapshot(value => value.state === 'BENDING' && value.progress > .35);
    if (score === 0) await capture(prefix + '-hold');
    await waitSnapshot(value => value.state === 'GRABBED' && value.rabbit3d.gameplay.phase === 'ATTACHED');
    if (camera) await fixture({ knee: 170 });
    else {
      await page.keyboard.up('ArrowDown');
      await page.keyboard.down('ArrowUp');
    }
    if (score === 0 || golden) {
      await waitSnapshot(value => value.pullEffect > .14);
      assert.equal((await snapshot()).score, score);
      await capture(prefix + '-burst-' + score);
    }
    await waitSnapshot(value => value.state === 'SUCCESS' && value.rabbit3d.gameplay.phase === 'TRANSFERRING');
    if (!camera) await page.keyboard.up('ArrowUp');
    if (score < 2 || golden) await capture(prefix + '-carry-' + score);
    const finished = await waitSnapshot(value => value.score === score + 1);
    assert.equal(finished.basket.contents.length, Math.min(8, score + 1));
  }
  assert.equal(faces.size, Math.min(count, 8));
  assert.equal(scales.size, Math.min(count, 8));
  await waitSnapshot(value => value.state === 'READY');
  if (!camera) {
    await page.keyboard.down('ArrowDown');
    await waitSnapshot(value => value.state === 'GRABBED' && value.rabbit3d.gameplay.phase === 'ATTACHED');
    await page.keyboard.up('ArrowDown');
    await page.keyboard.down('ArrowUp');
    await waitSnapshot(value => value.rabbit3d.gameplay.phase === 'TRANSFERRING');
    await page.keyboard.up('ArrowUp');
  }
  await expireRound();
  assert.equal(await page.locator('.completion-score strong').innerText(), String(count));
  if (camera) await checkCameraReleased();
  await capture(prefix + '-complete');
  check(prefix + ' variety rotation, harvest feedback, basket contents and timed score');
}

try {
  if (process.env.QA_AUDIO_ONLY === '1') {
    assert.equal(production, false);
    await enter();
    await installFixture();
    await page.locator('[data-input-action=camera]').click();
    await fixture({ lost: false, knee: 170 });
    await waitSnapshot(value => value.clockStarted && !value.trackingSuspended);
    await pauseDuringTrackingLoss();
  } else if (process.env.QA_FEEDBACK === '1') {
    assert.equal(production, false);
    await harvestFeedback('keyboard', 10);
    await harvestFeedback('camera', 3);
  } else if (process.env.QA_PARTIAL_ONLY === '1' || frontal) {
    assert.equal(production, false);
    await partialBodyGameplay();
  } else if (process.env.QA_LAYOUT_ONLY === '1') {
    report.input = 'Explicit development keyboard simulation for the supported maximum rabbit-scale layout';
    await maximumScaleLayout();
  } else if (process.env.QA_REST_ONLY === '1') {
    assert.equal(production, false);
    report.input = 'Explicit development keyboard simulation for Carrot and existing keyboard Berry rest screenshots; no webcam.';
    await enter('?carrotGameSim=1');
    await denyCamera();
    await page.locator('[data-input-action=camera]').click();
    await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game' && value.rabbit3d.armControl === 'shoulder');
    await page.waitForTimeout(300);
    await capture('carrot-rest-game');
    await berryRestVisual();
  } else if (process.env.QA_ARMS_ONLY === '1') {
    assert.equal(production, false);
    await enter();
    await installFixture();
    await page.locator('[data-input-action=camera]').click();
    await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game' && value.rabbit3d.armControl === 'shoulder');
    await startStanding();
    await shoulderArmChecks();
    await berryRestVisual();
  } else if (production) {
    await productionGame();
  } else {
    await enter();
    await installFixture();
    await page.locator('[data-input-action=camera]').click();
    await waitSnapshot(value => value.rabbit3d.renderMode === '3d-game' && value.rabbit3d.status === 'ready');
    assert.match(await page.title(), /動態花園/);
    assert.equal(await page.locator('vite-error-overlay').count(), 0);
    assert.equal(await page.locator('[data-carrot-grab-action],[data-carrot-grab-toggle]').count(), 0);
    check('Camera input selects the complete 3D game with ordinary player controls');
    await page.waitForTimeout(3400);
    let value = await snapshot();
    assert.equal(value.remainingMs, 120000);
    assert.equal(value.clockStarted, false);
    assert.equal(value.score, 0);
    assert.equal(value.progress, 0);
    assert.equal(value.input.requestPause, false);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.match(await page.locator('.instruction').innerText(), /未偵測到人物/);
    assert.equal(await page.locator('#prompt').isVisible(), false);
    await capture('waiting-for-person');
    check('Empty camera waits without progress or a blocking rest dialog');
    const profile = await startStanding();
    value = await waitSnapshot(item => item.state === 'READY');
    report.calibration = profile;
    assert.match(await page.locator('.instruction').innerText(), /慢慢屈膝/);
    assert.equal(await page.locator('.motion-status').isVisible(), false);
    await capture('01-ready');
    await page.locator('.carrot-game-debug').evaluate(details => { details.open = false; });
    check('Default thresholds and standing reference enable READY', profile);
    await pauseDuringTrackingLoss();

    const planted = await visualFacts();
    const environment = (await snapshot()).rabbit3d.environment;
    assert.equal(environment?.kind, 'ground-soil');
    assert.equal(environment.visible, true);
    assert.ok(environment.soilWorldY >= 0 && environment.soilWorldY < .15);
    assert.equal(planted.localClipping, true);
    assert.ok(planted.materials.some(material => material.planes.length > 0));
    assert.equal(planted.orangeBelowSoil, 0);
    report.plantedVisual = planted;
    report.resources.push(await resourceSnapshot());
    assert.equal(report.resources[0].platformLoaded, false);
    check('Only the ground patch is visible and actual carrot material hides roots below the soil', planted);
    assert.equal(report.resources[0].carrotModels, 1);
    assert.equal(report.resources[0].legacyPlant, false);
    assert.equal(report.resources[0].legacyCharacter, false);
    assert.deepEqual(report.resources[0].oldAtlases, []);
    assert.equal(await page.locator('.rabbit-render-mode, [aria-label="阿兔渲染模式"]').count(), 0);

    await shoulderArmChecks();
    const rest = await snapshot();
    await fixture({ left: 55, right: 25, lean: 6, shift: .02 });
    await page.waitForTimeout(800);
    value = await snapshot();
    assert.equal(value.state, 'READY');
    assert.notDeepEqual(value.rabbit3d.quaternions['upper_arm.L'], rest.rabbit3d.quaternions['upper_arm.L']);
    assert.notDeepEqual(value.rabbit3d.quaternions.body, rest.rabbit3d.quaternions.body);
    assert.equal(value.score, 0);
    await fixture({ left: 0, right: 0, lean: 0, shift: 0, knee: 160 });
    await page.waitForTimeout(900);
    assert.equal((await snapshot()).state, 'READY');
    await fixture({ knee: 170 });
    await page.waitForTimeout(500);
    check('Continuous arm and torso motion remain live while standing and subthreshold bend does not grab');
    await measurePerformance();
    await page.setViewportSize({ width: 950, height: 500 });
    await page.waitForTimeout(350);
    assert.equal(await page.locator('vite-error-overlay').count(), 0);
    assert.equal((await snapshot()).rabbit3d.renderMode, '3d-game');
    await capture('responsive-950');
    await page.setViewportSize({ width: 1512, height: 982 });
    await page.waitForTimeout(350);
    check('Responsive FIT layout preserves the 3D game and player controls at 950 by 500');

    await fixture({ knee: 149 });
    await waitSnapshot(item => item.state === 'BENDING' && item.progress > .12 && item.progress < .6);
    await fixture({ knee: 170 });
    value = await waitSnapshot(item => item.state === 'READY');
    assert.equal(value.rabbit3d.gameplay.phase, 'PLANTED');
    assert.equal(value.score, 0);
    check('Standing before the existing bend hold completes cancels the attempt and preserves the planted carrot');

    await fixture({ knee: 149 });
    await waitSnapshot(item => item.state === 'BENDING' && item.progress > .1);
    await capture('02-bending');
    await lossAndRecovery('bend hold');
    await waitSnapshot(item => item.state === 'GRABBED' && item.rabbit3d.gameplay.phase === 'REACHING');
    await pauseAndResume('assisted reach');
    value = await waitSnapshot(item => item.state === 'GRABBED' && item.rabbit3d.gameplay.phase === 'ATTACHED');
    assert.ok(value.rabbit3d.gameplay.attachmentError < .01);
    assert.equal(value.rabbit3d.gameplay.attachment.distanceBypassAllowed, false);
    assert.equal(value.rabbit3d.gameplay.attachment.distanceLimitEnabled, true);
    report.firstGrab = value.rabbit3d.gameplay;
    assert.equal(report.firstGrab.primaryArmTarget.elbow, 0);
    for (const side of ['L', 'R']) assert.ok(quaternionDegrees(report.armRestQuaternions[side],
      value.rabbit3d.quaternions[`forearm.${side}`]) < 1e-4, `Ground grab keeps forearm.${side} at Rest`);
    assert.ok(report.firstGrab.maximumAttachStep < .06, 'Attachment grip remains continuous at the scene clock');
    report.assistedGrabActiveSeconds = report.firstGrab.reachElapsed + report.firstGrab.attachment.transitionElapsed;
    const meter = page.locator('.instruction .hold-track');
    assert.equal(await meter.isVisible(), true);
    assert.equal(await meter.evaluate(el => el.firstElementChild.clientWidth === el.clientWidth), true);
    await capture('03-grabbed');
    check('Comfortable bend automatically reaches and attaches through bounded shoulder-only assistance without placement or grab buttons', report.firstGrab);

    await fixture({ knee: 156, right: 35, lean: 4, shift: -.015 });
    value = await waitSnapshot(item => item.rabbit3d.gameplay.pullProgress > .1 && item.rabbit3d.gameplay.pullProgress < .9);
    const partialPull = value.rabbit3d.gameplay;
    assert.ok(partialPull.extractionHeight > 0);
    assert.equal(value.score, 0);
    await capture('partial-pull');
    await fixture({ knee: 149 });
    await page.waitForTimeout(500);
    value = await snapshot();
    assert.equal(value.state, 'GRABBED');
    assert.ok(value.rabbit3d.gameplay.pullProgress >= partialPull.pullProgress - .01);
    assert.ok(value.rabbit3d.gameplay.attachmentError < .01);
    check('Continuous comfortable return exposes the root while a renewed bend retains the same carrot and previous extraction',
      { partialPull, afterRebend: value.rabbit3d.gameplay });

    await fixture({ knee: 170, right: 0, lean: 0, shift: 0 });
    await waitSnapshot(item => item.state === 'RETURNING' && item.progress > .1 && item.progress < .65);
    await capture('04-returning');
    await fixture({ knee: 149 });
    value = await waitSnapshot(item => item.state === 'GRABBED');
    assert.equal(value.score, 0);
    assert.equal(value.rabbit3d.gameplay.attachment.state, 'ATTACHED');
    check('Renewed bending during RETURNING returns to GRABBED without duplicate attachment or score');
    await fixture({ knee: 170 });
    await waitSnapshot(item => item.state === 'RETURNING' && item.progress > .1 && item.progress < .65);
    await lossAndRecovery('return hold and pull progress');
    value = await waitSnapshot(item => item.state === 'SUCCESS');
    await page.locator('#prompt').evaluate(async element => {
      await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {})));
    });
    await capture('05-success');
    const extracted = await visualFacts();
    report.extractedVisual = extracted;
    assert.ok(extracted.orangePixels > planted.orangePixels);
    check('Stable standing reaches SUCCESS and reveals more actual 3D root before scoring',
      { plantedOrangePixels: planted.orangePixels, extractedOrangePixels: extracted.orangePixels });
    await waitSnapshot(item => item.rabbit3d.gameplay.phase === 'TRANSFERRING');
    await pauseAndResume('basket transfer');
    await lossAndRecovery('basket transfer and scoring callback');
    value = await waitSnapshot(item => item.score === 1);
    await capture('06-basket-harvested');
    report.rounds.push({ round: 1, state: value.state, score: value.score, gameplay: value.rabbit3d.gameplay });
    await waitSnapshot(item => item.state === 'READY');
    assert.deepEqual(await calibrationProfile(), profile);
    report.resources.push(await resourceSnapshot());
    check('First basket arrival calls the original celebration scoring path once and preserves thresholds');
    assert.equal(await page.locator('[data-input-action=recalibrate],[data-input-action=change-mode]').count(), 0);
    value = await waitSnapshot(item => item.state === 'READY');
    assert.equal(value.score, 1);
    assert.equal(value.state, 'READY');
    assert.equal(value.rabbit3d.gameplay.phase, 'PLANTED');
    assert.equal(await page.evaluate(() => window.__carrotGameStats.models), 1);
    assert.equal(await page.evaluate(() => window.__carrotGameStats.streams), 1);
    check('Next round preserves score and reuses the existing camera, model and 3D resources');

    for (let round = 2; round <= 5; round++) {
      if (round === 2) await beginRoundCapture(round);
      await fixture({ knee: 149, left: 15, right: 25, lean: round % 2 ? -4 : 4, shift: round % 2 ? .01 : -.01 });
      await waitSnapshot(item => item.state === 'GRABBED' && item.rabbit3d.gameplay.phase === 'ATTACHED');
      const grab = (await snapshot()).rabbit3d.gameplay;
      assert.ok(grab.attachmentError < .01);
      assert.equal(grab.primaryArmTarget.elbow, 0);
      const grabbedPose = await snapshot();
      for (const side of ['L', 'R']) assert.ok(quaternionDegrees(report.armRestQuaternions[side],
        grabbedPose.rabbit3d.quaternions[`forearm.${side}`]) < 1e-4, `Round ${round} forearm.${side} remains at Rest`);
      await fixture({ knee: 156 });
      await page.waitForTimeout(250);
      await fixture({ knee: 170 });
      if (round === 3) {
        await waitSnapshot(item => item.state === 'RETURNING' && item.progress > .1 && item.progress < .7);
        await pauseAndResume('continuous pull');
      }
      if (round === 4) {
        // Capture an uninterrupted arc separately from the pause and tracking-loss checks.
        await waitSnapshot(item => item.rabbit3d.gameplay.phase === 'TRANSFERRING');
        await capture('basket-transfer');
        const arrival = await waitSnapshot(item => item.rabbit3d.gameplay.phase === 'TRANSFERRING'
          && item.rabbit3d.gameplay.transferProgress > .65);
        assert.equal(arrival.score, round - 1);
        await capture('basket-arrival');
      }
      value = await waitSnapshot(item => item.score === round);
      report.rounds.push({ round, state: value.state, score: value.score, grab, gameplay: value.rabbit3d.gameplay });
      if (round < 5) {
        await waitSnapshot(item => item.state === 'READY');
        assert.deepEqual(await calibrationProfile(), profile);
        const resources = await resourceSnapshot();
        report.resources.push(resources);
        assert.equal(resources.carrotModels, 1);
        assert.equal(resources.textures.length, 1);
        assert.equal(resources.stats.models, 1);
        assert.equal(resources.stats.streams, 1);
      }
      if (round === 2) {
        await page.waitForTimeout(850);
        await saveRoundCapture();
      }
    }
    await waitSnapshot(item => item.state === 'READY' && item.score === 5);
    value = await expireRound();
    assert.equal(value.score, 5);
    await checkCameraReleased();
    await capture('07-complete');
    const completeFrames = value.rabbit3d.renderedFrames;
    await fixture({ knee: 149 });
    await page.waitForTimeout(1200);
    assert.equal((await snapshot()).score, 5);
    assert.equal((await snapshot()).state, 'COMPLETE');
    assert.equal((await snapshot()).rabbit3d.gameplay.phase, 'COMPLETE');
    const stats = await page.evaluate(() => ({ ...window.__carrotGameStats, timestamps: undefined }));
    assert.equal(stats.models, 1);
    assert.equal(stats.streams, 1);
    const rabbitLoads = report.requests.filter(url => /rabbit_rounded\.glb/.test(url));
    const carrotLoads = report.requests.filter(url => /carrot_realtime\.glb/.test(url));
    assert.equal(rabbitLoads.length, 1);
    assert.equal(carrotLoads.length, 1);
    report.complete = { state: value.state, score: value.score, stats, rabbitLoads, carrotLoads, completeFrames };
    check('Five camera harvests continue until the timer expires, one stream and one load per GLB', report.complete);
    await developmentLifecycle();
    assert.deepEqual(report.errors, []);
    check('Console health after deliberate asset and WebGL failure checks');
    await maximumScaleLayout();
    await berryRestVisual();
  }
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.failure = String(error);
  await page.screenshot({ path: `${output}/failure.png` }).catch(() => {});
  throw error;
} finally {
  await writeFile(`${output}/browser-report.json`, `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length,
    failure: report.failure, performance: report.performance, errors: report.errors,
    report: `${output}/browser-report.json` }, null, 2));
}
