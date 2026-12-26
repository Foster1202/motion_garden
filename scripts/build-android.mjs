import { access, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const debug = process.argv.includes('--debug');
if (process.argv.slice(2).some(argument => argument !== '--debug')) {
  throw new Error('Usage: node scripts/build-android.mjs [--debug]');
}
const localPath = async name => {
  try { return (await readFile(path.join(root, '.tooling', name), 'utf8')).trim(); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
};
const exists = async filename => {
  try { await access(filename); return true; } catch { return false; }
};
const configuredJavaHome = process.env.JAVA_HOME || await localPath('java-home.txt');
const javaHome = configuredJavaHome ? path.resolve(configuredJavaHome) : undefined;
const javaExecutable = javaHome ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
const defaultSdk = process.platform === 'darwin' ? path.join(homedir(), 'Library/Android/sdk')
  : process.platform === 'win32' && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android/Sdk')
    : path.join(homedir(), 'Android/Sdk');
const sdk = path.resolve(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
  || await localPath('android-sdk-path.txt') || defaultSdk);
if (!await exists(path.join(sdk, 'platforms', 'android-36', 'android.jar'))) {
  throw new Error('Android SDK Platform 36 is required. Set ANDROID_HOME or ANDROID_SDK_ROOT to the installed SDK.');
}
const environment = {
  ...process.env,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
  ANDROID_USER_HOME: process.env.ANDROID_USER_HOME || path.join(root, '.tooling/android-user'),
};
if (javaHome) {
  environment.JAVA_HOME = path.resolve(javaHome);
  const pathKey = Object.keys(environment).find(key => key.toLowerCase() === 'path') || 'PATH';
  environment[pathKey] = path.join(environment.JAVA_HOME, 'bin') + path.delimiter + (environment[pathKey] || '');
}
const javaVersion = spawnSync(javaExecutable, ['-XshowSettings:properties', '-version'], {
  env: environment, encoding: 'utf8', windowsHide: true,
});
if (javaVersion.status !== 0 || !/java\.specification\.version\s*=\s*21\b/.test(javaVersion.stderr || '')) {
  throw new Error('JDK 21 is required. Set JAVA_HOME to its installation directory.');
}

const signingNames = ['MOTION_GARDEN_KEYSTORE', 'MOTION_GARDEN_STORE_PASSWORD', 'MOTION_GARDEN_KEY_ALIAS', 'MOTION_GARDEN_KEY_PASSWORD'];
if (!debug) {
  if (!process.env.CI && signingNames.some(name => !environment[name])) {
    let signing = {};
    try { signing = JSON.parse(await readFile(path.join(root, '.signing/android-release.json'), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Local Android signing configuration could not be read. See docs/android-app.md.');
    }
    for (const [name, key] of signingNames.map((name, index) => [name, ['keystore', 'storePassword', 'alias', 'keyPassword'][index]])) {
      if (!environment[name] && signing[key]) environment[name] = signing[key];
    }
  }
  if (signingNames.some(name => !environment[name])) {
    throw new Error('Release signing is not configured. Provide the four MOTION_GARDEN signing variables; see docs/android-app.md.');
  }
  await access(environment.MOTION_GARDEN_KEYSTORE);
}

await access(path.join(root, 'dist/app/index.html'));
const localPropertiesPath = path.join(root, 'android/local.properties');
let localProperties = '';
try { localProperties = await readFile(localPropertiesPath, 'utf8'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const sdkProperty = `sdk.dir=${sdk.replaceAll('\\', '/')}`;
localProperties = /^sdk\.dir=.*$/m.test(localProperties)
  ? localProperties.replace(/^sdk\.dir=.*$/m, sdkProperty)
  : `${localProperties.trimEnd()}\n${sdkProperty}\n`;
await writeFile(localPropertiesPath, localProperties);

const runJava = (args, cwd = root) => {
  const result = spawnSync(javaExecutable, args, { cwd, env: environment, stdio: 'inherit', windowsHide: true });
  if (result.error) throw new Error('Android Java build tool could not start. Check JAVA_HOME.');
  if (result.status !== 0) throw new Error(`Android Java build tool failed (${result.status ?? result.signal}).`);
};
// Javac splits absolute paths containing the classpath delimiter, including generated R.jar paths.
const temporary = root.includes(path.delimiter) ? await mkdtemp(path.join(tmpdir(), 'motion-garden-android-')) : undefined;
try {
  runJava(['-Dorg.gradle.appname=gradlew', '-classpath', 'gradle/wrapper/gradle-wrapper.jar',
    'org.gradle.wrapper.GradleWrapperMain', '--no-daemon',
    ...(temporary ? [`-PmotionGardenBuildRoot=${temporary}`] : []),
    debug ? 'assembleDebug' : 'assembleRelease', ...(debug ? [] : ['lintRelease'])], path.join(root, 'android'));
  if (temporary) {
    await cp(path.join(temporary, 'app/outputs'), path.join(root, 'android/app/build/outputs'), { recursive: true });
  }
} finally {
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
if (!debug) {
  const source = path.join(root, 'android/app/build/outputs/apk/release/app-release.apk');
  const tools = (await readdir(path.join(sdk, 'build-tools')))
    .filter(name => /^\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$/.test(name))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  if (!tools) throw new Error('Android SDK Build Tools are required to verify the release signature.');
  runJava(['-jar', path.join(sdk, 'build-tools', tools, 'lib/apksigner.jar'), 'verify', '--verbose', source]);
  await mkdir(path.join(root, 'release/installers'), { recursive: true });
  await copyFile(source, path.join(root, 'release/installers/Motion-Garden-Android.apk'));
  console.log('Signed universal Android installer: release/installers/Motion-Garden-Android.apk');
}
