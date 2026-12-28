import Phaser from 'phaser';
import { CARROT_PULL_LAYERS, CarrotPullAssetKeys } from '../assets/carrotPullAssets';
import { BASKET_CAPACITY, BASKET_POSITION, BASKET_SCALE, CARROT_PULL_DEPTHS, getBasketCarrotPlacement } from '../assets/carrotPullLayout';
import { Carrot } from './Carrot';
import { carrotVariety } from './carrotVarieties';

export class Basket {
  private readonly back: Phaser.GameObjects.Image;
  private readonly front?: Phaser.GameObjects.Image;
  private readonly contents: Carrot[] = [];

  constructor(private readonly scene: Phaser.Scene) {
    const origin = CARROT_PULL_LAYERS.basket.origin;
    const hasFront = scene.textures.exists(CarrotPullAssetKeys.basketFront);
    this.back = scene.add.image(BASKET_POSITION.x, BASKET_POSITION.y, CarrotPullAssetKeys.basket)
      .setOrigin(origin.x, origin.y).setScale(BASKET_SCALE)
      .setDepth(hasFront ? CARROT_PULL_DEPTHS.basketBack : CARROT_PULL_DEPTHS.basketFront);
    if (hasFront) {
      this.front = scene.add.image(BASKET_POSITION.x, BASKET_POSITION.y, CarrotPullAssetKeys.basketFront)
        .setOrigin(origin.x, origin.y).setScale(BASKET_SCALE).setDepth(CARROT_PULL_DEPTHS.basketFront);
    }
  }

  setScore(score: number) {
    const visible = Math.min(score, BASKET_CAPACITY);
    for (const carrot of this.contents.splice(visible)) carrot.root.destroy(true);
    for (let i = this.contents.length; i < visible; i++) {
      const { x, y, angle, scale } = getBasketCarrotPlacement(i);
      const carrot = new Carrot(this.scene, x, y, scale, carrotVariety(i));
      carrot.root.setAngle(angle).setDepth(CARROT_PULL_DEPTHS.basketContents);
      this.contents.push(carrot);
    }
  }

  snapshot() {
    return { x: this.back.x, y: this.back.y, scale: this.back.scaleX, backDepth: this.back.depth,
      frontDepth: this.front?.depth,
      contents: this.contents.map(({ root }) => ({ x: root.x, y: root.y, angle: root.angle, scale: root.scaleX, depth: root.depth })) };
  }
}
