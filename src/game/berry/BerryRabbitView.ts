import { getPlatformAdapter } from '../../platform/PlatformAdapter';
import { ThreeTextureBridge } from '../3d/ThreeTextureBridge';
import Phaser from 'phaser';
import { MathUtils, AmbientLight, DirectionalLight, HemisphereLight, NeutralToneMapping, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three';
import { Rabbit3D } from '../3d/Rabbit3D';
import { OrchardStride } from '../3d/OrchardStride';
import { RabbitFootTracker } from '../3d/RabbitFootTracker';
import { BERRY_CONFIG as C, type BerrySide } from './berryConfig';
import { getThreeRenderSize, LowPerformanceDrawGate } from '../3d/threeRenderQuality';
import { getGameSettings } from '../settings/gameSettings';
import { recordThreeFrame } from '../performance/performanceMetrics';
import { GAME_WIDTH, GAME_HEIGHT } from '../layout';

export class BerryRabbitView {
  readonly camera = new OrthographicCamera();
  readonly world = new Scene();
  readonly renderer: WebGLRenderer;
  readonly tracker: RabbitFootTracker;
  readonly maxTravel: number;
  rootX = 800;
  targetRootX: number | null = null;
  fps = 0;
  renderedFrames = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly stride = new OrchardStride();
  private frames = 0;
  private elapsed = 0;
  private readonly key = `berry-rabbit-${crypto.randomUUID()}`;
  private readonly texture!: ThreeTextureBridge;
  private readonly image!: Phaser.GameObjects.Image;
  private disposed = false;
  private readonly lost: (event: Event) => void;
  private readonly drawGate?: LowPerformanceDrawGate;

  constructor(private readonly scene: Phaser.Scene, readonly rabbit: Rabbit3D, failure: () => void) {
    const lowPerformance = getGameSettings().lowPerformanceMode;
    if (lowPerformance || getPlatformAdapter().name === 'android') this.drawGate = new LowPerformanceDrawGate();
    const { width, height } = getThreeRenderSize(lowPerformance
      ? { width: 1200, height: 675 }
      : { width: GAME_WIDTH, height: GAME_HEIGHT }, lowPerformance);
    this.renderer = new WebGLRenderer({ alpha: true, antialias: !lowPerformance, powerPreference: 'low-power' });
    try {
    this.renderer.setPixelRatio(1); this.renderer.setSize(width, height); this.renderer.setClearColor(0, 0);
    this.renderer.outputColorSpace = SRGBColorSpace; this.renderer.toneMapping = NeutralToneMapping;
    const p = rabbit.pixelsPerUnit;
    Object.assign(this.camera, { left: -800 / p, right: 800 / p, top: C.feetY / p,
      bottom: (C.feetY - 900) / p, near: .1, far: 50 });
    this.camera.position.set(0, 0, 12); this.camera.lookAt(0, 0, 0); this.camera.updateProjectionMatrix();
    rabbit.pivot.scale.x = -1;
    this.world.add(rabbit.pivot, new AmbientLight(0xfffaf2, .5), new HemisphereLight(0xf6fbff, 0xd7d5b3, 1.7));
    const light = new DirectionalLight(0xffe9cc, 2.4); light.position.set(-3, 5, 7); this.world.add(light);
    this.tracker = new RabbitFootTracker(rabbit, this.camera, { x: 0, y: 0, width: 1600, height: 900 });
    const rest = this.tracker.sample().left.x;
    this.tracker.samplePaws();
    rabbit.rig.setLegExtension('left', 1); rabbit.rig.update(10);
    const extended = this.tracker.sample().left.x;
    rabbit.rig.resetPose(true);
    // Preserve the existing movement span independently of the paw contact point.
    this.maxTravel = 800 - (C.tree.left + C.tree.width * .045 + (800 - rest) + (rest - extended) * .5);
    this.texture = new ThreeTextureBridge(scene, this.key, this.renderer.domElement);
    this.image = scene.add.image(0, 0, this.key).setOrigin(0).setDisplaySize(1600, 900).setDepth(5);
    this.lost = event => { event.preventDefault(); failure(); };
    this.renderer.domElement.addEventListener('webglcontextlost', this.lost);
    } catch (error) {
      this.image?.destroy();
      if (scene.textures.exists(this.key)) scene.textures.remove(this.key);
      this.world.clear(); this.renderer.dispose(); this.renderer.forceContextLoss();
      throw error;
    }
  }
  update(dt: number, lateral: number | undefined, left: number, right: number, targetSide?: BerrySide) {
    const lastX = this.rootX;
    this.targetRootX = null;
    if (lateral !== undefined) {
      const target = lateral * this.maxTravel;
      const current = this.rabbit.pivot.position.x * this.rabbit.pixelsPerUnit;
      const next = current + (target - current) * (1 - Math.exp(-8 * dt));
      this.targetRootX = 800 + target;
      this.rabbit.pivot.position.x = next / this.rabbit.pixelsPerUnit;
      this.rootX = 800 + next;
    }
    this.rabbit.rig.setLegExtension('left', left); this.rabbit.rig.setLegExtension('right', right);
    const step = this.reducedMotion ? 0 : this.stride.update(this.rootX - lastX, dt)
      * (1 - MathUtils.smoothstep(Math.max(left, right), 0, C.retractThreshold));
    if (!this.reducedMotion) {
      const kick = left - right;
      const { rig } = this.rabbit;
      // The body and legs are siblings. Counterbalance without displacing the kicking paw.
      rig.setBodyLean(kick * 9 + this.stride.travel * 4 + step * 2, Math.abs(step) * 2);
      const gaze = targetSide === 'left' ? 1 : targetSide === 'right' ? -1 : 0;
      rig.setHeadRotation(7 * gaze * (1 - Math.abs(kick)) + kick * 9 - this.stride.travel * 6,
        Math.abs(kick) * 6, -kick * 4);
      rig.setArmRotation('left', 5 + right * 31 + left * 12 + Math.max(0, -step) * 15, 0, 64 - right * 49);
      rig.setArmRotation('right', 5 + left * 31 + right * 12 + Math.max(0, step) * 15, 0, 64 - left * 49);
    }
    this.rabbit.rig.update(dt);
    this.stride.liftFoot(this.rabbit.rig, step);
    if (!this.reducedMotion) this.rabbit.expression?.update(dt);
    if (!this.drawGate || this.drawGate.isDue()) {
      this.renderer.render(this.world, this.camera);
      this.texture.refresh();
      recordThreeFrame();
      this.renderedFrames++;
      this.frames++;
    }
    this.elapsed += dt;
    if (this.elapsed >= 1) { this.fps = this.frames / this.elapsed; this.frames = 0; this.elapsed = 0; }
    return this.tracker.samplePaws();
  }
  destroy() {
    if (this.disposed) return; this.disposed = true;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.lost);
    this.image.destroy(); this.scene.textures.remove(this.key); this.rabbit.dispose(); this.world.clear();
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer.domElement.remove();
  }
}
