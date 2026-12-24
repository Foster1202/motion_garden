import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crossingLane, riverBanks } from '../src/game/home/HomeRiver';
import { RabbitHomeRound } from '../src/game/home/RabbitHomeRound';

test('both rivers stay wide and leave a dry path between crossings, even on the short route', () => {
  for (const end of [60, 120, 180] as const) {
    const { gates } = new RabbitHomeRound(end);
    for (let i = -320; i <= 320; i++) {
      const lane = i / 10;
      const [first, second] = gates.map(gate => riverBanks(gate, lane));
      assert.ok(first.far < second.near);
      for (const gate of gates) {
        const { near, far } = riverBanks(gate, lane);
        assert.ok(far - near > 4);
        assert.ok(far < gate.at + 7);
        if (Math.abs(lane) <= 1) assert.ok(near > gate.at - 1 && near < gate.at);
      }
    }
  }
});

test('an early lane change stays on the deck and finishes on dry land before the next gate', () => {
  const { gates } = new RabbitHomeRound(60);
  for (const gate of gates) {
    const { far } = riverBanks(gate, gate.lane);
    const opposite = -gate.lane;
    let previous: number = gate.lane;
    for (let at = gate.at; at <= gate.at + 8; at += .125) {
      const lane = crossingLane(gate, at, opposite);
      if (at <= far) assert.ok(Math.abs(lane - gate.lane) < .25);
      assert.ok(Math.abs(lane - opposite) <= Math.abs(previous - opposite));
      assert.ok(Math.abs(lane - previous) < .26);
      previous = lane;
    }
    assert.equal(previous, opposite);
  }
});
