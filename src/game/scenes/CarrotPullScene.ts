import Phaser from 'phaser';
import { SceneLayerGroup } from '../art/SceneLayerGroup';
import { Basket } from '../art/Basket';
import { getMissingCarrotPullAssets } from '../assets/carrotPullAssets';
import { CARROT_PULL_DEPTHS, RABBIT_FOOT_POSITION } from '../assets/carrotPullLayout';
import { drawCarrotPortrait } from '../art/Carrot';
import { carrotVariety } from '../art/carrotVarieties';
import { getGameSettings } from '../settings/gameSettings';
import './carrotPull.css';
import { MotionInputController } from '../input/MotionInputController';
import type { MotionInputStatus } from '../input/MotionInput';
import { CarrotRound, type RoundState } from '../systems/CarrotRound';
import { playSceneBgm } from '../systems/bgmCatalog';
import { AudioManager } from '../systems/AudioManager';
import { tryVoiceCue } from '../systems/voiceCue';
import { resumeTweenClock } from '../systems/pauseTweenClock';
import { CameraCountdown } from '../ui/CameraCountdown';
import { Overlay, carrotIcon } from '../ui/Overlay';
import { REDUCED_MOTION, SHOW_KEYBOARD_HINTS } from '../config';
import { Rabbit3DPreview } from '../3d/Rabbit3DPreview';
import { DEV_CARROT_GRAB_DEBUG } from '../3d/CarrotGrabDebug';

const PROMPTS: Record<RoundState, string> = {
  READY: '慢慢屈膝，幫阿兔拔蘿蔔啦！',
  BENDING: '保持住，唔使蹲得深。',
  GRABBED: '捉實喇！慢慢企返起身。',
  RETURNING: '慢慢企直，蘿蔔就快出嚟喇！',
  SUCCESS: '拔到喇！等阿兔放入籃。',
  NEXT_ROUND: '準備好再拔下一棵啦！',
  COMPLETE: '時間到，挑戰完成！',
};

export class CarrotPullScene extends Phaser.Scene {
  private model!: CarrotRound;
  private motion!: MotionInputController;
  private cameraHint!: HTMLElement;
  private audio!: AudioManager;
  private ui!: Overlay;
  private countdown!: CameraCountdown;
  private garden!: SceneLayerGroup;
  private rabbit3d?: Rabbit3DPreview;
  private basket!: Basket;
  private holdRing!: Phaser.GameObjects.Graphics;
  private pullEffect?: Phaser.Tweens.Tween;
  private pullDust!: Phaser.GameObjects.Graphics;
  private disposed = false;
  private completionShown = false;
  private clockStarted = false;
  private grabSoundScore = -1;
  private successSoundScore = -1;
  private instructionVoicePending = true;
  private safetyVoicePending = true;
  private restVoiceRequest = 0;
  private voiceInputMode: MotionInputStatus['mode'] = null;
  private trackingLostAt?: number;
  private trackingVoiceIssued = false;
  private retryVoicePending?: 'retry' | 'hold';
  private missedHold = false;
  private idleVoiceMs = 0;
  private nextRoundVoicePending = false;
  private paused = false;
  private trackingSuspended = false;

  constructor() { super('CarrotPull'); }

