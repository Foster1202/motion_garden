import Phaser from 'phaser';
import { CARROT_ORIGIN, CarrotPullAssetKeys } from '../assets/carrotPullAssets';
import { drawCarrotFace, type CarrotVariety } from './carrotVarieties';

// Container origin is the grip; the image's pixel pivot comes from Blender metadata.
export const CARROT_GRIP = { x: 0, y: 0 } as const;
const crown = 209;

function carrotTexture(scene: Phaser.Scene, variety: CarrotVariety) {
  const key = 'carrot-' + variety.face;
  if (scene.textures.exists(key)) return key;
  const texture = scene.textures.createCanvas(key, 512, 512)!;
  const ctx = texture.context;
  ctx.drawImage(scene.textures.get(CarrotPullAssetKeys.carrot).getSourceImage() as HTMLImageElement, 0, 0);
  // Recolour the root while retaining the baked shadows and highlights.
  const body = ctx.getImageData(200, crown, 110, 200);
  const pixels = body.data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const shade = pixels[i] / 219;
    const highlight = Math.max(0, pixels[i + 1] - 133) * .85;
    pixels[i] = (variety.color >> 16) * shade + highlight;
    pixels[i + 1] = (variety.color >> 8 & 255) * shade + highlight;
    pixels[i + 2] = (variety.color & 255) * shade + highlight;
  }
  ctx.putImageData(body, 200, crown);
  ctx.save();
  ctx.translate(207, 239);
  drawCarrotFace(ctx, variety.face);
  ctx.restore();
  texture.refresh();
  return key;
}

export class Carrot {
  readonly root: Phaser.GameObjects.Container;
  readonly vegetable: Phaser.GameObjects.Image;
  readonly leaves: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, x: number, y: number, scale = 1) {
    this.root = scene.add.container(x, y).setScale(scale);
    const key = scene.textures.exists(CarrotPullAssetKeys.carrot) ? CarrotPullAssetKeys.carrot : '__MISSING';
    this.vegetable = scene.add.image(0, 0, key).setOrigin(CARROT_ORIGIN.x, CARROT_ORIGIN.y);
    this.leaves = scene.add.image(0, 0, key).setOrigin(CARROT_ORIGIN.x, CARROT_ORIGIN.y);
    if (key !== '__MISSING') {
      this.vegetable.setCrop(0, crown, 512, 512 - crown);
      this.leaves.setCrop(0, 0, 512, crown);
    }
    this.root.add([this.vegetable, this.leaves]);
  }

  setVariety(variety: CarrotVariety, portrait?: HTMLCanvasElement) {
    const scene = this.root.scene;
    if (!scene.textures.exists(CarrotPullAssetKeys.carrot)) return;
    const key = carrotTexture(scene, variety);
    this.vegetable.setTexture(key).setOrigin(CARROT_ORIGIN.x, CARROT_ORIGIN.y);
    if (portrait) {
      const ctx = portrait.getContext('2d')!;
      ctx.clearRect(0, 0, portrait.width, portrait.height);
      ctx.drawImage(this.vegetable.texture.getSourceImage() as HTMLCanvasElement, 168, 76, 174, 334, 0, 0, portrait.width, portrait.height);
    }
  }

  gripWorld() { return this.root.getWorldTransformMatrix().transformPoint(CARROT_GRIP.x, CARROT_GRIP.y); }

  alignGrip(point: { x: number; y: number }) {
    const grip = this.gripWorld();
    this.root.setPosition(this.root.x + point.x - grip.x, this.root.y + point.y - grip.y);
  }
}
