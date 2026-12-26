import type Phaser from 'phaser';

export function rabbitShadowCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#44233780');
  gradient.addColorStop(.32, '#49303a65');
  gradient.addColorStop(.68, '#563e362b');
  gradient.addColorStop(1, '#563e3600');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return canvas;
}

export function rabbitShadow(scene: Phaser.Scene, x: number, y: number, scale: number) {
  const key = 'rabbit-contact-shadow';
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, rabbitShadowCanvas());
  return scene.add.image(x, y, key).setDisplaySize(168 * scale, 34 * scale);
}
