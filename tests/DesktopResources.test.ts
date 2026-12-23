import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test, { after } from 'node:test';

const require = createRequire(import.meta.url);
const { APP_ORIGIN, CONTENT_SECURITY_POLICY, isAppUrl, resolveResource, createResourceResponse, isCameraRequest } =
  require('../desktop/local-resources.cjs') as {
    APP_ORIGIN: string;
    CONTENT_SECURITY_POLICY: string;
    isAppUrl: (value: unknown) => boolean;
    resolveResource: (root: string, value: string) => string | null;
    createResourceResponse: (root: string, request: Request) => Promise<Response>;
    isCameraRequest: (permission: unknown, details: unknown) => boolean;
  };

const directory = await mkdtemp(path.join(tmpdir(), 'motion-garden-desktop-resources-'));
const root = path.join(directory, 'game');
await mkdir(path.join(root, 'assets'), { recursive: true });
await mkdir(path.join(root, 'mediapipe'));
await writeFile(path.join(root, 'index.html'), '<!doctype html><h1>動態花園</h1>');
await writeFile(path.join(root, 'assets', 'demo.mp4'), Buffer.from('0123456789'));
await writeFile(path.join(root, 'assets', 'empty.bin'), '');
await writeFile(path.join(root, 'assets', '遊戲.json'), '{"ready":true}');
await writeFile(path.join(root, 'assets', 'index-AbCd1234.js'), 'export const ready=true;');
await writeFile(path.join(root, 'mediapipe', 'vision.wasm'), Buffer.from([0, 97, 115, 109]));
await writeFile(path.join(directory, 'private.txt'), 'must not be exposed');
await symlink(path.join(directory, 'private.txt'), path.join(root, 'escape.txt'));
after(() => rm(directory, { recursive: true, force: true }));

const response = (resource: string, init?: RequestInit) =>
  createResourceResponse(root, new Request(`${APP_ORIGIN}${resource}`, init));

test('desktop origin accepts its own app URLs and rejects remote, credentialed and port-bearing URLs', () => {
  assert.equal(APP_ORIGIN, 'garden://game');
  for (const url of [APP_ORIGIN, `${APP_ORIGIN}/`, `${APP_ORIGIN}/assets/a.js?v=1#part`]) assert.ok(isAppUrl(url));
  for (const url of [null, undefined, '', 'https://game/', 'file:///index.html', 'garden://other/',
    'garden://game.evil/', 'garden://user@game/', 'garden://user:secret@game/', 'garden://game:443/',
    'garden://game\\@evil/', ' garden://game/', 'garden://game/\nassets/a.js']) {
    assert.equal(isAppUrl(url), false, String(url));
  }
});

test('desktop paths resolve bundled Unicode assets and ignore query/hash without a route fallback', () => {
  assert.equal(resolveResource(root, `${APP_ORIGIN}/`), path.join(root, 'index.html'));
  assert.equal(resolveResource(root, `${APP_ORIGIN}/assets/${encodeURIComponent('遊戲.json')}?v=2#part`),
    path.join(root, 'assets', '遊戲.json'));
  assert.equal(resolveResource(root, `${APP_ORIGIN}/unknown`), path.join(root, 'unknown'));
});

test('desktop paths reject raw, encoded, double-encoded and Windows-style traversal', () => {
  for (const resource of ['/../private.txt', '/assets/../../private.txt', '/%2e%2e/private.txt',
    '/assets/%2E%2E/private.txt', '/%252e%252e/private.txt', '/assets%2f..%2f..%2fprivate.txt',
    '/assets%5c..%5cprivate.txt', '/assets\\..\\private.txt', '/%00private.txt', '/bad%ZZ.txt']) {
    assert.equal(resolveResource(root, `${APP_ORIGIN}${resource}`), null, resource);
  }
});

