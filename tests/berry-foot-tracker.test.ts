import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { OrthographicCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rabbit3D } from '../src/game/3d/Rabbit3D';
import { RabbitFootTracker, projectToLogical } from '../src/game/3d/RabbitFootTracker';
import { BERRY_CONFIG, footInTrunk, measureBerryReach, treeTrunkZone } from '../src/game/berry/berryConfig';

async function fixture(model = 'rabbit_realtime') {
  const bytes = readFileSync(new URL(`../public/assets/rabbit3d/${model}.glb`, import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '');
  return new Rabbit3D(gltf.scene);
}
const camera = () => {
  const result = new OrthographicCamera(-3, 3, 3, -1, .1, 30);
  result.position.z = 10;
  result.updateProjectionMatrix();
  return result;
};
const viewport = { x: 0, y: 0, width: 1600, height: 900 };

test('actual GLB left and right legs extend continuously outward, independently, and reset', async () => {
  const rabbit = await fixture();
  const position = (side: 'L' | 'R') => rabbit.rig.bones.get(`foot.${side}`)!.getWorldPosition(new Vector3());
  const restL = position('L'), restR = position('R');
  let previous = restL.x;
  for (const amount of [.25, .5, .75, 1]) {
    rabbit.rig.setLegExtension('L', amount);
    rabbit.rig.update(10);
    assert.ok(position('L').x > previous);
    assert.ok(position('R').distanceTo(restR) < 1e-7);
    previous = position('L').x;
  }
  const extended = position('L');
  rabbit.rig.setLegExtension('R', 1);
  rabbit.rig.update(10);
  assert.ok(position('R').x < restR.x - .15);
  assert.ok(Math.abs(position('R').x + extended.x) < 1e-5);
  console.log('Berry foot model measurements', { rest: restL.toArray(), extended: extended.toArray() });
  rabbit.rig.resetPose(true);
  assert.ok(position('L').distanceTo(restL) < 1e-7);
  rabbit.rig.setKneeBend(.5);
  rabbit.rig.setLegExtension('L', .5);
  rabbit.rig.update(10);
  assert.ok(position('L').x > restL.x);
  rabbit.dispose();
});

test('foot projection follows root translation, uniform scale, mirroring and camera', async () => {
  const rabbit = await fixture();
  const cam = camera();
  const tracker = new RabbitFootTracker(rabbit, cam, viewport);
  const rest = tracker.sample();
  assert.ok(rest.left.visible && rest.right.visible);
  rabbit.pivot.position.x += 1;
  const shifted = tracker.sample();
  assert.ok(Math.abs(shifted.left.x - rest.left.x - 1600 / 6) < 1e-5);
  rabbit.pivot.scale.set(-2, 2, 2);
  const scaled = tracker.sample();
  assert.ok(scaled.left.x < scaled.right.x);
  assert.ok(Math.abs((scaled.right.x - scaled.left.x) / (rest.left.x - rest.right.x) - 2) < 1e-5);
  cam.position.x += .5;
  assert.ok(tracker.sample().left.x < scaled.left.x);
  tracker.viewport = { x: 10, y: 20, width: 800, height: 450 };
  const resized = tracker.sample();
  tracker.viewport = viewport;
  assert.ok(Math.abs(resized.left.x - (10 + tracker.sample().left.x / 2)) < 1e-5);
  rabbit.dispose();
});

test('projection rejects offscreen, behind-camera and invalid positions', () => {
  const cam = camera();
  assert.equal(projectToLogical(new Vector3(100, 0, 0), cam, viewport).visible, false);
  assert.equal(projectToLogical(new Vector3(0, 0, 20), cam, viewport).visible, false);
  assert.equal(projectToLogical(new Vector3(NaN, 0, 0), cam, viewport).visible, false);
  assert.equal(projectToLogical(new Vector3(0, 0, 0), cam, viewport).visible, true);
});

test('a small rendered paw extension reaches the expanded trunk while the ankle stays outside', async () => {
  const rabbit = await fixture();
  const pixels = rabbit.pixelsPerUnit;
  const cam = new OrthographicCamera(-800 / pixels, 800 / pixels, 730 / pixels, -170 / pixels, .1, 50);
  cam.position.z = 12;
  rabbit.pivot.scale.x = -1;
  const tracker = new RabbitFootTracker(rabbit, cam, viewport);
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? -1 : 1;
    const distance = Math.abs(BERRY_CONFIG.tree[side] - viewport.width / 2) - 73;
    rabbit.pivot.position.x = sign * distance / pixels;
    const zone = treeTrunkZone(side);
    assert.equal(footInTrunk(tracker.samplePaws()[side], zone), false);
    rabbit.rig.setLegExtension(side, BERRY_CONFIG.extensionThreshold);
    rabbit.rig.update(10);
    assert.equal(footInTrunk(tracker.sample()[side], zone), false);
    const paw = tracker.samplePaws()[side];
    assert.ok(Math.abs(paw.x - BERRY_CONFIG.tree[side]) > 17.1, 'The paw remains outside the previous width');
    assert.equal(footInTrunk(paw, zone), true);
    rabbit.rig.resetPose(true);
  }
  rabbit.dispose();
});

test('production Berry paws reach both trunks from the kick prompt through the movement limit', async () => {
  const rabbit = await fixture('rabbit_berry_rounded');
  rabbit.pivot.scale.x = -1;
  for (const scale of [.5, .75, 1, 1.25, 1.5]) {
    const p = rabbit.pixelsPerUnit * scale;
    const cam = new OrthographicCamera(-800 / p, 800 / p, 730 / p, -170 / p, .1, 50);
    cam.position.z = 12;
    rabbit.pivot.position.x = 0;
    const tracker = new RabbitFootTracker(rabbit, cam, viewport);
    const { gentleReach, maxTravel } = measureBerryReach(rabbit, tracker);
    const promptTravel = 800 - BERRY_CONFIG.tree.left - gentleReach;
    assert.ok(promptTravel < maxTravel);
    if (scale === 1) assert.equal(gentleReach, 73);
    for (const side of ['left', 'right'] as const) {
      for (const travel of [promptTravel, maxTravel]) {
        rabbit.pivot.position.x = (side === 'left' ? -travel : travel) / p;
        for (const amount of [BERRY_CONFIG.extensionThreshold, 1]) {
          rabbit.rig.setLegExtension(side, amount);
          rabbit.rig.update(10);
          assert.ok(footInTrunk(tracker.samplePaws()[side], treeTrunkZone(side)),
            `scale=${scale} side=${side} travel=${travel} extension=${amount}`);
          rabbit.rig.resetPose(true);
        }
      }
    }
  }
  rabbit.dispose();
});
