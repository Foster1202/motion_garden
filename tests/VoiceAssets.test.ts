import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const repository = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('docs/voice-processing.json', repository), 'utf8')) as {
  clips: {
    id: string;
    processing: { added_leading_silence_frames: number; added_trailing_silence_frames: number };
    source: { path: string; sha256: string };
    output: { path: string; sha256: string; metrics: { frames: number; duration_seconds: number; true_peak_dbfs: number; integrated_lufs: number } };
  }[];
};
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

test('selected Cantonese recordings retain source provenance and ship bounded complete mono voice files', () => {
  const expected = [
    'apple-complete', 'apple-drop', 'apple-lower', 'apple-move', 'apple-next', 'apple-raise', 'apple-ready',
    'apple-return', 'apple-success', 'berry-complete', 'berry-left', 'berry-ready', 'berry-return', 'berry-right',
    'berry-success', 'calibration-bend', 'calibration-standing', 'camera-failed', 'carrot-complete', 'carrot-grabbed',
    'carrot-hold', 'carrot-ready', 'carrot-stand', 'carrot-success', 'comfort', 'home-arrow', 'home-bridge',
    'home-complete', 'home-ground', 'home-half', 'home-lantern', 'home-left', 'home-near', 'home-ready', 'home-right',
    'home-step', 'knees', 'next-carrot', 'rest', 'resume', 'retry', 'safety', 'ten-seconds', 'tracking-lost', 'wrist',
  ];
  assert.deepEqual(manifest.clips.map(clip => clip.id).sort(), expected);
  assert.deepEqual(readdirSync(new URL('public/assets/audio/voice/', repository)).sort(), expected.map(id => `${id}.wav`));
  for (const clip of manifest.clips) {
    assert.match(clip.source.path, /^assets\/audio-sources\/[^/]+\.m4a$/);
    assert.match(clip.source.sha256, /^[0-9a-f]{64}$/);
    assert.equal(clip.output.path, `public/assets/audio/voice/${clip.id}.wav`);
    assert.ok(clip.output.metrics.true_peak_dbfs <= -3.7);
    assert.ok(clip.output.metrics.integrated_lufs <= -19.8);
    const bytes = readFileSync(new URL(clip.output.path, repository));
    assert.equal(hash(bytes), clip.output.sha256, `${clip.id} matches its processing manifest`);
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
    assert.equal(bytes.readUInt16LE(20), 1);
    assert.equal(bytes.readUInt16LE(22), 1);
    assert.equal(bytes.readUInt32LE(24), 44100);
    assert.equal(bytes.readUInt16LE(34), 16);
    assert.equal(bytes.toString('ascii', 36, 40), 'data');
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    assert.equal(bytes.length - 44, clip.output.metrics.frames * 2);
    assert.ok(clip.output.metrics.duration_seconds > .4 && clip.output.metrics.duration_seconds <= 6);
    let peak = 0;
    for (let offset = 44; offset < bytes.length; offset += 2) {
      peak = Math.max(peak, Math.abs(bytes.readInt16LE(offset)) / 32768);
    }
    assert.ok(peak > .01 && peak <= .65, `${clip.id} has a nonzero bounded signal`);
    assert.equal(bytes.readInt16LE(44), 0);
    assert.equal(bytes.readInt16LE(bytes.length - 2), 0);
    assert.equal(bytes.readInt16LE(44 + 2 * clip.processing.added_leading_silence_frames), 0);
    assert.equal(bytes.readInt16LE(bytes.length - 2 - 2 * clip.processing.added_trailing_silence_frames), 0);
  }
});
