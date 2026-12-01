import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const rate = 32000;
const tau = 2 * Math.PI;
const midiOffsets = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midi(pitch) {
  if (typeof pitch === 'number') return pitch;
  const [, letter, accidental, octave] = /^([A-G])([#b]?)(-?\d+)$/.exec(pitch);
  return (Number(octave) + 1) * 12 + midiOffsets[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
}

const instruments = {
  piano: { attack: 0.009, release: 0.58, partials: [
    [1, 0.66, 2.6], [1.0017, 0.19, 1.55], [0.9981, 0.13, 1.42],
    [2.0007, 0.22, 1.04], [2.0043, 0.10, 0.82], [3.0027, 0.11, 0.54],
    [4.012, 0.042, 0.34], [6.021, 0.021, 0.21],
  ] },
  harp: { attack: 0.006, release: 0.32, partials: [
    [1, 0.68, 1.72], [2.0002, 0.24, 0.86], [3.001, 0.13, 0.45],
    [4.003, 0.095, 0.3], [6.009, 0.054, 0.18], [8.013, 0.033, 0.12],
  ] },
  pluck: { attack: 0.006, release: 0.23, partials: [
    [1, 0.59, 1.19], [1.0025, 0.13, 0.92], [2.003, 0.23, 0.43],
    [3, 0.115, 0.31], [4.012, 0.16, 0.25], [5.018, 0.08, 0.16], [7.045, 0.032, 0.115],
  ] },
  wood: { attack: 0.004, release: 0.15, partials: [
    [1, 0.85, 0.53], [3.94, 0.18, 0.13], [8.73, 0.097, 0.046],
    [12.1, 0.044, 0.033], [2.004, 0.10, 0.2],
  ] },
  bell: { attack: 0.008, release: 0.56, partials: [
    [1, 0.64, 1.34], [2.0008, 0.22, 0.73], [2.758, 0.136, 0.35],
    [4.106, 0.075, 0.19], [5.41, 0.041, 0.14],
  ] },
  pad: { attack: 0.41, release: 0.91, partials: [
    [0.997, 0.21, 8], [1.0026, 0.25, 8], [1, 0.27, 8],
    [1.998, 0.082, 5.3], [2.006, 0.065, 6.5], [3.001, 0.036, 5.1],
  ] },
  bass: { attack: 0.014, release: 0.19, partials: [
    [1, 0.87, 1.38], [2.0001, 0.26, 0.68], [3.0004, 0.1, 0.37], [4.003, 0.037, 0.23],
  ] },
};
const reflections = [
  [0.019, 0.075, 0.030], [0.033, 0.030, 0.066], [0.057, 0.061, 0.019],
  [0.079, 0.023, 0.064], [0.104, -0.035, 0.025], [0.151, 0.038, -0.023],
  [0.178, 0.02, 0.046], [0.231, -0.037, 0.027], [0.283, 0.024, -0.032],
  [0.355, 0.018, 0.022], [0.419, -0.017, 0.024], [0.517, 0.018, -0.015],
  [0.642, 0.011, 0.012], [0.751, -0.008, 0.010],
].map(([time, left, right]) => [Math.round(time * rate), left, right]);

export function render(score, bpm, beats, loop = true) {
  const secondsPerBeat = 60 / bpm;
  const length = Math.round(beats * secondsPerBeat * rate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  let seed = 27727;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  score((instrument, pitch, beat, duration, velocity, pan = 0) => {
    const tone = instruments[instrument];
    const frequency = 440 * 2 ** ((midi(pitch) - 69) / 12);
    const amplitude = velocity * (0.969 + 0.062 * random());
    const attack = tone?.attack ?? 0.006;
    const release = tone?.release ?? 0.14;
    const held = duration * secondsPerBeat;
    const onset = Math.round(Math.max(0, beat * secondsPerBeat + (random() - 0.5) * 0.016) * rate);
    const count = Math.round((held + release * 2.2) * rate);
    const place = (Math.max(-1, Math.min(1, pan + (random() - 0.5) * 0.14)) + 1) * Math.PI / 4;
    const leftGain = Math.cos(place) * amplitude;
    const rightGain = Math.sin(place) * amplitude;
    const parts = tone?.partials.filter(([ratio]) => ratio * frequency < rate * 0.43).map(([ratio, level, decay]) => {
      const phase = (random() - 0.5) * (instrument === 'pad' ? tau : 2.3);
      const step = tau * frequency * ratio / rate;
      const fall = Math.exp(-1 / (rate * decay * (instrument === 'piano' ? (240 / frequency) ** 0.19 : 1)));
      const color = ratio >= 2 ? 0.54 + velocity * 0.54 : 1;
      return { sin: Math.sin(phase), cos: Math.cos(phase), realStep: Math.cos(step) * fall, imagStep: Math.sin(step) * fall, level: level * color };
    });
    let air = 0;
    let filteredAir = 0;
    for (let i = 0; i < count; i++) {
      let index = onset + i;
      if (index >= length) {
        if (!loop) break;
        index %= length;
      }
      const time = i / rate;
      const rise = Math.min(1, time / attack);
      const tail = Math.max(0, time - held) / release;
      const envelope = rise * rise * Math.exp(-2.7 * tail) * Math.min(1, (count - i) / (rate * 0.025));
      let sample = 0;
      if (parts) {
        for (const part of parts) {
          sample += part.sin * part.level;
          const sin = part.sin * part.realStep + part.cos * part.imagStep;
          part.cos = part.cos * part.realStep - part.sin * part.imagStep;
          part.sin = sin;
        }
        if (time < 0.045 && instrument !== 'pad') {
          const oldAir = air;
          air += 0.42 * (random() * 2 - 1 - air);
          sample += (air - oldAir) * Math.exp(-time * 117) * 0.12;
        }
      } else if (instrument === 'brush') {
        air += 0.45 * (random() * 2 - 1 - air);
        filteredAir += 0.15 * (air - filteredAir);
        sample = (air - filteredAir) * Math.exp(-time * 22) * 0.38;
      } else if (instrument === 'kick') {
        sample = Math.sin(tau * (51 * time + 1.85 * (1 - Math.exp(-time * 21)))) * Math.exp(-time * 25) * 0.73;
      } else {
        throw new Error(`Unknown instrument ${instrument}`);
      }
      const value = sample * envelope;
      left[index] += value * leftGain;
      right[index] += value * rightGain;
    }
  });

  const wetLeft = new Float32Array(length);
  const wetRight = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let l = left[i];
    let r = right[i];
    for (const [delay, a, b] of reflections) {
      const from = i - delay;
      if (from < 0 && !loop) continue;
      const index = from < 0 ? from + length : from;
      l += left[index] * a + right[index] * b;
      r += right[index] * a + left[index] * b;
    }
    const edge = loop ? 1 : Math.min(1, i / (rate * 0.018), (length - 1 - i) / (rate * 0.22));
    wetLeft[i] = l * edge;
    wetRight[i] = r * edge;
  }
  return [wetLeft, wetRight];
}

export function mix(tracks) {
  const length = tracks[0][0][0].length;
  const combined = [new Float32Array(length), new Float32Array(length)];
  for (const [track, volume] of tracks) {
    for (let channel = 0; channel < 2; channel++) {
      for (let i = 0; i < length; i++) combined[channel][i] += track[channel][i] * volume;
    }
  }
  return combined;
}

function ffmpeg(args, input) {
  const process = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', ...args], { input, maxBuffer: 4 * 1024 * 1024 });
  if (process.error) throw process.error;
  if (process.status !== 0) throw new Error(process.stderr.toString());
  return process.stderr.toString();
}

function pcm(track, gain = 1) {
  const [left, right] = track;
  const data = Buffer.allocUnsafe(left.length * 8);
  for (let i = 0; i < left.length; i++) {
    data.writeFloatLE(left[i] * gain, i * 8);
    data.writeFloatLE(right[i] * gain, i * 8 + 4);
  }
  return data;
}

const raw = ['-f', 'f32le', '-ar', String(rate), '-ac', '2', '-i', 'pipe:0'];

export function measure(track) {
  const result = ffmpeg([...raw, '-af', 'ebur128=peak=true', '-f', 'null', '-'], pcm(track));
  const [, lufs, peak] = /I:\s*(-?[\d.]+) LUFS[\s\S]*True peak:\s*Peak:\s*(-?[\d.]+) dBFS/.exec(result.split('Summary:').at(-1));
  return { lufs: Number(lufs), peak: Number(peak) };
}

export function level(track, target) {
  const { lufs, peak } = measure(track);
  return 10 ** (Math.min(target - lufs, -3 - peak) / 20);
}

export function writeTrack(directory, id, track, gain) {
  mkdirSync(directory, { recursive: true });
  ffmpeg(['-loglevel', 'error', '-y', ...raw, '-map_metadata', '-1', '-fflags', '+bitexact',
    '-flags:a', '+bitexact', '-sample_fmt', 's16', '-c:a', 'flac', '-compression_level', '8', join(directory, `${id}.flac`)], pcm(track, gain));
  const { lufs, peak } = measure(track);
  const delta = 20 * Math.log10(gain);
  console.log(`${id}: ${track[0].length} frames, ${(track[0].length / rate).toFixed(3)} s, ${(lufs + delta).toFixed(1)} LUFS-I, ${(peak + delta).toFixed(1)} dBTP`);
}
