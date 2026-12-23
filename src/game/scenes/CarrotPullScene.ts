import Phaser from 'phaser';
import { SceneLayerGroup } from '../art/SceneLayerGroup';
import { Basket } from '../art/Basket';
import { CARROT_PULL_LAYERS, CarrotPullAssetKeys, getMissingCarrotPullAssets } from '../assets/carrotPullAssets';
import { CARROT_PULL_DEPTHS, RABBIT_SCALE, CARROT_SCALE, CARRIED_CARROT_ANGLE, SOIL_SCALE, RABBIT_FOOT_POSITION, PLANTED_CARROT, SOIL_POSITION, SOIL_FRONT_START_Y, getBasketCarrotPlacement } from '../assets/carrotPullLayout';
import { RabbitCharacter } from '../characters/RabbitCharacter';
import { Carrot } from '../art/Carrot';
import { carrotVariety } from '../art/carrotVarieties';
import { getGameSettings } from '../settings/gameSettings';
import './carrotPull.css';
import { MotionInputController } from '../input/MotionInputController';
import type { MotionInput, MotionInputStatus } from '../input/MotionInput';
import { CarrotRound, type RoundState } from '../systems/CarrotRound';
import { playSceneBgm } from '../systems/bgmCatalog';
import { AudioManager, type VoiceId } from '../systems/AudioManager';
import { tryVoiceCue } from '../systems/voiceCue';
import { resumeTweenClock } from '../systems/pauseTweenClock';
import { CameraCountdown } from '../ui/CameraCountdown';
import { Overlay, sproutIcon, carrotIcon } from '../ui/Overlay';
import { REDUCED_MOTION, SHOW_KEYBOARD_HINTS } from '../config';
import { Rabbit3DPreview } from '../3d/Rabbit3DPreview';
import { DEV_CARROT_GRAB_DEBUG } from '../3d/CarrotGrabDebug';

// Zero-based atlas index 5 is Blender Pull source frame 10; peak is index 8.
export const PULL_CARROT_ATTACH_FRAME = 5;
// Celebrate source frame 12 reaches the raised pose, then releases the harvest.
const CELEBRATE_CARROT_RELEASE_FRAME = 5;
const PROMPTS: Record<RoundState, [string, string]> = {
  READY: ['慢慢屈膝，幫阿兔捉住蘿蔔啦！', '舒服地淺屈膝就得，唔使蹲得深。'],
  BENDING: ['慢慢嚟，就快捉到喇。', '保持舒服的姿勢，唔使急。'],
  GRABBED: ['捉實喇！慢慢企返起身。', '放開屈膝鍵，再按住站立鍵。'],
  RETURNING: ['慢慢企返起身，阿兔陪住你。', '就快收穫今次的蘿蔔喇。'],
  SUCCESS: ['成功拔到蘿蔔啦！', '做得好！慢慢嚟，唔使急。'],
  NEXT_ROUND: ['下一棵蘿蔔準備好喇。', '準備好先再繼續。'],
  COMPLETE: ['完成啦！', '做得好，休息一下啦。'],
};
type CalibrationVoicePhase = 'standing' | 'bend' | 'failed';
const CALIBRATION_VOICES: Record<CalibrationVoicePhase, VoiceId> = {
  standing: 'calibrationStanding', bend: 'calibrationBend', failed: 'retry',
};
const GAME_3D_PROMPTS: Record<RoundState, [string, string]> = {
  READY: ['慢慢屈膝，幫阿兔拔蘿蔔啦！', '舒服地淺屈膝就得，阿兔會幫你捉穩蘿蔔。'],
  BENDING: ['做得好，保持舒服嘅幅度。', '慢慢嚟，唔使蹲得深。'],
  GRABBED: ['阿兔捉實蘿蔔喇！慢慢企返起身。', '阿兔會輔助捉穩，你照自己舒服嘅節奏活動。'],
  RETURNING: ['慢慢企直，蘿蔔就快出嚟喇！', '企穩一陣，唔使急。'],
  SUCCESS: ['成功拔到一棵蘿蔔！', '阿兔幫你放入籃，稍等一陣。'],
  NEXT_ROUND: ['準備好再拔下一棵啦！', '慢慢嚟，阿兔陪住你。'],
  COMPLETE: ['完成啦！蘿蔔全部入籃喇！', '做得好，休息一下啦。'],
};

