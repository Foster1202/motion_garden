import type Phaser from 'phaser';

/** Upload the WebGL canvas in the same task that rendered it. */
export class ThreeTextureBridge {
  readonly texture: Phaser.Textures.Texture;
  private readonly copy?: Phaser.Textures.CanvasTexture;

  constructor(scene: Phaser.Scene, key: string, private readonly canvas: HTMLCanvasElement) {
    if ('gl' in scene.game.renderer) {
      const texture = scene.textures.create(key, canvas, canvas.width, canvas.height);
      if (!texture) throw new Error('Unable to allocate 3D texture');
      texture.add('__BASE', 0, 0, 0, canvas.width, canvas.height);
      this.texture = texture;
    } else {
      // Canvas rendering needs a retained frame when Three skips its next draw.
      const texture = scene.textures.createCanvas(key, canvas.width, canvas.height);
      if (!texture) throw new Error('Unable to allocate 3D texture');
      this.texture = this.copy = texture;
    }
  }

  refresh() {
    if (this.copy) {
      this.copy.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.copy.context.drawImage(this.canvas, 0, 0);
      this.copy.refresh();
    } else {
      // Avoid the intermediate CPU-backed CanvasTexture and its pixel readback.
      this.texture.source[0].update();
    }
  }
}
