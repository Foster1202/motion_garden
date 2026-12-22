import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Object3D } from 'three';
import { drawCarrotFace, type CarrotVariety } from '../art/carrotVarieties';

// The authored leaf pivots and the root of the grip all coincide.
export class CarrotAppearance3D {
  private readonly leaves: Object3D[] = [];
  private readonly face: CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly model: Object3D) {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 120;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(2, 2);
    this.face = new CanvasTexture(canvas);
    this.face.colorSpace = SRGBColorSpace;
    const face = new Mesh(new PlaneGeometry(.48, .30), new MeshBasicMaterial({
      map: this.face, transparent: true, depthWrite: false, toneMapped: false,
    }));
    face.position.set(0, -.26, .256);
    model.add(face);
    model.traverse(node => {
      if (node.name.startsWith('Carrot_Leaf_')) this.leaves.push(node);
    });
  }

  setVariety({ color, face }: CarrotVariety) {
    this.model.traverse(node => {
      if (!(node instanceof Mesh)) return;
      if (node.material.name === 'Garden_Carrot_Orange') node.material.color.setHex(color);
      if (node.material.name === 'Garden_Carrot_Crease') node.material.color.setHex(color).multiplyScalar(.68);
    });
    this.ctx.clearRect(0, 0, 96, 60);
    drawCarrotFace(this.ctx, face);
    this.face.needsUpdate = true;
  }

  sway(angle: number) {
    this.leaves.forEach((leaf, i) => { leaf.rotation.z = angle * (1 - i * .09); });
  }
}
