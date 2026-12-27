import Phaser from 'phaser';
import { CARROT_ORIGIN, CarrotPullAssetKeys } from '../assets/carrotPullAssets';
import { drawCarrotFace, type CarrotVariety } from './carrotVarieties';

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

export function drawCarrotPortrait(scene: Phaser.Scene, variety: CarrotVariety, portrait: HTMLCanvasElement) {
  if (!scene.textures.exists(CarrotPullAssetKeys.carrot)) return;
  const texture = scene.textures.get(carrotTexture(scene, variety));
  const ctx = portrait.getContext('2d')!;
  ctx.clearRect(0, 0, portrait.width, portrait.height);
  ctx.drawImage(texture.getSourceImage() as HTMLCanvasElement, 168, 76, 174, 334, 0, 0, portrait.width, portrait.height);
}

export class Carrot {
  readonly root: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, x: number, y: number, scale: number, variety: CarrotVariety) {
    const key = scene.textures.exists(CarrotPullAssetKeys.carrot) ? carrotTexture(scene, variety) : '__MISSING';
    this.root = scene.add.image(x, y, key).setOrigin(CARROT_ORIGIN.x, CARROT_ORIGIN.y).setScale(scale);
  }
}
