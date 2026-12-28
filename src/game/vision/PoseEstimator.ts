import { assetPath, getPlatformAdapter } from '../../platform/PlatformAdapter';
import type { PoseFrame, PoseLandmark } from './poseTypes';
import { personMask, type PoseSegmentationMaskLike } from './poseMask';
import { PoseWorkerClient, type PoseWorkerRunner } from './PoseWorkerClient';
import type { WorkerPoseResult } from './poseWorkerProtocol';
export { personMask, type PoseSegmentationMaskLike } from './poseMask';

export interface PoseLandmarkerResultLike {
  landmarks: readonly (readonly PoseLandmark[])[];
  segmentationMasks?: readonly PoseSegmentationMaskLike[];
  close?(): void;
}

export interface PoseLandmarkerLike {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): PoseLandmarkerResultLike;
  close(): void;
}

export interface PoseEstimatorAssets {
  wasmRoot: string;
  modelPath: string;
}

export class PoseEstimatorError extends Error {
  constructor(readonly code: 'model-load' | 'inference' | 'cancelled', options?: ErrorOptions) {
    super(code === 'model-load'
      ? '未能載入動作偵測模型，請重試，或使用按鍵操作。'
      : code === 'inference'
        ? '動作偵測暫時中斷，請重試，或使用按鍵操作。'
        : '動作偵測啟動已取消。', options);
    this.name = 'PoseEstimatorError';
  }
}

export interface PoseEstimatorOptions {
  onFrame: (frame: PoseFrame) => void;
  onError?: (error: PoseEstimatorError) => void;
  maxFps?: number;
  preferWorker?: boolean;
  createWorkerRunner?: () => PoseWorkerRunner;
  outputSegmentationMasks?: boolean;
  baseUrl?: string;
  createLandmarker?: (assets: PoseEstimatorAssets, outputSegmentationMasks: boolean) => Promise<PoseLandmarkerLike>;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
  now?: () => number;
}

export function poseEstimatorAssets(baseUrl: string): PoseEstimatorAssets {
  return { wasmRoot: assetPath('mediapipe/wasm', baseUrl), modelPath: assetPath('mediapipe/models/pose_landmarker_lite.task', baseUrl) };
}

async function createLandmarker(assets: PoseEstimatorAssets, outputSegmentationMasks: boolean): Promise<PoseLandmarkerLike> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(assets.wasmRoot);
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: assets.modelPath, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.55,
    minPosePresenceConfidence: 0.55,
    minTrackingConfidence: 0.55,
    outputSegmentationMasks,
  });
}

export class PoseEstimator {
  private readonly options: PoseEstimatorOptions;
  private readonly requestFrame: (callback: FrameRequestCallback) => number;
  private readonly cancelFrame: (id: number) => void;
  private readonly now: () => number;
  private readonly intervalMs: number;
  private readonly outputSegmentationMasks: boolean;
  private landmarker?: PoseLandmarkerLike;
  private worker?: PoseWorkerRunner;
  private startingWorker?: PoseWorkerRunner;
  private workerBusy = false;
  private workerFailed = false;
  private runGeneration = 0;
  private initializing?: Promise<void>;
  private video?: HTMLVideoElement;
  private frameId?: number;
  private running = false;
  private destroyed = false;
  private generation = 0;
  private startGeneration = 0;
  private lastVideoTime = -1;
  private lastInferenceMs = -Infinity;
  private lastTimestampMs = -Infinity;
  private previousFrameMs?: number;
  private poseFps = 0;
  private totalInferenceMs = 0;
  private inferenceCount = 0;

  constructor(options: PoseEstimatorOptions) {
    this.options = options;
    this.requestFrame = options.requestFrame ?? requestAnimationFrame.bind(globalThis);
    this.cancelFrame = options.cancelFrame ?? cancelAnimationFrame.bind(globalThis);
    this.now = options.now ?? (() => performance.now());
    const maxFps = Math.max(1, Math.min(25, options.maxFps ?? 25));
    // Allow a 1 ms margin for refresh timestamps rounded just below the 10 FPS interval.
    this.intervalMs = 1000 / maxFps - (maxFps === 10 ? 1 : 0);
    this.outputSegmentationMasks = options.outputSegmentationMasks ?? true;
  }

  initialize(): Promise<void> {
    if (this.destroyed) return Promise.reject(new PoseEstimatorError('cancelled'));
    if (this.landmarker || this.worker) return Promise.resolve();
    if (this.initializing) return this.initializing;
    const generation = this.generation;
    const assets = poseEstimatorAssets(this.options.baseUrl ?? import.meta.env?.BASE_URL ?? '/');
    const pending = (async () => {
      try {
        const useWorker = !this.workerFailed && (this.options.preferWorker ?? getPlatformAdapter().name === 'android')
          && !this.options.createLandmarker && (this.options.createWorkerRunner ||
            (typeof Worker !== 'undefined' && typeof createImageBitmap === 'function'));
        if (useWorker) {
          let worker: PoseWorkerRunner | undefined;
          try {
            worker = (this.options.createWorkerRunner ?? (() => new PoseWorkerClient()))();
            this.startingWorker = worker;
            const absoluteAssets = {
              wasmRoot: new URL(assets.wasmRoot, globalThis.location?.href ?? 'http://localhost/').href,
              modelPath: new URL(assets.modelPath, globalThis.location?.href ?? 'http://localhost/').href,
            };
            await worker.initialize(absoluteAssets, this.outputSegmentationMasks);
            if (this.destroyed || generation !== this.generation) throw new PoseEstimatorError('cancelled');
            this.worker = worker;
            return;
          } catch (error) {
            worker?.close();
            this.workerFailed = true;
            if (this.destroyed || generation !== this.generation) throw new PoseEstimatorError('cancelled', { cause: error });
          } finally { this.startingWorker = undefined; }
        }
        const landmarker = await (this.options.createLandmarker ?? createLandmarker)(assets, this.outputSegmentationMasks);
        if (this.destroyed || generation !== this.generation) {
          landmarker.close();
          throw new PoseEstimatorError('cancelled');
        }
        this.landmarker = landmarker;
      } catch (error) {
        if (error instanceof PoseEstimatorError) throw error;
        throw new PoseEstimatorError('model-load', { cause: error });
      }
    })();
    this.initializing = pending;
    void pending.finally(() => {
      if (this.initializing === pending) this.initializing = undefined;
    }).catch(() => undefined);
    return pending;
  }

