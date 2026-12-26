import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'public/licenses');
await mkdir(output, { recursive: true });
async function writeChanged(filename, content) {
  try { if ((await readFile(filename)).equals(Buffer.from(content))) return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await writeFile(filename, content);
}
const packages = [
  ['phaser', 'LICENSE.md'], ['three', 'LICENSE'],
  ['@capacitor/core', 'LICENSE'], ['@capacitor/android', 'LICENSE'],
];
const manifest = [];
for (const [name, license] of packages) {
  const directory = path.join(root, 'node_modules', name);
  const info = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
  const filename = name.replace('@', '').replaceAll('/', '-') + '-LICENSE.txt';
  await writeChanged(path.join(output, filename), await readFile(path.join(directory, license)));
  manifest.push({ package: name, version: info.version, license: info.license, file: filename });
}
for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
  await writeChanged(path.join(output, name), await readFile(path.join(root, name)));
}
manifest.push({ package: '@mediapipe/tasks-vision', version: '1.0.1', license: 'Apache-2.0',
  file: 'mediapipe-LICENSE.txt', source: 'https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE',
  model: 'Pose Landmarker Lite float16 v1 (Apache-2.0)' });
await readFile(path.join(output, 'mediapipe-LICENSE.txt'));
await writeChanged(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2)+'\n');
console.log('Prepared offline project, runtime and model license notices.');
