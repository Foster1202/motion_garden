import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const url = process.env.QA_URL ?? 'http://127.0.0.1:5199/';
const output = resolve(process.env.QA_OUTPUT ?? '/private/tmp/motion-garden-rounded-rabbit');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const report = { status: 'RUNNING', browser: browser.version(), errors: [], poses: [] };
page.on('pageerror', error => report.errors.push(String(error)));
try {
  await page.goto(url);
  await page.locator('[data-action=start]').waitFor();
  await page.evaluate(async () => {
    const { Rabbit3D } = await import('/src/game/3d/Rabbit3D.ts');
    const { ThreeOverlay } = await import('/src/game/3d/ThreeOverlay.ts');
    document.querySelector('#app').style.display = 'none';
    document.body.style.cssText = 'margin:0;background:#e8eddf;font:24px system-ui;color:#294d3a';
    const wrap = document.createElement('main');
    wrap.id = 'model-review';
    wrap.style.cssText = 'display:flex;justify-content:center;gap:28px;padding:24px';
    document.body.append(wrap);
    window.roundedModels = [];
    for (const [file, title] of [['rabbit_carrot', 'Original'], ['rabbit_rounded', 'Rounded']]) {
      const rabbit = await Rabbit3D.load(`/assets/rabbit3d/${file}.glb`, new AbortController().signal);
      const overlay = new ThreeOverlay(rabbit, () => {}, { x: 494, y: -39, width: 800, height: 800 });
      const panel = document.createElement('section');
      panel.style.cssText = 'text-align:center;background:#f9f6e9;border-radius:24px;padding:12px';
      const label = document.createElement('h2'); label.textContent = title; label.style.margin = '4px';
      overlay.renderer.domElement.style.cssText = 'width:620px;height:740px;object-fit:contain';
      panel.append(label, overlay.renderer.domElement); wrap.append(panel);
      rabbit.pivot.scale.setScalar(1.9);
      rabbit.pivot.position.y = -rabbit.bounds.min.y * 1.9;
      window.roundedModels.push(overlay);
    }
    const draw = () => {
      for (const overlay of window.roundedModels) overlay.render(1/60);
      window.roundedFrame = requestAnimationFrame(draw);
    };
    draw();
  });
  for (const pose of [
    { name: 'front-rest', raise: 0, plane: 0, yaw: 0 },
    { name: 'side-raise', raise: 90, plane: 0, yaw: 0 },
    { name: 'forward-raise', raise: 90, plane: 90, yaw: -.55 },
    { name: 'back-rest', raise: 0, plane: 0, yaw: Math.PI },
  ]) {
    await page.evaluate(pose => {
      for (const overlay of window.roundedModels) {
        overlay.rabbit.pivot.rotation.y = pose.yaw;
        for (const side of ['left', 'right']) overlay.rabbit.rig.setArmRotation(side, pose.raise, 0, pose.plane);
      }
    }, pose);
    await page.waitForTimeout(900);
    assert.equal(await page.locator('#model-review section canvas').count(), 2);
    assert.ok((await page.locator('#model-review').boundingBox()).y < 60);
    await page.screenshot({ path: resolve(output, `${pose.name}.png`) });
    report.poses.push(pose);
  }
  assert.deepEqual(report.errors, []);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.failure = String(error); throw error;
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2)+'\n');
  await browser.close();
}
