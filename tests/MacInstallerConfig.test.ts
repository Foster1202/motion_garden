import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const credentials = ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'];
const inspect = (values: Record<string, string>) => execFileSync(process.execPath, ['-e', `
  const config = require('./desktop/installer.cjs');
  console.log(JSON.stringify({ identity: config.mac.identity, hardened: config.mac.hardenedRuntime,
    notarize: config.mac.notarize, force: config.forceCodeSigning, link: process.env.CSC_LINK ?? null }));
`], { encoding: 'utf8', env: { ...process.env, ...Object.fromEntries(credentials.map(name => [name, ''])), ...values },
  stdio: ['ignore', 'pipe', 'pipe'] });

test('empty optional Apple Secrets select ad-hoc signing without a certificate file path', () => {
  assert.deepEqual(JSON.parse(inspect({})), {
    identity: '-', hardened: false, notarize: false, force: false, link: null,
  });
});

test('complete Apple Secrets retain the certificate and require signing and notarization', () => {
  const result = JSON.parse(inspect(Object.fromEntries(credentials.map(name => [name, 'configured']))));
  assert.equal(result.link, 'configured');
  assert.equal(result.hardened, true);
  assert.equal(result.notarize, true);
  assert.equal(result.force, true);
  assert.equal(result.identity, undefined);
});

test('partial Apple Secrets fail instead of silently producing an ad-hoc release', () => {
  assert.throws(() => inspect({ CSC_LINK: 'configured' }), /Incomplete Mac release signing configuration/);
});