  create() {
    this.disposed = false;
    this.completionShown = false;
    this.clockStarted = false;
    this.grabSoundScore = this.successSoundScore = -1;
    this.instructionVoicePending = true;
    this.safetyVoicePending = true;
    this.restVoiceRequest = 0;
    this.voiceInputMode = null;
    this.trackingLostAt = undefined;
    this.trackingVoiceIssued = false;
    this.retryVoicePending = undefined;
    this.idleVoiceMs = 0;
    this.missedHold = false;
    this.nextRoundVoicePending = false;
    this.model = new CarrotRound();
    this.audio = new AudioManager('carrot');
    playSceneBgm(this.audio, 'little-harvest');
    this.paused = false;
    this.trackingSuspended = false;
    this.time.paused = false;
    this.garden = new SceneLayerGroup(this);
    this.basket = new Basket(this);
    this.holdRing = this.add.graphics().setDepth(CARROT_PULL_DEPTHS.celebration);
    this.pullDust = this.add.graphics().setDepth(CARROT_PULL_DEPTHS.celebration);
    this.ui = new Overlay();
    this.ui.render(`
      <header class="game-hud">
        <h1>拔蘿蔔</h1>
        <p class="instruction" role="status"><span id="prompt">${PROMPTS.READY}</span><span class="motion-status" hidden></span>
          <span class="hold-track" aria-hidden="true"><span id="hold-fill"></span></span>
        </p>
        <div class="carrot-timer berry-timer" data-carrot-timer>
          <span>剩餘時間</span><strong data-carrot-time role="timer"></strong>
        </div>
        <div class="score-panel" aria-live="polite" aria-atomic="true">
          <canvas width="174" height="334" aria-hidden="true"></canvas>收集 <strong id="score">0</strong> 棵
        </div>
        <button class="button secondary" data-action="pause">暫停</button>
        <button class="button quiet" data-action="leave">主頁</button>
      </header>
      <footer class="keyboard-hints" ${SHOW_KEYBOARD_HINTS ? '' : 'hidden'}>↓ / S 屈膝 · ↑ / W 企直 · Esc 暫停</footer>`);
    this.renderTimer();
    this.cameraHint = this.ui.root.querySelector('.motion-status')!;
    this.ui.on('leave', () => this.scene.start('Menu'));
    this.showVariety();
    this.countdown = new CameraCountdown(this.ui.root);
    this.ui.on('pause', () => this.pauseGame(true));
    window.addEventListener('keydown', this.onEscape);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.ui.root.classList.add('carrot-pull-ui');
    this.ui.root.style.zIndex = String(CARROT_PULL_DEPTHS.hud);
    const missing = getMissingCarrotPullAssets(this);
    if (missing.length) {
      const notice = document.createElement('p');
      notice.className = 'asset-notice';
      notice.textContent = '部分場景圖像未能載入，仍可繼續遊戲。';
      this.ui.root.append(notice);
    }
    this.motion = new MotionInputController(this.ui.root, () => this.scene.start('Menu'), this.model.durationMs / 1000, {
      onFrame: (frame, pose, profile) => this.rabbit3d?.acceptMotionFrame(frame, pose, profile),
      isRoundIdle: () => this.model.state === 'READY',
      onCameraFailed: () => {
        if (!this.paused) tryVoiceCue(this.audio, 'cameraFailed', { interrupt: true, allowWhilePaused: true });
      },
      onReferenceReset: () => {
        this.audio.stopVoice();
        this.clearGameplayVoiceCues();
        this.instructionVoicePending = true;
        this.rabbit3d?.resetMotionReference();
      },
      onStatus: status => {
        if (this.completionShown) return;
        this.rabbit3d?.setInputStatus(status);
        this.showCameraHint(status);
        this.setTrackingSuspended(status.mode === 'camera' && (!status.ready || status.suspended));
        this.updateVoiceContext(status);
      },
    });
    this.rabbit3d = new Rabbit3DPreview(this, this.ui.root, () => this.rendererFailed(),
      () => this.finishCelebration(), plant => this.animatePull(plant));
    this.rabbit3d.setRoundState(this.model.state, this.model.progress, this.model.score);
    this.ui.root.dataset.roundState = this.model.state;
    this.ui.root.dataset.carrotRender = this.rabbit3d.renderMode;
    this.ui.root.classList.add(this.rabbit3d.purpose === 'game' ? 'carrot-3d-game' : 'rabbit-preview');
    if (this.rabbit3d.purpose === 'debug') {
      this.ui.text('#prompt', DEV_CARROT_GRAB_DEBUG ? '用手動骨骼或鏡頭移動雙手，再以開發按鈕測試抓握。'
        : '骨骼滑塊與即時同步只供開發測試。');
    }
  }

  private showCameraHint(status: MotionInputStatus) {
    if (!status.mode || this.paused || this.rabbit3d?.purpose !== 'game') return;
    const hint = status.keyboardActive ? ''
      : status.cameraStatus === 'initializing' ? '正在開啟鏡頭…'
      : status.suspended ? status.message : this.rabbit3d.motionHint ?? '';
    if (this.cameraHint.textContent === hint) return;
    this.cameraHint.textContent = hint;
    this.cameraHint.hidden = !hint;
    this.ui.root.querySelector<HTMLElement>('#prompt')!.hidden = !!hint;
  }

