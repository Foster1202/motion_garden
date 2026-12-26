import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, readdir, readlink, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const execute = promisify(execFile);
const asar = createRequire(import.meta.url)('@electron/asar');
const root = fileURLToPath(new URL('../', import.meta.url));
const installer = path.resolve(process.env.QA_DMG ?? path.join(root, 'release/installers/Motion-Garden-mac-universal.dmg'));
const output = path.resolve(process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-mac-installer');
const temporary = await realpath(await mkdtemp(path.join(tmpdir(), 'motion-garden-dmg-')));
const mount = path.join(temporary, 'mounted');
await mkdir(mount);
await mkdir(output, { recursive: true });
const report = { status: 'RUNNING', installer, checks: [], errors: [] };
const check = name => report.checks.push(name);
let mounted = false;
try {
  assert.ok((await stat(installer)).size > 1_000_000);
  await execute('hdiutil', ['verify', installer]);
  check('Compressed disk image passes hdiutil verification');
  await execute('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, installer]);
  mounted = true;
  const app = path.join(mount, '動態花園.app');
  assert.ok((await stat(app)).isDirectory());
  assert.equal(await readlink(path.join(mount, 'Applications')), '/Applications');
  check('Mounted installer contains the game and a drag-to-Applications link');
  await execute('codesign', ['--verify', '--deep', '--strict', app]);
  const signature = await execute('codesign', ['--display', '--verbose=2', app]);
  report.signing = signature.stderr.includes('Signature=adhoc') ? 'ad-hoc' : 'certificate';
  check('Bundled application passes signature verification');
  if (process.env.QA_REQUIRE_NOTARIZED === '1') {
    assert.equal(report.signing, 'certificate');
    await execute('spctl', ['--assess', '--type', 'execute', app]);
    await execute('xcrun', ['stapler', 'validate', app]);
    check('Developer ID application passes Gatekeeper assessment and notarization ticket validation');
  }
  const info = path.join(app, 'Contents/Info.plist');
  const value = async key => (await execute('plutil', ['-extract', key, 'raw', info])).stdout.trim();
  const project = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(await value('CFBundleShortVersionString'), project.version);
  assert.equal(await value('LSMinimumSystemVersion'), '13.0');
  assert.ok(await value('NSCameraUsageDescription'));
  const binary = path.join(app, 'Contents/MacOS/動態花園');
  for (const executable of [binary,
    path.join(app, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework')]) {
    const architectures = (await execute('lipo', ['-archs', executable])).stdout.trim().split(/\s+/).sort();
    assert.deepEqual(architectures, ['arm64', 'x86_64']);
  }
  check('Version, Intel and Apple Silicon universal binaries, macOS 13 minimum and camera description match release');
  const resources = path.join(app, 'Contents/Resources');
  const archive = path.join(resources, 'app.asar');
  assert.ok(!asar.listPackage(archive).some(entry => entry.includes('/node_modules/')));
  for (const relative of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok((await readFile(path.join(root, relative))).equals(asar.extractFile(archive, relative)));
  }
  for (const name of await readdir(path.join(root, 'public/licenses'))) {
    const source = await readFile(path.join(root, 'public/licenses', name));
    assert.ok(source.equals(asar.extractFile(archive, `dist/licenses/${name}`)), `License mismatch: ${name}`);
  }
  for (const name of ['chiron-OFL.txt', 'fredoka-OFL.txt']) {
    const source = await readFile(path.join(root, 'public/assets/fonts', name));
    assert.ok(source.equals(asar.extractFile(archive, `dist/assets/fonts/${name}`)), `Font license mismatch: ${name}`);
  }
  await readFile(path.join(resources, 'licenses/Electron-LICENSE'));
  await readFile(path.join(resources, 'licenses/LICENSES.chromium.html'));
  check('Project, library, model, font and Electron notices match source; unused runtime node_modules are excluded');
  if (process.env.QA_NATIVE === '1') {
    await execute(process.execPath, [path.join(root, 'scripts/qa-desktop-app.mjs')], {
      cwd: root, env: { ...process.env, QA_APP: binary, QA_OUTPUT: path.join(output, 'native') },
      timeout: 180000, maxBuffer: 2 * 1024 * 1024,
    });
    const native = JSON.parse(await readFile(path.join(output, 'native/report.json'), 'utf8'));
    assert.equal(native.status, 'PASS');
    report.nativeChecks = native.checks.length;
    check('Game launches and passes native QA directly from the read-only installer');
  }
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL';
  report.errors.push(String(error));
  throw error;
} finally {
  if (mounted) await execute('hdiutil', ['detach', mount]);
  await rm(temporary, { recursive: true, force: true });
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
