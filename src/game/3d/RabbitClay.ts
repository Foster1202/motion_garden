import { Color, Float32BufferAttribute, MathUtils, Mesh, MeshStandardMaterial, ShaderMaterial, Vector3, type Object3D } from 'three';

// Paint in bind space so the soft contact tones follow the skin through every pose.
function paint(mesh: Mesh) {
  const position = mesh.geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const point = new Vector3();
  const tint = new Color();
  const blush = new Color(0xff9d91);
  const pink = new Color(0xf38681);
  const cream = new Color(0xfff9ee);
  const shade = new Color(0x9d604f);
  const smooth = MathUtils.smoothstep;
  const part = mesh.name.split('_')[1];
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    const x = Math.abs(point.x), y = point.y, z = point.z;
    tint.setHex(0xfff2e2);
    if (part === 'Body') {
      const belly = Math.hypot(x / .435, (y - 1.02) / .505);
      tint.lerp(cream, (1 - smooth(belly, .83, 1.04)) * smooth(z, .1, .25));
      tint.lerp(shade, .78 * smooth(y, 1.44, 1.83) + .26 * smooth(x, .45, .66));
      if (z < 0) tint.lerp(shade, .64 * (1 - smooth(Math.hypot(x, y - .82), .16, .32)));
    } else if (part === 'Head') {
      const cheek = Math.hypot((x - .514) / .193, (y - 2.345) / .126);
      const muzzle = Math.hypot(x / .26, (y - 2.29) / .18);
      if (z > 0) tint.lerp(cream, 1 - smooth(muzzle, .35, 1)).lerp(blush, .84 * (1 - smooth(cheek, .05, 1)));
      tint.lerp(shade, .14 * (1 - smooth(y, 1.77, 1.98)));
    } else if (part === 'Leg') {
      tint.lerp(shade, .62 * smooth(y, .34, .655) + .34 * (1 - smooth(y, .01, .114)));
    } else if (part === 'Arm' || part === 'Shoulder') {
      tint.lerp(shade, .35 * smooth(y, 1.49, 1.88) + .16 * (1 - smooth(x, .48, .7)));
    } else if (part === 'Ear' || part === 'InnerEar') {
      if (part === 'InnerEar') tint.copy(pink).lerp(cream, .42 * smooth(y, 3.18, 3.95));
      tint.lerp(shade, .4 * (1 - smooth(y, 3.01, 3.34)));
    } else if (part === 'Tail') {
      tint.copy(cream).lerp(shade, .55 * smooth(z, -.51, -.28));
    }
    tint.toArray(colors, i * 3);
  }
  mesh.geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
}

// A broad studio key, peach bounce and two soft edges without a shadow-map pass.
function clayMaterial() {
  return new ShaderMaterial({
    name: 'Rabbit_Clay', vertexColors: true,
    uniforms: { dusk: { value: 0 } },
    vertexShader: `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vNormal;
      varying vec3 vColor;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        vNormal = normalize(transformedNormal);
        vColor = color;
      }
    `,
    fragmentShader: `
      uniform float dusk;
      varying vec3 vNormal;
      varying vec3 vColor;
      void main() {
        vec3 n = normalize(vNormal);
        float sun = dot(n, vec3(-.57, .66, .49));
        float key = smoothstep(-.63, 1.0, sun);
        float edge = pow(1.0 - clamp(n.z, 0.0, 1.0), 1.65);
        float rim = smoothstep(-.25, .96, -.88 * n.x + .46 * n.y);
        vec3 light = mix(vec3(.425, .37, .36), vec3(1.04, 1.015, .99), key);
        light += vec3(.105, .059, .016) * max(-n.y, 0.0);
        light += edge * mix(vec3(.17, .18, .20), vec3(.43, .32, .14), rim);
        vec3 moonlight = light * vec3(.55, .61, .82) + edge * vec3(.16, .18, .26);
        moonlight += vec3(.42, .19, .02) * smoothstep(.25, 1.0, n.x + .3 * n.y);
        gl_FragColor = vec4(vColor * mix(light, moonlight, dusk), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function styleRabbit(model: Object3D) {
  const clay = clayMaterial();
  model.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const material = mesh.material as MeshStandardMaterial;
    switch (material.name) {
      case 'Rabbit_WarmIvory':
      case 'Rabbit_InnerEarPink':
        paint(mesh);
        mesh.material = clay;
        break;
      case 'Rabbit_SoftBlush':
        // Blush is now part of the curved face, including in profile.
        mesh.visible = false;
        break;
      case 'Rabbit_EyeEspresso':
        material.color.setHex(0x522d27);
        material.roughness = .36;
        mesh.scale.set(1.14, 1.1, 1);
        break;
      case 'Rabbit_EyeCatchlight':
        material.emissive.setHex(0xfff8ed);
        mesh.scale.set(1.24, 1.14, 1);
        break;
      case 'Rabbit_NoseRoseBrown':
        material.color.setHex(0xd87769);
        mesh.scale.set(1.13, 1.13, 1);
        break;
    }
  });
  return clay.uniforms.dusk;
}
