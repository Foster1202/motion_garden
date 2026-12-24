import Phaser from 'phaser';
import { MathUtils, Quaternion, Vector3 } from 'three';
import type { RabbitCharacter } from '../characters/RabbitCharacter';
import { CARROT_LEAF_HEIGHT } from '../assets/carrotPullAssets';
import { CARROT_PULL_DEPTHS, CARROT_SCALE, PLANTED_CARROT, getBasketCarrotPlacement } from '../assets/carrotPullLayout';
import { Rabbit3D } from './Rabbit3D';
import { RabbitWorldMotion } from './RabbitWorldMotion';
import { ThreeOverlay, CARROT_GAME_VIEWPORT, CARROT_GRAB_VIEWPORT, RABBIT_VIEWPORT, phaserToRabbitWorld, rabbitWorldToPhaser } from './ThreeOverlay';
import { DEV_RABBIT_3D_DEBUG, Rabbit3DDebug } from './Rabbit3DDebug';
import { MocapController } from '../mocap/MocapController';
import { DEV_MOCAP_DEBUG, MocapDebug } from '../mocap/MocapDebug';
import type { PoseFrame, PoseSnapshot } from '../vision/poseTypes';
import type { CalibrationProfile } from '../calibration/calibrationTypes';
import type { MotionInputStatus, MotionSample } from '../input/MotionInput';
import { rabbitPreviewModelUrl } from './rabbit3dConfig';
import { RabbitIKDebug } from './RabbitIKDebug';
import { Carrot3D } from './Carrot3D';
import { CarrotAppearance3D } from './CarrotAppearance3D';
import { carrotVariety } from '../art/carrotVarieties';
import { RabbitHandTracker } from './interaction/RabbitHandTracker';
import { CarrotAttachmentController } from './interaction/CarrotAttachmentController';
import { CarrotGrabDebug, DEV_CARROT_GRAB_DEBUG } from './CarrotGrabDebug';
import { CarrotGameDebug, DEV_CARROT_GAME_DEBUG, DEV_CARROT_GAME_SIM } from './CarrotGameDebug';
import { CarrotPull3DCoordinator } from './gameplay/CarrotPull3DCoordinator';
import { CarrotPull3DEnvironment } from './gameplay/CarrotPull3DEnvironment';
import { neutralRabbitPose } from '../mocap/RabbitPose';
import type { RoundState } from '../systems/CarrotRound';
import { getGameSettings } from '../settings/gameSettings';
import { recordThreeFrame } from '../performance/performanceMetrics';

export type RabbitRenderMode = '3d' | 'sprite';
export class Rabbit3DPreview {
  mode: RabbitRenderMode = 'sprite';
  status = 'sprite';
  purpose: 'debug' | 'game' = 'debug';
  private overlay?: ThreeOverlay;
  private image?: Phaser.GameObjects.Image;
  private texture?: Phaser.Textures.CanvasTexture;
  private debug?: Rabbit3DDebug;
  private ikDebug?: RabbitIKDebug;
  private mocap?: MocapController;
  private mocapDebug?: MocapDebug;
  private carrot?: Carrot3D;
  private appearance?: CarrotAppearance3D;
  private spriteToWorldScale!: number;
  private handTracker?: RabbitHandTracker;
  private grabController?: CarrotAttachmentController;
  private grabDebug?: CarrotGrabDebug;
  private coordinator?: CarrotPull3DCoordinator;
  private environment?: CarrotPull3DEnvironment;
  private worldMotion?: RabbitWorldMotion;
  private gameDebug?: CarrotGameDebug;
  private gameUpdateMs = 0;
  private target: 'sprite' | 'debug' | 'game' = 'sprite';
  private manualRenderOverride = false;
  private cameraFallback = false;
  private gameWasReady = false;
  private pendingFallback?: string;
  private roundState: RoundState = 'READY';
  private roundProgress = 0;
  private score = 0;
  private motionSample: MotionSample = { bending: false, standing: false };
  private readonly simulation = neutralRabbitPose();
  private readonly rigDebug = (DEV_RABBIT_3D_DEBUG || DEV_MOCAP_DEBUG || DEV_CARROT_GRAB_DEBUG)
    && !DEV_CARROT_GAME_DEBUG && !DEV_CARROT_GAME_SIM;
  private grabUpdateMs = 0;
  private paused = false;
  private tools?: HTMLElement;
  private mocapEnabled = false;
  private manualOverride = false;
  private inputStatus?: MotionInputStatus;
  private lastMocapDiagnosticsMs = -Infinity;
  private request?: AbortController;
  private generation = 0;
  private destroyed = false;
  private readonly bar = document.createElement('aside');
  private readonly label = document.createElement('span');
  private readonly select = document.createElement('select');
  private readonly textureKey = `rabbit-three-${crypto.randomUUID()}`;
  private readonly lowPerformance = getGameSettings().lowPerformanceMode;

