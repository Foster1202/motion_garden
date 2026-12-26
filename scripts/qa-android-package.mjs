import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd();
const apk = path.resolve(process.env.QA_APK ?? 'release/installers/Motion-Garden-Android.apk');
const sdk = process.env.ANDROID_HOME ?? (await readFile('.tooling/android-sdk-path.txt', 'utf8')).trim();
const java = process.env.JAVA_HOME ?? (await readFile('.tooling/java-home.txt', 'utf8')).trim();
const tools = (await readdir(path.join(sdk, 'build-tools'))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
const run = (name, args) => execFileSync(path.join(sdk, 'build-tools', tools, name), args, {
  encoding: 'utf8', env: { ...process.env, JAVA_HOME: java, PATH: path.join(java, 'bin') + path.delimiter + process.env.PATH },
});
const report = { status: 'RUNNING', apk, checks: [] };
report.signature = run('apksigner', ['verify', '--verbose', '--print-certs', '--min-sdk-version', '24', apk]);
assert.ok(!report.signature.includes('CN=Android Debug'));
assert.match(report.signature, /APK Signature Scheme v2\): true/);
report.checks.push('Release signature verifies for Android 7+ and uses a non-debug certificate');
const badging = run('aapt', ['dump', 'badging', apk]);
const project = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const [major, minor, patch] = project.version.split('.').map(Number);
const versionCode = major * 1_000_000 + minor * 1_000 + patch;
assert.ok(badging.includes(`name='com.motiongarden.game' versionCode='${versionCode}' versionName='${project.version}'`));
assert.match(badging, /sdkVersion:'24'/); assert.match(badging, /targetSdkVersion:'36'/);
assert.ok(!badging.includes('application-debuggable'));
const permissions = [...badging.matchAll(/uses-permission: name='([^']+)'/g)].map(match => match[1]);
assert.deepEqual(permissions.sort(), ['android.permission.CAMERA', 'android.permission.INTERNET', 'com.motiongarden.game.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'].sort());
report.checks.push('Correct release ID/version, API 24 minimum, non-debuggable and camera-only media permissions');
report.assets = JSON.parse(execFileSync('python3', ['-c', `
import json,sys,zipfile
from pathlib import Path
root=Path(sys.argv[1]);apk=Path(sys.argv[2])
with zipfile.ZipFile(apk) as z:
 files=list((root/'public/licenses').iterdir())+list((root/'public/assets/audio/voice').glob('*.wav'))+list((root/'public/assets/demos').glob('*.mp4'))+list((root/'public/assets/fonts').iterdir())+list((root/'public/mediapipe').rglob('*'))
 files=[p for p in files if p.is_file()]
 for p in files:assert z.read('assets/public/'+p.relative_to(root/'public').as_posix())==p.read_bytes(),str(p)
 assert not any(n.endswith('.so') for n in z.namelist()),'Unexpected ABI-specific native binaries'
 assert not any('.signing' in n or n.endswith(('.p12','.jks','.keystore')) for n in z.namelist()),'Private signing material in package'
 c=json.loads(z.read('assets/capacitor.config.json'))
 assert c['server']=={'hostname':'localhost','androidScheme':'https','cleartext':False}
 assert not c['android']['webContentsDebuggingEnabled'] and c['android']['minWebViewVersion']==108
 assert c['plugins']['SystemBars']['insetsHandling']=='native'
 print(json.dumps({'byteMatchedFiles':len(files),'universalABI':True,'localHTTPS':True,'privateKeysExcluded':True}))
`, root, apk], { encoding: 'utf8' }));
report.checks.push('Videos, narration, fonts, MediaPipe and licenses match source; universal ABI, offline origin and no private keys');
report.status = 'PASS';
const output = process.env.QA_OUTPUT ?? '/private/tmp/mg-android-package';
await mkdir(output, { recursive: true }); await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2)+'\n');
console.log(JSON.stringify({ status: report.status, checks: report.checks, assets: report.assets, output }, null, 2));