export class CarrotPullScene extends Phaser.Scene {
  private model!: CarrotRound;
  private motion!: MotionInput;
  private audio!: AudioManager;
  private ui!: Overlay;
  private countdown!: CameraCountdown;
  private garden!: SceneLayerGroup;
  private rabbit!: RabbitCharacter;
  private rabbit3d?: Rabbit3DPreview;
  private carrot!: Carrot;
  private basket!: Basket;
  private holdRing!: Phaser.GameObjects.Graphics;
  private pullEffect?: Phaser.Tweens.Tween;
  private pullDust!: Phaser.GameObjects.Graphics;
  private soil!: Phaser.GameObjects.Image;
  private soilBack!: Phaser.GameObjects.Image;
  private gameplayRendering = false;
  private disposed = false;
  private completionShown = false;
  private grabSoundScore = -1;
  private successSoundScore = -1;
  private instructionVoicePending = true;
  private safetyVoicePending = true;
  private restVoiceRequest = 0;
  private calibrationVoicePhase?: CalibrationVoicePhase;
  private calibrationVoicePending = false;
  private voiceInputMode: MotionInputStatus['mode'] = null;
  private trackingLostAt?: number;
  private trackingVoiceIssued = false;
  private retryVoicePending?: 'retry' | 'hold';
  private missedHold = false;
  private idleVoiceMs = 0;
  private nextRoundVoicePending = false;
  private paused = false;
  private trackingSuspended = false;
  private attached = false;
  private attachmentBlend = { x: 0, y: 0, remaining: 0 };
  private successPhase: 'waiting' | 'pull' | 'celebrate' | null = null;

  constructor() { super('CarrotPull'); }

