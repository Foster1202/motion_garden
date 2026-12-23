import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);
const temporary = await mkdtemp(path.join(tmpdir(), 'motion-garden-icon-'));
const iconset = path.join(temporary, 'garden.iconset');
await mkdir(iconset);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  const svg = await readFile(path.join(root, 'public/favicon.svg'), 'utf8');
  await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:1024px;height:1024px}</style>${svg}`);
  const png = await page.screenshot({ omitBackground: true });
  const source = path.join(temporary, 'icon.png');
  await writeFile(source, png);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      await run('/usr/bin/sips', ['-z', String(size*scale), String(size*scale), source,
        '--out', path.join(iconset, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`)]);
    }
  }
  await run('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', path.join(root, 'desktop/icon.icns')]);
} finally {
  await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
