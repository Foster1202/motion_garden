import type Phaser from 'phaser';
import { InstancedMesh, MathUtils, Vector3, type Group } from 'three';
import { disposeModel, Rabbit3D } from '../3d/Rabbit3D';
import { ThreeOverlay } from '../3d/ThreeOverlay';
import { OrchardStride } from '../3d/OrchardStride';
import { RabbitHandTracker, type HandGripSample } from '../3d/interaction/RabbitHandTracker';
import { GAME_HEIGHT, GAME_WIDTH } from '../layout';
import { neutralRabbitPose, type RabbitPose } from '../mocap/RabbitPose';
import { APPLE_CONFIG, isInAppleZone } from './appleConfig';
import { AppleOrchardEnvironment, ORCHARD_PIXELS_PER_UNIT as P, ORCHARD_X_TRAVEL, TREE_PICTURE } from './AppleOrchardEnvironment';
import { getGameSettings } from '../settings/gameSettings';
import { recordThreeFrame } from '../performance/performanceMetrics';

type Side = 'left' | 'right';
type Goal = Side | 'basket';

export interface AppleOrchardFrame {
  x: number;
  target: Goal | null;
  pose: RabbitPose;
}

interface ReachSample {
  x: number;
  tree: Side;
  position: Vector3;
}
interface PickContact {
  tree: Side;
  hand: Side;
  apple: Vector3;
  reach: Vector3;
}
interface MovingApple {
  tree: Side;
  hand: Side;
  source: Group;
  phase: 'taking' | 'held' | 'dropping';
  start: Vector3;
  startScale: number;
  elapsed: number;
}

const VIEWPORT = { x: 0, y: 0, width: GAME_WIDTH, height: GAME_HEIGHT };
const TAKE_SECONDS = .23;
const HELD_SCALE = 1.55;
const BOUNCE_SECONDS = .36;
const ILLUSTRATIONS = ['background', 'foreground', 'tree', 'basket', 'basket-front'] as const;
type Illustration = (typeof ILLUSTRATIONS)[number];
const illustrationKey = (name: Illustration) => `apple-orchard-${name}`;

export class AppleOrchardView {
  private readonly abort = new AbortController();
  private readonly textureKey = 'apple-orchard-frame';
  private readonly lowPerformance = getGameSettings().lowPerformanceMode;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly treeArrow: Phaser.GameObjects.Graphics;
  private readonly reaches: Partial<Record<Side, ReachSample>> = {};
  private overlay?: ThreeOverlay;
  private orchard?: AppleOrchardEnvironment;
  private tracker?: RabbitHandTracker;
  private backdrop?: Phaser.GameObjects.Image;
  private image?: Phaser.GameObjects.Image;
  private foreground?: Phaser.GameObjects.Image;
  private texture?: Phaser.Textures.CanvasTexture;
  private hands?: HandGripSample;
  private pickContact?: PickContact;
  private fruit?: MovingApple;
  private x = 0;
  private target: Goal | null = null;
  private stored = 0;
  private bounce?: { fruit: Group; y: number; start: number };
  private time = 0;
  private readonly stride = new OrchardStride();
  private frames = 0;
  private rabbitScale = 1;
  private destroyed = false;

  constructor(private readonly scene: Phaser.Scene, private readonly onFailure: () => void) {
    const points = [
      { x: 0, y: -116 }, { x: 24, y: -116 }, { x: 24, y: -63 },
      { x: 62, y: -63 }, { x: 0, y: 0 }, { x: -62, y: -63 }, { x: -24, y: -63 }, { x: -24, y: -116 },
    ];
    this.treeArrow = scene.add.graphics().setDepth(2).setVisible(false)
      .lineStyle(21, 0xfffbed).strokePoints(points, true, true)
      .lineStyle(13, 0x764310).strokePoints(points, true, true)
      .fillStyle(0xffda20).fillPoints(points, true);
  }