  get isMocapActive() { return this.mode === '3d' && this.mocapEnabled; }
  get motionHint() {
    if (!this.isMocapActive) return undefined;
    if (this.mocap?.gameplayReady && this.isGameplay && this.roundState === 'READY' && !this.nearGardenBed) {
      return '可在花園前後左右活動。回到蘿蔔旁站穩，再慢慢屈膝拔蘿蔔。';
    }
    return this.mocap?.statusMessage;
  }
  get hasGrabPrototype() { return this.mode === '3d' && !!this.carrot; }
  get isGameplay() { return this.mode === '3d' && this.purpose === 'game'; }
  get isDebugPreview() { return this.mode === '3d' && this.purpose === 'debug'; }
  get gameplaySelected() { return this.target === 'game'; }
  get canAdvanceGameRound() {
    if ((this.roundState === 'READY' && !this.nearGardenBed)
      || (this.roundState === 'BENDING' && !this.atGardenBed)) return false;
    return this.gameplayReady && !!this.coordinator?.canAdvanceRound;
  }
  private get nearGardenBed() {
    const movement = this.worldMotion?.snapshot();
    return !movement || Math.max(Math.abs(movement.offset.x), Math.abs(movement.target.x),
      Math.abs(movement.offset.z), Math.abs(movement.target.z)) <= 1.2;
  }
  private get atGardenBed() {
    const offset = this.worldMotion?.snapshot().offset;
    return !offset || Math.max(Math.abs(offset.x), Math.abs(offset.z)) < .01;
  }
  get gameplayReady() {
    if (this.paused || !this.isGameplay || !this.inputStatus?.ready || this.inputStatus.suspended) return false;
    if (this.inputStatus.mode === 'keyboard') return true;
    return this.mocap?.gameplayReady ?? false;
  }

  constructor(private readonly scene: Phaser.Scene, private readonly sprite: RabbitCharacter,
    private readonly host: HTMLElement, private readonly changed: (preview: boolean) => void,
    private readonly onHarvestComplete: () => void, private readonly carrotCount: number,
    private readonly onUproot: (plant: { x: number; y: number }) => void) {
    this.bar.className = 'rabbit-render-mode';
    this.bar.append(this.label);
    if (import.meta.env.DEV) {
      this.select.setAttribute('aria-label', '阿兔渲染模式');
      this.select.innerHTML = `<option value="3d">${this.rigDebug ? '3D 開發預覽' : '3D 即時遊戲'}</option><option value="sprite">Sprite 完整遊戲</option>`;
      this.select.addEventListener('change', () => {
        this.manualRenderOverride = true;
        void this.setMode(this.select.value as RabbitRenderMode, this.rigDebug ? 'debug' : 'game');
      });
      this.bar.append(this.select);
    }
    host.append(this.bar);
    const requested = new URLSearchParams(location.search).get('rabbitRender');
    void this.setMode(this.rigDebug && requested !== 'sprite' ? '3d' : 'sprite');
  }

