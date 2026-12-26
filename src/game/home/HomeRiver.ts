import { GAME_WIDTH } from '../layout';
import { fillPoly, grain, oval, trail } from './HomeScenery';
import type { HomeGate } from './RabbitHomeRound';

type Point = [number, number];

export function riverBanks(gate: HomeGate, lane: number) {
  const x = lane * gate.lane;
  // Leave room to wait on either side of the trail before choosing the bridge.
  const bend = Math.min(1, Math.max(0, (Math.abs(x) - 1.2) / 2.2));
  const winding = bend * (Math.sin(x * .94 + gate.lane) * 1.15 + Math.sin(x * 1.83) * .34);
  return {
    near: gate.at - .29 + Math.sin(x * 2.4) * .12 + winding,
    far: gate.at + 5.2 + Math.sin(x * 1.3 + gate.lane * .65) * .58 + winding * .68,
  };
}

export function byRiver(gate: HomeGate, at: number, lane: number, margin: number) {
  const { near, far } = riverBanks(gate, lane);
  return at > near - margin && at < far + margin;
}

export function crossingLane(gate: HomeGate, distance: number, selected: number) {
  const { far } = riverBanks(gate, gate.lane);
  // Respond to an early lane change within the rails, then steer onto the trail.
  const t = Math.min(1, Math.max(0, (distance - far) / 1.35));
  const travel = .1 + .9 * t * t * (3 - 2 * t);
  return gate.lane + (selected - gate.lane) * travel;
}

function waterLily(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  oval(ctx, '#1e586479', x, y + 3 * s, 36 * s, 7 * s);
  oval(ctx, '#779f60', x, y, 24 * s, 7 * s);
  oval(ctx, '#a3bf6c', x + 20 * s, y + 3 * s, 12 * s, 4 * s);
  for (const side of [-1, 1]) {
    oval(ctx, '#ffa4a3', x + side * 6 * s, y - 6 * s, 4 * s, 9 * s, side * .96);
    oval(ctx, '#ffe0cc', x + side * 3 * s, y - 8 * s, 3.8 * s, 8 * s, side * .42);
  }
  oval(ctx, '#ffe891', x, y - 4 * s, 4 * s, 3 * s);
}

export function drawRiver(ctx: CanvasRenderingContext2D, gate: HomeGate, span: number,
  project: (at: number, lane: number) => Point, scale: (at: number) => number,
  time: number, low: boolean) {
  const nearBank: Point[] = [];
  const farBank: Point[] = [];
  const step = low ? 1 / 3 : .2;
  for (let lane = -span; lane <= span + step; lane += step) {
    const { near, far } = riverBanks(gate, lane);
    nearBank.push(project(near, lane));
    farBank.push(project(far, lane));
  }
  const { near, far } = riverBanks(gate, 0);
  const nearScale = scale(near);
  const farScale = scale(far);
  trail(ctx, '#233b3c66', 32 * farScale, farBank);
  trail(ctx, '#233b3c66', 25 * nearScale, nearBank);
  const water = ctx.createLinearGradient(0, project(far, 0)[1], 0, project(near, 0)[1]);
  water.addColorStop(0, '#589c9c');
  water.addColorStop(.24, '#85c6bd');
  water.addColorStop(.64, '#459499');
  water.addColorStop(1, '#326f7b');
  fillPoly(ctx, water, farBank.concat(nearBank.slice().reverse()));
  ctx.save();
  ctx.clip();
  const reflection = ctx.createLinearGradient(0, 0, GAME_WIDTH, 0);
  reflection.addColorStop(0, '#1e484c66');
  reflection.addColorStop(.4, '#bbe5e302');
  reflection.addColorStop(.56, '#fff0be42');
  reflection.addColorStop(.68, '#bbe5e302');
  reflection.addColorStop(1, '#1e484c66');
  ctx.fillStyle = reflection;
  ctx.fill();
  trail(ctx, '#23565f65', 48 * farScale, farBank);
  trail(ctx, '#214e56a0', 23 * farScale, farBank);
  trail(ctx, '#92e3cd54', 29 * nearScale, nearBank);

  // Reflections drift along the stream, with phases fixed to the world.
  for (let i = -span * 6; i < span * 6; i += low ? 3 : 1) {
    const k = i * 17 + gate.at;
    const t = (grain(k) + time / 4300) % 1;
    const lane = (i + grain(k + 4)) / 6 + (t - .5) * .82 * gate.lane;
    const banks = riverBanks(gate, lane);
    const at = banks.near + (.08 + .84 * grain(k + 6)) * (banks.far - banks.near);
    const [x, y] = project(at, lane);
    if (x < -120 || x > GAME_WIDTH + 120) continue;
    const s = scale(at) * Math.sin(t * Math.PI);
    const length = s * (15 + 39 * grain(k + 9));
    oval(ctx, i % 3 ? '#e6fff080' : '#165d703b', x, y, length, s * (i % 3 ? 1.15 : 3.5), .025 * Math.sin(k));
    if (i % 4 === 0) oval(ctx, '#fff4c9d9', x + length * .6, y - 4 * s, length * .32, 1.6 * s);
  }
  for (const lane of [-3.7, -2.1, 1.1, 3.4, 4.1]) {
    const side = lane * -gate.lane;
    const banks = riverBanks(gate, side);
    const at = banks.far - 1.5 + Math.sin(lane * 5) * .45;
    const [x, y] = project(at, side);
    waterLily(ctx, x, y, scale(at) * (.85 + .18 * Math.sin(lane)));
  }
  ctx.restore();
  trail(ctx, '#5e554b', 15 * farScale, farBank);
  trail(ctx, '#84935f', 7 * farScale, farBank);
  trail(ctx, '#2c5553', 12 * nearScale, nearBank);
  trail(ctx, '#789465', 6 * nearScale, nearBank);
  for (let i = -span * 3; i < span * 3; i += low ? 3 : 1) {
    const k = i * 13 + gate.at;
    const lane = (i + grain(k)) / 3;
    if (Math.abs(lane - gate.lane) < .73 || grain(k + 3) < .29) continue;
    const banks = riverBanks(gate, lane);
    const at = i % 2 ? banks.near : banks.far;
    const [x, y] = project(at, lane);
    if (x < -100 || x > GAME_WIDTH + 100) continue;
    const r = scale(at) * (6 + grain(k + 2) * 14);
    oval(ctx, '#163f4b70', x, y + r * .2, r * 1.6, r * .41);
    oval(ctx, '#687e78', x, y - r * .15, r, r * .59, -.15);
    oval(ctx, '#a3b6a5', x - r * .09, y - r * .36, r * .87, r * .39, -.16);
    oval(ctx, '#e4dfba99', x - r * .24, y - r * .52, r * .53, r * .16, -.18);
    if (Math.abs(lane) < 1.84 || grain(k + 9) < .4) continue;
    oval(ctx, '#506940', x + r, y, r * 1.27, r * .36);
    for (let j = -2; j <= 2; j++) {
      oval(ctx, j % 2 ? '#658852' : '#98ab62', x + r * (.8 + j * .34), y - r * .77,
        r * .16, r * (.63 + .83 * grain(k + j)), j * .49);
    }
  }
}
