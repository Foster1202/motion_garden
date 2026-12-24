import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Box3, DoubleSide, Mesh, Raycaster, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrchardStride } from '../src/game/3d/OrchardStride';
import { Rabbit3D } from '../src/game/3d/Rabbit3D';
import { RabbitHandTracker } from '../src/game/3d/interaction/RabbitHandTracker';
import type { RabbitBoneName } from '../src/game/3d/rabbit3dConfig';

const variants = [
  { source: 'rabbit_carrot', rounded: 'rabbit_rounded' },
  { source: 'rabbit_realtime', rounded: 'rabbit_berry_rounded' },
] as const;
const sides = ['L', 'R'] as const;

async function load(name: string) {
  const bytes = readFileSync(new URL(`../model/dist/rabbit3d/${name}.glb`, import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return new Rabbit3D(gltf.scene);
}

function bonePosition(rabbit: Rabbit3D, name: RabbitBoneName) {
  return rabbit.model.worldToLocal(rabbit.rig.bones.get(name)!.getWorldPosition(new Vector3()));
}

function mesh(rabbit: Rabbit3D, name: string) {
  const object = rabbit.model.getObjectByName(name);
  assert.ok(object instanceof Mesh, `Missing mesh ${name}`);
  return object;
}

function points(object: Mesh) {
  object.updateWorldMatrix(true, false);
  if (object instanceof SkinnedMesh) {
    object.skeleton.update();
    object.computeBoundingBox();
    object.computeBoundingSphere();
  }
  return Array.from({ length: object.geometry.attributes.position.count }, (_, index) =>
    object.getVertexPosition(index, new Vector3()).applyMatrix4(object.matrixWorld));
}

function bounds(object: Mesh) {
  return new Box3().setFromPoints(points(object));
}

function intersectsVolume(first: Mesh, second: Mesh) {
  const box = bounds(second);
  for (const material of Array.isArray(second.material) ? second.material : [second.material]) material.side = DoubleSide;
  const ray = new Raycaster();
  const direction = new Vector3(.391, .217, 1).normalize();
  const vertices = points(first);
  const stride = Math.max(1, Math.floor(vertices.length / 180));
  for (let index = 0; index < vertices.length; index += stride) {
    const point = vertices[index];
    if (!box.containsPoint(point)) continue;
    ray.set(point, direction);
    const hits = ray.intersectObject(second, false).map(hit => hit.distance)
      .filter((distance, index, all) => index === 0 || Math.abs(distance - all[index - 1]) > 1e-5);
    if (hits.length % 2 === 1) return true;
  }
  return false;
}

for (const variant of variants) {
  test(`${variant.rounded} blinks and breathes without moving the rig or drifting`, async () => {
    const rabbit = await load(variant.rounded);
    try {
      const expression = rabbit.expression!;
      const eye = mesh(rabbit, 'Rabbit_Eye_L');
      const ear = mesh(rabbit, 'Rabbit_Ear_R');
      const body = mesh(rabbit, 'Rabbit_Body');
      const initial = { eye: eye.scale.y, ear: ear.quaternion.clone(), body: body.scale.clone() };
      const bones = [...rabbit.rig.bones.values()];
      rabbit.pivot.scale.x = -1;
      rabbit.rig.update(1);
      const matrices = bones.map(bone => bone.matrixWorld.clone());
      for (let i = 0; i < 161; i++) expression.update(1 / 60);
      assert.ok(eye.scale.y < initial.eye * .1);
      assert.ok(ear.quaternion.angleTo(initial.ear) > .005);
      assert.ok(body.scale.distanceTo(initial.body) > .001);
      const paused = eye.scale.y;
      expression.update(0);
      assert.equal(eye.scale.y, paused);
      for (let i = 0; i < 600; i++) expression.update(1 / 60);
      assert.equal(eye.scale.y, initial.eye);
      assert.ok(Math.abs(ear.quaternion.length() - 1) < 1e-6);
      assert.ok(body.scale.distanceTo(initial.body) < .025);
      rabbit.pivot.updateMatrixWorld(true);
      bones.forEach((bone, i) => assert.ok(bone.matrixWorld.equals(matrices[i]), bone.name));
    } finally { rabbit.dispose(); }
  });

  test(`${variant.rounded} lifts one foot and clears the gait on the next rig commit`, async () => {
    const rabbit = await load(variant.rounded);
    try {
      const stride = new OrchardStride();
      const feet = () => {
        rabbit.pivot.updateMatrixWorld(true);
        return sides.map(side => bounds(mesh(rabbit, `Rabbit_Leg_${side}`)).min.y);
      };
      rabbit.rig.update(1);
      const rest = feet();
      for (const [i, step] of [1, -1].entries()) {
        stride.liftFoot(rabbit.rig, step);
        const raised = feet();
        assert.ok(raised[i] > rest[i] + .04);
        assert.equal(raised[1 - i], rest[1 - i]);
        rabbit.rig.update(1 / 60);
        assert.deepEqual(feet(), rest);
      }
    } finally { rabbit.dispose(); }
  });

  test(`${variant.rounded} raises attached shoulders while retaining the original rig and distal Rest points`, async () => {
    const [source, rounded] = await Promise.all([load(variant.source), load(variant.rounded)]);
    try {
      assert.equal(rounded.rig.bones.size, 19);
      assert.equal(rounded.rig.version, source.rig.version);
      assert.equal(rounded.rig.armControl, source.rig.armControl);
      for (const side of sides) {
        const oldShoulder = bonePosition(source, `upper_arm.${side}`);
        const shoulder = bonePosition(rounded, `upper_arm.${side}`);
        assert.ok(shoulder.y > oldShoulder.y + .04 && shoulder.y < oldShoulder.y + .15);
        assert.ok(Math.abs(shoulder.x) <= Math.abs(oldShoulder.x) + 1e-5);
        for (const part of ['forearm', 'hand'] as const) {
          assert.ok(bonePosition(source, `${part}.${side}`).distanceTo(bonePosition(rounded, `${part}.${side}`)) < 2e-5,
            `${part}.${side} Rest moved away from the existing interaction range`);
        }
        const connector = mesh(rounded, `Rabbit_Shoulder_${side}`);
        assert.equal(connector.parent, rounded.rig.bones.get('body'));
      }
    } finally { source.dispose(); rounded.dispose(); }
  });

  test(`${variant.rounded} has fuller head and ears and preserves grounded soles`, async () => {
    const [source, rounded] = await Promise.all([load(variant.source), load(variant.rounded)]);
    try {
      for (const name of ['Rabbit_Head', 'Rabbit_Ear_L', 'Rabbit_Ear_R']) {
        const oldSize = bounds(mesh(source, name)).getSize(new Vector3());
        const size = bounds(mesh(rounded, name)).getSize(new Vector3());
        assert.ok(size.z > oldSize.z * 1.01, `${name} did not become fuller in depth`);
        assert.ok(size.x >= oldSize.x * .98, `${name} became narrower`);
      }
      for (const side of sides) {
        const oldBounds = new Box3().setFromPoints(points(mesh(source, `Rabbit_Leg_${side}`))
          .map(point => source.model.worldToLocal(point)));
        const newBounds = new Box3().setFromPoints(points(mesh(rounded, `Rabbit_Leg_${side}`))
          .map(point => rounded.model.worldToLocal(point)));
        assert.ok(Math.abs(oldBounds.min.y - newBounds.min.y) < 2e-5, `${side} sole changed height`);
        const oldSize = oldBounds.getSize(new Vector3());
        const size = newBounds.getSize(new Vector3());
        assert.ok(size.x > oldSize.x * 1.05 && size.z > oldSize.z * 1.05, `${side} feet did not become fuller`);
        const oldArm = bounds(mesh(source, `Rabbit_Arm_${side}`)).getSize(new Vector3());
        const arm = bounds(mesh(rounded, `Rabbit_Arm_${side}`)).getSize(new Vector3());
        assert.ok(arm.z > oldArm.z * 1.05, `${side} arm and paw profile did not become fuller`);
      }
    } finally { source.dispose(); rounded.dispose(); }
  });

  test(`${variant.rounded} keeps shoulder surfaces connected through side and forward raises`, async () => {
    const rabbit = await load(variant.rounded);
    try {
      const torso = mesh(rabbit, 'Rabbit_Body');
      const head = mesh(rabbit, 'Rabbit_Head');
      for (const plane of [0, 90]) {
        for (const raise of [0, 45, 90]) {
          for (const side of ['left', 'right'] as const) rabbit.rig.setArmRotation(side, raise, 0, plane);
          rabbit.rig.setHeadRotation(15, 10, 7);
          for (let frame = 0; frame < 90; frame++) rabbit.rig.update(1 / 60);
          rabbit.pivot.updateMatrixWorld(true);
          for (const side of sides) {
            const connector = mesh(rabbit, `Rabbit_Shoulder_${side}`);
            const arm = mesh(rabbit, `Rabbit_Arm_${side}`);
            assert.ok(intersectsVolume(connector, torso) || intersectsVolume(torso, connector),
              `${side} connector separates from torso at ${raise} degrees / plane ${plane}`);
            assert.ok(intersectsVolume(connector, arm) || intersectsVolume(arm, connector),
              `${side} connector separates from arm at ${raise} degrees / plane ${plane}`);
            assert.ok(!intersectsVolume(arm, head),
              `${side} arm enters the head at ${raise} degrees / plane ${plane}`);
          }
        }
      }
    } finally { rabbit.dispose(); }
  });

  test(`${variant.rounded} tracks stable palms after shaping and returns without drift`, async () => {
    const rabbit = await load(variant.rounded);
    try {
      const tracker = new RabbitHandTracker(rabbit);
      const initial = tracker.sample();
      assert.ok(initial.valid && tracker.palmRadius > 0 && tracker.palmRadius < .4);
      for (const raise of [0, 45, 90, 45, 0]) {
        rabbit.rig.setArmRotation('left', raise, 0, 35);
        rabbit.rig.setArmRotation('right', raise, 0, 35);
        for (let frame = 0; frame < 90; frame++) rabbit.rig.update(1 / 60);
        const sample = tracker.sample();
        assert.ok(sample.valid);
        for (const side of sides) {
          const grip = side === 'L' ? sample.leftGripPosition : sample.rightGripPosition;
          const arm = mesh(rabbit, `Rabbit_Arm_${side}`);
          const armBounds = bounds(arm).expandByScalar(.02);
          assert.ok(armBounds.containsPoint(grip), `${side} measured palm lies outside the shaped arm`);
        }
      }
      const final = tracker.sample();
      assert.ok(final.leftGripPosition.distanceTo(initial.leftGripPosition) < 2e-5);
      assert.ok(final.rightGripPosition.distanceTo(initial.rightGripPosition) < 2e-5);
    } finally { rabbit.dispose(); }
  });
}

test('orchard gait caps fast movement and settles at rest across frame rates', () => {
  for (const fps of [20, 30, 60, 120]) {
    const stride = new OrchardStride();
    let previous = 0, cycles = 0;
    for (let i = 0; i < 4 * fps; i++) {
      const step = stride.update(590 / fps, 1 / fps);
      if (step < 0 && previous >= 0) cycles++;
      previous = step;
      assert.ok(Math.abs(step) <= 1);
    }
    assert.equal(cycles, 6);
    for (let i = 0; i < fps; i++) previous = stride.update(0, 1 / fps);
    assert.ok(Math.abs(previous) < .001 && Math.abs(stride.travel) < .001);
  }
});
