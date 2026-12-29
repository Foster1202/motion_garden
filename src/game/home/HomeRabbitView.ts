import { ThreeTextureBridge } from '../3d/ThreeTextureBridge';
import type Phaser from 'phaser';
import { type Bone, MathUtils, Quaternion, Vector3 } from 'three';
import { Rabbit3D } from '../3d/Rabbit3D';
import { RABBIT_3D_CONFIG, type RabbitBoneName } from '../3d/rabbit3dConfig';
import { ThreeOverlay } from '../3d/ThreeOverlay';
import { Rabbit } from '../art/Rabbit';
import { RABBIT_ORIGIN, RabbitAssetKeys, type RabbitAnimationConfig } from '../characters/rabbitAssets';
import { recordThreeFrame } from '../performance/performanceMetrics';

const VIEWPORT = { x: 704, y: 349, width: 380, height: 368 };
const HEIGHT_SCALE = .78;
const X_AXIS = new Vector3(1, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);

type Side = 'left' | 'right';

export interface HomeRabbitFrame {
  x: number;
  y: number;
  side: Side | null;
  steps: number;
  dusk: number;
  timeMs: number;
  zoom: number;
  arrivedMs: number | null;
  resting: boolean;
}

class RestJoint {
  private readonly rest: Quaternion;
  private readonly axis: Vector3;
  private readonly rotation = new Quaternion();

  constructor(model: Rabbit3D, private readonly bone: Bone, axis: Vector3) {
    this.rest = bone.quaternion.clone();
    this.axis = axis.clone().applyQuaternion(model.model.getWorldQuaternion(new Quaternion()))
      .applyQuaternion(bone.getWorldQuaternion(new Quaternion()).invert()).normalize();
  }

  set(degrees: number) {
    this.bone.quaternion.copy(this.rest).multiply(this.rotation.setFromAxisAngle(this.axis, MathUtils.degToRad(degrees)));
  }
}

function bindJoints(rabbit: Rabbit3D) {
  const joint = (name: RabbitBoneName, axis = X_AXIS) => new RestJoint(rabbit, rabbit.rig.bones.get(name)!, axis);
  const ankle = rabbit.rig.bones.get('foot.L')!;
  const position = new Vector3();
  const ankleHeight = () => ankle.getWorldPosition(position).y;
  return {
    ankleHeight,
    standingHeight: ankleHeight(),
    left: { thigh: joint('thigh.L'), shin: joint('shin.L'), foot: joint('foot.L'), ear: joint('ear.L', Z_AXIS) },
    right: { thigh: joint('thigh.R'), shin: joint('shin.R'), foot: joint('foot.R'), ear: joint('ear.R', Z_AXIS) },
  };
}

export class HomeRabbitView {
  private readonly abort = new AbortController();
  private readonly fallback: Phaser.GameObjects.Sprite | Phaser.GameObjects.Container;
  private readonly backFallback: Phaser.GameObjects.Container;
  private readonly backFeet: Phaser.GameObjects.Ellipse[];
  private readonly atlas?: RabbitAnimationConfig;
  private readonly placeholder?: Rabbit;
  private readonly key = 'rabbit-home-character';
  private charImage?: Phaser.GameObjects.Image;
  private texture?: ThreeTextureBridge;
  private overlay?: ThreeOverlay;
  private joints?: ReturnType<typeof bindJoints>;
  private lastTime = 0;
  private lastSteps = 0;
  private lastStepTime = -Infinity;
  private readonly stepDuration = { left: 490, right: 490 };
  private readonly footTimes = { left: -Infinity, right: -Infinity };
  private lastX?: number;
  private turn = 0;
  private seated = 0;
  private destroyed = false;

  constructor(private readonly scene: Phaser.Scene, private readonly lowPerformance: boolean,
    private readonly reducedMotion: boolean) {
    const atlas: RabbitAnimationConfig | undefined = scene.cache.json.get(RabbitAssetKeys.animations);
    const idle = atlas?.idle?.frames[0];
    if (idle && scene.textures.exists(idle.key) && scene.textures.get(idle.key).has(idle.frame)) {
      this.atlas = atlas;
      this.fallback = scene.add.sprite(800, 750, idle.key, idle.frame)
        .setOrigin(RABBIT_ORIGIN.x, RABBIT_ORIGIN.y);
    } else {
      this.placeholder = new Rabbit(scene, 800, 750);
      this.fallback = this.placeholder.root;
    }
    this.fallback.setDepth(4).setScale(.76 * RABBIT_3D_CONFIG.visibleHeight / 342);
    const cream = 0xf5edd9;
    const edge = 0xd9d8c9;
    const shape = (x: number, y: number, width: number, height: number) =>
      scene.add.ellipse(x, y, width, height, cream).setStrokeStyle(2, edge);
    this.backFeet = [shape(-30, -12, 49, 28), shape(30, -12, 49, 28)];
    this.backFallback = scene.add.container(800, 750, [
      ...this.backFeet,
      shape(-53, -78, 29, 104).setAngle(9), shape(53, -78, 29, 104).setAngle(-9),
      shape(0, -84, 102, 139),
      shape(-29, -264, 29, 133).setAngle(-7), shape(29, -264, 29, 133).setAngle(7),
      shape(0, -190, 151, 123),
      scene.add.circle(0, -42, 24, 0xfffbef).setStrokeStyle(2, edge),
    ]).setDepth(4).setScale(.76 * RABBIT_3D_CONFIG.visibleHeight / 342).setVisible(false);
    void this.load();
  }

