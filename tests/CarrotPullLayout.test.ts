import assert from 'node:assert/strict';
import test from 'node:test';
import { CARROT_PULL_DEPTHS, FULL_SCENE_LAYERS, fullSceneTransform, DESIGN_WIDTH, DESIGN_HEIGHT, BASKET_POSITION, getBasketCarrotPlacement } from '../src/game/assets/carrotPullLayout';

test('full scene layers share one centered transform at the design resolution', () => {
  assert.deepEqual(fullSceneTransform(DESIGN_WIDTH, DESIGN_HEIGHT), { x: 960, y: 540, scale: 1, originX: .5, originY: .5 });
  assert.deepEqual(fullSceneTransform(1600, 900), { x: 800, y: 450, scale: 5 / 6, originX: .5, originY: .5 });
  assert.deepEqual(FULL_SCENE_LAYERS, ['backgroundFar', 'backgroundMid', 'foreground']);
  assert.ok(CARROT_PULL_DEPTHS.backgroundMid < CARROT_PULL_DEPTHS.shadow);
  assert.ok(CARROT_PULL_DEPTHS.shadow < CARROT_PULL_DEPTHS.soilBack);
  assert.ok(CARROT_PULL_DEPTHS.soilBack < CARROT_PULL_DEPTHS.basketBack);
  assert.ok(CARROT_PULL_DEPTHS.basketBack < CARROT_PULL_DEPTHS.basketContents);
  assert.ok(CARROT_PULL_DEPTHS.basketContents < CARROT_PULL_DEPTHS.rabbit);
  assert.ok(CARROT_PULL_DEPTHS.rabbit < CARROT_PULL_DEPTHS.basketFront);
  assert.ok(CARROT_PULL_DEPTHS.foreground < CARROT_PULL_DEPTHS.hud);
  const placements = Array.from({ length: 8 }, (_, index) => getBasketCarrotPlacement(index));
  assert.deepEqual(getBasketCarrotPlacement(8), placements[0]);
  assert.deepEqual(getBasketCarrotPlacement(23), placements[7]);
  assert.equal(new Set(placements.map(slot => slot.x)).size, 8);
  assert.ok(placements.every(slot => slot.y < BASKET_POSITION.y && slot.scale > 0));
});

test('cover transform fills resized viewports without stretching or layer seams', () => {
  for (const [width, height] of [[1440, 900], [1512, 982], [600, 800], [844, 390]]) {
    const t = fullSceneTransform(width, height);
    assert.equal(t.x, width / 2);
    assert.equal(t.y, height / 2);
    assert.ok(DESIGN_WIDTH * t.scale >= width);
    assert.ok(DESIGN_HEIGHT * t.scale >= height);
    assert.ok(Math.abs(DESIGN_WIDTH * t.scale - width) < 1e-8 || Math.abs(DESIGN_HEIGHT * t.scale - height) < 1e-8);
  }
  for (const size of [0, -1, Infinity, NaN]) assert.throws(() => fullSceneTransform(size, 900), RangeError);
});
