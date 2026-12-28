import { KeyboardMotionInput } from './KeyboardMotionInput';
import { MediapipeMotionInput, type MediapipeInputOptions } from './MediapipeMotionInput';
import type { MotionInput, MotionInputStatus, MotionSample } from './MotionInput';
import { PoseDebugOverlay } from '../vision/PoseDebugOverlay';
import type { CalibrationProfile } from '../calibration/calibrationTypes';
import { manualMotionRange } from '../settings/motionRange';
import { GameIntroLayout } from '../ui/GameIntroLayout';
import type { PoseFrame, PoseSnapshot } from '../vision/poseTypes';
import { CAMERA_STATUS } from '../vision/trackingMode';

export interface MotionCaptureEvents {
  onFrame?: (frame: PoseFrame, pose: PoseSnapshot, profile: CalibrationProfile) => void;
  isRoundIdle: () => boolean;
  onCameraFailed?: () => void;
  onReferenceReset?: () => void;
  onStatus?: (status: MotionInputStatus) => void;
}

export class MotionInputController implements MotionInput {
  private active?: MediapipeMotionInput;
  private keyboard?: KeyboardMotionInput;
  private keyboardActive = false;
  private preview?: PoseDebugOverlay;
  private readonly personStatus = document.createElement('p');
  private readonly panel: HTMLElement;
  private readonly intro: GameIntroLayout;
  private destroyed = false;
  private paused = false;

  constructor(private readonly host: HTMLElement, onHome: () => void, durationSeconds: number, private readonly capture: MotionCaptureEvents) {
    this.panel = document.createElement('section');
    this.panel.className = 'motion-setup game-intro-dialog';
    this.panel.setAttribute('aria-labelledby', 'motion-setup-title');
    this.intro = new GameIntroLayout('carrot', `
      <h2 id="motion-setup-title">拔蘿蔔</h2>
      <p>${durationSeconds} 秒內，淺屈膝捉住蘿蔔，再慢慢企直。每棵入籃得 1 分。</p>
      <p id="motion-setup-message" role="status">請讓鏡頭睇到肩膊、腰部同膝頭，自然企穩就可以開始。亦可按 ↓ 屈膝、↑ 企直。</p>
      <p class="motion-safety game-intro-note">請保持地面清爽，旁邊最好有穩固椅子。</p>
      <p class="motion-privacy game-intro-detail">鏡頭影像只會喺裝置上即時處理，不會上傳或儲存。</p>
      <div class="game-intro-actions">
        <button class="button primary" data-input-action="camera">開始遊戲</button>
        <button class="button quiet" data-input-action="home">返回主頁</button>
      </div>`);
    this.panel.append(this.intro.element);
    this.personStatus.className = 'person-status';
    this.personStatus.hidden = true;
    this.personStatus.setAttribute('role', 'status');
    host.append(this.panel, this.personStatus);
    host.classList.add('input-selecting');
    this.panel.querySelector('[data-input-action="camera"]')!.addEventListener('click', () => { void this.startCamera(); });
    this.panel.querySelector('[data-input-action="home"]')!.addEventListener('click', () => {
      this.intro.stopVideo();
      onHome();
    });
    this.panel.querySelector<HTMLButtonElement>('[data-input-action="camera"]')!.focus({ preventScroll: true });
    this.intro.startVideo();
  }

  get showingIntro() { return !this.panel.hidden; }

  sample(): MotionSample {
    if (!this.keyboard || this.paused) return { bending: false, standing: false };
    const keys = this.keyboard.sample();
    // A stationary camera must not complete a keyboard-initiated pull on key release.
    if (keys.bending || keys.standing) this.keyboardActive = true;
    else if (this.capture.isRoundIdle()) this.keyboardActive = false;
    return this.keyboardActive ? keys : this.active?.sample() ?? keys;
  }

  getStatus(): MotionInputStatus {
    const camera = this.active?.getStatus();
    if (camera?.cameraStatus !== 'running' || camera.lastFrameTimestampMs === undefined
      || performance.now() - camera.lastFrameTimestampMs > 250) this.preview?.clear();
    const keyboardActive = this.keyboardActive || (!!this.keyboard && !camera);
    const status: MotionInputStatus = {
      ...camera, mode: this.keyboard ? 'camera' : null, keyboardActive,
      ready: keyboardActive || !!camera?.ready,
      suspended: this.paused || (!keyboardActive && (!camera?.ready || camera.suspended)),
      requestPause: false,
      message: camera?.message ?? (this.keyboard ? '鏡頭未開啟，可用按鍵繼續。' : ''),
    };
    this.renderStatus(status);
    this.capture.onStatus?.(status);
    return status;
  }

  reset() {
    this.keyboard?.reset();
    this.keyboardActive = false;
  }

  pause() {
    this.paused = true;
    this.intro.setPaused(true);
    this.active?.pause();
    this.preview?.clear();
    this.keyboard?.reset();
  }

  resume() {
    this.paused = false;
    this.intro.setPaused(false);
    this.keyboard?.reset();
    this.active?.resume();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.intro.stopVideo();
    this.releaseCamera();
    this.keyboard?.destroy();
    this.keyboard = undefined;
    this.host.classList.remove('input-selecting');
    this.panel.remove();
    this.personStatus.remove();
  }

  get cameraPreview() { return this.preview; }
  get canRetry() { return !this.active && !!this.keyboard; }

  resetReference() { this.capture.onReferenceReset?.(); }

  async startCamera() {
    if (this.active || this.destroyed) return;
    this.intro.stopVideo();
    if (this.keyboard) this.resetReference();
    else this.keyboard = new KeyboardMotionInput();
    this.panel.hidden = true;
    this.personStatus.removeAttribute('title');
    this.host.classList.remove('input-selecting');
    this.host.querySelector<HTMLButtonElement>('[data-action="pause"]')?.focus({ preventScroll: true });
    const options: MediapipeInputOptions = {
      onFrame: (frame, pose) => {
        if (this.active !== input || this.paused) return;
        const profile = input.getCalibration()!;
        this.preview?.update(frame, pose, profile);
        this.capture.onFrame?.(frame, pose, profile);
      },
      onError: error => { if (this.active === input) this.cameraFailed(error); },
    };
    const input = new MediapipeMotionInput(options);
    this.active = input;
    input.setMotionRange(manualMotionRange());
    this.getStatus();
    try {
      const video = await input.start();
      if (this.active !== input) return;
      this.preview = new PoseDebugOverlay(this.host, video);
      this.host.classList.add('using-camera');
    } catch (error) {
      if (this.active === input) this.cameraFailed(error);
    }
  }

  private cameraFailed(error: unknown) {
    this.releaseCamera();
    this.personStatus.title = error instanceof Error ? error.message : '';
    this.getStatus();
    this.capture.onCameraFailed?.();
  }

  private releaseCamera() {
    this.active?.destroy();
    this.active = undefined;
    this.preview?.destroy();
    this.preview = undefined;
    this.host.classList.remove('using-camera');
  }

  private renderStatus(status: MotionInputStatus) {
    this.personStatus.hidden = !this.keyboard;
    if (this.personStatus.hidden) return;
    const mode = !this.active ? 'unavailable' : status.cameraStatus === 'initializing'
      ? 'opening' : status.trackingMode ?? 'lost';
    if (this.personStatus.dataset.trackingMode === mode) return;
    this.personStatus.dataset.trackingMode = mode;
    this.personStatus.textContent = CAMERA_STATUS[mode];
  }
}
