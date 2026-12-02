import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { arch, platform } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const baseline = process.env.QA_BASELINE_URL;
const candidate = process.env.QA_URL;
const output = resolve(process.env.QA_OUTPUT ?? '/tmp/motion-garden-home-cover-performance');
const pairs = Number(process.env.QA_PAIRS ?? 5);
assert.ok(baseline && candidate, 'Set QA_BASELINE_URL and QA_URL to the two production builds.');
assert.ok(Number.isInteger(pairs) && pairs > 0, 'QA_PAIRS must be a positive integer.');

const viewport = { width: 1600, height: 900 };
const warmupMs = 2500;
const cadenceMs = 6000;
const metricNames = ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration'];
const versionUrls = { baseline, candidate };

function observeStartup(version) {
  const measurements = { controlsReadyMs: null, motionReadyMs: null, lcp: null };
  window.homeCoverMeasurements = measurements;
  new PerformanceObserver(list => {
    const entry = list.getEntries().at(-1);
    measurements.lcp = {
      ms: entry.startTime,
      renderMs: entry.renderTime,
      loadMs: entry.loadTime,
      size: entry.size,
      element: entry.element?.tagName,
      id: entry.id,
      url: entry.url,
    };
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new MutationObserver(() => {
    const start = document.querySelector('button[data-action="start"]');
    if (start && !start.disabled) measurements.controlsReadyMs ??= performance.now();
    const motion = version === 'baseline'
      ? document.querySelector('.home-cover-video.is-playing')
      : document.querySelector('.home-cover-art[data-ready]:not([data-ready="false"])');
    if (motion) measurements.motionReadyMs ??= performance.now();
  }).observe(document, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'class', 'data-ready'],
  });
}

function sampleCadence(duration) {
  const video = document.querySelector('video.home-cover-video');
  const art = document.querySelector('.home-cover-art');
  const cssAnimations = () => art?.getAnimations({ subtree: true })
    .map(({ animationName, playState, currentTime }) => ({ animationName, playState, currentTime }));
  const startAnimations = cssAnimations();
  const initialQuality = video?.getVideoPlaybackQuality();
  const intervals = [];
  let lastFrameAt;
  let nativeCallbacks = 0;
  let nativeFrameId;
  let firstPresented;
  let lastPresented;
  function recordVideoFrame(_now, { presentedFrames }) {
    nativeCallbacks++;
    firstPresented ??= presentedFrames;
    lastPresented = presentedFrames;
    nativeFrameId = video.requestVideoFrameCallback(recordVideoFrame);
  }
  if (video) nativeFrameId = video.requestVideoFrameCallback(recordVideoFrame);
  const startMs = performance.now();
  return new Promise(done => {
    function recordFrame(now) {
      if (lastFrameAt !== undefined) intervals.push(now - lastFrameAt);
      lastFrameAt = now;
      if (now - startMs < duration) {
        requestAnimationFrame(recordFrame);
        return;
      }
      if (video) video.cancelVideoFrameCallback(nativeFrameId);
      const quality = video?.getVideoPlaybackQuality();
      done({
        startMs, elapsedMs: now - startMs, intervals,
        cssAnimations: art && { start: startAnimations, end: cssAnimations() },
        video: video && {
          nativeCallbacks,
          firstPresented,
          lastPresented,
          totalFrames: quality.totalVideoFrames - initialQuality.totalVideoFrames,
          droppedFrames: quality.droppedVideoFrames - initialQuality.droppedVideoFrames,
          paused: video.paused,
          readyState: video.readyState,
        },
      });
    }
    requestAnimationFrame(recordFrame);
  });
}

function isCoverAsset(url, version) {
  const { pathname } = new URL(url);
  return version === 'baseline'
    ? /\/assets\/home-cover(?:-web)?(?:-[\w-]+)?\.(png|mp4)$/.test(pathname)
    : pathname.includes('/assets/clay_garden/cover/');
}