  async setMode(mode: RabbitRenderMode, purpose: 'debug' | 'game' = 'debug') {
    if (this.destroyed) return;
    const generation = ++this.generation;
    this.release();
    this.purpose = purpose;
    this.target = mode === 'sprite' ? 'sprite' : purpose;
    if (mode === '3d') this.cameraFallback = false;
    this.mode = 'sprite'; this.sprite.root.setVisible(true); this.restoreSpritePlayback();
    this.select.value = mode; this.changed(false);
    if (mode === 'sprite') { this.status = 'sprite'; this.label.textContent = 'Sprite · 完整拔蘿蔔'; this.bar.hidden = !import.meta.env.DEV; return; }
    this.bar.hidden = false;
    this.status = 'loading'; this.label.textContent = purpose === 'game' ? '正在準備阿兔…' : '正在載入 3D 阿兔…';
    this.request = new AbortController();
    try {
      const rabbit = await Rabbit3D.load(rabbitPreviewModelUrl(import.meta.env.BASE_URL, purpose === 'game' ? '' : location.search), this.request.signal);
      if (generation !== this.generation || this.destroyed) { rabbit.dispose(); return; }
      let carrot: Carrot3D | undefined;
      try {
        if (purpose === 'game' || DEV_CARROT_GRAB_DEBUG) {
          carrot = await Carrot3D.load(`${import.meta.env.BASE_URL}assets/carrot3d/carrot_realtime.glb`, this.request.signal);
        }
      } catch (error) { rabbit.dispose(); throw error; }
      if (generation !== this.generation || this.destroyed) { rabbit.dispose(); carrot?.dispose(); return; }
      this.carrot = carrot;
      const viewport = purpose === 'game' ? CARROT_GAME_VIEWPORT : DEV_CARROT_GRAB_DEBUG ? CARROT_GRAB_VIEWPORT : RABBIT_VIEWPORT;
      try { this.overlay = new ThreeOverlay(rabbit, () => {
        if (generation === this.generation && !this.destroyed) this.fallback('WebGL context lost');
      }, viewport, {
        lowPerformance: this.lowPerformance,
        reducedMotion: purpose !== 'game' || window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      }); }
      catch (error) { rabbit.dispose(); throw error; }
      const { width, height } = this.overlay.renderSize;
      this.texture = this.scene.textures.createCanvas(this.textureKey, width, height)!;
      if (!this.texture) throw new Error('Unable to allocate rabbit texture');
      this.image = this.scene.add.image(viewport.x, viewport.y, this.textureKey).setOrigin(0)
        .setDisplaySize(viewport.width, viewport.height).setDepth(CARROT_PULL_DEPTHS.rabbit);
      this.mode = '3d'; this.status = 'ready'; this.sprite.root.setVisible(false); this.sprite.pause();
      rabbit.rig.setIKEnabled(rabbit.rig.version === 'v3' && (purpose === 'game' || new URLSearchParams(location.search).get('rabbitIK') !== '0'));
      rabbit.rig.setArmInwardEnabled(purpose === 'game' || DEV_CARROT_GRAB_DEBUG);
      if (this.carrot) {
        this.overlay.scene.add(this.carrot.root);
        this.handTracker = new RabbitHandTracker(rabbit);
        if (purpose === 'game') {
          const leafHeight = this.carrot.bounds.max.y - this.carrot.gripWorld().y;
          this.spriteToWorldScale = CARROT_LEAF_HEIGHT / (leafHeight * rabbit.pixelsPerUnit);
          this.appearance = new CarrotAppearance3D(this.carrot.model);
          this.coordinator = new CarrotPull3DCoordinator(rabbit, this.carrot, this.handTracker, {
            onUproot: plant => this.onUproot(rabbitWorldToPhaser(plant.x, plant.y, rabbit.pixelsPerUnit)),
            basketTarget: () => {
              const slot = getBasketCarrotPlacement(this.score);
              const basket = phaserToRabbitWorld(slot.x, slot.y, rabbit.pixelsPerUnit);
              return {
                position: new Vector3(basket.x, basket.y, 1),
                rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), MathUtils.degToRad(-slot.angle)),
                scale: slot.scale * this.spriteToWorldScale,
              };
            },
            onHarvestComplete: () => {
              if (generation === this.generation && !this.destroyed) this.onHarvestComplete();
            },
            onAssistanceUnavailable: reason => { this.pendingFallback = reason; },
          });
          this.updateVariety(this.score);
          this.environment = new CarrotPull3DEnvironment(this.scene, {
            plantedGrip: this.coordinator.plantedGrip,
            soilWorldY: this.coordinator.soilWorldY,
            project: point => rabbitWorldToPhaser(point.x, point.y, rabbit.pixelsPerUnit),
          });
          this.coordinator.onRoundState(this.roundState);
        } else {
          this.carrot.setScale(.6);
          const initial = phaserToRabbitWorld(PLANTED_CARROT.x, PLANTED_CARROT.y, rabbit.pixelsPerUnit);
          this.grabController = new CarrotAttachmentController(this.carrot, this.handTracker, {
            allowDistanceBypass: import.meta.env.DEV,
            initialGripPosition: new Vector3(initial.x, initial.y, .65),
          });
        }
      }
      this.mocap = new MocapController(rabbit.rig, undefined, purpose === 'game' || DEV_CARROT_GRAB_DEBUG, purpose === 'game');
      if (purpose === 'game') this.worldMotion = new RabbitWorldMotion(rabbit.pivot);
      this.label.textContent = purpose === 'game' ? '阿兔即時跟隨你 · 自動輔助抓握' : `3D ${rabbit.rig.version.toUpperCase()} 開發預覽 · 骨骼測試，拔蘿蔔請切回 Sprite`;
      this.bar.hidden = !import.meta.env.DEV;
      this.changed(true);
      if (purpose === 'game' && DEV_CARROT_GAME_DEBUG) {
        this.tools = document.createElement('aside'); this.tools.className = 'rabbit-tools'; this.host.append(this.tools);
        this.gameDebug = new CarrotGameDebug(this.tools, () => this.gameDebugSnapshot());
      }
      if (purpose === 'debug' && (DEV_RABBIT_3D_DEBUG || DEV_MOCAP_DEBUG || DEV_CARROT_GRAB_DEBUG)) {
        this.tools = document.createElement('aside'); this.tools.className = 'rabbit-tools'; this.host.append(this.tools);
        this.ikDebug = new RabbitIKDebug(this.tools, rabbit.rig);
        if (DEV_MOCAP_DEBUG) {
          this.host.classList.add('mocap-debug-visible');
          this.mocapDebug = new MocapDebug(this.tools, () => this.setMocapEnabled(!this.mocapEnabled), () => this.resetMotionReference());
        }
        this.restoreManualDebug();
        if (this.carrot && this.handTracker && this.grabController) {
          this.grabDebug = new CarrotGrabDebug(this.tools, this.overlay.scene, this.carrot, this.handTracker,
            this.grabController, () => this.placeCarrotAtHands(), () => this.mocapEnabled ? '體感' : '手動骨骼',
            () => this.grabController?.update(0, this.grabTrackingReliable()));
          this.grabDebug.setPaused(this.paused);
          if (this.paused) this.grabController.pause();
        }
      }
      if (import.meta.env.DEV && purpose === 'game') {
        if (!this.tools) {
          this.tools = document.createElement('aside');
          this.tools.className = 'rabbit-tools';
          this.host.append(this.tools);
        }
        this.host.classList.add('mocap-debug-visible');
        this.mocapDebug = new MocapDebug(this.tools,
          () => this.setMocapEnabled(!this.mocapEnabled), () => this.resetMotionReference());
      }
      if (this.paused) this.coordinator?.pause();
      this.update(0);
    } catch (error) {
      if (generation !== this.generation || this.destroyed) return;
      this.fallback(error instanceof Error ? error.message : String(error));
    }
  }

  private fallback(reason: string) {
    this.cameraFallback = this.purpose === 'game';
    this.target = 'sprite';
    this.release(); this.mode = 'sprite'; this.status = `fallback: ${reason}`;
    this.select.value = 'sprite'; this.sprite.root.setVisible(true); this.restoreSpritePlayback(); this.changed(false);
    this.bar.hidden = false;
    this.label.textContent = this.purpose === 'game' ? '暫時未能顯示立體阿兔，已轉用原有遊戲畫面。' : '3D 載入失敗，已使用 Sprite 完整遊戲';
    console.warn('Rabbit 3D preview fell back to sprite:', reason);
  }

  update(deltaSeconds: number) {
    if (this.paused) { this.updateMocapDiagnostics(); return; }
    const gameReady = this.gameplayReady;
    this.coordinator?.setTrackingReliable(gameReady);
    if (this.isGameplay && this.gameWasReady && !gameReady && !this.mocap?.gameplayReady) {
      this.mocap?.update(deltaSeconds, performance.now(), false);
      this.worldMotion?.update(deltaSeconds, undefined, undefined, false);
      this.updateMocapDiagnostics();
      this.gameDebug?.update(deltaSeconds);
      return;
    }
    if (gameReady) this.gameWasReady = true;
    this.mocap?.update(deltaSeconds);
    if (this.worldMotion) {
      const movement = this.mocap?.movementFrame;
      const idle = this.roundState === 'READY' || this.roundState === 'NEXT_ROUND' || this.roundState === 'COMPLETE';
      // The existing assisted grab starts from its measured anchor; approach only within the nearby zone.
      const sample = this.roundState === 'BENDING' ? movement?.reference
        : movement && { ...movement.pose, depthReliable: movement.standing };
      this.worldMotion.update(deltaSeconds, sample, movement?.reference,
        !!movement && (idle || this.roundState === 'BENDING'));
    }
    let preparationMs = 0;
    if (this.coordinator) {
      const started = performance.now();
      const pose = this.mocapEnabled ? this.mocap!.pose : this.updateSimulation(deltaSeconds);
      this.coordinator.preparePose(deltaSeconds, pose.bendAmount, pose, this.roundProgress);
      preparationMs = performance.now() - started;
    }
    const overlay = this.overlay;
    const texture = this.texture;
    if (!overlay || !texture) return;
    const rendered = overlay.render(deltaSeconds, step => {
      const started = performance.now();
      if (this.coordinator) {
        this.coordinator.afterPose(step);
        this.gameUpdateMs = preparationMs + performance.now() - started;
      }
      if (this.grabController) {
        this.grabController.update(step, this.grabTrackingReliable());
        this.grabDebug?.update(step);
        this.grabUpdateMs = performance.now() - started;
      }
    });
    if (this.pendingFallback) { this.fallback(this.pendingFallback); return; }
    if (!rendered) return;
    if (this.isGameplay && this.sprite.shadow) {
      const { pivot, bounds, pixelsPerUnit } = overlay.rabbit;
      const foot = rabbitWorldToPhaser(pivot.position.x, pivot.position.y + bounds.min.y * pivot.scale.y, pixelsPerUnit);
      const unit = pixelsPerUnit * pivot.scale.y;
      this.sprite.shadow.setPosition(foot.x, foot.y + 2).setDisplaySize(1.95 * unit, .4 * unit);
    }
    const context = texture.context;
    context.clearRect(0, 0, texture.width, texture.height);
    context.drawImage(overlay.renderer.domElement, 0, 0);
    texture.refresh();
    recordThreeFrame();
    this.mocap?.recordRenderedFrame();
    this.debug?.update(overlay.fps);
    this.ikDebug?.update(deltaSeconds);
    this.gameDebug?.update(deltaSeconds);
    this.updateMocapDiagnostics();
  }

  private updateMocapDiagnostics() {
    if (!this.mocap || !this.mocapDebug) return;
    const now = performance.now();
    if (now - this.lastMocapDiagnosticsMs < 150) return;
    this.lastMocapDiagnosticsMs = now;
    this.mocapDebug.update(this.mocap.snapshot(), this.overlay?.fps ?? 0, this.inputStatus, {
      generation: this.generation, gameplayReady: this.gameplayReady, gameWasReady: this.gameWasReady,
      visualReady: this.mocap.gameplayReady,
      renderMode: this.mode, purpose: this.purpose,
      imageVisible: !!this.image?.visible && !!this.image?.active,
      textureExists: this.scene.textures.exists(this.textureKey),
      rootClamped: this.overlay?.rabbit.rig.ikSnapshot().feet?.rootClamped,
      worldMovement: this.worldMotion?.snapshot(),
      worldBonePositions: this.overlay ? Object.fromEntries((['root', 'hand.L', 'hand.R', 'foot.L', 'foot.R'] as const)
        .map(name => [name, this.overlay!.rabbit.rig.bones.get(name)!.getWorldPosition(new Vector3()).toArray()])) : undefined,
    });
  }

  acceptMotionFrame(frame: PoseFrame, pose: PoseSnapshot, profile: CalibrationProfile) {
    if (this.paused || this.mode !== '3d' || this.manualOverride || !this.mocap) return;
    if (!this.mocapEnabled) this.setMocapEnabled(true);
    this.mocap.acceptFrame(frame, pose, profile);
  }

  setInputStatus(status: MotionInputStatus) {
    this.inputStatus = status;
    if (this.rigDebug || this.manualRenderOverride || this.cameraFallback || this.destroyed) return;
    const game = status.mode === 'camera' || (status.mode === 'keyboard' && DEV_CARROT_GAME_SIM);
    const desired = game ? 'game' : 'sprite';
    if (desired !== this.target) void this.setMode(game ? '3d' : 'sprite', 'game');
  }

  get carrotGrip() {
    const grip = this.carrot!.gripWorld();
    return rabbitWorldToPhaser(grip.x, grip.y, this.overlay!.rabbit.pixelsPerUnit);
  }

  animatePull(sway: number, recoil: number) {
    this.appearance?.sway(sway);
    if (this.coordinator) this.coordinator.recoil = recoil;
  }

  private updateVariety(score: number) {
    if (score >= this.carrotCount) return;
    const variety = carrotVariety(score, this.carrotCount);
    this.appearance!.setVariety(variety);
    this.coordinator!.setPlantScale(CARROT_SCALE * variety.scale * this.spriteToWorldScale);
  }

  setRoundState(state: RoundState, progress: number, score: number) {
    this.roundState = state;
    this.roundProgress = progress;
    if (this.coordinator && this.score !== score) this.updateVariety(score);
    this.score = score;
    this.coordinator?.onRoundState(state);
  }

  setMotionSample(sample: MotionSample) { this.motionSample = sample; }

  private updateSimulation(seconds: number) {
    const step = Number.isFinite(seconds) ? Math.max(0, Math.min(seconds, .05)) : 0;
    const target = this.motionSample.bending ? 1 : this.motionSample.standing ? 0 : this.simulation.bendAmount;
    const distance = target - this.simulation.bendAmount;
    this.simulation.bendAmount += Math.sign(distance) * Math.min(Math.abs(distance), step * 1.8);
    this.simulation.timestampMs = performance.now();
    this.simulation.trackingConfidence = 1;
    this.overlay?.rabbit.rig.applyPose(this.simulation);
    return this.simulation;
  }
  resetMotionInput() {
    this.gameWasReady = false;
    this.cameraFallback = false;
    this.manualRenderOverride = false;
    this.manualOverride = false;
    this.mocap?.stop();
    this.mocap?.resetReference();
    this.mocapEnabled = false;
    if (this.mode === '3d') this.label.textContent = this.isGameplay ? '等待鏡頭動作設定，準備好先開始。' : '3D 開發預覽 · 等待鏡頭動作設定';
    this.overlay?.rabbit.rig.resetPose();
    this.worldMotion?.reset();
    this.restoreManualDebug();
  }
  resetMotionReference() { this.mocap?.resetReference(); this.worldMotion?.reset(); }
  pause() {
    this.paused = true; this.mocap?.pause(); this.grabController?.pause(); this.grabDebug?.setPaused(true); this.coordinator?.pause();
    this.updateMocapDiagnostics();
  }
  resume() {
    this.paused = false; this.mocap?.resume(); this.grabController?.resume(); this.grabDebug?.setPaused(false); this.coordinator?.resume();
  }

  private grabTrackingReliable() {
    if (!this.mocapEnabled) return this.inputStatus?.mode !== 'camera' || this.manualOverride;
    const motion = this.mocap?.snapshot();
    const raw = motion?.raw;
    return !!motion && motion.trackingState === 'tracking' && !motion.lastRejection && !!raw
      && raw.leftArmConfidence >= .65 && raw.rightArmConfidence >= .65
      && performance.now() - raw.timestampMs <= 250 && performance.now() >= raw.timestampMs
      && !!this.inputStatus?.ready && !this.inputStatus.suspended;
  }

  private placeCarrotAtHands() {
    if (this.paused || !this.carrot || !this.handTracker || !this.grabController) return;
    const hands = this.handTracker.sample(this.grabTrackingReliable());
    if (!hands.valid || !hands.reliable) return;
    this.grabController.reset();
    this.carrot.setGripWorld(hands.gripMidpoint, new Quaternion());
    this.grabController.update(0, hands.reliable);
  }

  setMocapEnabled(enabled: boolean) {
    if (!this.mocap || !this.overlay || this.mode !== '3d') return;
    this.manualOverride = !enabled;
    if (this.mocapEnabled === enabled) return;
    this.mocapEnabled = enabled;
    this.label.textContent = this.isGameplay ? '阿兔即時跟隨你 · 自動輔助抓握'
      : enabled ? '3D 即時動作同步 · 開發預覽，完整遊戲請切回 Sprite' : '3D 開發預覽 · 骨骼測試，拔蘿蔔請切回 Sprite';
    this.debug?.destroy(); this.debug = undefined;
    if (!this.isGameplay) this.overlay.rabbit.rig.resetPose();
    if (enabled) this.mocap.enable();
    else { this.mocap.stop(); this.restoreManualDebug(); }
  }

  private restoreManualDebug() {
    if (!this.isGameplay && (DEV_RABBIT_3D_DEBUG || DEV_CARROT_GRAB_DEBUG) && this.tools && this.overlay && !this.mocapEnabled && !this.debug) {
      this.debug = new Rabbit3DDebug(this.tools, this.overlay.rabbit.rig);
      if (DEV_CARROT_GRAB_DEBUG) {
        const grabPanel = this.tools.querySelector('.carrot-grab-debug');
        if (grabPanel) grabPanel.after(this.debug.root);
        else this.tools.prepend(this.debug.root);
      }
    }
  }

  private restoreSpritePlayback() {
    this.sprite.resetShadow();
    const waitingForCamera = this.inputStatus?.mode === 'camera' && (!this.inputStatus.ready || this.inputStatus.suspended);
    if (waitingForCamera || this.scene.scene.isPaused()) this.sprite.pause();
    else this.sprite.resume();
  }

  snapshot() {
    return { mode: this.mode, status: this.status, fps: this.overlay?.fps ?? 0, renderedFrames: this.overlay?.renderedFrames ?? 0,
      renderSize: this.overlay?.renderSize,
      renderMode: this.mode === 'sprite' ? 'sprite' : this.isGameplay ? '3d-game' : '3d-debug',
      purpose: this.purpose, gameplayReady: this.gameplayReady, gameplaySelected: this.gameplaySelected,
      bones: this.overlay ? [...this.overlay.rabbit.rig.bones.keys()] : [],
      quaternions: this.overlay ? Object.fromEntries([...this.overlay.rabbit.rig.bones].map(([name, bone]) => [name, bone.quaternion.toArray()])) : {},
      pixelsPerUnit: this.overlay?.rabbit.pixelsPerUnit, viewport: this.overlay?.viewport ?? RABBIT_VIEWPORT, spriteVisible: this.sprite.root.visible,
      rootPosition: this.overlay?.rabbit.rig.bones.get('root')?.position.toArray(),
      worldMovement: this.worldMotion?.snapshot(),
      nearGardenBed: this.nearGardenBed,
      finalWorldBonePositions: this.overlay ? Object.fromEntries([...this.overlay.rabbit.rig.bones]
        .map(([name, bone]) => [name, bone.getWorldPosition(new Vector3()).toArray()])) : {},
      camera: this.overlay ? { type: 'OrthographicCamera', position: this.overlay.camera.position.toArray(), direction: [0, 0, -1] } : null,
      textureExists: this.scene.textures.exists(this.textureKey),
      rootClamped: this.overlay?.rabbit.rig.ikSnapshot().feet?.rootClamped, debug: !!this.debug,
      controlSource: this.mode === 'sprite' ? 'sprite' : this.mocapEnabled ? 'mocap' : 'manual',
      rigVersion: this.overlay?.rabbit.rig.version, limits: this.overlay?.rabbit.rig.limits,
      armControl: this.overlay?.rabbit.rig.armControl,
      elbowLimitsByRaise: this.overlay?.rabbit.rig.elbowLimitsByRaise,
      headLimitsByRaise: this.overlay?.rabbit.rig.headLimitsByRaise,
      ik: this.overlay?.rabbit.rig.ikSnapshot(),
      gameplay: this.coordinator ? { ...this.coordinator.snapshot(), updateMs: this.gameUpdateMs,
        environment: this.environment?.snapshot() } : undefined,
      environment: this.environment?.snapshot(),
      grab: this.grabController ? { ...this.grabController.snapshot(), updateMs: this.grabUpdateMs,
        modelCount: this.overlay?.scene.getObjectByName('Carrot3D') ? 1 : 0 } : undefined,
      input: this.inputStatus, mocap: this.mocap?.snapshot() };
  }

  private release() {
    this.request?.abort(); this.request = undefined;
    this.pendingFallback = undefined;
    this.gameDebug?.destroy(); this.gameDebug = undefined;
    this.coordinator?.dispose(); this.coordinator = undefined;
    this.environment?.destroy(); this.environment = undefined;
    this.worldMotion = undefined;
    this.gameWasReady = false;
    this.grabDebug?.destroy(); this.grabDebug = undefined;
    this.grabController?.dispose(); this.grabController = undefined;
    this.handTracker?.dispose(); this.handTracker = undefined;
    this.carrot?.dispose(); this.carrot = undefined;
    this.appearance = undefined;
    this.debug?.destroy(); this.debug = undefined;
    this.ikDebug?.destroy(); this.ikDebug = undefined;
    this.mocap?.dispose(); this.mocap = undefined; this.mocapEnabled = false;
    this.mocapDebug?.destroy(); this.mocapDebug = undefined;
    this.lastMocapDiagnosticsMs = -Infinity;
    this.tools?.remove(); this.tools = undefined;
    this.host.classList.remove('mocap-debug-visible');
    this.image?.destroy(); this.image = undefined;
    if (this.texture) this.scene.textures.remove(this.textureKey);
    this.texture = undefined;
    this.overlay?.dispose(); this.overlay = undefined;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true; ++this.generation; this.release(); this.bar.remove();
  }

  private gameDebugSnapshot() {
    const ik = this.overlay?.rabbit.rig.ikSnapshot();
    return { '回合狀態': this.roundState, '分數': this.score,
      '屈膝保持進度': this.roundState === 'BENDING' ? this.roundProgress : this.roundState === 'GRABBED' ? 1 : 0,
      '站立保持進度': this.roundState === 'RETURNING' ? this.roundProgress : this.roundState === 'SUCCESS' ? 1 : 0,
      '追蹤狀態': this.inputStatus?.trackingState ?? this.inputStatus?.mode,
      '即時同步': this.mocap?.snapshot().trackingState, FPS: this.overlay?.fps ?? 0,
      'IK時間ms': ik?.solverTimeMs, '手部IK目標': ik?.hands,
      '遊戲協調': this.coordinator?.snapshot(), '泥土遮擋': this.environment?.snapshot() };
  }
}
