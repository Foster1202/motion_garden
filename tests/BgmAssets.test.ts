import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BGM_TRACKS, bgmUrl } from '../src/game/systems/bgmCatalog';

const rate = 32000;

function frames(id: string) {
  const file = readFileSync(new URL(`../public${bgmUrl(id)}`, import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'fLaC');
  assert.equal(file[4] & 0x7f, 0);
  const streamInfo = file.readBigUInt64BE(18);
  assert.equal(Number(streamInfo >> 44n), rate);
  assert.equal(Number((streamInfo >> 41n) & 7n) + 1, 2);
  assert.equal(Number((streamInfo >> 36n) & 31n) + 1, 16);
  return Number(streamInfo & ((1n << 36n) - 1n));
}

test('all five catalog recordings carry their full 16-bar loop at the authored tempo', () => {
  assert.equal(BGM_TRACKS.length, 5);
  for (const { id, bpm } of BGM_TRACKS) {
    const beats = id === 'orchard-waltz' ? 48 : 64;
    assert.equal(frames(id), Math.round(rate * beats * 60 / bpm), id);
  }
});

test('all three journey stems match the base loop to the frame; cues are complete one-shots', () => {
  const journeyLength = frames('starlit-journey');
  for (const layer of ['steps', 'brook', 'home']) assert.equal(frames(`starlit-${layer}`), journeyLength);
  for (const [cue, beats] of [['lantern', 3.3], ['bridge', 3], ['arrival', 9.25]] as const) {
    assert.equal(frames(`starlit-${cue}`), Math.round(rate * beats * 60 / 104));
  }
});
