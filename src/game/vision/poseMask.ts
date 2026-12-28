import type { PoseFrame } from './poseTypes';

export interface PoseSegmentationMaskLike {
  width: number;
  height: number;
  getAsFloat32Array(): Float32Array;
}

export function personMask(mask: PoseSegmentationMaskLike): PoseFrame['personMask'] {
  const width = Math.floor(mask.width);
  const height = Math.floor(mask.height);
  const probabilities = mask.getAsFloat32Array();
  if (width <= 0 || height <= 0 || probabilities.length !== width * height) return undefined;
  const alpha = new Uint8ClampedArray(probabilities.length);
  for (let index = 0; index < probabilities.length; index++) {
    const probability = probabilities[index];
    if (!Number.isFinite(probability)) continue;
    const normalized = Math.max(0, Math.min(1, (probability - .15) / .7));
    const feathered = normalized * normalized * (3 - 2 * normalized);
    alpha[index] = Math.round(feathered * 255);
  }
  return { width, height, alpha };
}
