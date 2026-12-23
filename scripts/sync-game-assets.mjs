import { copyFile, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const actions = ['idle', 'bend', 'grab', 'return', 'pull', 'celebrate'];
const rabbitFiles = actions.flatMap(action => [`rabbit_${action}.png`, `rabbit_${action}.json`])
  .concat(['rabbit_animations.json', 'rabbit_attachment_points.json']);
const sceneLayers = ['background_far', 'background_mid', 'platform', 'foreground', 'soil_patch', 'carrot', 'basket'];
const sceneMetadataFile = 'carrot_scene_assets.json';
const claySource = path.join(root, 'model/assets/illustrated/clay_garden/runtime');
const clayFiles = [
  ...['background_far', 'background_mid', 'platform', 'foreground', 'soil_patch', 'basket', 'basket-front'].map(name => `carrot/${name}.webp`),
  ...['background', 'foreground', 'tree_left', 'tree_right', 'basket'].map(name => `berry/berry_${name}.webp`),
  'berry/berry.webp',
  ...['background', 'foreground', 'tree', 'basket', 'basket-front'].map(name => `apple/${name}.webp`),
  ...['background', 'carrot', 'berry', 'apple', 'home-game'].map(name => `menu/${name}.webp`),
  ...['background', 'still', 'branch-left', 'branch-right', 'apple', 'raspberry', 'cloud',
    'foreground-left', 'foreground-right', 'flower-cream', 'flower-peach', 'leaf-gold', 'leaf-green',
    'wing-left', 'wing-right', 'butterfly-body', 'rabbit-shadow', 'rabbit-ear-left',
    'rabbit-ear-right', 'rabbit-arm', 'rabbit-body'].map(name => `cover/${name}.webp`),
];
const groups = [
  { name: 'berry_kick', source: path.join(root, 'model/dist/berry_kick'), files: ['berry_background.png', 'berry_foreground.png', 'berry_tree_left.png', 'berry_tree_right.png', 'berry.png', 'berry_basket.png', 'manifest.json', 'tree-art-v2.json'] },
  { name: 'rabbit', source: path.join(root, 'model/dist/rabbit'), files: rabbitFiles },
  { name: 'rabbit3d', source: path.join(root, 'model/dist/rabbit3d'), files: ['rabbit_realtime.glb', 'rabbit_carrot.glb', 'rabbit_rounded.glb', 'rabbit_berry_rounded.glb'], optionalFiles: ['rabbit_realtime_v3.glb'] },
  { name: 'carrot3d', source: path.join(root, 'model/dist/carrot3d'), files: ['carrot_realtime.glb'] },
  { name: 'carrot_pull', source: path.join(root, 'model/assets/rendered/carrot_pull'),
    files: [...sceneLayers.map(layer => `${layer}.png`), sceneMetadataFile] },
  { name: 'clay_garden', source: claySource, files: [...clayFiles, 'manifest.json'] },
];

// Validate all sources before replacing any public asset group.
for (const group of groups) {
  const available = await readdir(group.source, { recursive: true });
  group.files.push(...(group.optionalFiles ?? []).filter(file => available.includes(file)));
  for (const file of group.files) {
    if (!available.includes(file.split('/').join(path.sep))) {
      throw new Error(`${group.name} asset missing: ${path.join(group.source, file)}`);
    }
    if (file.endsWith('.json')) JSON.parse(await readFile(path.join(group.source, file), 'utf8'));
  }
}
const sceneSource = groups.find(group => group.name === 'carrot_pull').source;
const metadata = JSON.parse(await readFile(path.join(sceneSource, sceneMetadataFile), 'utf8'));
if (metadata.schemaVersion !== 1 || metadata.canvas?.join(',') !== '1920,1080') {
  throw new Error('Carrot Pull scene metadata is missing or incompatible');
}
for (const layer of sceneLayers) {
  const spec = metadata.layers?.[layer];
  if (spec?.file !== `${layer}.png`) throw new Error(`Invalid Carrot Pull layer metadata: ${layer}`);
  const bytes = await readFile(path.join(sceneSource, spec.file));
  if (createHash('sha256').update(bytes).digest('hex') !== spec.sha256) {
    throw new Error(`Carrot Pull asset does not match metadata: ${spec.file}`);
  }
}
const clayManifest = JSON.parse(await readFile(path.join(claySource, 'manifest.json'), 'utf8'));
if (clayManifest.schemaVersion !== 1 || !clayManifest.files ||
    Object.keys(clayManifest.files).length !== clayFiles.length) {
  throw new Error('Clay garden manifest is missing or incompatible');
}
for (const file of clayFiles) {
  const bytes = await readFile(path.join(claySource, file));
  if (createHash('sha256').update(bytes).digest('hex') !== clayManifest.files[file]?.sha256) {
    throw new Error(`Clay garden asset does not match metadata: ${file}`);
  }
}

for (const group of groups) {
  const destination = path.join(root, 'public/assets', group.name);
  const staging = `${destination}.syncing`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  for (const file of group.files) {
    const target = path.join(staging, file);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(path.join(group.source, file), target);
  }
  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  console.log(`Synced ${group.files.length} ${group.name} assets to public/assets/${group.name}`);
}