  static preload(scene: Phaser.Scene) {
    for (const name of ILLUSTRATIONS) {
      const key = illustrationKey(name);
      if (!scene.textures.exists(key)) scene.load.image(key, `${import.meta.env.BASE_URL}assets/clay_garden/apple/${name}.webp`);
    }
  }

  private illustration(name: Illustration) {
    const key = illustrationKey(name);
    if (!this.scene.textures.exists(key)) return undefined;
    const image = this.scene.textures.get(key).getSourceImage();
    return image instanceof HTMLImageElement && image.naturalWidth ? image : undefined;
  }

  private scenePicture(name: 'background' | 'foreground', depth: number) {
    if (!this.illustration(name)) return undefined;
    return this.scene.add.image(0, 0, illustrationKey(name)).setOrigin(0).setDisplaySize(GAME_WIDTH, GAME_HEIGHT).setDepth(depth);
  }

  async load(): Promise<boolean> {
    let rabbit: Rabbit3D | undefined;
    try {
      rabbit = await Rabbit3D.load(`${import.meta.env.BASE_URL}assets/rabbit3d/rabbit_rounded.glb`, this.abort.signal);
      if (this.destroyed) { rabbit.dispose(); return false; }
      const overlay = new ThreeOverlay(rabbit, this.onFailure, VIEWPORT, {
        lowPerformance: this.lowPerformance, reducedMotion: this.reducedMotion,
        outputSize: this.lowPerformance ? { width: 1120, height: 630 } : { width: GAME_WIDTH, height: GAME_HEIGHT },
      });
      this.overlay = overlay;
      overlay.renderer.domElement.dataset.appleOrchard = 'true';
      Object.assign(overlay.camera, {
        left: -GAME_WIDTH / (2 * P), right: GAME_WIDTH / (2 * P),
        top: GAME_HEIGHT / (2 * P), bottom: -GAME_HEIGHT / (2 * P), near: .1, far: 66,
      });
      overlay.camera.position.set(0, 5.58, 18);
      overlay.camera.lookAt(0, 2.63, 0);
      overlay.camera.updateProjectionMatrix();
      overlay.camera.updateMatrixWorld();

      // The shared rigid-arm rabbit is mirrored so anatomical left stays on the player's left.
      this.rabbitScale = MathUtils.clamp(rabbit.pixelsPerUnit * .91, 74, 92) / P;
      rabbit.pivot.scale.set(-this.rabbitScale, this.rabbitScale, this.rabbitScale);
      rabbit.pivot.position.y = -rabbit.bounds.min.y * this.rabbitScale;
      this.tracker = new RabbitHandTracker(rabbit);
      this.backdrop = this.scenePicture('background', -1);
      this.orchard = new AppleOrchardEnvironment({
        camera: overlay.camera,
        backdrop: Boolean(this.backdrop),
        tree: this.illustration('tree'),
        basket: this.illustration('basket'),
        basketFront: this.illustration('basket-front'),
      });
      overlay.scene.add(this.orchard.root);
      const { width, height } = overlay.renderSize;
      this.texture = this.scene.textures.createCanvas(this.textureKey, width, height)!;
      this.image = this.scene.add.image(0, 0, this.textureKey).setOrigin(0).setDisplaySize(GAME_WIDTH, GAME_HEIGHT);
      this.foreground = this.scenePicture('foreground', 1);
      this.update(0, { x: 0, target: null, pose: neutralRabbitPose() });
      return true;
    } catch (error) {
      if (!this.overlay) rabbit?.dispose();
      if (!this.abort.signal.aborted) console.warn('Apple Harvest orchard unavailable.', error);
      this.destroy();
      return false;
    }
  }

