import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three';

function bindSide(model: Object3D, side: 'L' | 'R') {
  const eye = model.getObjectByName(`Rabbit_Eye_${side}`)!;
  const ear = model.getObjectByName(`Rabbit_Ear_${side}`)!;
  return { eye, ear, open: eye.scale.y, rest: ear.quaternion.clone() };
}

const smooth = MathUtils.smoothstep;

function blink(t: number) {
  return smooth(t, 0, .065) * (1 - smooth(t, .094, .205));
}

// Only child meshes move here. The rig and every interaction anchor stay untouched.
export class RabbitExpression {
  private readonly left;
  private readonly right;
  private readonly nose;
  private readonly body;
  private readonly tail;
  private readonly head;
  private readonly bodyScale;
  private readonly noseY;
  private readonly tailY;
  private readonly local = new Matrix4();
  private readonly up = new Vector3();
  private readonly follow = new Vector3(0, 1, 0);
  private readonly angles = new Euler();
  private readonly rotation = new Quaternion();
  private elapsed = 0;

  constructor(private readonly model: Object3D) {
    this.left = bindSide(model, 'L');
    this.right = bindSide(model, 'R');
    this.body = model.getObjectByName('Rabbit_Body')!;
    this.head = model.getObjectByName('Rabbit_Head')!;
    this.nose = model.getObjectByName('Rabbit_Nose')!;
    this.tail = model.getObjectByName('Rabbit_Tail')!;
    this.bodyScale = this.body.scale.clone();
    this.noseY = this.nose.position.y;
    this.tailY = this.tail.position.y;
  }

  update(dt: number) {
    if (dt <= 0) return;
    this.elapsed += dt;
    const t = this.elapsed;
    const cycle = t % 12.7;
    const closed = blink(cycle - 2.6) + blink(cycle - 6.9) + blink(cycle - 7.18) + blink(cycle - 10.5);
    this.left.eye.scale.y = this.left.open * (1 - .93 * closed);
    this.right.eye.scale.y = this.right.open * (1 - .93 * closed);
    const breath = Math.sin(2.2 * t + .28 * Math.sin(t));
    this.body.scale.copy(this.bodyScale).multiplyScalar(1 + .012 * breath);
    this.tail.position.y = this.tailY + .017 * breath;
    this.nose.position.y = this.noseY + .007 * Math.sin(19 * t) * smooth(Math.sin(t * 2.4), .25, .96);

    // Filter just the ears' reference direction, in model space even when mirrored.
    this.local.copy(this.model.matrixWorld).invert().multiply(this.head.matrixWorld);
    this.up.setFromMatrixColumn(this.local, 1).normalize();
    this.follow.lerp(this.up, 1 - Math.exp(-7 * dt));
    const lag = MathUtils.clamp((this.up.x - this.follow.x) * .85, -.17, .17);
    const pitch = MathUtils.clamp((this.follow.z - this.up.z) * .65 - .24 * this.up.z, -.35, .2);
    const listen = (t + .4) % 5.7;
    const flick = smooth(listen, 0, .16) * (1 - smooth(listen, .16, .53));
    const spread = .027 * breath + .037;
    this.turnEar(this.left, pitch + .028 * Math.sin(3 * t), lag - spread - .14 * flick);
    this.turnEar(this.right, pitch + .035 * Math.sin(3 * t - .55), lag + spread * .72 + .034 * flick);
  }

  private turnEar(side: ReturnType<typeof bindSide>, pitch: number, roll: number) {
    this.rotation.setFromEuler(this.angles.set(pitch, 0, roll));
    side.ear.quaternion.copy(side.rest).multiply(this.rotation);
  }
}
