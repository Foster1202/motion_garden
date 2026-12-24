import type { RabbitRigController } from './RabbitRigController';
import { MathUtils } from 'three';

export class OrchardStride {
  private phase = 0;
  private strength = 0;
  travel = 0;

  update(dxPixels: number, dt: number) {
    if (dt <= 0) return 0;
    const speed = MathUtils.clamp(dxPixels / (300 * dt), -1, 1);
    this.travel = MathUtils.damp(this.travel, speed, 9, dt);
    this.strength = MathUtils.damp(this.strength, Math.abs(speed), 10, dt);
    this.phase += dt * 2 * Math.PI * 1.55 * this.strength;
    return Math.sin(this.phase) * this.strength;
  }

  // Apply once after the rig commits its pose. The planted leg keeps its full transform.
  liftFoot(rig: RabbitRigController, step: number) {
    if (!step) return;
    const side = step > 0 ? 'L' : 'R';
    const lift = step * step;
    const thigh = rig.bones.get(`thigh.${side}`)!;
    thigh.position.y += .045 * lift;
    thigh.rotateX(-.38 * lift);
    rig.bones.get(`shin.${side}`)!.rotateX(.56 * lift);
    rig.bones.get(`foot.${side}`)!.rotateX(.18 * lift);
  }
}