  update(dt: number, { x, target, pose }: AppleOrchardFrame) {
    if (!this.overlay || !this.orchard || !this.tracker || this.destroyed) return;
    const { rabbit } = this.overlay;
    this.time += dt;
    this.target = target;
    this.treeArrow.setVisible(target === 'left' || target === 'right');
    if (this.treeArrow.visible) {
      const center = TREE_PICTURE.x + TREE_PICTURE.width / 2;
      const bob = this.reducedMotion ? 0 : 13 * Math.sin(this.time * Math.PI);
      this.treeArrow.setPosition(target === 'left' ? center : GAME_WIDTH - center, TREE_PICTURE.y - 42 + bob);
    }
    const dx = (x - this.x) * ORCHARD_X_TRAVEL * P;
    const step = this.reducedMotion ? 0 : this.stride.update(dx, dt);
    this.x = x;
    rabbit.pivot.position.set(x * ORCHARD_X_TRAVEL,
      -rabbit.bounds.min.y * this.rabbitScale + .012 * step * step, 0);
    const walkingPose = { ...pose, bendAmount: 0, lateralOffset: 0, torsoLean: pose.torsoLean + step * 2.6 };
    if (!this.reducedMotion) {
      const gaze = target === 'basket' ? x : target === 'left' ? 1 : target === 'right' ? -1 : 0;
      walkingPose.headYaw += gaze * 12 - this.stride.travel * 5;
      walkingPose.headPitch += target === 'basket' ? 9 : -4;
      // Fade the relaxed swing out as soon as the player reaches for fruit.
      for (const side of ['left', 'right'] as const) {
        if (this.fruit?.hand === side) continue;
        const arm = side === 'left' ? 'leftArmElevation' : 'rightArmElevation';
        const plane = side === 'left' ? 'leftArmPlane' : 'rightArmPlane';
        const swing = side === 'left' ? -step : step;
        const relaxed = 1 - MathUtils.smoothstep(walkingPose[arm], 0, 24);
        walkingPose[arm] += relaxed * (3 + Math.max(0, swing) * 14);
        walkingPose[plane] += relaxed * 74;
      }
    }
    if (this.fruit && this.fruit.phase !== 'dropping') {
      const arm = this.fruit.hand === 'left' ? 'leftArmElevation' : 'rightArmElevation';
      walkingPose[arm] = Math.max(walkingPose[arm], 30);
    }
    rabbit.rig.applyPose(walkingPose);
    rabbit.rig.setLegExtension('left', Math.max(0, step) * .17);
    rabbit.rig.setLegExtension('right', Math.max(0, -step) * .17);
    this.orchard.rabbitShadow.position.x = rabbit.pivot.position.x;
    this.orchard.highlight(target, this.time, dt, this.reducedMotion);

    const afterPose = () => {
      this.stride.liftFoot(rabbit.rig, step);
      this.hands = this.tracker?.sample();
      if ((target === 'left' || target === 'right') && isInAppleZone(x, target)) {
        this.rememberReach('left', pose.leftArmElevation, target);
        this.rememberReach('right', pose.rightArmElevation, target);
      }
      this.animateFruit(dt);
      if (this.bounce) {
        const t = Math.min(1, (this.time - this.bounce.start) / BOUNCE_SECONDS);
        this.bounce.fruit.position.y = this.bounce.y + .32 * 4 * t * (1 - t);
        if (t === 1) this.bounce = undefined;
      }
    };
    if (dt === 0) {
      afterPose();
      this.overlay.renderer.render(this.overlay.scene, this.overlay.camera);
      this.upload();
    } else if (this.overlay.render(dt, afterPose)) {
      this.upload();
    }
  }

  private rememberReach(hand: Side, angle: number, tree: Side) {
    const grip = this.gripPoint(hand);
    if (grip && angle >= 55) {
      const previous = this.reaches[hand];
      if (!previous || previous.tree !== tree || Math.abs(previous.x - this.x) > .045 ||
        grip.y >= previous.position.y - .025) {
        this.reaches[hand] = { x: this.x, tree, position: grip.clone() };
      }
    }
  }

  private gripPoint(hand: Side) {
    if (!this.hands?.valid) return undefined;
    return hand === 'left' ? this.hands.leftGripPosition : this.hands.rightGripPosition;
  }

