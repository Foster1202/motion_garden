import { GAME_WIDTH } from '../layout';
import { CARROT_PULL_DESIGN_SIZE, CARROT_PULL_FULL_SCENE_LAYERS } from './carrotPullAssets';

export const DESIGN_WIDTH = CARROT_PULL_DESIGN_SIZE.width;
export const DESIGN_HEIGHT = CARROT_PULL_DESIGN_SIZE.height;
export const CARROT_PULL_DEPTHS = {
  backgroundFar: 0, backgroundMid: 10, shadow: 25,
  soilBack: 30, basketBack: 35, basketContents: 39, rabbit: 40,
  celebration: 45, basketFront: 50,
  foreground: 60, hud: 100,
} as const;
export const FULL_SCENE_LAYERS = CARROT_PULL_FULL_SCENE_LAYERS;
export const CARROT_SCALE = 0.44;
export const BASKET_SCALE = 0.6 * GAME_WIDTH / DESIGN_WIDTH;
export const RABBIT_FOOT_POSITION = { x: 894, y: 681 } as const;
export const PLANTED_CARROT = { x: 894, y: 668 } as const;
export const BASKET_POSITION = { x: 1245, y: 715 } as const;
// Local texture offsets from the ground pivot. The later carrots fill gaps nearer the rim.
const basketSlots = [
  { x: 0, y: -134, angle: -4, scale: .23 },
  { x: -88, y: -141, angle: -13, scale: .23 },
  { x: 86, y: -140, angle: 13, scale: .23 },
  { x: -42, y: -125, angle: -10, scale: .205 },
  { x: 43, y: -124, angle: 10, scale: .205 },
  { x: -66, y: -162, angle: -17, scale: .24 },
  { x: 66, y: -162, angle: 17, scale: .24 },
  { x: 8, y: -174, angle: 5, scale: .27 },
] as const;

export const BASKET_CAPACITY = basketSlots.length;

export function getBasketCarrotPlacement(index: number) {
  const slot = basketSlots[index % BASKET_CAPACITY];
  return { x: BASKET_POSITION.x + slot.x * BASKET_SCALE, y: BASKET_POSITION.y + slot.y * BASKET_SCALE,
    angle: slot.angle, scale: slot.scale };
}

export function fullSceneTransform(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError('Scene viewport must have positive finite dimensions');
  }
  return { x: width / 2, y: height / 2, scale: Math.max(width / DESIGN_WIDTH, height / DESIGN_HEIGHT), originX: 0.5, originY: 0.5 };
}
