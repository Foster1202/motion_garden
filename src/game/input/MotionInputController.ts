import { KeyboardMotionInput } from './KeyboardMotionInput';
import { MediapipeMotionInput, type MediapipeInputOptions } from './MediapipeMotionInput';
import type { MotionInput, MotionInputStatus, MotionSample } from './MotionInput';
import { PoseDebugOverlay } from '../vision/PoseDebugOverlay';
import type { CalibrationProfile } from '../calibration/calibrationTypes';
import { manualMotionRange } from '../settings/motionRange';
import { GameIntroLayout } from '../ui/GameIntroLayout';
import type { PoseFrame, PoseSnapshot } from '../vision/poseTypes';
import { TRACKING_MODE_LABEL } from '../vision/trackingMode';

export interface MotionCaptureEvents {
  onFrame?: (frame: PoseFrame, pose: PoseSnapshot, profile: CalibrationProfile) => void;
  isRoundIdle: () => boolean;
  onCameraFailed?: () => void;
  onReferenceReset?: () => void;
  onStatus?: (status: MotionInputStatus) => void;
  isContinuousPreview?: () => boolean;
  getMotionHint?: () => string | undefined;
}

export class MotionInputController implements MotionInput {
  private active?: MediapipeMotionInput;
  private keyboard?: KeyboardMotionInput;
  private keyboardActive = false;
  private preview?: PoseDebugOverlay;
  private readonly retry = document.createElement('button');
  private readonly personStatus = document.createElement('p');
  private readonly panel: HTMLElement;
  private readonly intro: GameIntroLayout;
  private readonly controls: HTMLElement;
  private destroyed = false;
  private paused = false;
  private lastMessage = '';

  constructor(private readonly host: HTMLElement, onHome: () => void, private readonly capture: MotionCaptureEvents) {
    this.panel = document.createElement('section');
    this.panel.className = 'motion-setup game-intro-dialog';
    this.panel.setAttribute('aria-labelledby', 'motion-setup-title');
    this.intro = new GameIntroLayout('carrot', `
      <h2 id="motion-setup-title">體感模式</h2>
      <p>先淺屈膝，捉住蘿蔔，再慢慢企返起身。</p>
      <p id="motion-setup-message" role="status">請讓鏡頭睇到肩膊、腰部同膝頭，自然企穩就可以開始。亦可按 ↓ 屈膝、↑ 企直。</p>
      <p class="motion-safety game-intro-note">請保持地面清爽，旁邊最好有穩固椅子。</p>
      <p class="motion-privacy game-intro-detail">鏡頭影像只會喺裝置上即時處理，不會上傳或儲存。</p>
      <div class="game-intro-actions">
        <button class="button primary" data-input-action="camera">開始遊戲</button>
        <button class="button quiet" data-input-action="home">返回主頁</button>
      </div>`);
    this.panel.append(this.intro.element);
    this.controls = document.createElement('aside');
    this.controls.className = 'motion-controls';
    this.controls.hidden = true;
    this.controls.innerHTML = `<p class="motion-status" role="status"></p><button class="motion-switch" data-input-action="reference" hidden>重設參考姿勢</button><label class="preview-toggle" hidden><input type="checkbox" checked> 顯示鏡頭小畫面</label>`;
    this.personStatus.className = 'person-status';
    this.personStatus.hidden = true;
    this.personStatus.setAttribute('role', 'status');
    host.append(this.panel, this.controls, this.personStatus);
    host.classList.add('input-selecting');
    this.panel.querySelector('[data-input-action="camera"]')!.addEventListener('click', () => { void this.startCamera(); });
    this.panel.querySelector('[data-input-action="home"]')!.addEventListener('click', () => {
      this.intro.stopVideo();
      onHome();
    });
    this.retry.className = 'motion-switch';
    this.retry.dataset.inputAction = 'retry';
    this.retry.textContent = '重新開啟鏡頭';
    this.retry.addEventListener('click', () => { void this.startCamera(); });
    this.controls.append(this.retry);
    this.controls.querySelector('[data-input-action="reference"]')!.addEventListener('click', () => {
      if (this.preview && !this.paused) this.capture.onReferenceReset?.();
    });
    this.controls.querySelector('input')!.addEventListener('change', event => this.preview?.setVisible((event.target as HTMLInputElement).checked));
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
    this.controls.remove();
    this.personStatus.remove();
  }

  private async startCamera() {
    if (this.active || this.destroyed) return;
    this.intro.stopVideo();
    if (this.keyboard) this.capture.onReferenceReset?.();
    else this.keyboard = new KeyboardMotionInput();
    this.panel.hidden = true;
    this.controls.hidden = false;
    this.retry.hidden = true;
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
      this.controls.querySelector<HTMLInputElement>('input')!.checked = !this.preview.root.hidden;
      this.controls.querySelector<HTMLElement>('.preview-toggle')!.hidden = false;
      this.host.classList.add('using-camera');
    } catch (error) {
      if (this.active === input) this.cameraFailed(error);
    }
  }

  private cameraFailed(error: unknown) {
    this.releaseCamera();
    this.retry.title = error instanceof Error ? error.message : '';
    this.retry.hidden = false;
    this.getStatus();
    this.capture.onCameraFailed?.();
  }

  private releaseCamera() {
    this.active?.destroy();
    this.active = undefined;
    this.preview?.destroy();
    this.preview = undefined;
    this.controls.querySelector<HTMLElement>('.preview-toggle')!.hidden = true;
    this.host.classList.remove('using-camera');
  }

  private renderStatus(status: MotionInputStatus) {
    const reference = this.controls.querySelector<HTMLButtonElement>('[data-input-action="reference"]')!;
    reference.hidden = !(this.preview
      && this.capture.onReferenceReset && this.capture.isContinuousPreview?.());
    reference.disabled = this.paused;
    const message = status.keyboardActive && this.active ? '按住 ↓ 屈膝，再按住 ↑ 企直。'
      : status.cameraStatus === 'initializing' ? '正在準備鏡頭…'
      : this.active && !status.suspended && this.capture.isContinuousPreview?.()
      ? this.capture.getMotionHint?.() ?? status.message : status.message;
    if (message !== this.lastMessage) {
      this.controls.querySelector<HTMLElement>('.motion-status')!.textContent = message;
      this.lastMessage = message;
    }
    this.personStatus.hidden = !this.active || !!status.keyboardActive;
    if (this.personStatus.hidden) return;
    const state = status.trackingState ?? 'CAMERA_INITIALIZING';
    this.personStatus.dataset.trackingState = state;
    this.personStatus.dataset.trackingMode = status.trackingMode ?? 'lost';
    const labels = {
      CAMERA_INITIALIZING: '正在準備鏡頭…', WAITING_FOR_PERSON: '未偵測到人物',
      PERSON_DETECTED: '已偵測到人物', TRACKING_UNSTABLE: '正在確認姿勢…',
      TRACKING_LOST: '未偵測到人物', TRACKING_READY: '已偵測到人物',
    };
    const displayedPerson = ['PERSON_DETECTED', 'TRACKING_UNSTABLE', 'TRACKING_READY'].includes(state);
    const text = status.cameraStatus === 'paused' ? '已暫停'
      : displayedPerson && status.trackingMode
        ? `${labels[state]} · ${TRACKING_MODE_LABEL[status.trackingMode]}` : labels[state];
    if (this.personStatus.textContent !== text) this.personStatus.textContent = text;
  }
}
