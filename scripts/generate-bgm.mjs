import { fileURLToPath } from 'node:url';
import { gardenMorning, orchardWaltz } from './music/garden-orchard.mjs';
import { littleHarvest, berryBounce } from './music/harvest-berry.mjs';
import { arrival, bridge, lantern, starlitBase, starlitBrook, starlitHome, starlitSteps } from './music/starlit.mjs';
import { level, measure, mix, render, writeTrack } from './music/render.mjs';

const output = process.argv[2] ?? fileURLToPath(new URL('../public/assets/audio/bgm/', import.meta.url));
const target = -20;
for (const [id, score, tempo, beatsPerBar] of [
  ['garden-morning', gardenMorning, 80, 4],
  ['little-harvest', littleHarvest, 96, 4],
  ['berry-bounce', berryBounce, 110, 4],
  ['orchard-waltz', orchardWaltz, 90, 3],
]) {
  const track = render(score, tempo, 16 * beatsPerBar);
  writeTrack(output, id, track, level(track, target));
}

const journey = [
  ['starlit-journey', starlitBase, 1],
  ['starlit-steps', starlitSteps, 0.82],
  ['starlit-brook', starlitBrook, 0.77],
  ['starlit-home', starlitHome, 0.77],
].map(([id, score, volume]) => [id, render(score, 104, 64), volume]);
const denseMix = mix(journey.map(([, track, volume]) => [track, volume]));
const gain = level(denseMix, target);
journey.forEach(([id, track, volume]) => writeTrack(output, id, track, gain * volume));
const { lufs, peak } = measure(denseMix);
console.log(`Starlit all-stem mix: ${(lufs + 20 * Math.log10(gain)).toFixed(1)} LUFS-I, ${(peak + 20 * Math.log10(gain)).toFixed(1)} dBTP`);

for (const [id, score, beats, lufs] of [
  ['lantern', lantern, 3.3, -23],
  ['bridge', bridge, 3, -23],
  ['arrival', arrival, 9.25, -20],
]) {
  const track = render(score, 104, beats, false);
  writeTrack(output, `starlit-${id}`, track, level(track, lufs));
}
