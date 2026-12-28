import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { personMask } from './poseMask';
import type { PoseWorkerRequest, PoseWorkerResponse } from './poseWorkerProtocol';

const host = globalThis as unknown as {
  onmessage: (event: MessageEvent<PoseWorkerRequest>) => void;
  postMessage(message: PoseWorkerResponse, transfer?: Transferable[]): void;
};
let model: PoseLandmarker | undefined;
let masks = false;
host.onmessage = async ({ data }) => {
  try {
    if (data.type === 'initialize') {
      masks = data.masks;
      model = await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(data.assets.wasmRoot, true), {
        baseOptions: { modelAssetPath: data.assets.modelPath, delegate: 'CPU' },
        runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: .55, minPosePresenceConfidence: .55, minTrackingConfidence: .55,
        outputSegmentationMasks: masks,
      });
      host.postMessage({ type: 'ready' });
    } else {
      const started = performance.now();
      try {
        if (!model) throw new Error('Pose worker is not initialized.');
        const result = model.detectForVideo(data.bitmap, data.timestampMs);
        try {
          const inferenceMs = performance.now() - started;
          const mask = masks ? result.segmentationMasks?.[0] : undefined;
          const alphaMask = mask ? personMask(mask) : undefined;
          host.postMessage({ type: 'result', id: data.id,
            result: { landmarks: result.landmarks[0], personMask: alphaMask, inferenceMs } },
          alphaMask ? [alphaMask.alpha.buffer] : []);
        } finally { result.close(); }
      } finally { data.bitmap.close(); }
    }
  } catch (error) {
    host.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
