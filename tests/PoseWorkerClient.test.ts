import assert from 'node:assert/strict';
import test from 'node:test';
import { PoseWorkerClient } from '../src/game/vision/PoseWorkerClient';
import type { PoseWorkerRequest, PoseWorkerResponse } from '../src/game/vision/poseWorkerProtocol';

test('Worker client transfers one captured bitmap and releases pending work on close', async () => {
  let clientWorker!: MockWorker;
  let captureCount = 0, bitmapCloses = 0;
  const bitmap = { close() { bitmapCloses++; } } as ImageBitmap;
  const originalWorker = globalThis.Worker;
  const originalCapture = globalThis.createImageBitmap;
  class MockWorker {
    onmessage?: (event: MessageEvent<PoseWorkerResponse>) => void;
    onerror?: (event: ErrorEvent) => void;
    onmessageerror?: () => void;
    messages: PoseWorkerRequest[] = [];
    terminated = false;
    constructor() { clientWorker = this; }
    postMessage(message: PoseWorkerRequest, transfer: Transferable[]) {
      this.messages.push(message);
      if (message.type === 'initialize') queueMicrotask(() => this.send({ type: 'ready' }));
      else assert.deepEqual(transfer, [bitmap]);
    }
    send(message: PoseWorkerResponse) { this.onmessage?.({ data: message } as MessageEvent<PoseWorkerResponse>); }
    terminate() { this.terminated = true; }
  }
  globalThis.Worker = MockWorker as unknown as typeof Worker;
  globalThis.createImageBitmap = (async () => { captureCount++; return bitmap; }) as typeof createImageBitmap;
  try {
    const client = new PoseWorkerClient();
    await client.initialize({ wasmRoot: '/wasm', modelPath: '/model' }, false);
    const first = client.detect({} as HTMLVideoElement, 1);
    await Promise.resolve();
    await assert.rejects(client.detect({} as HTMLVideoElement, 2), /unavailable/);
    assert.equal(captureCount, 1);
    clientWorker.send({ type: 'result', id: 1, result: { landmarks: [{ x: .2, y: .3 }], personMask: undefined, inferenceMs: 7 } });
    assert.equal((await first).inferenceMs, 7);
    assert.equal(bitmapCloses, 1);
    const second = client.detect({} as HTMLVideoElement, 3);
    await Promise.resolve();
    client.close(); client.close();
    await assert.rejects(second, /closed/);
    assert.equal(clientWorker.terminated, true);
    assert.equal(bitmapCloses, 2);
    await assert.rejects(client.detect({} as HTMLVideoElement, 4), /unavailable/);
    assert.equal(captureCount, 2);
  } finally {
    globalThis.Worker = originalWorker;
    globalThis.createImageBitmap = originalCapture;
  }
});
