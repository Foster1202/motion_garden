import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function validateReleaseTag(tag, version) {
  if (typeof version !== 'string') throw new Error('package.json must define a semantic version.');
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(version);
  if (!match || match[0] !== version) {
    throw new Error('Installer releases support stable vX.Y.Z versions without prerelease or build metadata.');
  }
  if (typeof tag !== 'string' || tag !== `v${version}`) {
    throw new Error(`Release tag must exactly match v${version}.`);
  }
  return { tag, version, prerelease: false };
}

async function main() {
  if (process.argv.length > 3) throw new Error('Usage: node scripts/validate-release.mjs [vVERSION]');
  const tag = process.argv[2] ?? process.env.RELEASE_TAG
    ?? (process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined);
  const project = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const result = validateReleaseTag(tag, project.version);
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT,
      Object.entries(result).map(([key, value]) => `${key}=${value}\n`).join(''));
  }
  console.log(`Validated stable release ${result.tag}.`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) await main();
