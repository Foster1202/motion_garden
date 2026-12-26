import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd();
for (const directory of ['dist/app', 'dist/web']) await access(path.join(root, directory, 'index.html'));
const entries = [];
for (const directory of ['dist/app', 'dist/web']) {
  const html = await readFile(path.join(root, directory, 'index.html'), 'utf8');
  const entry = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
  assert.ok(entry, 'Missing game entry');
  entries.push(await readFile(path.join(root, directory, entry)));
}
assert.ok(entries[0].equals(entries[1]), 'Native and web must use the same compiled game core');
await access(path.join(root, 'dist/web/wrangler.json'));
await assert.rejects(access(path.join(root, 'dist/app/wrangler.json')));
for (const relative of [
  'mediapipe/models/pose_landmarker_lite.task', 'mediapipe/wasm/vision_wasm_internal.wasm',
  'assets/rabbit3d/rabbit_rounded.glb', 'assets/rabbit3d/rabbit_berry_rounded.glb',
  'assets/demos/apple-harvest-demo.mp4', 'assets/demos/rabbit-home-demo.mp4',
  ...((await readdir('public/licenses')).map(name => `licenses/${name}`)),
]) {
  const source = await readFile(path.join(root, 'public', relative));
  for (const target of ['app', 'web']) assert.ok(source.equals(await readFile(path.join(root, 'dist', target, relative))), `${target}: ${relative}`);
}
console.log('PASS: independent web/app outputs retain the same offline assets and only web has Worker metadata.');
