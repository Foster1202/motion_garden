import type { PoseFrame } from './poseTypes';

export interface PoseWorkerAssets { wasmRoot: string; modelPath: string }
export interface WorkerPoseResult { landmarks: PoseFrame['landmarks']; personMask: PoseFrame['personMask']; inferenceMs: number }
export type PoseWorkerRequest =
  | { type: 'initialize'; assets: PoseWorkerAssets; masks: boolean }
  | { type: 'detect'; bitmap: ImageBitmap; timestampMs: number; id: number };
export type PoseWorkerResponse =
  | { type: 'ready' }
  | { type: 'result'; id: number; result: WorkerPoseResult }
  | { type: 'error'; message: string };