  private async load() {
    let rabbit: Rabbit3D | undefined;
    try {
      rabbit = await Rabbit3D.load(`${import.meta.env.BASE_URL}assets/rabbit3d/rabbit_rounded.glb`, this.abort.signal);
      if (this.destroyed) { rabbit.dispose(); return; }
      this.joints = bindJoints(rabbit);
      const extra = Math.max(0, Math.ceil(RABBIT_3D_CONFIG.visibleHeight * HEIGHT_SCALE) + 20 - (681 - VIEWPORT.y));
      const crop = { ...VIEWPORT, y: VIEWPORT.y - extra, height: VIEWPORT.height + extra };
      this.overlay = new ThreeOverlay(rabbit, () => this.releaseThree(), crop,
        { lowPerformance: this.lowPerformance, reducedMotion: this.reducedMotion });
      this.texture = new ThreeTextureBridge(this.scene, this.key, this.overlay.renderer.domElement);
      this.charImage = this.scene.add.image(0, 0, this.key).setOrigin(0)
        .setDisplaySize(crop.width, crop.height).setDepth(4).setVisible(false);
    } catch {
      if (!this.overlay) rabbit?.dispose();
      this.releaseThree();
    }
  }

  update(frame: HomeRabbitFrame) {
    if (this.destroyed) return;
    const dt = Math.max(0, Math.min(100, frame.timeMs - this.lastTime)) / 1000;
    this.lastTime = frame.timeMs;
    if (frame.steps !== this.lastSteps && frame.side !== null) {
      const interval = frame.timeMs - this.lastStepTime;
      this.stepDuration[frame.side] = MathUtils.clamp(interval * 1.12, 285, 565);
      this.lastStepTime = frame.timeMs;
      this.footTimes[frame.side] = frame.timeMs;
    }
    this.lastSteps = frame.steps;
    const walk = (side: Side) => Math.sin(Math.PI * MathUtils.clamp(
      (frame.timeMs - this.footTimes[side]) / this.stepDuration[side], 0, 1)) ** 1.5;
    const left = walk('left');
    const right = walk('right');
    const stride = left - right;
    const activity = Math.max(left, right);
    const moveFactor = this.reducedMotion ? .45 : 1;
    const bob = activity * activity * 1.4 * moveFactor;
    const waveIn = frame.arrivedMs === null ? 0 : MathUtils.smoothstep(frame.arrivedMs, 120, 550);
    const waveOut = frame.arrivedMs === null ? 0 : 1 - MathUtils.smoothstep(frame.arrivedMs, 4800, 5700);
    const wave = this.reducedMotion ? 0 : waveIn * waveOut;
    const waveSway = Math.sin((frame.arrivedMs ?? 0) / 105);
    const target = frame.resting ? 1 : 0;
    this.seated = this.reducedMotion ? target : MathUtils.damp(this.seated, target, target ? 3.8 : 6, dt);
    const sit = MathUtils.smoothstep(this.seated, .02, .98);
    const idle = waveIn * (1 - waveOut);
    const look = this.reducedMotion ? 0 : (sit + .13 * idle) * Math.sin(frame.timeMs / 1050);
    const y = frame.y - bob;
    const dx = frame.x - (this.lastX ?? frame.x);
    this.lastX = frame.x;
    const turn = dt > 0 ? MathUtils.clamp(-dx / dt * .0008, -.35, .35) : 0;
    this.turn = MathUtils.damp(this.turn, turn, 8, dt);
    if (!this.charImage?.visible) this.updateSprite(frame, y, stride, moveFactor, activity, sit);

    const overlay = this.overlay;
    const joints = this.joints;
    if (!overlay || !this.charImage || !this.texture || !joints) return;
    const rabbit = overlay.rabbit;
    rabbit.dusk!.value = frame.dusk;
    const journeyYaw = MathUtils.lerp(Math.PI + this.turn, -.22, sit);
    rabbit.pivot.rotation.y = MathUtils.lerp(journeyYaw, -.08, waveIn);
    rabbit.pivot.scale.setScalar(HEIGHT_SCALE * frame.zoom);
    rabbit.pivot.position.y = -rabbit.bounds.min.y * HEIGHT_SCALE * frame.zoom;
    rabbit.rig.setBodyLean(stride * 4.5 * moveFactor + wave * 3, activity * 2.4 * moveFactor);
    rabbit.rig.setHeadRotation(wave * 8 + look * 24, stride * 2.3 * moveFactor - sit * 8, wave * -4 - look * 5);
    rabbit.rig.setArmRotation('left', 5 + right * 24 * moveFactor + sit * 15, 0, 70 + sit * 20);
    rabbit.rig.setArmRotation('right', 5 + left * 24 * moveFactor + sit * 15 + wave * (66 + waveSway * 13),
      0, 70 - wave * 35 + sit * 20);
    const afterPose = () => {
      for (const [side, lift, counter] of [['left', left, right], ['right', right, left]] as const) {
        const { thigh, shin, foot, ear } = joints[side];
        thigh.set((-40 * lift + 5 * counter) * moveFactor - sit * 88);
        shin.set((54 * lift + 3 * counter) * moveFactor + sit * 14);
        foot.set((-14 * lift - 8 * counter) * moveFactor + sit * 74);
        const bounce = this.reducedMotion ? 0 : stride * 3 + Math.sin(frame.timeMs / 260) * activity;
        ear.set((side === 'left' ? 1 : -1) * bounce + wave * waveSway * 2);
      }
      // Keep the paws planted as the folded legs lower the hips.
      if (sit > 0) rabbit.pivot.position.y -= joints.ankleHeight() - joints.standingHeight * HEIGHT_SCALE;
      rabbit.pivot.updateWorldMatrix(true, true);
    };
    this.charImage.setPosition(frame.x - (894 - VIEWPORT.x), y - (681 - overlay.viewport.y));
    let drawn = false;
    if (!this.charImage.visible) {
      afterPose();
      overlay.renderer.render(overlay.scene, overlay.camera);
      drawn = true;
    } else if (dt > 0) {
      drawn = overlay.render(dt, afterPose);
    }
    if (drawn && this.overlay === overlay) this.upload();
  }