  private heldPosition(hand: Side) {
    const direction = hand === 'left' ? -1 : 1;
    const palm = this.gripPoint(hand);
    // The front offset seats the apple against the paw without growing into the mesh.
    return palm ? palm.clone().add(new Vector3(direction * .080, .035, .125))
      : new Vector3(this.x * ORCHARD_X_TRAVEL + direction * .56, .65, .27);
  }

  pick(tree: Side, hand: Side) {
    if (!this.orchard || this.fruit) return;
    const previous = this.reaches[hand];
    const reach = (previous?.tree === tree && Math.abs(previous.x - this.x) < .16 ? previous.position
      : this.gripPoint(hand))?.clone() ?? this.heldPosition(hand);
    let source: Group | undefined;
    let nearest = Infinity;
    const candidatePosition = new Vector3();
    for (const apple of this.orchard.trees[tree].reachableApples) {
      if (!apple.visible) continue;
      apple.getWorldPosition(candidatePosition);
      const distance = candidatePosition.distanceToSquared(reach);
      if (distance < nearest) { nearest = distance; source = apple; }
    }
    if (!source) return;
    const position = source.getWorldPosition(new Vector3());
    this.pickContact = { tree, hand, apple: position.clone(), reach };
    source.visible = false;
    this.fruit = { tree, hand, source, phase: 'taking', start: position, startScale: source.scale.x, elapsed: 0 };
    this.animateFruit(0);
  }

  deposit() {
    if (!this.fruit || !this.orchard || this.fruit.phase === 'dropping') return;
    this.fruit.phase = 'dropping';
    this.fruit.start.copy(this.orchard.movingApple.position);
    this.fruit.startScale = this.orchard.movingApple.scale.x;
    this.fruit.elapsed = 0;
  }

  private animateFruit(dt: number) {
    const fruit = this.fruit, orchard = this.orchard;
    if (!fruit || !orchard) return;
    const apple = orchard.movingApple;
    const held = this.heldPosition(fruit.hand);
    fruit.elapsed += dt;
    apple.visible = true;
    if (fruit.phase === 'taking') {
      const ratio = Math.min(1, fruit.elapsed / TAKE_SECONDS);
      apple.scale.setScalar(MathUtils.lerp(fruit.startScale, HELD_SCALE, ratio));
      apple.position.copy(fruit.start).lerp(held, MathUtils.smoothstep(ratio, 0, 1));
      apple.position.y += .07 * Math.sin(Math.PI * ratio);
      if (ratio >= 1) fruit.phase = 'held';
    }
    if (fruit.phase === 'held') {
      apple.position.copy(held);
      apple.rotation.set(0, 0, fruit.hand === 'left' ? -.22 : .22);
    }
    if (fruit.phase === 'dropping') {
      const ratio = Math.min(1, (fruit.elapsed * 1000 + .00001) / APPLE_CONFIG.depositMs);
      const slot = orchard.stores[this.stored % orchard.stores.length];
      const landing = slot.getWorldPosition(new Vector3());
      apple.scale.setScalar(MathUtils.lerp(fruit.startScale, slot.scale.x, ratio));
      apple.position.copy(fruit.start).lerp(landing, ratio);
      if (!this.reducedMotion) apple.position.y += .34 * 4 * ratio * (1 - ratio);
      apple.rotation.z = this.reducedMotion ? 0 : ratio * Math.PI * 1.55;
      if (ratio >= 1) {
        this.stored++;
        orchard.showStored(this.stored);
        if (!this.reducedMotion) this.bounce = { fruit: slot, y: slot.position.y, start: this.time };
        this.clearFruit();
      }
    }
  }

  private clearFruit() {
    if (this.fruit) this.fruit.source.visible = true;
    if (this.orchard) {
      this.orchard.movingApple.visible = false;
      this.orchard.movingApple.rotation.set(0, 0, 0);
    }
    delete this.reaches.left;
    delete this.reaches.right;
    this.fruit = undefined;
  }

