import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const output = process.env.QA_OUTPUT ?? '/private/tmp/mg-three-bridge';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
try {
  await page.goto(process.env.QA_URL ?? 'http://127.0.0.1:5186/');
  const result = await page.evaluate(async () => {
    const { ThreeTextureBridge } = await import('/src/game/3d/ThreeTextureBridge.ts');
    const { game } = await import('/src/main.ts');
    const Game = game.constructor;
    game.destroy(true);
    await new Promise(resolve => setTimeout(resolve, 100));
    document.body.replaceChildren();
    const make = type => new Promise(resolve => {
      new Game({ type, width: 256, height: 128, backgroundColor: '#204080', audio: { noAudio: true },
        render: { antialias: false, preserveDrawingBuffer: true },
        scene: { create() { resolve(this); } } });
    });
    const scene = await make(2);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false });
    const bridge = new ThreeTextureBridge(scene, 'direct', canvas);
    const legacy = scene.textures.createCanvas('legacy', 128, 128);
    scene.add.image(0, 0, 'direct').setOrigin(0);
    scene.add.image(128, 0, 'legacy').setOrigin(0);
    const draw = phase => {
      gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(8, 80, 40, 40); gl.clearColor(phase ? 1 : 0, phase ? 0 : 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.scissor(72, 8, 48, 48); gl.clearColor(0, .25, .5, .5); gl.clear(gl.COLOR_BUFFER_BIT);
      bridge.refresh();
      legacy.context.clearRect(0, 0, 128, 128);
      legacy.context.drawImage(canvas, 0, 0); legacy.refresh();
    };
    const pixels = () => new Promise(resolve => scene.game.events.once('postrender', () => {
      const context = scene.game.renderer.gl;
      const data = new Uint8Array(256 * 128 * 4);
      context.readPixels(0, 0, 256, 128, context.RGBA, context.UNSIGNED_BYTE, data);
      resolve(data);
    }));
    const compare = data => {
      let differing = 0, maxDifference = 0;
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) for (let c = 0; c < 4; c++) {
        const a = data[(y * 256 + x) * 4 + c], b = data[(y * 256 + x + 128) * 4 + c];
        const error = Math.abs(a - b); maxDifference = Math.max(error, maxDifference); if (error > 1) differing++;
      }
      return { differing, maxDifference,
        top: [...data.slice((100 * 256 + 20) * 4, (100 * 256 + 20) * 4 + 4)],
        bottom: [...data.slice((20 * 256 + 90) * 4, (20 * 256 + 90) * 4 + 4)],
        clear: [...data.slice((64 * 256 + 64) * 4, (64 * 256 + 64) * 4 + 4)] };
    };
    draw(0); const first = compare(await pixels());
    await new Promise(resolve => setTimeout(resolve, 250));
    const retained = compare(await pixels());
    draw(1); const changed = compare(await pixels());
    const directSource = bridge.texture.getSourceImage() === canvas;
    const noCpuCopy = !('context' in bridge.texture);
    await new Promise(resolve => { scene.game.renderer.snapshot(image => {
      document.body.append(image); image.id = 'bridge-comparison'; resolve();
    }); });
    scene.game.destroy(true);
    await new Promise(resolve => setTimeout(resolve, 100));
    const canvasScene = await make(1);
    const fallback = new ThreeTextureBridge(canvasScene, 'fallback', canvas);
    const fallbackUsesCopy = fallback.texture.getSourceImage() !== canvas && 'context' in fallback.texture;
    return { first, retained, changed, directSource, noCpuCopy, fallbackUsesCopy };
  });
  for (const sample of [result.first, result.retained, result.changed]) {
    assert.equal(sample.differing, 0, 'direct upload must preserve legacy colors, alpha and orientation');
    assert.deepEqual(sample.clear, [32, 64, 128, 255]);
  }
  assert.deepEqual(result.first.top, [0, 255, 0, 255]);
  assert.deepEqual(result.changed.top, [255, 0, 0, 255]);
  assert.deepEqual(result.retained, result.first, 'skipped draws must retain the previous texture');
  assert.equal(result.directSource, true); assert.equal(result.noCpuCopy, true); assert.equal(result.fallbackUsesCopy, true);
  await page.screenshot({ path: `${output}/bridge-equivalence.png` });
  assert.deepEqual(errors, []);
  await writeFile(`${output}/report.json`, JSON.stringify({ status: 'PASS', result, errors }, null, 2));
  console.log(JSON.stringify({ status: 'PASS', result, errors }, null, 2));
} finally { await browser.close(); }
