import { OrchardControls } from '../input/OrchardControls';
import { HumanPoseExtractor } from '../mocap/HumanPoseExtractor';
import { MotionRetargeter } from '../mocap/MotionRetargeter';
import { LEG_EXTENSION_CONFIG, type BerryMotionSample } from '../mocap/LegExtensionDetector';
import { PoseCamera } from '../vision/PoseCamera';
import { PoseEstimator } from '../vision/PoseEstimator';
import { PersonOnlyRenderer } from '../vision/PersonOnlyRenderer';
import { getGameSettings } from '../settings/gameSettings';
import { clearPosePerformance, recordPosePerformance } from '../performance/performanceMetrics';
import type { TrackingMode } from '../vision/trackingMode';
const neutral = (): BerryMotionSample => ({ leftLegExtensionAmount: 0, rightLegExtensionAmount: 0,
  lateralOffset: 0, lateralReliable: false, reliable: false, timestampMs: 0 });
export class BerryKickInput {
  private readonly controls: OrchardControls;
  get mode() { return this.camera ? 'camera' : 'keyboard'; }
  get assisted() { return !this.camera || this.controls.active; }
  private x = 0;
  private left = 0;
  private right = 0;
  private sample = neutral();
  private extractor = new HumanPoseExtractor();
  private retargeter = new MotionRetargeter();
  private camera?: PoseCamera;
  private estimator?: PoseEstimator;
  private preview?: PersonOnlyRenderer;
  private previewCanvas?: HTMLCanvasElement;
  private generation = 0;
  private connectedOnce = false;
  private paused = false;
  private destroyed = false;
  private lastFrame?: number;
  private stale = true;
  private poseFps = 0;
  constructor(onPause: () => void, private readonly onError: (message: string, disconnected: boolean) => void) {
    this.controls = new OrchardControls(onPause);
  }

