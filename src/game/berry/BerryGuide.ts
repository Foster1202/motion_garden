import type Phaser from 'phaser';
import { BERRY_CONFIG as C, type BerrySide, type TreeTrunkHitZone } from './berryConfig';

export class BerryGuide {
  private readonly paw: Phaser.GameObjects.Graphics;
  private readonly arrow: Phaser.GameObjects.Graphics;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(scene: Phaser.Scene) {
    this.paw = scene.add.graphics().setDepth(4).setVisible(false);
    this.arrow = scene.add.graphics().setDepth(4).setVisible(false);
    const points = [{ x: -35, y: -10 }, { x: 0, y: -10 }, { x: 0, y: -27 },
      { x: 36, y: 0 }, { x: 0, y: 27 }, { x: 0, y: 10 }, { x: -35, y: 10 }];
    this.arrow.lineStyle(9, 0xfff8db).strokePoints(points, true);
    this.arrow.fillStyle(0x207058).fillPoints(points, true);
  }

  target(side: BerrySide, zone: TreeTrunkHitZone) {
    const width = zone.width;
    const center = zone.x + width / 2;
    const bottom = zone.y + zone.height;
    this.paw.clear().setPosition(center, bottom).setVisible(true)
      .fillStyle(0x4bdbc0, .64).fillRoundedRect(-width / 2, -88, width, 88, 22)
      .lineStyle(4, 0xfffbe7).strokeRoundedRect(-width / 2, -88, width, 88, 22)
      .fillStyle(0xfffbe7).fillEllipse(0, -29, 27, 21);
    for (const offset of [-12, 0, 12]) this.paw.fillEllipse(offset, offset ? -47 : -52, 9, 13);
    this.arrow.setPosition(center, C.feetY - 117).setScale(side === 'left' ? -1 : 1, 1);
  }

  update(clock: number, near: boolean, wrong: boolean) {
    this.arrow.setVisible(!near || wrong);
    const wave = this.reduced.matches ? 1 : (1 + Math.cos(clock * Math.PI / (wrong ? 410 : 800))) / 2;
    const direction = this.arrow.scaleX;
    this.arrow.x = this.paw.x - direction * (99 - wave * 18);
    this.arrow.setAlpha(.62 + .38 * wave);
    this.paw.setAlpha(near ? 1 : .8 + .2 * wave);
  }

  hide() {
    this.paw.setVisible(false);
    this.arrow.setVisible(false);
  }
}
