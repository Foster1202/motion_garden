import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd();
const app = path.join(root, 'dist/app');
const web = path.join(root, 'dist/web');
async function files(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile())
    .map(entry => path.relative(directory, path.join(entry.parentPath, entry.name))).sort();
}
const shared = await files(app);
const workerFiles = ['wrangler.json', '.assetsignore'];
assert.deepEqual(await files(web), [...shared, ...workerFiles].sort(), 'Only Web may include Worker metadata');
const html = await readFile(path.join(app, 'index.html'), 'utf8');
const entry = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
assert.ok(entry, 'Missing game entry');
await access(path.join(app, entry));
for (const file of shared) {
  const native = await readFile(path.join(app, file));
  assert.ok(native.equals(await readFile(path.join(web, file))), `Web and offline builds differ: ${file}`);
}
for (const relative of [
  'mediapipe/models/pose_landmarker_lite.task', 'mediapipe/wasm/vision_wasm_internal.wasm',
  'assets/rabbit3d/rabbit_rounded.glb', 'assets/rabbit3d/rabbit_berry_rounded.glb',
  'assets/demos/apple-harvest-demo.mp4', 'assets/demos/rabbit-home-demo.mp4',
  ...((await readdir('public/licenses')).map(name => `licenses/${name}`)),
]) {
  const source = await readFile(path.join(root, 'public', relative));
  assert.ok(source.equals(await readFile(path.join(app, relative))), `Source mismatch: ${relative}`);
}
console.log(`PASS: ${shared.length} matching files. Only Web has Worker metadata.`);
