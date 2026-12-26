import { createReadStream } from 'node:fs';
import { lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const RELEASE_FILES = Object.freeze([
  'Motion-Garden-Android.apk',
  'Motion-Garden-mac-universal.dmg',
]);

export async function computeReleaseChecksums(directory) {
  const lines = [];
  for (const name of RELEASE_FILES) {
    const file = path.join(directory, name);
    const info = await lstat(file);
    if (!info.isFile() || info.size === 0) throw new Error(`Missing regular, nonempty release artifact: ${name}`);
    const digest = createHash('sha256');
    for await (const chunk of createReadStream(file)) digest.update(chunk);
    lines.push(`${digest.digest('hex')}  ${name}\n`);
  }
  return lines.join('');
}

export async function writeReleaseChecksums(directory) {
  const checksums = await computeReleaseChecksums(directory);
  const temporary = path.join(directory, `.SHA256SUMS-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, checksums, { flag: 'wx', mode: 0o644 });
    await rename(temporary, path.join(directory, 'SHA256SUMS'));
  } finally {
    await rm(temporary, { force: true });
  }
  return checksums;
}

export async function verifyReleaseChecksums(directory) {
  const expected = await readFile(path.join(directory, 'SHA256SUMS'), 'utf8');
  if (expected !== await computeReleaseChecksums(directory)) throw new Error('Release artifacts do not match SHA256SUMS.');
}

async function main() {
  const args = process.argv.slice(2);
  const check = args[0] === '--check';
  if (check) args.shift();
  if (args.length > 1 || args[0]?.startsWith('-')) {
    throw new Error('Usage: node scripts/release-checksums.mjs [--check] [directory]');
  }
  const directory = path.resolve(args[0] ?? 'release/installers');
  if (check) await verifyReleaseChecksums(directory);
  else await writeReleaseChecksums(directory);
  console.log(`${check ? 'Verified' : 'Wrote'} SHA256SUMS for both release installers.`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) await main();