  async startCamera(host: HTMLElement) {
    this.controls.resume();
    const generation = ++this.generation;
    this.releaseCamera(); this.sample = neutral(); this.extractor.resetLegMotion();
    const settings = getGameSettings();
    const fail = (message: string) => {
      if (generation !== this.generation || this.destroyed) return;
      ++this.generation;
      this.releaseCamera();
      this.sample = neutral();
      this.onError(message, this.connectedOnce);
    };
    const { lowPerformanceMode } = settings;
    const outputSegmentationMasks = !lowPerformanceMode && settings.backgroundProcessing;
    const camera = new PoseCamera({ lowPerformanceMode, onEnded: () => fail('相機已中斷，請重新開啟或使用鍵盤。') });
    this.camera = camera;
    const estimator = new PoseEstimator({ maxFps: lowPerformanceMode ? 10 : undefined, outputSegmentationMasks, onFrame: frame => {
      if (generation !== this.generation || this.paused || this.destroyed) return;
      const age = performance.now() - frame.timestampMs;
      if (!Number.isFinite(age) || age < 0 || age >= LEG_EXTENSION_CONFIG.maximumGapMs
        || (this.lastFrame !== undefined && frame.timestampMs <= this.lastFrame)) {
        this.invalidateCameraSample();
        return;
      }
      this.lastFrame = frame.timestampMs;
      this.stale = false;
      this.poseFps = frame.poseFps;
      recordPosePerformance(this, frame);
      this.sample = this.retargeter.retargetLegMotion(this.extractor.extractLegMotion(frame));
      this.preview?.render(frame, {
        background: outputSegmentationMasks ? settings.backgroundMode : 'none',
        showBodyKeypoints: settings.showBodyKeypoints, confidenceThreshold: settings.confidenceThreshold,
      });
    }, onError: error => fail(error.message) });
    this.estimator = estimator;
    try {
      const video = await camera.start();
      if (generation !== this.generation || this.destroyed) return;
      video.className = 'berry-camera-source';
      const canvas = document.createElement('canvas');
      canvas.className = 'berry-camera';
      host.append(video, canvas);
      this.previewCanvas = canvas;
      this.preview = new PersonOnlyRenderer(video, canvas, { nativeVideo: lowPerformanceMode || !settings.backgroundProcessing });
      await estimator.initialize();
      if (generation !== this.generation || this.destroyed) return;
      await estimator.start(video);
      if (generation !== this.generation || this.destroyed) return;
      this.connectedOnce = true;
      if (this.paused) estimator.pause();
    } catch (error) {
      if (generation !== this.generation || this.destroyed) return;
      fail(error instanceof Error ? error.message : '相機未能啟動。');
    }
  }
  update(dt: number): BerryMotionSample {
    if (this.paused) return { ...this.sample, lateralReliable: false, reliable: false };
    const age = this.frameAgeMs;
    if (!this.stale && (age === null || age >= LEG_EXTENSION_CONFIG.maximumGapMs)) this.invalidateCameraSample();
    const tracked = this.sample.lateralReliable && this.sample.reliable;
    this.x = Math.max(-1, Math.min(1, this.controls.move(this.x,
      this.sample.lateralReliable ? this.sample.lateralOffset : undefined, tracked, dt * .8, 1)));
    if (!this.controls.action && (tracked || !this.assisted)) {
      this.left = this.sample.leftLegExtensionAmount;
      this.right = this.sample.rightLegExtensionAmount;
      return { ...this.sample, lateralOffset: this.x };
    }
    const approach = (value: number, target: number) => value + (target - value) * (1 - Math.exp(-10 * dt));
    this.left = approach(this.left, Number(this.controls.left));
    this.right = approach(this.right, Number(this.controls.right));
    return { leftLegExtensionAmount: this.left, rightLegExtensionAmount: this.right,
      lateralOffset: this.x, lateralReliable: true, reliable: true, timestampMs: performance.now() };
  }
  private get frameAgeMs(): number | null {
    return this.lastFrame === undefined ? null : performance.now() - this.lastFrame;
  }
  get hasCameraReference() { return this.extractor.hasLegMotionReference; }
  get trackingMode(): TrackingMode {
    if (this.paused || this.stale || !this.sample.lateralReliable) return 'lost';
    const legs = this.sample.legTracking;
    return legs?.left.mode === 'full' && legs.right.mode === 'full' ? 'full' : 'partial';
  }
  trackingSnapshot() {
    return {
      ...this.extractor.legMotionSnapshot(),
      mode: this.trackingMode,
      status: this.paused ? 'paused' : this.stale ? 'waiting-for-frames'
        : this.sample.lateralReliable ? 'tracking' : 'waiting-for-pose',
      reliable: !this.paused && !this.stale && this.sample.lateralReliable,
      kickReliable: !this.paused && !this.stale && this.sample.reliable,
      lateralOffset: this.sample.lateralOffset, frameAgeMs: this.frameAgeMs,
      poseFps: this.paused || this.stale ? 0 : this.poseFps,
    };
  }
  private invalidateCameraSample() {
    this.stale = true;
    this.sample = this.extractor.suspendLegMotion('stale');
    this.preview?.clear();
  }
  pause() {
    this.left = this.right = 0;
    this.paused = true; this.controls.pause(); this.estimator?.pause(); this.preview?.clear();
    clearPosePerformance(this);
    if (this.mode === 'camera') {
      this.stale = true;
      this.sample = this.extractor.suspendLegMotion('paused');
    }
  }
  resume() {
    this.paused = false;
    this.controls.resume();
    this.sample = { ...this.sample, leftLegExtensionAmount: 0, rightLegExtensionAmount: 0,
      lateralReliable: false, reliable: false };
    this.preview?.clear(); this.estimator?.resume();
  }
  private releaseCamera() {
    this.sample = neutral();
    this.lastFrame = undefined; this.stale = true; this.poseFps = 0;
    clearPosePerformance(this);
    this.estimator?.destroy(); this.estimator = undefined; this.preview?.clear(); this.preview = undefined;
    this.previewCanvas?.remove(); this.previewCanvas = undefined; this.camera?.destroy(); this.camera = undefined;
  }
  destroy() { if (this.destroyed) return; this.destroyed = true; ++this.generation; this.releaseCamera();
    this.controls.destroy(); }
}