function networkRecorder(session) {
  const requests = new Map();
  session.on('Network.requestWillBeSent', ({ requestId, request, type }) => {
    requests.set(requestId, { url: request.url, type, encodedBodyBytes: 0 });
  });
  session.on('Network.responseReceived', ({ requestId, response }) => {
    const { status, mimeType, headers } = response;
    const { 'content-range': range, 'content-length': length } = Object.fromEntries(
      Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
    );
    const fullRangeLength = range?.match(/\/(\d+)$/)?.[1];
    const emittedSize = fullRangeLength ?? (status === 200 ? length : undefined);
    Object.assign(requests.get(requestId), {
      status, mimeType, range, emittedSize: emittedSize === undefined ? undefined : Number(emittedSize),
    });
  });
  session.on('Network.dataReceived', ({ requestId, encodedDataLength }) => {
    requests.get(requestId).encodedBodyBytes += encodedDataLength;
  });
  session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    requests.get(requestId).finishedEncodedBytes = encodedDataLength;
  });
  session.on('Network.loadingFailed', ({ requestId, errorText }) => {
    requests.get(requestId).failure = errorText;
  });
  return () => [...requests.values()].filter(({ url }) => /^https?:/.test(url));
}

function traffic(requests) {
  return {
    requests: requests.length,
    finishedEncodedBytes: requests.reduce((sum, request) => sum + (request.finishedEncodedBytes ?? 0), 0),
    unfinishedEncodedBodyBytes: requests.reduce((sum, request) =>
      sum + (request.finishedEncodedBytes === undefined ? request.encodedBodyBytes : 0), 0),
  };
}

function artTransfers(requests) {
  const responses = requests.map(({ url, ...request }) => ({ ...request, path: new URL(url).pathname }));
  const uniquePaths = new Set(responses.map(({ path }) => path));
  const emittedSizes = Object.fromEntries(responses
    .filter(({ emittedSize }) => Number.isFinite(emittedSize))
    .map(({ path, emittedSize }) => [path, emittedSize]));
  const sourceSizes = Object.values(emittedSizes);
  return {
    ...traffic(requests),
    expectedBytesFromHeaders: sourceSizes.length === uniquePaths.size
      ? sourceSizes.reduce((sum, value) => sum + value, 0) : null,
    emittedSizes, responses,
  };
}

async function readMainThread(session) {
  const { metrics } = await session.send('Performance.getMetrics');
  return Object.fromEntries(metrics.filter(({ name }) => metricNames.includes(name)).map(({ name, value }) => [name, value]));
}

async function readProcessTimes(session) {
  try {
    return (await session.send('SystemInfo.getProcessInfo')).processInfo;
  } catch (error) {
    return { error: String(error) };
  }
}

function processUse(start, end, seconds) {
  if (!Array.isArray(start) || !Array.isArray(end)) return { unavailable: start.error ?? end.error };
  const before = new Map(start.map(({ id, cpuTime }) => [id, cpuTime]));
  return Object.fromEntries(['renderer', 'gpu'].map(type => {
    const shared = end.filter(process => process.type.toLowerCase() === type && before.has(process.id));
    const cpuSeconds = shared.reduce((sum, process) => sum + process.cpuTime - before.get(process.id), 0);
    return [type, { matchedProcesses: shared.length, cpuSeconds, cpuPercentOfOneCore: shared.length ? 100 * cpuSeconds / seconds : null }];
  }));
}

function percentile(sorted, fraction) {
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
}

