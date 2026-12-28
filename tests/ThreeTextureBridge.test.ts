import assert from 'node:assert/strict';
import test from 'node:test';
import type Phaser from 'phaser';
import { ThreeTextureBridge } from '../src/game/3d/ThreeTextureBridge';
import { LowPerformanceDrawGate } from '../src/game/3d/threeRenderQuality';

test('WebGL bridge uploads its source directly without allocating or reading a CPU canvas', () => {
  const canvas = { width: 1300, height: 720 } as HTMLCanvasElement;
  let uploads = 0;
  const texture = { add(name: string, index: number, x: number, y: number, width: number, height: number) {
    assert.deepEqual([name, index, x, y, width, height], ['__BASE', 0, 0, 0, 1300, 720]);
  }, source: [{ update() { uploads++; } }] };
  const scene = { game: { renderer: { gl: {} } }, textures: {
    create(key: string, source: HTMLCanvasElement, width: number, height: number) {
      assert.equal(key, 'rabbit'); assert.equal(source, canvas);
      assert.deepEqual([width, height], [1300, 720]); return texture;
    }, createCanvas() { assert.fail('WebGL must not allocate an intermediate CanvasTexture'); },
  } } as unknown as Phaser.Scene;
  const bridge = new ThreeTextureBridge(scene, 'rabbit', canvas);
  assert.equal(bridge.texture, texture);
  assert.equal(uploads, 0);
  bridge.refresh(); bridge.refresh();
  assert.equal(uploads, 2);
});

test('Canvas renderer retains a copied frame and replaces it with clear/draw/upload ordering', () => {
  const canvas = { width: 380, height: 368 } as HTMLCanvasElement;
  const operations: string[] = [];
  const texture = { context: {
    clearRect() { operations.push('clear'); },
    drawImage(source: HTMLCanvasElement) { assert.equal(source, canvas); operations.push('draw'); },
  }, refresh() { operations.push('refresh'); } };
  const scene = { game: { renderer: {} }, textures: {
    create() { assert.fail('Canvas mode must use a retained copy'); },
    createCanvas() { return texture; },
  } } as unknown as Phaser.Scene;
  const bridge = new ThreeTextureBridge(scene, 'rabbit', canvas);
  bridge.refresh();
  assert.deepEqual(operations, ['clear', 'draw', 'refresh']);
});

test('30 Hz drawing skips high refresh frames and never catches up a queue after a stall', () => {
  const gate = new LowPerformanceDrawGate();
  let frames = 0;
  for (let frame = 0; frame < 120; frame++) if (gate.isDue(frame * 1000 / 120)) frames++;
  assert.equal(frames, 30);
  assert.equal(gate.isDue(5000), true);
  assert.equal(gate.isDue(5001), false);
  assert.equal(gate.isDue(5034), true);
});
