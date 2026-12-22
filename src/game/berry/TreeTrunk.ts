import Phaser from 'phaser';
import { BERRY_CONFIG as C, BERRY_FRUIT_ANCHORS, berryKey, treeTrunkZone, type BerrySide, type TreeTrunkHitZone } from './berryConfig';

const GLOW_PADDING = 34;
const OUTLINE_COLOR = '#ffe26b';
const OUTER_EDGE_COLOR = '#664019';
const PULSE_PERIOD_MS = 1700;
const PULSE_MIN_OPACITY = .45;

function createTargetGlow(scene: Phaser.Scene, treeKey: string, glowKey: string) {
  const { width, height } = C.tree;
  const texture = scene.textures.createCanvas(glowKey, width + 2 * GLOW_PADDING, height + 2 * GLOW_PADDING)!;
  const source = scene.textures.get(treeKey).getSourceImage() as HTMLImageElement;
  const context = texture.context;
  const stencil = document.createElement('canvas');
  stencil.width = texture.width;
  stencil.height = texture.height;
  const ink = stencil.getContext('2d')!;
  const paintOutline = (radius: number, color: string) => {
    ink.clearRect(0, 0, stencil.width, stencil.height);
    ink.drawImage(source, GLOW_PADDING, GLOW_PADDING, width, height);
    // Expand the tree silhouette with overlapping copies of the source alpha.
    for (let index = 0; index < 20; index++) {
      const angle = index * Math.PI / 10;
      ink.drawImage(source, GLOW_PADDING + radius * Math.cos(angle),
        GLOW_PADDING + radius * Math.sin(angle), width, height);
    }
    ink.globalCompositeOperation = 'source-in';
    ink.fillStyle = color;
    ink.fillRect(0, 0, stencil.width, stencil.height);
    ink.globalCompositeOperation = 'source-over';
    context.drawImage(stencil, 0, 0);
  };

  paintOutline(15, OUTER_EDGE_COLOR);
  paintOutline(9, OUTLINE_COLOR);
  context.globalCompositeOperation = 'destination-out';
  context.drawImage(source, GLOW_PADDING, GLOW_PADDING, width, height);
  context.globalCompositeOperation = 'source-over';
  texture.refresh();
}

export class TreeTrunk {
  readonly root: Phaser.GameObjects.Container;
  readonly zone: TreeTrunkHitZone;
  private readonly targetGlow: Phaser.GameObjects.Image;
  private readonly targetFade = { opacity: 0 };
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private pulseOpacity = 1;
  private readonly fruit: Phaser.GameObjects.Image[] = [];
  private readonly falling = new Set<Phaser.GameObjects.Image>();
  constructor(private readonly scene: Phaser.Scene, readonly side: BerrySide) {
    const x = C.tree[side];
    this.root = scene.add.container(x, C.tree.y).setDepth(3);
    const treeKey = berryKey(`tree_${side}`);
    const glowKey = berryKey(`target-glow-${side}`);
    const { width, height } = C.tree;
    if (!scene.textures.exists(glowKey)) createTargetGlow(scene, treeKey, glowKey);
    this.targetGlow = scene.add.image(0, GLOW_PADDING, glowKey).setOrigin(.5, 1).setName(glowKey).setAlpha(0);
    this.root.add(this.targetGlow);
    this.root.add(scene.add.image(0, 0, treeKey).setOrigin(.5, 1).setDisplaySize(width, height));
    this.zone = treeTrunkZone(side);
    for (let i = 0; i < 9; i++) {
      const [u, v] = BERRY_FRUIT_ANCHORS[side][i];
      const size = 33 + (i % 3) * 2;
      const fruit = scene.add.image((u - .5) * C.tree.width, (v - 1) * C.tree.height,
        berryKey('berry')).setDisplaySize(size, size).setAngle((i % 3 - 1) * 8);
      this.root.add(fruit); this.fruit.push(fruit);
    }
  }
  setTarget(active: boolean, transitionMs = 0) {
    this.scene.tweens.killTweensOf(this.targetFade);
    const opacity = active ? 1 : 0;
    if (transitionMs > 0 && !this.reducedMotion.matches) {
      this.scene.tweens.add({ targets: this.targetFade, opacity, duration: transitionMs, ease: 'Sine.easeInOut' });
    } else {
      this.targetFade.opacity = opacity;
      this.targetGlow.setAlpha(opacity * (this.reducedMotion.matches ? 1 : this.pulseOpacity));
    }
  }
  updateTargetPulse(elapsedMs: number) {
    const cycle = (1 + Math.cos(elapsedMs * 2 * Math.PI / PULSE_PERIOD_MS)) / 2;
    this.pulseOpacity = this.reducedMotion.matches ? 1 : PULSE_MIN_OPACITY + (1 - PULSE_MIN_OPACITY) * cycle;
    this.targetGlow.setAlpha(this.targetFade.opacity * this.pulseOpacity);
  }
  harvest() {
    if (!this.reducedMotion.matches) {
      const lean = this.side === 'left' ? -2.5 : 2.5;
      this.scene.tweens.chain({ targets: this.root, tweens: [
        { angle: lean, duration: 100, ease: 'Quad.easeOut' },
        { angle: -lean * .65, duration: 160, ease: 'Sine.easeInOut' },
        { angle: lean * .3, duration: 140, ease: 'Sine.easeInOut' },
        { angle: 0, duration: 130, ease: 'Sine.easeInOut' },
      ] });
    }
    for (const [index, fruit] of this.fruit.splice(0, C.berriesPerHit).entries()) {
      const delay = index * 145;
      const replacement = this.scene.add.image(fruit.x, fruit.y, berryKey('berry'))
        .setDisplaySize(fruit.displayWidth, fruit.displayHeight).setAngle(fruit.angle).setAlpha(0);
      this.root.add(replacement);
      this.fruit.push(replacement);
      this.scene.tweens.add({ targets: replacement, alpha: 1, delay: 500 + delay, duration: 250 });
      const x = this.root.x + fruit.x; const y = this.root.y + fruit.y;
      this.root.remove(fruit); fruit.setPosition(x, y).setDepth(8);
      this.falling.add(fruit);
      this.scene.tweens.add({ targets: fruit, x: x + (x < 800 ? 35 : -35), y: 758, angle: 30,
        delay, duration: 650, ease: 'Quad.easeIn', onComplete: () => {
          this.scene.tweens.add({ targets: fruit, y: 721, duration: 130, yoyo: true, ease: 'Sine.easeOut', onComplete: () => {
            this.scene.tweens.add({ targets: fruit, x: 800, y: 780, scaleX: fruit.scaleX * .55,
              scaleY: fruit.scaleY * .55, alpha: 0, duration: 430, ease: 'Quad.easeInOut', onComplete: () => {
                this.falling.delete(fruit);
                fruit.destroy();
              } });
          } });
        } });
    }
  }
  clearHarvests() {
    for (const fruit of this.falling) fruit.destroy();
    this.falling.clear();
    this.root.setAngle(0);
    for (const fruit of this.fruit) fruit.setAlpha(1);
  }
}