async function run(version, pair) {
  // A new Chrome instance starts with a fresh cache and private process counters.
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
    const session = await page.context().newCDPSession(page);
    const browserSession = await browser.newBrowserCDPSession();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.addInitScript(observeStartup, version);
    const recorded = networkRecorder(session);
    await Promise.all([session.send('Network.enable'), session.send('Performance.enable')]);
    await page.goto(versionUrls[version], { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(ms => performance.now() >= ms, warmupMs);
    const [mainBefore, processesBefore] = await Promise.all([readMainThread(session), readProcessTimes(browserSession)]);
    const raw = await page.evaluate(sampleCadence, cadenceMs);
    const [mainAfter, processesAfter, startup] = await Promise.all([
      readMainThread(session), readProcessTimes(browserSession),
      page.evaluate(() => ({ ...window.homeCoverMeasurements, visibility: document.visibilityState })),
    ]);
    const requests = recorded();
    const coverRequests = requests.filter(({ url }) => isCoverAsset(url, version));
    assert.ok(coverRequests.length, 'No homepage art requests matched the ' + version + ' build.');
    assert.equal(startup.visibility, 'visible');
    assert.deepEqual(errors, []);
    assert.notEqual(startup.controlsReadyMs, null, 'The start button did not become ready.');
    const { elapsedMs, intervals, ...activity } = raw;
    const orderedIntervals = [...intervals].sort((a, b) => a - b);
    const seconds = elapsedMs / 1000;
    const cpuMsPerSecond = Object.fromEntries(Object.entries(mainAfter)
      .filter(([name]) => mainBefore[name] !== undefined)
      .map(([name, value]) => [name, 1000 * (value - mainBefore[name]) / seconds]));
    let gpu;
    try {
      const { gpu: info } = await browserSession.send('SystemInfo.getInfo');
      gpu = {
        devices: info.devices.map(({ vendorString, deviceString }) => ({ vendorString, deviceString })),
        glRenderer: info.auxAttributes?.glRenderer,
        featureStatus: info.featureStatus,
      };
    } catch (error) {
      gpu = { unavailable: String(error) };
    }
    return {
      pair, version, chrome: browser.version(), startup, gpu,
      wholePage: traffic(requests), cover: artTransfers(coverRequests),
      cadence: {
        ...activity, elapsedMs, callbacksPerSecond: (intervals.length + 1) / seconds,
        medianIntervalMs: percentile(orderedIntervals, .5), p95IntervalMs: percentile(orderedIntervals, .95),
        intervalsOver33ms: intervals.filter(value => value > 33).length,
      },
      mainThreadMsPerSecond: cpuMsPerSecond,
      processCpu: processUse(processesBefore, processesAfter, seconds),
    };
  } finally {
    await browser.close();
  }
}

function summarize(trials, selector) {
  const values = trials.map(selector).filter(Number.isFinite).sort((a, b) => a - b);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { min: values[0], median, max: values.at(-1) };
}

await mkdir(output, { recursive: true });
const report = {
  status: 'RUNNING', pairs, viewport, warmupMs, cadenceMs, versionUrls,
  platform: platform(), architecture: arch(),
  notes: [
    'Fresh Chrome per trial, DPR 1, no interaction, no CPU or network throttling.',
    'LCP is the last buffered candidate before the observation window closed. Motion ready is the video reveal or layered art data-ready signal.',
    'Finished encoded network bytes come from CDP. Partial transfers are reported separately. Emitted asset bytes are deduplicated from Content-Length or Content-Range totals.',
    'The rAF rate describes main-thread callback cadence, not presented FPS. Old native video has independent callback and dropped-frame counts.',
    'Main-thread task metrics and Chrome process CPU are distinct. GPU process CPU and renderer/backend identify software rendering where reported. Hardware GPU utilization was not measured.',
  ],
  runs: [],
};
try {
  for (let pair = 1; pair <= pairs; pair++) {
    const order = pair % 2 ? ['baseline', 'candidate'] : ['candidate', 'baseline'];
    for (const version of order) report.runs.push(await run(version, pair));
  }
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = String(error);
  throw error;
} finally {
  report.summary = Object.fromEntries(Object.keys(versionUrls).map(version => {
    const trials = report.runs.filter(run => run.version === version);
    return [version, {
      runs: trials.length,
      coverEmittedBytes: summarize(trials, run => run.cover.expectedBytesFromHeaders),
      coverTransferredBytes: summarize(trials, run => run.cover.finishedEncodedBytes),
      coverUnfinishedEncodedBodyBytes: summarize(trials, run => run.cover.unfinishedEncodedBodyBytes),
      wholePageTransferredBytes: summarize(trials, run => run.wholePage.finishedEncodedBytes),
      lcpMs: summarize(trials, run => run.startup.lcp?.ms),
      controlsReadyMs: summarize(trials, run => run.startup.controlsReadyMs),
      motionReadyMs: summarize(trials, run => run.startup.motionReadyMs),
      rafPerSecond: summarize(trials, run => run.cadence.callbacksPerSecond),
      rafP95Ms: summarize(trials, run => run.cadence.p95IntervalMs),
      videoNativeCallbacks: summarize(trials, run => run.cadence.video?.nativeCallbacks),
      videoDroppedFrames: summarize(trials, run => run.cadence.video?.droppedFrames),
      mainThreadTaskMsPerSecond: summarize(trials, run => run.mainThreadMsPerSecond.TaskDuration),
      rendererCpuPercentOfOneCore: summarize(trials, run => run.processCpu.renderer?.cpuPercentOfOneCore),
      gpuProcessCpuPercentOfOneCore: summarize(trials, run => run.processCpu.gpu?.cpuPercentOfOneCore),
    }];
  }));
  const filename = resolve(output, 'results.json');
  await writeFile(filename, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, report: filename, summary: report.summary }));
}
