import assert from 'node:assert/strict';
import test from 'node:test';
import { carrotVariety } from '../src/game/art/carrotVarieties';
import { CarrotRound, ROUND_TIMINGS } from '../src/game/systems/CarrotRound';

const bend = { bending: true, standing: false };
const stand = { bending: false, standing: true };
const idle = { bending: false, standing: false };
const conflict = { bending: true, standing: true };

function reachSuccess(round: CarrotRound): void {
  round.update(ROUND_TIMINGS.bendMs, bend);
  round.update(ROUND_TIMINGS.returnMs, stand);
}

test('requires both full holds then celebration completion before awarding a carrot', () => {
  const round = new CarrotRound();
  round.update(649, bend);
  assert.equal(round.state, 'BENDING');
  assert.equal(round.score, 0);
  assert.ok(round.progress < 1);
  round.update(1, bend);
  assert.equal(round.state, 'GRABBED');
  round.update(499, stand);
  assert.equal(round.state, 'RETURNING');
  assert.equal(round.score, 0);
  round.update(1, stand);
  assert.equal(round.state, 'SUCCESS');
  assert.equal(round.score, 0);
  assert.equal(round.completeCelebration(), true);
  assert.equal(round.score, 1);
});

test('a premature release discards the bend hold and permits a fresh retry', () => {
  const round = new CarrotRound();
  round.update(500, bend);
  round.update(100, idle);
  assert.equal(round.state, 'READY');
  assert.equal(round.progress, 0);
  round.update(150, bend);
  assert.equal(round.state, 'BENDING');
  assert.equal(round.score, 0);
  round.update(500, bend);
  assert.equal(round.state, 'GRABBED');
});

test('contradictory input cannot advance either hold or earn points', () => {
  const round = new CarrotRound();
  round.update(10_000, conflict);
  assert.equal(round.state, 'READY');
  round.update(400, bend);
  round.update(1000, conflict);
  assert.equal(round.state, 'READY');
  round.update(650, bend);
  round.update(10_000, conflict);
  assert.equal(round.state, 'GRABBED');
  assert.equal(round.score, 0);
  round.update(400, stand);
  round.update(1000, conflict);
  assert.equal(round.state, 'GRABBED');
  assert.equal(round.score, 0);
});

test('a grabbed carrot persists without a separate hold deadline', () => {
  const round = new CarrotRound();
  round.update(650, bend);
  round.update(60_000, idle);
  round.update(60_000, bend);
  assert.equal(round.state, 'GRABBED');
  assert.equal(round.score, 0);
  round.update(500, stand);
  assert.equal(round.state, 'SUCCESS');
  assert.equal(round.score, 0);
  round.completeCelebration();
  assert.equal(round.score, 1);
});

test('interrupted return requires a new full stand hold but preserves the carrot', () => {
  const round = new CarrotRound();
  round.update(650, bend);
  round.update(400, stand);
  round.update(20, idle);
  assert.equal(round.state, 'GRABBED');
  round.update(100, stand);
  assert.equal(round.state, 'RETURNING');
  assert.equal(round.score, 0);
  round.update(400, stand);
  assert.equal(round.state, 'SUCCESS');
  assert.equal(round.score, 0);
  round.completeCelebration();
  assert.equal(round.score, 1);
});

test('gesture updates cannot complete a basket transfer', () => {
  const round = new CarrotRound();
  reachSuccess(round);
  for (const input of [stand, bend, idle, conflict]) {
    round.update(60_000, input);
    assert.equal(round.state, 'SUCCESS');
    assert.equal(round.score, 0);
  }
  assert.equal(round.state, 'SUCCESS');
  assert.equal(round.completeCelebration(), true);
  assert.equal(round.state, 'NEXT_ROUND');
  assert.equal(round.score, 1);
  assert.equal(round.completeCelebration(), false);
  assert.equal(round.score, 1);
  round.update(16, idle);
  assert.equal(round.state, 'READY');
  assert.equal(round.completeCelebration(), false);
  round.update(5000, stand);
  assert.equal(round.score, 1);
});