  create() {
    this.disposed = false;
    this.completionShown = false;
    this.grabSoundScore = this.successSoundScore = -1;
    this.instructionVoicePending = true;
    this.safetyVoicePending = true;
    this.restVoiceRequest = 0;
    this.calibrationVoicePhase = undefined;
    this.calibrationVoicePending = false;
    this.voiceInputMode = null;
    this.trackingLostAt = undefined;
    this.trackingVoiceIssued = false;
    this.retryVoicePending = undefined;
    this.idleVoiceMs = 0;
    this.missedHold = false;
    this.nextRoundVoicePending = false;
    this.gameplayRendering = false;
    this.model = new CarrotRound();
    this.audio = new AudioManager('carrot');
    playSceneBgm(this.audio, 'little-harvest');
    this.paused = false;
    this.trackingSuspended = false;
    this.time.paused = false;
    this.attached = false;
    this.attachmentBlend = { x: 0, y: 0, remaining: 0 };
    this.successPhase = null;
    this.garden = new SceneLayerGroup(this);
    this.carrot = new Carrot(this, PLANTED_CARROT.x, PLANTED_CARROT.y, CARROT_SCALE);
    this.carrot.root.setDepth(CARROT_PULL_DEPTHS.plantedCarrot);
    const soilOrigin = CARROT_PULL_LAYERS.soilPatch.origin;
    const soilKey = this.textures.exists(CarrotPullAssetKeys.soilPatch) ? CarrotPullAssetKeys.soilPatch : '__MISSING';
    this.soilBack = this.add.image(SOIL_POSITION.x, SOIL_POSITION.y, soilKey)
      .setOrigin(soilOrigin.x, soilOrigin.y).setScale(SOIL_SCALE).setDepth(CARROT_PULL_DEPTHS.soilBack);
    // Reuse the soil's lower lip to cover the intact root without a carrot mask.
    this.soil = this.add.image(SOIL_POSITION.x, SOIL_POSITION.y, soilKey)
      .setOrigin(soilOrigin.x, soilOrigin.y).setScale(SOIL_SCALE).setDepth(CARROT_PULL_DEPTHS.soilFront);
    if (soilKey !== '__MISSING') this.soil.setCrop(0, SOIL_FRONT_START_Y, 512, 512 - SOIL_FRONT_START_Y);
    this.rabbit = new RabbitCharacter(this, RABBIT_FOOT_POSITION.x, RABBIT_FOOT_POSITION.y, RABBIT_SCALE, CARROT_PULL_DEPTHS);
    this.rabbit.onFrame = (action, index) => {
      if (this.rabbit3d?.mode === '3d') return;
      if (action === 'pull' && index >= PULL_CARROT_ATTACH_FRAME && !this.attached) this.attachCarrot();
      if (action === 'celebrate' && index >= CELEBRATE_CARROT_RELEASE_FRAME && this.attached) this.releaseCarrot();
      if (this.attached) this.followHands();
    };
    this.basket = new Basket(this, this.model.target);
    this.holdRing = this.add.graphics().setDepth(CARROT_PULL_DEPTHS.celebration);
    this.pullDust = this.add.graphics().setDepth(CARROT_PULL_DEPTHS.celebration);
    this.ui = new Overlay();
    this.ui.render(`
      <header class="game-hud">
        <div class="score-panel"><span class="score-label"><canvas width="174" height="334" aria-hidden="true"></canvas><strong id="score">分數：0</strong></span><span id="progress-label">進度：0 / ${this.model.target}</span></div>
        <div class="game-name">${sproutIcon}<span>拔蘿蔔</span></div>
        <button class="button light" data-action="pause"><span aria-hidden="true">Ⅱ</span> 暫停</button>
      </header>
      <section class="instruction" aria-label="遊戲提示"><h1 id="prompt" aria-live="polite">${PROMPTS.READY[0]}</h1><p id="helper">${PROMPTS.READY[1]}</p></section>
      <div class="steps" aria-label="拔蘿蔔步驟"><span data-step="bend" class="current"><b>1</b> 淺屈膝</span><i aria-hidden="true">—</i><span data-step="stand"><b>2</b> 企返起身</span><i aria-hidden="true">—</i><span data-step="collect"><b>3</b> 收穫蘿蔔</span></div>
      <div class="hold-indicator" aria-hidden="true"><span id="hold-caption">準備好未？</span><div class="hold-track"><div id="hold-fill"></div></div></div>
      <footer class="game-footer"><div class="keyboard-hints" ${SHOW_KEYBOARD_HINTS ? '' : 'hidden'}><span>測試操作</span><span><kbd>↓</kbd> / <kbd>S</kbd>：屈膝</span><span><kbd>↑</kbd> / <kbd>W</kbd>：站立</span><span><kbd>Esc</kbd>：休息</span></div><p>慢慢嚟，唔使急。</p></footer>`);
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
    this.motion = new MotionInputController(this.ui.root, () => this.scene.start('Menu'), {
      onFrame: (frame, pose, profile) => this.rabbit3d?.acceptMotionFrame(frame, pose, profile),
      onReset: () => {
        if (this.completionShown) return;
        this.countdown.reset();
        if (this.voiceInputMode !== null || this.audio.snapshot().voiceId !== 'safety') this.audio.stopVoice();
        this.instructionVoicePending = true;
        this.calibrationVoicePhase = undefined;
        this.calibrationVoicePending = false;
        this.trackingLostAt = undefined;
        this.trackingVoiceIssued = false;
        this.clearGameplayVoiceCues();
        this.rabbit3d?.resetMotionInput();
      },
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
        this.setTrackingSuspended(status.mode === 'camera' && (!status.ready || status.suspended));
        this.updateVoiceContext(status);
      },
      isContinuousPreview: () => this.rabbit3d?.isMocapActive ?? false,
      getMotionHint: () => this.rabbit3d?.motionHint,
    });
    this.rabbit3d = new Rabbit3DPreview(this, this.rabbit, this.ui.root,
      preview => this.renderModeChanged(preview), () => this.finishCelebration('3d'),
      this.model.target, plant => this.animatePull(plant));
    this.rabbit3d.setRoundState(this.model.state, this.model.progress, this.model.score);
    this.ui.root.dataset.roundState = this.model.state;
  }

  private renderModeChanged(preview: boolean) {
    const wasGameplay = this.gameplayRendering;
    this.holdRing.clear();
    this.stopPullEffect();
    this.gameplayRendering = this.rabbit3d?.isGameplay ?? false;
    if (this.gameplayRendering && !wasGameplay) this.resetSpriteCarrot();
    this.ui.root.classList.toggle('rabbit-preview', preview && !this.gameplayRendering);
    this.ui.root.classList.toggle('carrot-3d-game', this.gameplayRendering);
    this.ui.root.dataset.carrotRender = !preview ? 'sprite' : this.gameplayRendering ? '3d-game' : '3d-debug';
    const hideSpriteCarrot = preview && (this.gameplayRendering || DEV_CARROT_GRAB_DEBUG);
    this.carrot.root.setVisible(!hideSpriteCarrot && this.model.state !== 'COMPLETE');
    this.soil.setVisible(!hideSpriteCarrot);
    this.soilBack.setVisible(!this.gameplayRendering);
    this.garden.layers.find(layer => layer.name === 'platform')?.setVisible(!this.gameplayRendering);
    if (preview && !this.gameplayRendering) {
      this.ui.text('#prompt', '3D 阿兔 · 開發預覽');
      this.ui.text('#helper', DEV_CARROT_GRAB_DEBUG ? '用手動骨骼或鏡頭移動雙手，再以開發按鈕測試抓握。'
        : '骨骼滑塊與即時同步只供開發測試；完整拔蘿蔔請切回 Sprite。');
      return;
    }
    const prompts = this.gameplayRendering ? GAME_3D_PROMPTS : PROMPTS;
    this.ui.text('#prompt', prompts[this.model.state][0]);
    this.ui.text('#helper', prompts[this.model.state][1]);
    if (wasGameplay && !preview && this.model.state !== 'COMPLETE') this.stateChanged(this.model.state);
  }

  private readonly onEscape = (event: KeyboardEvent) => {
    if (event.code !== 'Escape' || event.repeat || this.paused) return;
    event.preventDefault();
    this.pauseGame(true);
  };
  private readonly onBlur = () => { if (this.motion?.getStatus?.().ready) this.pauseGame(); };
  private readonly onVisibility = () => {
    if (this.motion instanceof MotionInputController && this.motion.choosingMode) return;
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
    this.motion.pause?.();
    this.motion.reset();
    this.rabbit.pause();
    this.rabbit3d?.pause();
    this.scene.pause();
    this.ui.dialog(`<div class="dialog-symbol">${sproutIcon}</div><h2 id="dialog-title">休息一下</h2><p>準備好先再繼續，唔使急。</p><div class="dialog-actions"><button class="button primary" data-action="resume">繼續</button><button class="button secondary" data-action="restart">重新開始</button><button class="button quiet" data-action="home">返回主頁</button></div>`, () => this.resumeGame());
    this.ui.on('resume', () => this.resumeGame());
    this.ui.on('restart', () => this.scene.restart());
    this.ui.on('home', () => this.scene.start('Menu'));
  }

  private resumeGame() {
    ++this.restVoiceRequest;
    this.audio.stopVoice('rest');
    this.motion.reset();
    this.ui.closeModal();
    this.paused = false;
    this.instructionVoicePending = true;
    if (!this.trackingSuspended) {
      this.audio.resume();
      if (this.voiceInputMode) tryVoiceCue(this.audio, 'resume');
    }
    resumeTweenClock(this.tweens);
    this.scene.resume();
    if (this.rabbit3d?.mode !== '3d' && !this.trackingSuspended) this.rabbit.resume();
    this.rabbit3d?.resume();
    this.motion.resume?.();
  }

  private complete() {
    if (this.completionShown) return;
    this.completionShown = true;
    this.motion.destroy();
    this.audio.stopAll();
    this.audio.playSfx('complete');
    this.audio.playVoice('complete');
    this.ui.dialog(`<div class="dialog-symbol harvest">${carrotIcon}</div><h2 id="dialog-title">完成啦！</h2><p class="completion-score">今次拔到 <strong>${this.model.score}</strong> 棵蘿蔔</p><p>做得好，休息一下啦。</p><div class="dialog-actions"><button class="button primary" data-action="again">再玩一次</button><button class="button secondary" data-action="home">返回主頁</button></div>`);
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
    const prompts = this.rabbit3d?.isGameplay ? GAME_3D_PROMPTS : PROMPTS;
    this.ui.text('#prompt', retry ? '慢慢嚟，準備好再試一次。' : prompts[state][0]);
    const finalPlant = state === 'READY' && this.model.score === this.model.target - 1;
    this.ui.text('#helper', finalPlant ? '最後一棵係金蘿蔔，慢慢嚟！' : prompts[state][1]);
    if (state === 'NEXT_ROUND') this.showVariety();
    if (!REDUCED_MOTION) this.ui.root.querySelector('#prompt')?.animate([{ opacity: .25, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 320 });
    const activeStep = ['READY', 'BENDING'].includes(state) ? 'bend' : ['GRABBED', 'RETURNING'].includes(state) ? 'stand' : 'collect';
    this.ui.root.querySelectorAll<HTMLElement>('[data-step]').forEach(el => el.classList.toggle('current', el.dataset.step === activeStep));
    if (state === 'GRABBED' && previous !== 'RETURNING' && this.grabSoundScore !== this.model.score) {
      this.missedHold = false;
      this.grabSoundScore = this.model.score;
      this.instructionVoicePending = !tryVoiceCue(this.audio, 'grabbed', { interrupt: true });
      this.audio.playSfx('grab');
    }
    if (this.rabbit3d?.isGameplay) {
      if (state === 'SUCCESS') {
        this.playHarvestFeedback();
        this.garden.celebrate(RABBIT_FOOT_POSITION.x, 476, REDUCED_MOTION);
      }
      if (state === 'COMPLETE') this.complete();
      return;
    }
    if (state === 'BENDING') this.rabbit.playBend();
    if (state === 'GRABBED') {
      if (previous === 'RETURNING') this.rabbit.cancelReturn();
      else this.rabbit.playGrab();
    }
    if (state === 'RETURNING') this.rabbit.playReturn();
    if (state === 'SUCCESS') {
      this.successPhase = 'waiting';
      this.ui.text('#prompt', PROMPTS.RETURNING[0]);
      this.rabbit.playPull(() => {
        if (this.rabbit3d?.mode === '3d' || this.disposed) return;
        this.successPhase = 'pull';
        this.ui.text('#prompt', PROMPTS.SUCCESS[0]);
        this.ui.text('#helper', PROMPTS.SUCCESS[1]);
        this.playHarvestFeedback();
        if (this.rabbit.fallback) this.attachCarrot();
      }, () => {
        if (this.model.state !== 'SUCCESS' || this.rabbit3d?.mode === '3d' || this.disposed) return;
        this.successPhase = 'celebrate';
        this.ui.text('#prompt', '好叻呀！');
        this.garden.celebrate(RABBIT_FOOT_POSITION.x, 476, REDUCED_MOTION);
        this.rabbit.playCelebrate(() => this.finishCelebration());
      });
    }
    if (state === 'NEXT_ROUND' || state === 'READY') {
      this.successPhase = null;
      this.resetSpriteCarrot();
      this.soil.setVisible(true);
      this.rabbit.playIdle();
    }
    if (state === 'COMPLETE') {
      this.attached = false;
      this.tweens.killTweensOf(this.carrot.root);
      this.carrot.root.setAlpha(0);
      this.rabbit.playIdle();
      this.complete();
    }
  }

  private playHarvestFeedback() {
    if (this.successSoundScore === this.model.score) return;
    this.successSoundScore = this.model.score;
    this.instructionVoicePending = false;
    this.audio.playVoice('success');
    this.audio.playSfx('success');
  }

  private finishCelebration(source: 'sprite' | '3d' = 'sprite') {
    if (this.disposed || this.trackingSuspended || this.paused) return;
    if (source === 'sprite' && (this.rabbit3d?.mode === '3d' || this.rabbit3d?.gameplaySelected)) return;
    if ((source === '3d') !== Boolean(this.rabbit3d?.isGameplay)) return;
    const previous = this.model.state;
    if (!this.model.completeCelebration()) return;
    this.ui.text('#score', `分數：${this.model.score}`);
    this.ui.text('#progress-label', `進度：${this.model.score} / ${this.model.target}`);
    this.basket.setScore(this.model.score);
    if (source === 'sprite') this.motion.reset();
    if (this.model.state !== 'COMPLETE') {
      this.nextRoundVoicePending = true;
      this.instructionVoicePending = false;
    }
    this.stateChanged(previous);
  }

  update(_time: number, delta: number) {
    if (!this.model || this.paused || this.completionShown) return;
    const inputSample = this.motion.sample();
    const inputStatus = this.motion.getStatus?.();
    if (inputStatus?.requestPause) { this.pauseGame(); return; }
    this.rabbit3d?.setMotionSample(inputSample);
    this.rabbit3d?.setRoundState(this.model.state, this.model.progress, this.model.score);
    if (this.rabbit3d?.mode === '3d') this.rabbit3d.update(delta / 1000);
    if (this.model.state === 'COMPLETE' || this.rabbit3d?.isDebugPreview) return;
    if (inputStatus?.mode === 'camera') {
      const reliable = inputStatus.ready && !inputStatus.suspended
        && (!this.rabbit3d?.gameplaySelected || this.rabbit3d.gameplayReady);
      if (!this.countdown.ready(delta, reliable)) return;
    }
    if (this.rabbit3d?.gameplaySelected && !this.rabbit3d.canAdvanceGameRound) { this.renderHoldIndicator(); return; }
    if (inputStatus && (!inputStatus.ready || inputStatus.suspended)) {
      if (this.rabbit3d?.isGameplay) this.renderHoldIndicator();
      else this.animateWorld();
      return;
    }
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
    if (!this.rabbit3d?.isGameplay && this.model.state === 'GRABBED') this.ui.text('#helper', inputStatus?.mode === 'camera' ? '慢慢企返起身，唔使急。' : PROMPTS.GRABBED[1]);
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
    if (this.rabbit3d?.isGameplay) this.renderHoldIndicator();
    else this.animateWorld();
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
    let phase: CalibrationVoicePhase | undefined;
    if (status.mode === 'camera') {
      if (status.calibrationState === 'STANDING_INSTRUCTIONS' || status.calibrationState === 'STANDING_SAMPLING') phase = 'standing';
      if (status.calibrationState === 'BEND_INSTRUCTIONS' || status.calibrationState === 'BEND_SAMPLING') phase = 'bend';
      if (status.calibrationState === 'FAILED') phase = 'failed';
    }
    if (phase !== this.calibrationVoicePhase) {
      this.clearGameplayVoiceCues();
      if (this.calibrationVoicePhase) this.audio.stopVoice(CALIBRATION_VOICES[this.calibrationVoicePhase]);
      this.calibrationVoicePhase = phase;
      this.calibrationVoicePending = phase !== undefined;
    }
    const lost = status.mode === 'camera' && status.cameraStatus === 'running'
      && (status.personDetected === false || status.trackingState === 'WAITING_FOR_PERSON'
        || status.trackingState === 'TRACKING_LOST');
    const unstable = status.mode === 'camera' && status.cameraStatus === 'running'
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
    if (phase && this.calibrationVoicePending) {
      this.calibrationVoicePending = !tryVoiceCue(this.audio, CALIBRATION_VOICES[phase],
        { allowWhilePaused: true, cooldownMs: phase === 'failed' ? 8000 : 0 });
    }
  }

  private setTrackingSuspended(suspended: boolean) {
    if (this.trackingSuspended === suspended) return;
    this.trackingSuspended = suspended;
    this.time.paused = suspended;
    if (suspended) {
      if (!this.completionShown) this.audio.pause();
      this.rabbit.pause();
      this.tweens.pauseAll();
    } else {
      if (!this.paused) this.audio.resume();
      resumeTweenClock(this.tweens);
      this.tweens.resumeAll();
      if (!this.paused && this.rabbit3d?.mode !== '3d') this.rabbit.resume();
    }
  }

  private get variety() { return carrotVariety(this.model.score, this.model.target); }

  private showVariety() {
    this.carrot.setVariety(this.variety, this.ui.root.querySelector<HTMLCanvasElement>('.score-panel canvas')!);
  }

  private stopPullEffect() {
    this.pullEffect?.stop();
    this.pullEffect = undefined;
    this.pullDust.clear();
    this.rabbit.root.setAngle(0);
    this.carrot.leaves.setAngle(0);
    this.rabbit3d?.animatePull(0, 0);
  }

  private animatePull(plant: { x: number; y: number }) {
    if (REDUCED_MOTION) return;
    const golden = this.model.score === this.model.target - 1;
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
        if (this.gameplayRendering) this.rabbit3d!.animatePull(sway, recoil);
        else {
          this.carrot.leaves.setRotation(sway);
          this.rabbit.root.setAngle(-8 * recoil);
        }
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

  private attachCarrot() {
    this.attached = true;
    this.animatePull(PLANTED_CARROT);
    this.carrot.root.setAngle(CARRIED_CARROT_ANGLE).setDepth(CARROT_PULL_DEPTHS.carriedCarrot);
    const socket = this.rabbit.getAttachmentPoint();
    const grip = this.carrot.gripWorld();
    this.attachmentBlend = { x: grip.x - socket.x, y: grip.y - socket.y, remaining: 1 };
    this.tweens.add({ targets: this.attachmentBlend, remaining: 0, duration: 150, ease: 'Sine.Out' });
  }

  private releaseCarrot() {
    this.attached = false;
    const { x, y, angle, scale } = getBasketCarrotPlacement(this.model.score);
    this.tweens.add({
      targets: this.carrot.root, x, y, angle, scale,
      duration: REDUCED_MOTION ? 100 : 450, ease: 'Sine.InOut',
    });
  }

  private resetSpriteCarrot() {
    this.attached = false;
    this.tweens.killTweensOf(this.carrot.root);
    this.carrot.root.setPosition(PLANTED_CARROT.x, PLANTED_CARROT.y).setScale(CARROT_SCALE * this.variety.scale)
      .setAlpha(1).setAngle(0).setDepth(CARROT_PULL_DEPTHS.plantedCarrot);
  }

  private followHands() {
    const socket = this.rabbit.getAttachmentPoint();
    this.carrot.alignGrip({
      x: socket.x + this.attachmentBlend.x * this.attachmentBlend.remaining,
      y: socket.y + this.attachmentBlend.y * this.attachmentBlend.remaining,
    });
  }

  private animateWorld() {
    if (this.attached) this.followHands();
    this.rabbit.updateDebug();
    this.renderHoldIndicator();
  }

  private renderHoldIndicator() {
    const state = this.model.state;
    const holding = state === 'BENDING' || state === 'RETURNING';
    const full = state === 'GRABBED' || state === 'SUCCESS';
    const ring = this.holdRing.clear();
    if (holding || state === 'GRABBED') {
      const grip = this.gameplayRendering ? this.rabbit3d!.carrotGrip : PLANTED_CARROT;
      const y = grip.y - (state === 'RETURNING' && this.gameplayRendering ? 0 : 16);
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
    const caption = state === 'GRABBED' ? '捉實喇！' : state === 'RETURNING' ? '慢慢企返起身' : state === 'SUCCESS' ? '做得好！' : state === 'BENDING' ? '慢慢屈膝…' : '準備好未？';
    this.ui.text('#hold-caption', caption);
  }

  getDebugSnapshot() {
    const sprite = this.rabbit.sprite;
    return {
      state: this.model.state, score: this.model.score, progress: this.model.progress,
      audio: this.audio.snapshot(),
      paused: this.paused, trackingSuspended: this.trackingSuspended, scenePaused: this.scene.isPaused(), action: this.rabbit.action,
      frame: this.rabbit.frameName, frameIndex: this.rabbit.frameIndex, fallback: this.rabbit.fallback,
      animationPlaying: sprite?.anims.isPlaying, animationPaused: sprite?.anims.isPaused,
      rabbit: { x: this.rabbit.root.x, y: this.rabbit.root.y, scale: this.rabbit.root.scaleX,
        originX: sprite?.originX, originY: sprite?.originY },
      attached: this.attached, phase: this.successPhase, socket: this.rabbit.getAttachmentPoint(),
      carrot: { x: this.carrot.root.x, y: this.carrot.root.y, alpha: this.carrot.root.alpha, depth: this.carrot.root.depth, visible: this.carrot.root.visible },
      pullEffect: this.pullEffect?.progress,
      grip: this.carrot.gripWorld(), attachmentBlend: this.attachmentBlend.remaining,
      carrotOrigin: { x: this.carrot.vegetable.originX, y: this.carrot.vegetable.originY },
      carrotScale: this.carrot.root.scaleX, soil: { x: this.soil.x, y: this.soil.y, scale: this.soil.scaleX, visible: this.soil.visible },
      basket: this.basket.snapshot(),
      layers: this.garden.layers.map(layer => ({ name: layer.name, key: layer.texture.key, x: layer.x, y: layer.y, scaleX: layer.scaleX, scaleY: layer.scaleY, originX: layer.originX, originY: layer.originY, depth: layer.depth })),
      missingAssets: getMissingCarrotPullAssets(this),
      input: this.motion.getStatus?.(),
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
    this.rabbit.destroy();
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
