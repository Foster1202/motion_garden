import type { PoseWorkerAssets, PoseWorkerRequest, PoseWorkerResponse, WorkerPoseResult } from './poseWorkerProtocol';

export interface PoseWorkerRunner {
  initialize(assets: PoseWorkerAssets, masks: boolean): Promise<void>;
  detect(video: HTMLVideoElement, timestampMs: number): Promise<WorkerPoseResult>;
  close(): void;
}

export class PoseWorkerClient implements PoseWorkerRunner {
  private readonly worker: Worker;
  private pending?: { resolve(value?: WorkerPoseResult): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };
  private closed = false;
  private busy = false;
  private sequence = 0;

  constructor() {
    this.worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<PoseWorkerResponse>) => {
      if (data.type === 'error') this.fail(new Error(data.message));
      else if (data.type === 'ready') this.finish();
      else if (data.id === this.sequence) this.finish(data.result);
    };
    this.worker.onerror = event => { event.preventDefault(); this.fail(new Error('Pose worker failed.')); };
    this.worker.onmessageerror = () => this.fail(new Error('Pose worker message failed.'));
  }

  async initialize(assets: PoseWorkerAssets, masks: boolean): Promise<void> {
    await this.request({ type: 'initialize', assets, masks }, [], 15000);
  }

  async detect(video: HTMLVideoElement, timestampMs: number): Promise<WorkerPoseResult> {
    if (this.closed || this.busy) throw new Error('Pose worker is unavailable.');
    this.busy = true;
    let bitmap: ImageBitmap | undefined;
    try {
      bitmap = await createImageBitmap(video);
      if (this.closed) throw new Error('Pose worker closed during capture.');
      const result = await this.request({ type: 'detect', bitmap, timestampMs, id: ++this.sequence }, [bitmap], 5000);
      return result!;
    } finally {
      // A transferred bitmap is detached; close also releases failed captures.
      bitmap?.close();
      this.busy = false;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.fail(new Error('Pose worker closed.'));
    this.worker.terminate();
  }

  private request(message: PoseWorkerRequest, transfer: Transferable[], timeoutMs: number): Promise<WorkerPoseResult | undefined> {
    if (this.closed || this.pending) return Promise.reject(new Error('Pose worker is unavailable.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('Pose worker timed out.')), timeoutMs);
      this.pending = { resolve, reject, timer };
      try { this.worker.postMessage(message, transfer); } catch (error) { this.fail(error as Error); }
    });
  }

  private finish(result?: WorkerPoseResult): void {
    const pending = this.pending;
    this.pending = undefined;
    if (pending) { clearTimeout(pending.timer); pending.resolve(result); }
  }

  private fail(error: Error): void {
    const pending = this.pending;
    this.pending = undefined;
    if (pending) { clearTimeout(pending.timer); pending.reject(error); }
  }
}