  private updateSprite(frame: HomeRabbitFrame, y: number, stride: number, scale: number, activity: number, sit: number) {
    const facingAway = frame.arrivedMs === null && sit < .5;
    this.fallback.setVisible(!facingAway);
    this.backFallback.setVisible(facingAway).setPosition(frame.x, y).setAngle(stride * 3.4 * scale);
    this.backFeet[0].y = -12 - Math.max(0, stride) * 13 * scale;
    this.backFeet[1].y = -12 - Math.max(0, -stride) * 13 * scale;
    const spec = this.atlas?.[frame.arrivedMs !== null ? 'celebrate' : sit > 0 ? 'bend' : 'idle'];
    if (spec && 'setTexture' in this.fallback) {
      const t = frame.arrivedMs ?? frame.timeMs;
      const index = this.reducedMotion ? 0 : Math.floor(t / 1000 * spec.frameRate);
      const spriteFrame = spec.frames[sit > 0 ? Math.round(sit * (spec.frames.length - 1) * .65)
        : frame.arrivedMs === null ? index % spec.frames.length : Math.min(index, spec.frames.length - 1)];
      if (this.scene.textures.exists(spriteFrame.key) && this.scene.textures.get(spriteFrame.key).has(spriteFrame.frame)) {
        this.fallback.setTexture(spriteFrame.key, spriteFrame.frame).setOrigin(RABBIT_ORIGIN.x, RABBIT_ORIGIN.y);
      }
    }
    this.placeholder?.setPose(sit, frame.timeMs, this.reducedMotion);
    this.placeholder?.setHappy(frame.arrivedMs !== null);
    this.fallback.setPosition(frame.x, y).setAngle(stride * 3.4 * scale);
    this.fallback.scaleX = .76 * RABBIT_3D_CONFIG.visibleHeight / 342 * frame.zoom;
    this.fallback.scaleY = this.fallback.scaleX * (1 + activity * .023 * scale);
  }

  private upload() {
    if (!this.overlay || !this.texture || !this.charImage) return;
    this.texture.refresh();
    this.charImage.setVisible(true);
    this.fallback.setVisible(false);
    this.backFallback.setVisible(false);
    recordThreeFrame();
  }

  private releaseThree() {
    const overlay = this.overlay;
    this.overlay = undefined;
    this.joints = undefined;
    this.charImage?.destroy();
    this.charImage = undefined;
    if (this.scene.textures.exists(this.key)) this.scene.textures.remove(this.key);
    this.texture = undefined;
    overlay?.dispose();
    if (!this.destroyed) this.fallback.setVisible(true);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.abort.abort();
    this.releaseThree();
    this.fallback.destroy();
    this.backFallback.destroy();
  }
}
