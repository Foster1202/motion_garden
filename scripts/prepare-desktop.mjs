import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const stage = path.join(root, '.desktop-stage');
const source = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
await readFile(path.join(root, 'dist/app/index.html'));
await rm(stage, { recursive: true, force: true });
await mkdir(path.join(stage, 'desktop'), { recursive: true });
await cp(path.join(root, 'dist/app'), path.join(stage, 'dist'), { recursive: true });
for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
  await cp(path.join(root, file), path.join(stage, file));
}
for (const file of ['main.cjs', 'local-resources.cjs']) {
  await cp(path.join(root, 'desktop', file), path.join(stage, 'desktop', file));
}
await writeFile(path.join(stage, 'package.json'), JSON.stringify({
  name: 'motion-garden-desktop', productName: '動態花園', version: source.version,
  description: '動態花園 · 阿兔 AI 小教練', main: 'desktop/main.cjs',
  private: true, license: source.license,
}, null, 2)+'\n');
console.log('Prepared offline desktop app from dist/app/ with no runtime npm dependencies.');