test('premature completion callbacks cannot award a carrot or advance input states', () => {
  const round = new CarrotRound();
  for (const [elapsed, input, state] of [
    [0, idle, 'READY'],
    [300, bend, 'BENDING'],
    [350, bend, 'GRABBED'],
    [250, stand, 'RETURNING'],
  ] as const) {
    round.update(elapsed, input);
    assert.equal(round.state, state);
    assert.equal(round.completeCelebration(), false);
    assert.equal(round.state, state);
    assert.equal(round.score, 0);
  }
});

for (const seconds of [60, 90, 120] as const) {
  test(`${seconds}s harvest ends at the deadline and resets for replay`, () => {
    const round = new CarrotRound(seconds);
    assert.equal(round.remainingMs, seconds * 1000);
    round.advanceTime(seconds * 1000 - 1);
    assert.equal(round.state, 'READY');
    assert.equal(round.remainingMs, 1);
    round.advanceTime(1);
    assert.equal(round.state, 'COMPLETE');
    assert.equal(round.score, 0);
    round.reset();
    assert.equal(round.remainingMs, seconds * 1000);
    assert.equal(round.state, 'READY');
    reachSuccess(round);
    assert.equal(round.completeCelebration(), true);
    assert.equal(round.score, 1);
  });
}

test('expiry cancels incomplete actions and locks the last basket score', () => {
  for (const state of ['NEXT_ROUND', 'READY', 'BENDING', 'GRABBED', 'RETURNING', 'SUCCESS']) {
    const round = new CarrotRound();
    reachSuccess(round);
    round.completeCelebration();
    for (const [elapsed, input] of [[16, idle], [100, bend], [650, bend], [100, stand], [500, stand]] as const) {
      if (round.state === state) break;
      round.update(elapsed, input);
    }
    assert.equal(round.state, state);
    round.advanceTime(round.remainingMs + 10);
    reachSuccess(round);
    round.advanceTime(1000);
    assert.equal(round.completeCelebration(), false);
    assert.equal(round.state, 'COMPLETE');
    assert.equal(round.remainingMs, 0);
    assert.equal(round.score, 1);
    round.reset();
    assert.equal(round.score, 0);
    assert.equal(round.progress, 0);
    assert.equal(round.remainingMs, 120000);
  }
});

test('invalid delta values never corrupt hold progress', () => {
  const round = new CarrotRound();
  for (const delta of [-100, Number.NaN, Number.POSITIVE_INFINITY]) round.advanceTime(delta);
  assert.equal(round.remainingMs, round.durationMs);
  round.update(-100, bend);
  round.update(Number.NaN, bend);
  round.update(Number.POSITIVE_INFINITY, bend);
  assert.equal(round.progress, 0);
  assert.equal(round.score, 0);
});

test('sixteen basket arrivals score once each over two full cycles of varieties', () => {
  const round = new CarrotRound();
  const plants = Array.from({ length: 8 }, (_, index) => carrotVariety(index));
  assert.equal(new Set(plants.map(plant => plant.face)).size, 8);
  assert.equal(new Set(plants.map(plant => plant.scale)).size, 8);
  assert.equal(new Set(plants.map(plant => plant.color)).size, 8);
  for (let index = 0; index < 16; index++) {
    assert.deepEqual(carrotVariety(index), plants[index % 8]);
    assert.equal(carrotVariety(index).color === 0xffcd32, index % 8 === 7);
    reachSuccess(round);
    round.advanceTime(3000);
    assert.equal(round.score, index);
    assert.equal(round.completeCelebration(), true);
    assert.equal(round.completeCelebration(), false);
    round.update(16, idle);
    assert.equal(round.state, 'READY');
  }
  assert.equal(round.score, 16);
  assert.equal(round.remainingMs, 72000);
});
