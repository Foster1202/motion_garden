import { clearPosePerformance, recordPosePerformance } from '../performance/performanceMetrics';
import { getGameSettings, type GameSettings } from '../settings/gameSettings';
import { PersonOnlyRenderer } from '../vision/PersonOnlyRenderer';
import { PoseCamera } from '../vision/PoseCamera';
import { PoseEstimator } from '../vision/PoseEstimator';
import type { PoseFrame } from '../vision/poseTypes';
import type { TrackingMode } from '../vision/trackingMode';
import { HOME_MAXIMUM_FRAME_GAP_MS, HomeStepDetector } from './HomeStepDetector';
import type { HomeFoot, HomeLane } from './RabbitHomeRound';

interface TimedStep {
  foot: HomeFoot;
  timeMs: number;
}

export interface RabbitHomeSample {
  steps: TimedStep[];
  lane: HomeLane | null;
}

const emptySample = (): RabbitHomeSample => ({ steps: [], lane: null });

export class RabbitHomeInput {
  private detector = new HomeStepDetector();
  private camera?: PoseCamera;
  private estimator?: PoseEstimator;
  private preview?: PersonOnlyRenderer;
  private estimatorReady = false;
  // Keep a failed reconnect distinct from first-open permission denial.
  private connectedOnce = false;
  private phase: TrackingMode = 'lost';
  private stanceReady = false;
  private generation = 0;
  private paused = false;
  private destroyed = false;
  private lastFrame?: number;
  private keys = emptySample();
  private motion = emptySample();

  constructor(private readonly onPause: () => void, private readonly onError: (message: string, disconnected: boolean) => void) {
    window.addEventListener('keydown', this.onKey);
  }

  get trackingMode() {
    if (!this.camera) return 'unavailable';
    return this.estimatorReady ? this.phase : 'opening';
  }
  get cameraReadyForSteps() { return this.stanceReady; }

  async startCamera(host: HTMLElement): Promise<boolean> {
    if (this.destroyed) return false;
    const generation = ++this.generation;
    this.releaseCamera();
    const settings = getGameSettings();
    const current = () => generation === this.generation && !this.destroyed;
    const fail = (message: string) => {
      if (!current()) return;
      ++this.generation;
      this.releaseCamera();
      this.onError(message, this.connectedOnce);
    };
    const low = settings.lowPerformanceMode;
    const camera = new PoseCamera({ lowPerformanceMode: low,
      onEnded: () => fail('相機已中斷。'),
    });
    this.camera = camera;
    try {
      const video = await camera.start();
      if (!current()) return false;
      video.className = 'home-camera-source';
      video.setAttribute('aria-hidden', 'true');
      const canvas = document.createElement('canvas');
      canvas.className = 'home-camera';
      canvas.setAttribute('aria-hidden', 'true');
      this.preview = new PersonOnlyRenderer(video, canvas, { nativeVideo: low || !settings.backgroundProcessing });
      host.append(video, canvas);
      const estimator = new PoseEstimator({
        maxFps: low ? 10 : undefined,
        outputSegmentationMasks: !low && settings.backgroundProcessing,
        onFrame: frame => { if (current() && !this.paused) this.onFrame(frame, settings); },
        onError: error => fail(error.message),
      });
      this.estimator = estimator;
      await estimator.start(video);
      if (!current()) return false;
      this.estimatorReady = this.connectedOnce = true;
      if (this.paused) estimator.pause();
      return true;
    } catch (error) {
      fail(error instanceof Error ? error.message : '未能開啟相機。');
      return false;
    }
  }

  beginWalking(): void {
    this.detector.beginWalking();
  }

  update(acceptMotion: boolean) {
    if (this.lastFrame !== undefined && performance.now() - this.lastFrame >= HOME_MAXIMUM_FRAME_GAP_MS) {
      this.clearTracking();
    }
    const keys = this.keys;
    const motion = this.motion;
    this.keys = emptySample();
    this.motion = emptySample();
    // Prefer a deliberate button press over a camera event for the same action.
    const keyStep = keys.steps.length > 0;
    return {
      keyStep,
      manual: keyStep || keys.lane !== null,
      steps: keyStep || !acceptMotion ? keys.steps : motion.steps,
      lane: keys.lane ?? (acceptMotion ? motion.lane : null),
    };
  }

  pause(): void {
    this.paused = true;
    this.keys = emptySample();
    if (this.estimatorReady) this.estimator?.pause();
    this.clearTracking();
  }

  resume(): void {
    this.paused = false;
    if (this.estimatorReady) this.estimator?.resume();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    ++this.generation;
    this.releaseCamera();
    window.removeEventListener('keydown', this.onKey);
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.onPause();
      return;
    }
    if (this.paused
      || (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable]'))) return;
    switch (event.code) {
      case 'KeyQ': this.keys.steps.push({ foot: 'left', timeMs: event.timeStamp }); break;
      case 'KeyE': this.keys.steps.push({ foot: 'right', timeMs: event.timeStamp }); break;
      case 'ArrowLeft': this.keys.lane = -1; break;
      case 'ArrowRight': this.keys.lane = 1; break;
      default: return;
    }
    event.preventDefault();
  };

  private onFrame(frame: PoseFrame, settings: GameSettings): void {
    const age = performance.now() - frame.timestampMs;
    if (!Number.isFinite(age) || age < 0 || age >= HOME_MAXIMUM_FRAME_GAP_MS) {
      this.clearTracking();
      return;
    }
    this.lastFrame = frame.timestampMs;
    recordPosePerformance(this, frame);
    this.preview?.render(frame, {
      background: settings.lowPerformanceMode || !settings.backgroundProcessing ? 'none' : settings.backgroundMode,
      showBodyKeypoints: settings.showBodyKeypoints,
      confidenceThreshold: settings.confidenceThreshold,
    });
    const sample = this.detector.update(frame, settings.confidenceThreshold);
    this.phase = sample.trackingMode;
    this.stanceReady = sample.ready;
    if (!sample.ready) {
      this.motion = emptySample();
      return;
    }
    if (sample.step) this.motion.steps.push({ foot: sample.step, timeMs: frame.timestampMs });
    if (sample.shift) this.motion.lane = sample.shift;
  }

  private clearTracking(): void {
    this.lastFrame = undefined;
    this.phase = 'lost';
    this.stanceReady = false;
    this.detector.interrupt();
    this.motion = emptySample();
    this.preview?.clear();
    clearPosePerformance(this);
  }

  private releaseCamera(): void {
    this.clearTracking();
    this.detector = new HomeStepDetector();
    this.estimator?.destroy();
    this.estimator = undefined;
    this.estimatorReady = false;
    this.preview?.canvas.remove();
    this.preview = undefined;
    this.camera?.destroy();
    this.camera = undefined;
  }
}
