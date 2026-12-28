import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const output = process.env.QA_OUTPUT ?? '/private/tmp/mg-pose-worker';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
const report = { status: 'RUNNING', input: 'Real Lite CPU model, empty virtual webcam; no human accuracy claim', errors };
try {
  await page.goto(process.env.QA_URL ?? 'http://127.0.0.1:5186/');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  report.runs = await page.evaluate(async () => {
    const { game } = await import('/src/main.ts');
    game.destroy(true);
    const { PoseEstimator } = await import('/src/game/vision/PoseEstimator.ts');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false });
    const video = document.createElement('video'); video.srcObject = stream; video.muted = true;
    await video.play();
    const runs = [];
    for (const worker of [false, true]) {
      const frames = [], errors = [], gaps = [];
      let previous, raf;
      const sample = at => { if (previous) gaps.push(at - previous); previous = at; raf = requestAnimationFrame(sample); };
      const estimator = new PoseEstimator({ preferWorker: worker, outputSegmentationMasks: false,
        onFrame: frame => frames.push(frame), onError: error => errors.push(String(error)) });
      const started = performance.now();
      await estimator.start(video);
      const initializedMs = performance.now() - started;
      raf = requestAnimationFrame(sample);
      await new Promise(resolve => setTimeout(resolve, 5000));
      estimator.pause(); cancelAnimationFrame(raf);
      const count = frames.length;
      await new Promise(resolve => setTimeout(resolve, 300));
      if (frames.length !== count) throw new Error('Paused estimator emitted a late frame');
      estimator.resume();
      await new Promise(resolve => setTimeout(resolve, 500));
      estimator.destroy();
      const finalCount = frames.length;
      await new Promise(resolve => setTimeout(resolve, 300));
      if (frames.length !== finalCount) throw new Error('Destroyed estimator emitted a late frame');
      gaps.sort((a,b) => a-b);
      runs.push({ worker, backend: frames.at(-1)?.inferenceBackend, initializedMs, frameCount: frames.length,
        averageInferenceMs: frames.at(-1)?.averageInferenceMs, imageWidth: frames.at(-1)?.imageWidth,
        imageHeight: frames.at(-1)?.imageHeight, rafP95Ms: gaps[Math.floor(gaps.length*.95)],
        rafMaxMs: gaps.at(-1), gapsOver50Ms: gaps.filter(gap => gap > 50).length, errors });
    }
    for (const mode of ['initialization', 'runtime']) {
      let fallbackFrame, closes = 0;
      const fallback = new PoseEstimator({ preferWorker: true, outputSegmentationMasks: false,
        createWorkerRunner: () => {
          if (mode === 'initialization') throw new Error('Unsupported worker');
          return { initialize: async () => {}, detect: async () => { throw new Error('Worker failed'); }, close: () => { closes++; } };
        }, onFrame: frame => { fallbackFrame = frame; } });
      await fallback.start(video);
      const deadline = performance.now() + 10000;
      while (!fallbackFrame && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      fallback.destroy();
      runs.push({ fallback: mode, backend: fallbackFrame?.inferenceBackend, closes });
    }
    stream.getTracks().forEach(track => track.stop()); video.srcObject = null;
    return runs;
  });
  for (const run of report.runs.slice(0,2)) {
    assert.ok(run.frameCount > 10); assert.deepEqual(run.errors, []);
    assert.equal(run.backend, run.worker ? 'worker' : 'main');
    assert.equal(run.imageWidth, 640); assert.equal(run.imageHeight, 360);
  }
  assert.equal(report.runs[2].backend, 'main');
  assert.equal(report.runs[3].backend, 'main');
  assert.equal(report.runs[3].closes, 1);
  report.accuracy = await page.evaluate(async () => {
    const { PoseWorkerClient } = await import('/src/game/vision/PoseWorkerClient.ts');
    const { FilesetResolver, PoseLandmarker } = await import('/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs');
    const assets = { wasmRoot: new URL('/mediapipe/wasm', location.href).href,
      modelPath: new URL('/mediapipe/models/pose_landmarker_lite.task', location.href).href };
    const worker = new PoseWorkerClient();
    await worker.initialize(assets, true);
    const model = await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(assets.wasmRoot), {
      baseOptions: { modelAssetPath: assets.modelPath, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: .55, minPosePresenceConfidence: .55, minTrackingConfidence: .55,
      outputSegmentationMasks: true,
    });
    const video = document.createElement('video'); video.muted = true;
    video.src = '/assets/demos/carrot-pull-demo.mp4';
    await video.play(); video.pause();
    let maxLandmarkDifference = 0, comparedPoints = 0, matchingDetections = 0, masks = 0;
    try {
      for (let frame = 0; frame < 8; frame++) {
        const seeked = new Promise(resolve => video.addEventListener('seeked', resolve, { once: true }));
        video.currentTime = .5 + frame * .2; await seeked;
        const timestamp = performance.now();
        const reference = model.detectForVideo(video, timestamp);
        try {
          const actual = await worker.detect(video, timestamp);
          const expected = reference.landmarks[0];
          if (!!expected !== !!actual.landmarks) throw new Error('Worker and main detection differ');
          matchingDetections++;
          if (expected) for (let index = 0; index < expected.length; index++) {
            for (const axis of ['x','y','z','visibility']) {
              maxLandmarkDifference = Math.max(maxLandmarkDifference,
                Math.abs((expected[index][axis] ?? 0) - (actual.landmarks[index][axis] ?? 0)));
            }
            comparedPoints++;
          }
          if (actual.personMask) {
            if (actual.personMask.alpha.length !== actual.personMask.width * actual.personMask.height) throw new Error('Invalid transferred mask');
            masks++;
          }
        } finally { reference.close(); }
      }
      return { input: 'Same paused frames from existing authorized local Carrot demo; model equivalence, not live human acceptance',
        matchingDetections, comparedPoints, maxLandmarkDifference, masks };
    } finally { worker.close(); model.close(); video.removeAttribute('src'); video.load(); }
  });
  assert.equal(report.accuracy.matchingDetections, 8);
  assert.ok(report.accuracy.comparedPoints >= 33);
  assert.ok(report.accuracy.maxLandmarkDifference < .001);
  assert.ok(report.accuracy.masks > 0);
  assert.deepEqual(errors, []);
  report.status = 'PASS';
} catch (error) { report.status = 'FAIL'; report.failure = String(error); throw error; }
finally { await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2)); await browser.close(); console.log(report); }
