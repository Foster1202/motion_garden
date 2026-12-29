import assert from 'node:assert/strict';
import test from 'node:test';
import { RabbitHomeMusic } from '../src/game/home/RabbitHomeMusic';
import { RabbitHomeRound, type HomeStep } from '../src/game/home/RabbitHomeRound';

const normal = { lantern: false, crossing: false, arrived: false, newStage: false } as const;

function musicFixture() {
  const played: string[] = [];
  const layers: [string, number][] = [];
  const music = new RabbitHomeMusic({
    registerBgm: async () => {},
    registerMusicCue: async () => {},
    playBgm: id => played.push(id),
    playMusicCue: id => played.push(id),
    setBgmLayer: (id, level) => layers.push([id, level]),
  });
  return { music, played, layers };
}

test('the walking layer requires three timely steps, and idle releases it once', () => {
  const { music, layers } = musicFixture();
  music.step(normal, 0);
  music.step(normal, 0);
  music.update(1600);
  music.step(normal, 0);
  music.step(normal, 0);
  assert.deepEqual(layers, []);
  music.step(normal, 0);
  music.step(normal, 0);
  music.update(1599);
  assert.deepEqual(layers, [['steps', 1]]);
  music.update(1600);
  music.update(3200);
  assert.deepEqual(layers, [['steps', 1], ['steps', 0]]);
});

test('existing route events cue four lights, two bridges, distinct stage layers and one coda', () => {
  const { music, played, layers } = musicFixture();
  const round = new RabbitHomeRound();
  for (let index = 1; index <= 120; index++) {
    round.advanceTime(300);
    music.update(round.sinceStepMs);
    if (round.nextGate?.at === index) round.selectLane(round.nextGate.lane);
    const step: HomeStep | null = round.takeStep(index % 2 ? 'left' : 'right');
    assert.ok(step);
    music.step(step, round.stageIndex);
  }
  assert.deepEqual(played, [
    'starlit-journey', 'starlit-lantern', 'starlit-lantern', 'starlit-bridge',
    'starlit-bridge', 'starlit-lantern', 'starlit-lantern', 'starlit-arrival',
  ]);
  assert.deepEqual(layers, [['steps', 1], ['brook', 1], ['home', 0], ['brook', 0], ['home', 1]]);
});
