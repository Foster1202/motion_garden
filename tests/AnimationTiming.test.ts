import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rabbit3D } from '../src/game/3d/Rabbit3D';

test('Production rabbit completes its IK mode transition in 200 ms at low render FPS', async () => {
  const bytes = readFileSync(new URL('../model/dist/rabbit3d/rabbit_rounded.glb', import.meta.url));
  for (const fps of [5, 10, 60]) {
    const model = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const rabbit = new Rabbit3D(model.scene);
    try {
      rabbit.rig.setIKEnabled(true);
      rabbit.rig.setKneeBend(.6);
      for (let frame = 0; frame < Math.round(.2 * fps); frame++) rabbit.rig.update(1 / fps);
      assert.ok(Math.abs(rabbit.rig.ikSnapshot().weight - 1) < 1e-9);
      assert.ok(rabbit.rig.ikSnapshot().feet!.maximumContactError < .005);
      rabbit.rig.setIKEnabled(false);
      for (let frame = 0; frame < Math.round(.2 * fps); frame++) rabbit.rig.update(1 / fps);
      assert.ok(rabbit.rig.ikSnapshot().weight < 1e-9);
      assert.ok([...rabbit.rig.bones.values()].every(bone => [...bone.position.toArray(), ...bone.quaternion.toArray()].every(Number.isFinite)));
    } finally { rabbit.dispose(); }
  }
});