  private rendererFailed() {
    if (this.disposed || this.completionShown) return;
    ++this.restVoiceRequest;
    this.paused = true;
    this.stopPullEffect();
    this.countdown.hide();
    this.motion.destroy();
    this.audio.stopAll();
    this.ui.dialog(`<h2 id="dialog-title">暫時未能顯示立體阿兔</h2>
      <p>請重新開始遊戲。若仍未能載入，請檢查裝置是否支援 WebGL 2。</p>
      <div class="dialog-actions">
        <button class="button primary" data-action="retry">重新開始</button>
        <button class="button quiet" data-action="home">返回主頁</button>
      </div>`);
    this.ui.on('retry', () => this.scene.restart());
    this.ui.on('home', () => this.scene.start('Menu'));
  }

  private readonly onEscape = (event: KeyboardEvent) => {
    if (event.code !== 'Escape' || event.repeat || this.paused) return;
    event.preventDefault();
    this.pauseGame(true);
  };
  private readonly onBlur = () => { if (this.motion.getStatus().ready) this.pauseGame(); };
  private readonly onVisibility = () => {
    if (this.motion.showingIntro) return;
    if (document.hidden) this.pauseGame();
  };

  private pauseGame(explicit = false) {
    if (this.paused || this.model.state === 'COMPLETE') return;
    this.paused = true;
    this.countdown.hide();
    this.clearGameplayVoiceCues();
    this.trackingLostAt = undefined;
    this.trackingVoiceIssued = false;
    this.audio.pause();
    const audio = this.audio;
    const restRequest = ++this.restVoiceRequest;
    if (explicit && !tryVoiceCue(audio, 'rest', { allowWhilePaused: true })) {
      void audio.unlock().then(() => {
        if (this.audio === audio && restRequest === this.restVoiceRequest && this.paused && !this.disposed && !document.hidden)
          tryVoiceCue(audio, 'rest', { allowWhilePaused: true });
      });
    }
    this.motion.pause();
    this.rabbit3d?.pause();
    this.scene.pause();
    const preview = this.motion.cameraPreview;
    const controls = preview
      ? `<label class="preview-toggle"><input type="checkbox" ${preview.root.hidden ? '' : 'checked'}> 顯示鏡頭小畫面</label>
         <button class="button secondary" data-action="reference">重設參考姿勢</button>`
      : this.motion.canRetry ? '<button class="button secondary" data-action="camera-retry">重新開啟鏡頭</button>' : '';
    this.ui.pauseDialog('準備好先再繼續，唔使急。', () => this.resumeGame(), controls);
    if (preview) {
      const toggle = this.ui.root.querySelector<HTMLInputElement>('.preview-toggle input')!;
      toggle.addEventListener('change', () => preview.setVisible(toggle.checked));
      this.ui.on('reference', () => {
        this.resumeGame();
        this.motion.resetReference();
      });
    }
    this.ui.on('camera-retry', () => {
      this.resumeGame();
      void this.motion.startCamera();
    });
    this.ui.on('restart', () => this.scene.restart());
    this.ui.on('home', () => this.scene.start('Menu'));
  }

  private resumeGame() {
    ++this.restVoiceRequest;
    this.audio.stopVoice('rest');
    this.ui.closeModal();
    this.paused = false;
    this.instructionVoicePending = true;
    if (!this.trackingSuspended) {
      this.audio.resume();
      if (this.voiceInputMode) tryVoiceCue(this.audio, 'resume');
    }
    resumeTweenClock(this.tweens);
    this.scene.resume();
    this.rabbit3d?.resume();
    this.motion.resume();
  }

  private renderTimer() {
    const seconds = Math.ceil(this.model.remainingMs / 1000);
    this.ui.text('[data-carrot-time]', `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`);
    this.ui.root.querySelector('[data-carrot-timer]')!.setAttribute('data-urgent', String(seconds <= 10));
  }

  private complete() {
    if (this.completionShown) return;
    this.completionShown = true;
    this.countdown.hide();
    this.stopPullEffect();
    this.holdRing.clear();
    this.motion.destroy();
    this.audio.stopAll();
    this.audio.playSfx('complete');
    this.audio.playVoice('complete');
    this.ui.dialog(`
      <div class="berry-result-art">${carrotIcon}</div>
      <h2 id="dialog-title">時間到！</h2>
      <div class="berry-result-total completion-score"><span>本局拔到蘿蔔</span><strong data-carrot-result>${this.model.score}</strong><span>棵</span></div>
      <p class="berry-result-duration">挑戰時間 <b data-carrot-duration>${this.model.durationMs / 1000} 秒</b></p>
      <div class="dialog-actions">
        <button class="button primary" data-action="again">再玩一次</button>
        <button class="button secondary" data-action="home">返回主頁</button>
      </div>`);
    this.ui.root.querySelector('dialog')!.classList.add('berry-results', 'carrot-results');
    this.ui.on('again', () => this.scene.restart());
    this.ui.on('home', () => this.scene.start('Menu'));
  }