test('desktop serves HTML with a restrictive local-only content policy and accurate byte length', async () => {
  const result = await response('/');
  assert.equal(result.status, 200);
  assert.match(result.headers.get('content-type')!, /^text\/html/);
  assert.equal(result.headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
  assert.match(CONTENT_SECURITY_POLICY, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(CONTENT_SECURITY_POLICY, /https?:|'unsafe-eval'/);
  const bytes = await result.arrayBuffer();
  assert.equal(Number(result.headers.get('content-length')), bytes.byteLength);
  assert.match(new TextDecoder().decode(bytes), /動態花園/);
});

test('desktop HEAD returns metadata without a body and WASM keeps a streaming-compatible MIME type', async () => {
  const result = await response('/mediapipe/vision.wasm', { method: 'HEAD' });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'application/wasm');
  assert.equal(result.headers.get('content-length'), '4');
  assert.equal((await result.arrayBuffer()).byteLength, 0);
  assert.equal((await response('/mediapipe/vision.wasm')).headers.get('x-content-type-options'), 'nosniff');
});

test('desktop serves decoded filenames while keeping unhashed files fresh across app updates', async () => {
  const json = await response(`/assets/${encodeURIComponent('遊戲.json')}?version=2`);
  assert.deepEqual(await json.json(), { ready: true });
  assert.equal(json.headers.get('cache-control'), 'no-cache');
  const script = await response('/assets/index-AbCd1234.js');
  assert.match(script.headers.get('cache-control')!, /immutable/);
});

test('desktop video ranges support fixed, open-ended, suffix and EOF-clamped reads', async () => {
  for (const [range, expected, contentRange] of [
    ['bytes=2-5', '2345', 'bytes 2-5/10'],
    ['bytes=7-', '789', 'bytes 7-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
    ['bytes=8-100', '89', 'bytes 8-9/10'],
    ['bytes=-100', '0123456789', 'bytes 0-9/10'],
  ]) {
    const result = await response('/assets/demo.mp4', { headers: { Range: range } });
    assert.equal(result.status, 206, range);
    assert.equal(result.headers.get('content-type'), 'video/mp4');
    assert.equal(result.headers.get('content-range'), contentRange);
    assert.equal(Number(result.headers.get('content-length')), expected.length);
    assert.equal(await result.text(), expected);
  }
});

test('desktop rejects invalid and multipart byte ranges without leaking a file body', async () => {
  for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=-0', 'bytes=-', 'bytes=0-1,3-4',
    'items=1-2', 'bytes=9007199254740992-', 'bytes=0-9007199254740992']) {
    const result = await response('/assets/demo.mp4', { headers: { Range: range } });
    assert.equal(result.status, 416, range);
    assert.equal(result.headers.get('content-range'), 'bytes */10');
    assert.notEqual(await result.text(), '0123456789');
  }
  assert.equal((await response('/assets/empty.bin', { headers: { Range: 'bytes=0-' } })).status, 416);
});

test('desktop denies external origins, unsupported methods, missing paths and escaping symlinks', async () => {
  assert.equal((await createResourceResponse(root, new Request('https://example.com/'))).status, 403);
  const post = await response('/', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  assert.equal((await response('/unknown-route')).status, 404);
  assert.equal((await response('/assets/')).status, 404);
  const escaped = await response('/escape.txt');
  assert.equal(escaped.status, 403);
  assert.doesNotMatch(await escaped.text(), /must not be exposed|private\.txt/);
});

test('desktop camera policy only permits video requests from the trusted game origin', () => {
  assert.ok(isCameraRequest('media', { requestingUrl: `${APP_ORIGIN}/`, mediaTypes: ['video'] }));
  for (const details of [null, {}, { requestingUrl: APP_ORIGIN },
    { requestingUrl: APP_ORIGIN, mediaTypes: [] },
    { requestingUrl: APP_ORIGIN, mediaTypes: ['audio'] },
    { requestingUrl: APP_ORIGIN, mediaTypes: ['video', 'audio'] },
    { requestingUrl: 'https://example.com/', mediaTypes: ['video'] },
    { requestingUrl: 'garden://user@game/', mediaTypes: ['video'] }]) {
    assert.equal(isCameraRequest('media', details), false);
  }
  assert.equal(isCameraRequest('display-capture', { requestingUrl: APP_ORIGIN, mediaTypes: ['video'] }), false);
});
