import assert from 'node:assert/strict';
import test from 'node:test';
import { assetPath, createPlatformAdapter, platformName } from '../src/platform/PlatformAdapter';

test('one platform port detects browser, Electron and both Capacitor targets without renderer Node access', () => {
  assert.equal(platformName(undefined, 'https:'), 'web');
  assert.equal(platformName(undefined, 'garden:'), 'electron');
  assert.equal(platformName('android', 'https:'), 'android');
  assert.equal(platformName('ios', 'capacitor:'), 'ios');
  assert.equal(platformName('web', 'https:'), 'web');
});

test('shared asset paths preserve hosted subpaths and native local origins', () => {
  assert.equal(assetPath('mediapipe/wasm', '/garden/'), '/garden/mediapipe/wasm');
  assert.equal(assetPath('assets/rabbit.glb', './'), './assets/rabbit.glb');
  assert.equal(assetPath('/assets/video.mp4', 'garden://game/'), 'garden://game/assets/video.mp4');
  for (const value of ['https://external.test/model', '../model', 'assets/../model', 'assets\\model']) {
    assert.throws(() => assetPath(value, '/'), /local resource/);
  }
});

test('camera port shares video constraints and refuses microphone requests before opening devices', async () => {
  const calls: MediaStreamConstraints[] = [];
  const stream = {} as MediaStream;
  const adapter = createPlatformAdapter({ nativePlatform: 'android', secureContext: true,
    mediaDevices: { getUserMedia: async value => { calls.push(value ?? {}); return stream; } } });
  assert.equal(await adapter.openCamera({ audio: false, video: { width: { ideal: 320 } } }), stream);
  await assert.rejects(adapter.openCamera({ audio: true, video: true }), { name: 'NotAllowedError' });
  await assert.rejects(adapter.openCamera({ video: true }), { name: 'NotAllowedError' });
  assert.equal(calls.length, 1);
});

test('native pause translates once to standard lifecycle events and unsubscribe removes all hooks', () => {
  const host = new EventTarget() as Window;
  const document = Object.assign(new EventTarget(), { hidden: false }) as unknown as Document;
  const adapter = createPlatformAdapter({ nativePlatform: 'android', window: host, document });
  const disconnect = adapter.connectNativeLifecycle();
  const seen: string[] = [];
  const stop = adapter.onLifecycle(value => seen.push(value));
  host.dispatchEvent(new Event('motiongarden:native-pause'));
  host.dispatchEvent(new Event('focus'));
  Object.assign(document, { hidden: true }); document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(seen, ['suspend', 'resume', 'suspend']);
  stop(); disconnect(); host.dispatchEvent(new Event('motiongarden:native-pause'));
  assert.equal(seen.length, 3);
});

test('fullscreen uses document APIs on desktop and leaves mobile presentation to its shell', async () => {
  let entered = 0, exited = 0;
  const fake = { fullscreenElement: null as object | null,
    documentElement: { requestFullscreen: async () => { entered++; fake.fullscreenElement = {}; } },
    exitFullscreen: async () => { exited++; fake.fullscreenElement = null; },
  };
  const document = fake as unknown as Document;
  const desktop = createPlatformAdapter({ protocol: 'garden:', document });
  assert.equal(await desktop.setFullscreen(true), true);
  assert.equal(await desktop.setFullscreen(false), true);
  assert.equal(entered, 1); assert.equal(exited, 1);
  const mobile = createPlatformAdapter({ nativePlatform: 'android', document });
  assert.equal(await mobile.setFullscreen(true), true); assert.equal(entered, 1);
});