  private stateChanged(previous: RoundState) {
    const state = this.model.state;
    this.ui.root.dataset.roundState = state;
    this.rabbit3d?.setRoundState(state, this.model.progress, this.model.score);
    const retry = previous === 'BENDING' && state === 'READY';
    this.idleVoiceMs = 0;
    if (retry) {
      // A normal bend lasts only 650 ms. Give the full hold tip between attempts.
      this.retryVoicePending = this.missedHold ? 'hold' : 'retry';
      this.missedHold = true;
    }
    if (state === 'BENDING') this.clearGameplayVoiceCues();
    const golden = state === 'READY' && this.variety.face === 'star';
    this.ui.text('#prompt', retry ? '慢慢嚟，準備好再試一次。'
      : golden ? '金蘿蔔出現喇，慢慢屈膝！' : PROMPTS[state]);
    if (state === 'NEXT_ROUND') this.showVariety();
    if (!REDUCED_MOTION) this.ui.root.querySelector('#prompt')?.animate([{ opacity: .25, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 320 });
    if (state === 'GRABBED' && previous !== 'RETURNING' && this.grabSoundScore !== this.model.score) {
      this.missedHold = false;
      this.grabSoundScore = this.model.score;
      this.instructionVoicePending = !tryVoiceCue(this.audio, 'grabbed', { interrupt: true });
      this.audio.playSfx('grab');
    }
    if (state === 'SUCCESS') {
      this.playHarvestFeedback();
      this.garden.celebrate(RABBIT_FOOT_POSITION.x, 476, REDUCED_MOTION);
    }
    if (state === 'COMPLETE') this.complete();
  }

  private playHarvestFeedback() {
    if (this.successSoundScore === this.model.score) return;
    this.successSoundScore = this.model.score;
    this.instructionVoicePending = false;
    this.audio.playVoice('success');
    this.audio.playSfx('success');
  }

  private finishCelebration() {
    if (this.disposed || this.trackingSuspended || this.paused || !this.rabbit3d?.isGameplay) return;
    const previous = this.model.state;
    if (!this.model.completeCelebration()) return;
    this.ui.text('#score', String(this.model.score));
    this.basket.setScore(this.model.score);
    this.motion.reset();
    this.nextRoundVoicePending = true;
    this.instructionVoicePending = false;
    this.stateChanged(previous);
  }

  update(_time: number, delta: number) {
    if (!this.model || this.paused || this.completionShown) return;
    const inputSample = this.motion.sample();
    const inputStatus = this.motion.getStatus();
    if (inputStatus?.requestPause) { this.pauseGame(); return; }
    this.rabbit3d?.setMotionSample(inputSample);
    this.rabbit3d?.setRoundState(this.model.state, this.model.progress, this.model.score);
    if (this.rabbit3d?.mode !== '3d') return;
    // The renderer can finish a basket transfer synchronously on this frame.
    if (this.clockStarted && this.rabbit3d.gameplayReady) {
      const previous = this.model.state;
      const seconds = Math.ceil(this.model.remainingMs / 1000);
      this.model.advanceTime(this.game.loop.rawDelta * this.time.timeScale);
      if (Math.ceil(this.model.remainingMs / 1000) !== seconds) this.renderTimer();
      if (this.model.state === 'COMPLETE') {
        this.stateChanged(previous);
        return;
      }
    }
    this.rabbit3d.update(delta / 1000);
    if (!this.rabbit3d.isGameplay) return;
    if (inputStatus.keyboardActive) {
      this.countdown.finish();
      if (inputSample.bending || inputSample.standing) this.clockStarted = true;
    } else {
      if (!this.countdown.ready(delta, this.rabbit3d.gameplayReady)) return;
      this.clockStarted = true;
    }
    if (!this.rabbit3d.canAdvanceGameRound) { this.renderHoldIndicator(); return; }
    if (this.instructionVoicePending && inputStatus?.ready && !inputStatus.suspended) {
      if (this.model.state === 'READY' || this.model.state === 'BENDING') {
        this.instructionVoicePending = !tryVoiceCue(this.audio, 'ready');
      } else if (this.model.state === 'GRABBED' || this.model.state === 'RETURNING') {
        this.instructionVoicePending = !tryVoiceCue(this.audio, 'grabbed');
      }
    }
    if (this.model.state === 'READY') {
      if (this.retryVoicePending && tryVoiceCue(this.audio, this.retryVoicePending, { cooldownMs: 8000 })) {
        this.retryVoicePending = undefined;
      }
      if (this.nextRoundVoicePending) this.nextRoundVoicePending = !tryVoiceCue(this.audio, 'nextRound');
    }
    const dt = Math.min(delta, 100);
    const reminderAt = this.model.state === 'GRABBED' ? 6000 : 25000;
    if (this.idleVoiceMs < reminderAt && (this.model.state === 'GRABBED' || this.model.state === 'READY')) {
      this.idleVoiceMs += dt;
      if (this.idleVoiceMs >= reminderAt) {
        tryVoiceCue(this.audio, this.model.state === 'GRABBED' ? 'stand' : 'comfort', { cooldownMs: 30000 });
      }
    }
    const previous = this.model.state;
    this.model.update(dt, inputSample);
    if (previous !== this.model.state) this.stateChanged(previous);
    this.rabbit3d?.setRoundState(this.model.state, this.model.progress, this.model.score);
    this.renderHoldIndicator();
  }

  private clearGameplayVoiceCues() {
    this.retryVoicePending = undefined;
    this.nextRoundVoicePending = false;
    this.idleVoiceMs = 0;
    this.audio.stopVoice('hold');
    this.audio.stopVoice('comfort');
    this.audio.stopVoice('retry');
    this.audio.stopVoice('nextRound');
  }

  private updateVoiceContext(status: MotionInputStatus) {
    if (this.disposed || this.completionShown || this.paused || document.hidden) return;
    if (status.mode !== this.voiceInputMode) this.clearGameplayVoiceCues();
    this.voiceInputMode = status.mode;
    if (this.safetyVoicePending) {
      this.safetyVoicePending = status.mode === null
        && !tryVoiceCue(this.audio, 'safety', { allowWhilePaused: true });
    }
    const lost = !status.keyboardActive && status.mode === 'camera' && status.cameraStatus === 'running'
      && (status.personDetected === false || status.trackingState === 'WAITING_FOR_PERSON'
        || status.trackingState === 'TRACKING_LOST');
    const unstable = !status.keyboardActive && status.mode === 'camera' && status.cameraStatus === 'running'
      && status.personDetected && status.trackingState === 'TRACKING_UNSTABLE';
    if (lost || unstable) {
      if (this.trackingLostAt === undefined) {
        this.clearGameplayVoiceCues();
        this.trackingLostAt = performance.now();
        this.audio.stopVoice();
      }
      if (!this.trackingVoiceIssued && performance.now() - this.trackingLostAt >= 1500) {
        this.trackingVoiceIssued = tryVoiceCue(this.audio, unstable ? 'knees' : 'trackingLost', { allowWhilePaused: true, cooldownMs: 15000 });
      }
      return;
    }
    if (this.trackingLostAt !== undefined) {
      this.audio.stopVoice('trackingLost');
      this.audio.stopVoice('knees');
    }
    this.trackingLostAt = undefined;
    this.trackingVoiceIssued = false;
  }

  private setTrackingSuspended(suspended: boolean) {
    if (this.trackingSuspended === suspended) return;
    this.trackingSuspended = suspended;
    this.time.paused = suspended;
    if (suspended) {
      if (!this.completionShown) this.audio.stopTransientAudio();
      this.tweens.pauseAll();
    } else {
      resumeTweenClock(this.tweens);
      this.tweens.resumeAll();
    }
  }

  private get variety() { return carrotVariety(this.model.score); }

  private showVariety() {
    drawCarrotPortrait(this, this.variety, this.ui.root.querySelector<HTMLCanvasElement>('.score-panel canvas')!);
  }

  private stopPullEffect() {
    this.pullEffect?.stop();
    this.pullEffect = undefined;
    this.pullDust.clear();
    this.rabbit3d?.animatePull(0, 0);
  }

  private animatePull(plant: { x: number; y: number }) {
    if (REDUCED_MOTION) return;
    const golden = this.variety.face === 'star';
    const count = getGameSettings().lowPerformanceMode ? 10 : 22;
    const clods = Array.from({ length: count }, (_, i) => ({
      vx: (i % 2 ? 1 : -1) * Phaser.Math.Between(100, 350),
      vy: Phaser.Math.Between(310, 690),
      radius: Phaser.Math.Between(4, 11),
      color: [0x874223, 0xb96536, 0xd58a4c, 0x69381f][i % 4],
    }));
    this.pullEffect = this.tweens.addCounter({
      from: 0, to: .82, duration: 820,
      onUpdate: tween => {
        const t = tween.getValue()!;
        const sway = Math.sin(t * 29) * Math.exp(-4 * t) * .57;
        const recoil = Math.sin(t * 9) * Math.exp(-3 * t) * 1.65;
        this.rabbit3d!.animatePull(sway, recoil);
        const dust = this.pullDust.clear();
        for (const { vx, vy, radius, color } of clods) {
          const x = plant.x + vx * t;
          const y = plant.y - vy * t + 900 * t * t;
          if (y > plant.y + 6) continue;
          const r = radius * (1 - t);
          dust.fillStyle(color).fillCircle(x, y, r);
          dust.fillStyle(0xffd6a5, .65).fillCircle(x - .25 * r, y - .45 * r, r * .32);
          if (golden) dust.fillStyle(0xffe47b).fillCircle(x + 12, y - 22, r * .5);
        }
      },
      onComplete: () => { this.pullEffect = undefined; this.stopPullEffect(); },
    });
  }

  private renderHoldIndicator() {
    const state = this.model.state;
    const holding = state === 'BENDING' || state === 'RETURNING';
    const full = state === 'GRABBED' || state === 'SUCCESS';
    const ring = this.holdRing.clear();
    if (holding || state === 'GRABBED') {
      const grip = this.rabbit3d!.carrotGrip;
      const y = grip.y - (state === 'RETURNING' ? 0 : 16);
      const radius = 68 * this.variety.scale;
      const start = -Math.PI / 2;
      const end = start + Math.PI * 2 * this.model.progress;
      ring.lineStyle(13, 0x275541, .76).strokeCircle(grip.x, y, radius);
      ring.lineStyle(8, 0xffffe8, .84).strokeCircle(grip.x, y, radius);
      ring.lineStyle(8, state === 'GRABBED' ? 0x74ef86 : 0xffbc20).beginPath()
        .arc(grip.x, y, radius, start, end).strokePath();
      ring.fillStyle(0xffffff).fillCircle(grip.x + Math.cos(end) * radius, y + Math.sin(end) * radius, 6);
    }
    const fill = this.ui.root.querySelector<HTMLElement>('#hold-fill');
    if (fill) fill.style.width = `${holding ? this.model.progress * 100 : full ? 100 : 0}%`;
  }

  getDebugSnapshot() {
    return {
      state: this.model.state, score: this.model.score, progress: this.model.progress,
      remainingMs: this.model.remainingMs, durationMs: this.model.durationMs, clockStarted: this.clockStarted,
      audio: this.audio.snapshot(),
      paused: this.paused, trackingSuspended: this.trackingSuspended, scenePaused: this.scene.isPaused(),
      pullEffect: this.pullEffect?.progress,
      basket: this.basket.snapshot(),
      layers: this.garden.layers.map(layer => ({ name: layer.name, key: layer.texture.key, x: layer.x, y: layer.y, scaleX: layer.scaleX, scaleY: layer.scaleY, originX: layer.originX, originY: layer.originY, depth: layer.depth })),
      missingAssets: getMissingCarrotPullAssets(this),
      input: this.motion.getStatus(),
      rabbit3d: this.rabbit3d?.snapshot(),
    };
  }

  private cleanup() {
    this.disposed = true;
    this.pullEffect = undefined;
    window.removeEventListener('keydown', this.onEscape);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.motion.destroy();
    this.rabbit3d?.destroy();
    this.rabbit3d = undefined;
    this.audio.destroy();
    this.ui.root.classList.remove('carrot-pull-ui');
    this.ui.root.classList.remove('rabbit-preview');
    this.ui.root.classList.remove('carrot-3d-game');
    delete this.ui.root.dataset.carrotRender;
    delete this.ui.root.dataset.roundState;
    this.ui.root.style.removeProperty('z-index');
    this.ui.destroy();
  }
}
