import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5173/';
const output = resolve(process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-bgm');
const viewport = { width: 1512, height: 982 };
const storageKey = 'motion-garden-settings-v1';
const tracks = [
  ['Garden Morning', 'garden-morning'], ['Little Harvest', 'little-harvest'],
  ['Berry Bounce', 'berry-bounce'], ['Orchard Waltz', 'orchard-waltz'], ['Starlit Journey', 'starlit-journey'],
];
const journey = ['starlit-journey', 'starlit-steps', 'starlit-brook', 'starlit-home'];
const report = { status: 'RUNNING', url, viewport, checks: [], screenshots: [], warnings: [], errors: [] };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
report.browser = browser.version();
const page = await browser.newPage({ viewport });
await page.context().grantPermissions([]);
page.setDefaultTimeout(12000);
page.on('pageerror', error => report.errors.push(String(error)));
page.on('console', message => {
  if (message.type() === 'error') report.errors.push(message.text());
  if (message.type() === 'warning') report.warnings.push(message.text());
});

// Observe native decode, transport scheduling and the real output signal.
await page.addInitScript(() => {
  const contexts = [];
  const analysers = new Map();
  const urls = new WeakMap();
  const buffers = new WeakMap();
  const gains = new WeakMap();
  const owners = new WeakMap();
  const destinations = new WeakMap();
  const starts = [];
  const active = new Set();
  const changes = [];
  const decoded = [];
  let nextGain = 1;
  const arrayBuffer = Response.prototype.arrayBuffer;
  const decode = BaseAudioContext.prototype.decodeAudioData;
  const connect = AudioNode.prototype.connect;
  const createBufferSource = BaseAudioContext.prototype.createBufferSource;
  const createGain = BaseAudioContext.prototype.createGain;
  const NativeAudioContext = window.AudioContext;

  Response.prototype.arrayBuffer = async function () {
    const bytes = await arrayBuffer.call(this);
    urls.set(bytes, this.url);
    return bytes;
  };
  BaseAudioContext.prototype.decodeAudioData = function (bytes, onSuccess, onError) {
    return decode.call(this, bytes).then(buffer => {
      const asset = urls.get(bytes);
      if (asset) {
        const filename = new URL(asset).pathname.split('/').at(-1);
        buffers.set(buffer, filename);
        decoded.push(filename);
      }
      onSuccess?.(buffer);
      return buffer;
    }, error => { onError?.(error); throw error; });
  };
  AudioNode.prototype.connect = function (destination, ...args) {
    const result = connect.call(this, destination, ...args);
    if (destination instanceof AudioNode) destinations.set(this, destination);
    if (destination === this.context.destination && analysers.has(this.context)) {
      connect.call(this, analysers.get(this.context));
    }
    return result;
  };
  BaseAudioContext.prototype.createGain = function () {
    const node = createGain.call(this);
    const id = nextGain++;
    gains.set(node, id);
    owners.set(node.gain, { id, context: this });
    return node;
  };
  for (const method of ['setValueAtTime', 'setTargetAtTime', 'linearRampToValueAtTime']) {
    const schedule = AudioParam.prototype[method];
    AudioParam.prototype[method] = function (value, when, ...args) {
      const owner = owners.get(this);
      if (owner) changes.push({ method, gain: owner.id, value, when, now: owner.context.currentTime });
      return schedule.call(this, value, when, ...args);
    };
  }
  BaseAudioContext.prototype.createBufferSource = function () {
    const source = createBufferSource.call(this);
    const start = source.start.bind(source);
    const stop = source.stop.bind(source);
    const context = contexts.indexOf(this);
    let event;
    source.start = function (when = 0, offset = 0, duration) {
      const asset = buffers.get(source.buffer) ?? '';
      const end = destinations.get(source);
      event = { asset, id: asset.replace(/\.[^.]+$/, ''), context, gain: gains.get(end),
        channelGain: gains.get(destinations.get(end)), loop: source.loop, when, offset,
        duration: source.buffer?.duration, channels: source.buffer?.numberOfChannels,
        observedAt: performance.now() };
      starts.push(event);
      active.add(event);
      return duration === undefined ? start(when, offset) : start(when, offset, duration);
    };
    source.stop = function (when = 0) {
      if (event && when <= this.context.currentTime) active.delete(event);
      return stop(when);
    };
    source.addEventListener('ended', () => active.delete(event));
    return source;
  };
  window.AudioContext = class extends NativeAudioContext {
    constructor(...args) {
      super(...args);
      contexts.push(this);
      const analyser = this.createAnalyser();
      analyser.fftSize = 2048;
      analysers.set(this, analyser);
    }
  };
  window.__bgmProbe = {
    snapshot: () => ({ starts, active: [...active], changes, decoded,
      contexts: contexts.map(context => ({ state: context.state, time: context.currentTime })) }),
    peak: () => {
      let peak = 0;
      for (const [context, analyser] of analysers) {
        if (context.state !== 'running') continue;
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
      }
      return peak;
    },
  };
});

const audio = () => page.evaluate(() => window.__bgmProbe.snapshot());
const loops = stats => stats.active.filter(event => event.loop);
const startsFor = (stats, id) => stats.starts.filter(event => event.id === id);
const check = (name, detail) => report.checks.push({ name, detail });
const action = name => page.locator(`[data-action="${name}"]`);
const modal = () => page.locator('dialog[open]');
const modalAction = name => modal().locator(`[data-action="${name}"]`);
const settings = () => page.locator('.game-settings');
const field = name => settings().locator(`[name="${name}"]`);
const saveSettings = () => settings().locator('[type="submit"]').click();
const settingsButton = name => settings().getByRole('button', { name, exact: true });
const songButton = (verb, title) => page.getByRole('button', { name: `${verb} ${title}`, exact: true });
const hud = name => page.locator(`.rabbit-home-ui [data-home-${name}]`);
const phase = name => page.locator(`.rabbit-home-ui[data-home-phase="${name}"]`);
const capture = async name => {
  const filename = `${name}.png`;
  await page.screenshot({ path: resolve(output, filename) });
  report.screenshots.push(filename);
};

async function poll(read, matches, description, timeout = 12000) {
  const end = performance.now() + timeout;
  let value;
  while (performance.now() < end) {
    value = await read();
    if (matches(value)) return value;
    await page.waitForTimeout(35);
  }
  throw new Error(`Timed out waiting for ${description}: ${JSON.stringify(value)?.slice(-3500)}`);
}

const findLoops = (ids, exact = true) => poll(audio, stats => {
  const current = loops(stats).map(event => event.id);
  return ids.every(id => current.includes(id)) && (!exact || current.length === ids.length);
}, `active loops ${ids.join(', ')}`);

async function peakFor(milliseconds) {
  return page.evaluate(async milliseconds => {
    let peak = 0;
    const end = performance.now() + milliseconds;
    while (performance.now() < end) {
      peak = Math.max(peak, window.__bgmProbe.peak());
      await new Promise(resolve => setTimeout(resolve, 23));
    }
    return peak;
  }, milliseconds);
}

async function setField(name, value) {
  await field(name).evaluate((input, value) => {
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function audition() {
  await page.goto(url);
  const cdp = await page.context().newCDPSession(page);
  const cold = () => cdp.send('Runtime.evaluate', {
    expression: `document.querySelector('[data-action="start"]') ? {
      starts: window.__bgmProbe.snapshot().starts.length,
      interacted: navigator.userActivation.hasBeenActive,
    } : null`, returnByValue: true, userGesture: false,
  }).then(result => result.result.value);
  await poll(cold, value => !!value, 'cold home page');
  await page.waitForTimeout(450);
  assert.deepEqual(await cold(), { starts: 0, interacted: false });
  await cdp.detach();
  assert.match(await page.title(), /動態花園/);

  await action('settings').click();
  const unlocked = await findLoops(['garden-morning']);
  const menuContext = loops(unlocked)[0].context;
  assert.equal(unlocked.contexts[menuContext].state, 'running');
  assert.equal(await field('bgmEnabled').isChecked(), true);
  assert.equal(Number(await field('bgmVolume').inputValue()), .25);
  await capture('bgm-settings');
  check('Trusted input unlocks Garden Morning at the on / 25% defaults');

  await settingsButton('BGM 音樂試聽').click();
  await page.getByRole('heading', { name: 'BGM 音樂試聽', exact: true }).waitFor();
  const listedScenes = ['主頁', '拔蘿蔔', '莓果大豐收', '摘蘋果', '阿兔回家'];
  const rows = page.locator('.bgm-preview-track');
  assert.equal(await rows.count(), tracks.length);
  for (const [index, scene] of listedScenes.entries()) assert.ok((await rows.nth(index).innerText()).includes(scene));
  const pcm = {};
  for (const [title, id] of tracks) {
    const play = songButton('播放', title);
    if (await play.isVisible()) await play.click();
    await songButton('暫停', title).waitFor();
    const state = await findLoops([id], id !== 'starlit-journey');
    assert.ok(loops(state).every(event => id === 'starlit-journey' ? journey.includes(event.id) : event.id === id));
    const track = loops(state).find(event => event.id === id);
    assert.equal(track.context, menuContext, 'audition uses the current menu AudioContext');
    assert.equal(track.asset, `${id}.flac`);
    assert.equal(track.channels, 2);
    assert.ok(track.duration > 30 && track.duration <= 49);
    await page.waitForTimeout(180);
    pcm[id] = await peakFor(250);
    assert.ok(pcm[id] > .00015, `${title} must produce nonzero PCM, received ${pcm[id]}`);
  }
  await capture('bgm-audition');
  check('Five authored FLAC loops decode to stereo and emit native PCM, with only one composition at a time', pcm);

  const slider = page.getByRole('slider', { name: '試聽音量', exact: true });
  await slider.focus();
  await page.keyboard.press('Home');
  assert.equal(Number(await slider.inputValue()), 0);
  await page.waitForTimeout(240);
  const quiet = await peakFor(180);
  assert.ok(quiet < .0001, `Zero preview volume must silence output, received ${quiet}`);
  await page.keyboard.press('End');
  await page.waitForTimeout(150);
  const restored = await peakFor(250);
  assert.ok(restored > .0005, `Raised preview volume must restore output, received ${restored}`);

  await songButton('暫停', 'Starlit Journey').click();
  await songButton('播放', 'Starlit Journey').waitFor();
  await findLoops([]);
  await songButton('播放', 'Starlit Journey').click();
  const resumedPreview = await findLoops(['starlit-journey']);
  assert.ok(loops(resumedPreview)[0].offset > .2);
  await songButton('播放', 'Orchard Waltz').click();
  await findLoops(['orchard-waltz']);
  await page.getByRole('button', { name: '返回設置', exact: true }).click();
  await settingsButton('BGM 音樂試聽').waitFor();
  const closedPreview = await findLoops(['garden-morning']);
  assert.equal(Number(await field('bgmVolume').inputValue()), .25);
  const priorDecodes = closedPreview.decoded.filter(file => file === 'orchard-waltz.flac').length;
  await settingsButton('BGM 音樂試聽').click();
  await songButton('播放', 'Orchard Waltz').click();
  const reopened = await findLoops(['orchard-waltz']);
  assert.equal(reopened.decoded.filter(file => file === 'orchard-waltz.flac').length, priorDecodes + 1);
  await page.keyboard.press('Escape');
  await settingsButton('BGM 音樂試聽').waitFor();
  await findLoops(['garden-morning']);
  check('Audition pause resumes its offset; button and Escape close release audio and decoded preview buffers',
    { quiet, restored, auditionOffset: loops(resumedPreview)[0].offset });

  await setField('bgmVolume', .4);
  await field('bgmEnabled').uncheck();
  await saveSettings();
  await findLoops([]);
  const persisted = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
  assert.deepEqual(Object.fromEntries(Object.entries(await persisted()).filter(([key]) => key.startsWith('bgm'))),
    { bgmEnabled: false, bgmVolume: .4 });
  await page.reload();
  await action('settings').click();
  assert.equal(await field('bgmEnabled').isChecked(), false);
  assert.equal(Number(await field('bgmVolume').inputValue()), .4);
  const legacy = await persisted();
  delete legacy.bgmEnabled;
  delete legacy.bgmVolume;
  Object.assign(legacy, { sfxEnabled: false, sfxVolume: .35, voiceEnabled: true, voiceVolume: .7 });
  await page.evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify(legacy)), { key: storageKey, legacy });
  await page.reload();
  await action('settings').click();
  assert.equal(await field('bgmEnabled').isChecked(), true);
  assert.equal(Number(await field('bgmVolume').inputValue()), .25);
  assert.equal(await field('sfxEnabled').isChecked(), false);
  assert.equal(Number(await field('sfxVolume').inputValue()), .35);
  assert.equal(await field('voiceEnabled').isChecked(), true);
  assert.equal(Number(await field('voiceVolume').inputValue()), .7);
  await field('lowPerformanceMode').check();
  await saveSettings();
  await findLoops(['garden-morning']);
  check('BGM settings persist across reload and migrate independently from voice and SFX; the journey runs in Low Performance Mode');

  await page.waitForTimeout(200);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await findLoops([]);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const resumed = await findLoops(['garden-morning']);
  assert.ok(loops(resumed)[0].offset > 0);
  check('Visibility event fixture suspends the active Garden loop and restores its offset');
}

function syncGroup(group) {
  assert.equal(group.length, journey.length);
  assert.deepEqual(group.map(event => event.id).sort(), [...journey].sort());
  for (const key of ['when', 'offset', 'duration', 'context']) {
    assert.equal(new Set(group.map(event => event[key])).size, 1, `all stems share ${key}`);
  }
  assert.equal(new Set(group.filter(event => event.id !== 'starlit-journey').map(event => event.gain)).size, 3);
  assert.ok(group.every(event => Number.isFinite(event.gain) && event.asset.endsWith('.flac')));
}

function layerChange(stats, group, id, active, from = 0) {
  const stem = group.find(event => event.id === id);
  return stats.changes.slice(from).find(change => change.gain === stem.gain
    && (active ? change.value > .01 : change.value === 0)
    && change.when > change.now + .015);
}

function assertOnBeat(change, group) {
  const beatSeconds = 60 / 104;
  const base = group.find(event => event.id === 'starlit-journey');
  const beat = (change.when - base.when + base.offset) / beatSeconds;
  assert.ok(Math.abs(beat - Math.round(beat)) < .025, `Expected beat-aligned transition, heard at ${beat}`);
}

async function journeyRun() {
  await action('start').click();
  await action('home-game').click();
  await modal().getByRole('heading', { name: '阿兔回家', exact: true }).waitFor();
  await modalAction('camera').click();
  await phase('playing').waitFor();
  const first = await findLoops(journey);
  const initial = loops(first);
  syncGroup(initial);
  assert.equal(initial[0].offset, 0);
  const journeyContext = initial[0].context;
  assert.equal(first.contexts.filter(context => context.state === 'running').length, 1);
  check('Rabbit Home starts one native transport, with four decoded stems on one clock', initial);

  let lastStepAt = -Infinity;
  async function step(distance, blocked = false) {
    const remaining = 310 - (performance.now() - lastStepAt);
    if (remaining > 0) await page.waitForTimeout(remaining);
    await page.keyboard.press(distance % 2 ? 'q' : 'e');
    lastStepAt = performance.now();
    if (blocked) await page.locator('.rabbit-home-ui[data-home-blocked="true"]').waitFor();
    else await page.waitForFunction(expected =>
      document.querySelector('.rabbit-home-ui [data-home-distance]')?.textContent?.trim() === String(expected), distance);
  }
  async function walk(from, to) {
    for (let distance = from + 1; distance <= to; distance++) await step(distance);
  }
  async function reachBridge(distance, lane, arrow) {
    await step(distance, true);
    assert.equal(Number(await hud('distance').innerText()), distance - 1);
    await page.keyboard.press(arrow);
    await page.locator(`.rabbit-home-ui[data-home-lane="${lane}"]`).waitFor();
    await step(distance);
  }

  await walk(0, 8);
  await poll(audio, stats => startsFor(stats, 'starlit-lantern').length === 1, 'first lantern phrase');
  const walking = await poll(audio, stats => layerChange(stats, initial, 'starlit-steps', true, first.changes.length),
    'moving stem automation');
  assertOnBeat(layerChange(walking, initial, 'starlit-steps', true, first.changes.length), initial);
  const idle = await poll(audio, stats => layerChange(stats, initial, 'starlit-steps', false, walking.changes.length),
    'idle stem automation');
  assertOnBeat(layerChange(idle, initial, 'starlit-steps', false, walking.changes.length), initial);
  assert.equal(idle.starts.filter(event => event.context === journeyContext && event.loop).length, 4);
  assert.equal(Number(await hud('lanterns').innerText()), 1);
  await capture('bgm-rabbit-lantern');
  check('Continued stepping and rest change the steps stem on the beat, while the original transport keeps running');

  await page.keyboard.press('Escape');
  await modalAction('resume').waitFor();
  await findLoops([]);
  await page.keyboard.press('q');
  assert.equal(Number(await hud('distance').innerText()), 8);
  await modalAction('resume').click();
  const resumed = await findLoops(journey);
  const afterPause = loops(resumed);
  syncGroup(afterPause);
  assert.ok(afterPause[0].offset > .5);
  assert.equal(afterPause[0].context, journeyContext);
  check('Pause silences all journey stems and resume restores their common transport offset', afterPause[0].offset);

  await walk(8, 40);
  assert.equal(await hud('stage').innerText(), '小溪與木橋');
  const brook = await poll(audio, stats => layerChange(stats, afterPause, 'starlit-brook', true, resumed.changes.length),
    'brook stage automation');
  assertOnBeat(layerChange(brook, afterPause, 'starlit-brook', true, resumed.changes.length), afterPause);
  assert.equal(Number(await hud('lanterns').innerText()), 4);
  await walk(40, 52);
  await reachBridge(53, -1, 'ArrowLeft');
  await walk(53, 70);
  await reachBridge(71, 1, 'ArrowRight');
  await walk(71, 82);
  assert.equal(await hud('stage').innerText(), '星光歸途');
  const stars = await poll(audio, stats => layerChange(stats, afterPause, 'starlit-home', true, brook.changes.length),
    'home stage automation');
  assertOnBeat(layerChange(stars, afterPause, 'starlit-home', true, brook.changes.length), afterPause);
  assert.equal(stars.starts.filter(event => event.context === journeyContext && event.loop).length, 8);
  check('Both bridge lanes are completed, four lanterns light, and both stage layers enter on the beat without restarts');

  await walk(82, 120);
  await phase('arrival').waitFor();
  const ending = await poll(audio, stats => startsFor(stats, 'starlit-arrival').length === 1,
    'native arrival phrase');
  await findLoops([]);
  assert.equal(startsFor(ending, 'starlit-lantern').length, 4);
  assert.equal(startsFor(ending, 'starlit-bridge').length, 2);
  for (const id of ['starlit-lantern', 'starlit-bridge', 'starlit-arrival']) {
    assert.ok(startsFor(ending, id).every(event => !event.loop && event.context === journeyContext && event.channels === 2));
  }
  await page.getByText('返到屋企啦！', { exact: true }).waitFor();
  await page.locator('.home-ending:not([inert])').waitFor();
  assert.equal(await page.locator('[data-home-result-steps]').innerText(), '120');
  assert.equal(await page.locator('[data-home-result-lanterns]').innerText(), '4');
  const arrivalGain = startsFor(ending, 'starlit-arrival')[0].channelGain;
  const ducked = await poll(audio, stats => startsFor(stats, 'home-complete').length === 1
    && stats.changes.some(change => change.gain === arrivalGain && Math.abs(change.value - .075) < .00001),
  'result speech ducks music');
  assert.ok(ducked.active.some(event => event.id === 'starlit-arrival'));
  await capture('bgm-rabbit-arrival');
  check('At 120 steps the loop yields to one arrival phrase after four lantern and two bridge cues, with Cantonese speech ducking music');

  await page.locator('.home-ending [data-action=home]').click();
  await action('start').waitFor();
  const home = await findLoops(['garden-morning']);
  assert.equal(home.contexts[journeyContext].state, 'closed');
  assert.ok(home.active.every(event => event.context !== journeyContext));
  await action('start').click();
  await action('carrot').click();
  await page.locator('[data-input-action="camera"]').first().click();
  const carrot = await findLoops(['little-harvest']);
  const carrotContext = loops(carrot)[0].context;
  assert.equal(carrot.contexts[loops(home)[0].context].state, 'closed');
  assert.equal(carrot.contexts.filter(context => context.state === 'running').length, 1);
  await page.keyboard.press('Escape');
  await modalAction('resume').waitFor();
  await findLoops([]);
  await modalAction('home').click();
  const menu = await findLoops(['garden-morning']);
  assert.equal(menu.contexts[carrotContext].state, 'closed');
  check('Home tears down journey audio, Carrot switches to Little Harvest, and its pause and return release old sources');

  for (const [game, music] of [['berry', 'berry-bounce'], ['apple', 'orchard-waltz']]) {
    await action('start').click();
    await action(game).click();
    await modalAction('camera').waitFor();
    const state = await findLoops([music]);
    const context = loops(state)[0].context;
    await modalAction('home').click();
    const returned = await findLoops(['garden-morning']);
    assert.equal(returned.contexts[context].state, 'closed');
  }
  check('Berry and Apple intros select their own music and release it on Home');
}

try {
  await audition();
  await journeyRun();
  assert.equal(await page.locator('vite-error-overlay').count(), 0);
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.failure = String(error.stack ?? error);
  await capture('bgm-failure').catch(() => undefined);
  process.exitCode = 1;
} finally {
  report.audio = await audio().catch(() => undefined);
  await writeFile(resolve(output, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, errors: report.errors,
    warnings: report.warnings, failure: report.failure, report: resolve(output, 'results.json') }, null, 2));
}