  finish() {
    this.clearFruit();
    if (this.bounce) this.bounce.fruit.position.y = this.bounce.y;
    this.bounce = undefined;
    this.target = null;
    this.treeArrow.setVisible(false);
    this.orchard?.highlight(null, this.time, 0, this.reducedMotion);
    if (this.overlay && !this.overlay.renderer.getContext().isContextLost()) {
      this.overlay.renderer.render(this.overlay.scene, this.overlay.camera);
      this.upload();
    }
  }

  private upload() {
    if (!this.texture || !this.overlay) return;
    this.texture.context.clearRect(0, 0, this.texture.width, this.texture.height);
    this.texture.context.drawImage(this.overlay.renderer.domElement, 0, 0);
    this.texture.refresh();
    recordThreeFrame();
    this.frames++;
  }

  private project(point: Vector3) {
    const p = point.clone().project(this.overlay!.camera);
    return { x: (p.x + 1) * GAME_WIDTH / 2, y: (1 - p.y) * GAME_HEIGHT / 2 };
  }

  snapshot() {
    const orchard = this.orchard, overlay = this.overlay;
    if (!orchard || !overlay || !this.hands) return null;
    const contact = this.pickContact;
    const apple = contact && this.project(contact.apple);
    const reach = contact && this.project(contact.reach);
    const treeSnapshot = (side: Side) => {
      const tree = orchard.trees[side];
      return { ...this.project(tree.root.position),
        visibleApples: tree.highAppleCount + tree.reachableApples.filter(apple => apple.visible).length };
    };
    return {
      renderedFrames: this.frames, renderSize: overlay.renderSize, x: this.x, target: this.target,
      treeArrow: this.treeArrow.visible ? { x: this.treeArrow.x, y: this.treeArrow.y } : null,
      root: this.project(new Vector3(overlay.rabbit.pivot.position.x, 0, 0)),
      hands: { left: this.project(this.hands.leftGripPosition), right: this.project(this.hands.rightGripPosition) },
      glow: { left: orchard.trees.left.zoneMarker.material.opacity, right: orchard.trees.right.zoneMarker.material.opacity,
        basket: orchard.basket.zoneMarker.material.opacity },
      crownGlow: { left: orchard.trees.left.crownMarker.gold.opacity, right: orchard.trees.right.crownMarker.gold.opacity },
      fruit: this.fruit ? { phase: this.fruit.phase, hand: this.fruit.hand, scale: orchard.movingApple.scale.x,
        ...this.project(orchard.movingApple.position) } : null,
      pickContact: contact && apple && reach ? { tree: contact.tree, hand: contact.hand,
        apple, reach, distance: Math.hypot(apple.x - reach.x, apple.y - reach.y) } : null,
      trees: { left: treeSnapshot('left'), right: treeSnapshot('right') },
      basket: { ...this.project(orchard.basket.dropPoint), apples: this.stored,
        bounce: this.bounce ? this.bounce.fruit.position.y - this.bounce.y : 0 },
      rig: { armControl: overlay.rabbit.rig.armControl, forearmRotations: {
        left: overlay.rabbit.rig.bones.get('forearm.L')!.quaternion.toArray(),
        right: overlay.rabbit.rig.bones.get('forearm.R')!.quaternion.toArray(),
      } },
    };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.abort.abort();
    this.tracker?.dispose();
    this.treeArrow.destroy();
    this.backdrop?.destroy();
    this.image?.destroy();
    this.foreground?.destroy();
    if (this.scene.textures.exists(this.textureKey)) this.scene.textures.remove(this.textureKey);
    if (this.orchard) {
      this.orchard.root.traverse(object => { if (object instanceof InstancedMesh) object.dispose(); });
      disposeModel(this.orchard.root);
    }
    this.overlay?.dispose();
    this.overlay = undefined;
    this.orchard = undefined;
    this.texture = undefined;
    this.fruit = undefined;
    this.bounce = undefined;
  }
}
