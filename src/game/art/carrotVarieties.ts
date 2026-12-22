const gold = { color: 0xffcd32, scale: 1.36, face: 'star' } as const;
const varieties = [
  { color: 0xf58b3e, scale: 1, face: 'smile' },
  { color: 0xb580e0, scale: 1.22, face: 'wink' },
  { color: 0xf06254, scale: 1.08, face: 'laugh' },
  { color: 0xffedcc, scale: 1.28, face: 'surprise' },
  { color: 0xe48cab, scale: 1.12, face: 'grin' },
  { color: 0xf5a752, scale: 1.25, face: 'cheer' },
  { color: 0xd6708b, scale: 1.16, face: 'kiss' },
] as const;

export function carrotVariety(index: number, target: number) {
  return index === target - 1 ? gold : varieties[index];
}

export type CarrotVariety = ReturnType<typeof carrotVariety>;

// Both renderers use the same face in a 96 x 60 local drawing area.
export function drawCarrotFace(ctx: CanvasRenderingContext2D, face: CarrotVariety['face']) {
  const ink = '#4c251b';
  ctx.lineWidth = 5;
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  const oval = (x: number, y: number, rx: number, ry: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    ctx.fill();
  };
  for (const side of [-1, 1]) {
    const x = 48 + 22 * side;
    oval(48 + 31 * side, 35, 9, 5, '#ff9687');
    if (face === 'star') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5;
        const radius = i % 2 ? 6 : 12;
        ctx.lineTo(x + Math.sin(angle) * radius, 21 - Math.cos(angle) * radius);
      }
      ctx.fillStyle = ink;
      ctx.fill();
    } else if (face === 'laugh' || face === 'kiss' || (face === 'wink' && side > 0) || (face === 'cheer' && side < 0)) {
      ctx.beginPath();
      ctx.moveTo(x - 7, 25);
      ctx.quadraticCurveTo(x, 12, x + 7, 25);
      ctx.stroke();
    } else {
      oval(x, 21, 6, 8, ink);
      oval(x - 1, 18, 2.2, 2.2, '#fff');
    }
  }
  if (face === 'surprise') {
    oval(48, 38, 6, 7, ink);
  } else if (face === 'kiss') {
    ctx.beginPath();
    ctx.moveTo(45, 31);
    ctx.quadraticCurveTo(58, 33, 46, 37);
    ctx.quadraticCurveTo(57, 42, 44, 44);
    ctx.stroke();
  } else if (face === 'laugh' || face === 'grin' || face === 'cheer' || face === 'star') {
    oval(48, 38, 10, 9, ink);
    oval(48, 42, 6, 3, '#ff9580');
  } else {
    ctx.beginPath();
    ctx.moveTo(40, 34);
    ctx.quadraticCurveTo(48, 46, 56, 34);
    ctx.stroke();
  }
}