  async start(video: HTMLVideoElement): Promise<void> {
    const generation = this.generation;
    const startGeneration = ++this.startGeneration;
    await this.initialize();
    if (this.destroyed || generation !== this.generation || startGeneration !== this.startGeneration) {
      throw new PoseEstimatorError('cancelled');
    }
    this.pause();
    this.video = video;
    this.lastVideoTime = -1;
    this.resume();
  }

  pause(): void {
    ++this.startGeneration;
    ++this.runGeneration;
    this.running = false;
    if (this.frameId !== undefined) this.cancelFrame(this.frameId);
    this.frameId = undefined;
    this.previousFrameMs = undefined;
    this.poseFps = 0;
  }

  resume(): void {
    if (this.destroyed || this.running || (!this.landmarker && !this.worker) || !this.video) return;
    this.running = true;
    this.lastInferenceMs = -Infinity;
    this.schedule();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    ++this.generation;
    this.pause();
    this.startingWorker?.close();
    this.startingWorker = undefined;
    this.worker?.close();
    this.worker = undefined;
    const landmarker = this.landmarker;
    this.landmarker = undefined;
    this.video = undefined;
    try { landmarker?.close(); } catch {
      // Camera ownership is separate; callers must still be able to release it.
    }
  }

  private schedule(): void {
    if (this.running && !this.destroyed) this.frameId = this.requestFrame(this.tick);
  }

  private emit(result: WorkerPoseResult, timestampMs: number, imageWidth: number, imageHeight: number,
    inferenceBackend: 'worker' | 'main') {
    this.totalInferenceMs += result.inferenceMs;
    this.inferenceCount++;
    if (this.previousFrameMs !== undefined) {
      const fps = 1000 / Math.max(1, timestampMs - this.previousFrameMs);
      this.poseFps = this.poseFps === 0 ? fps : this.poseFps * .8 + fps * .2;
    }
    this.previousFrameMs = timestampMs;
    this.options.onFrame({ ...result, timestampMs, imageWidth, imageHeight, inferenceBackend,
      poseFps: this.poseFps, averageInferenceMs: this.totalInferenceMs / this.inferenceCount });
  }

  private detectInWorker(video: HTMLVideoElement, timestampMs: number) {
    const worker = this.worker!;
    const generation = this.runGeneration;
    const { videoWidth, videoHeight } = video;
    this.workerBusy = true;
    void worker.detect(video, timestampMs).then(result => {
      if (!this.running || this.destroyed || generation !== this.runGeneration) return;
      // Keep the existing stale-input boundary; never credit a delayed captured pose.
      if (this.now() - timestampMs > 250) return;
      this.emit(result, timestampMs, videoWidth, videoHeight, 'worker');
    }).catch(async () => {
      if (this.destroyed || worker !== this.worker) return;
      worker.close();
      this.worker = undefined;
      this.workerFailed = true;
      try { await this.initialize(); } catch (error) {
        if (!this.destroyed) { this.pause(); this.options.onError?.(error as PoseEstimatorError); }
      }
    }).finally(() => { this.workerBusy = false; });
  }

  private readonly tick: FrameRequestCallback = (timestampMs): void => {
    this.frameId = undefined;
    if (!this.running || this.destroyed) return;
    const video = this.video;
    if (video && (this.landmarker || this.worker) && !this.workerBusy && video.readyState >= 2 && video.videoWidth > 0
      && video.currentTime !== this.lastVideoTime && timestampMs - this.lastInferenceMs >= this.intervalMs) {
      this.lastVideoTime = video.currentTime;
      this.lastInferenceMs = timestampMs;
      const modelTimestamp = Math.max(timestampMs, this.lastTimestampMs + 0.001);
      this.lastTimestampMs = modelTimestamp;
      if (this.worker) {
        this.detectInWorker(video, modelTimestamp);
        this.schedule();
        return;
      }
      try {
        const startedMs = this.now();
        const result = this.landmarker!.detectForVideo(video, modelTimestamp);
        try {
          const inferenceMs = Math.max(0, this.now() - startedMs);
          const mask = this.outputSegmentationMasks ? result.segmentationMasks?.[0] : undefined;
          this.emit({ landmarks: result.landmarks[0], personMask: mask ? personMask(mask) : undefined, inferenceMs },
            timestampMs, video.videoWidth, video.videoHeight, 'main');
        } finally {
          result.close?.();
        }
      } catch (error) {
        this.pause();
        this.options.onError?.(new PoseEstimatorError('inference', { cause: error }));
      }
    }
    this.schedule();
  };
}
