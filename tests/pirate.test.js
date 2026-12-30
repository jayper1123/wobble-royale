// Pirate Ship rules, run headless.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initPhysics, Sim } from '../src/sim/sim.js';
import { Match } from '../src/sim/match.js';
import { emptyInput } from '../src/sim/input.js';
import * as C from '../src/sim/constants.js';
import * as P from '../src/sim/pirateData.js';

await initPhysics();

const STAND = C.HALF + 0.02;
const quiet = (sim) => {
  for (const k of ['surge', 'gust', 'wave', 'cannon']) sim.m[k].next = 999;
};
/** A calm ship: no props and nothing scheduled, so each test triggers what it wants. */
const stage = (assist = true) => {
  const sim = new Sim({ seed: 1, map: 'pirate', assist: [assist, assist, assist, assist] });
  for (const p of sim.props) {
    p.gone = true;
    p.body.setEnabled(false);
  }
  quiet(sim);
  return sim;
};
const place = (sim, id, x, z, y = STAND, yaw = 0) => {
  const f = sim.fighters[id];
  f.body.setTranslation({ x, y, z }, true);
  f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  f.yaw = yaw;
  return f;
};
const run = (sim, ticks, inputFn) => {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const inputs = [0, 1, 2, 3].map(emptyInput);
    inputFn?.(inputs, i);
    events.push(...sim.step(inputs));
  }
  return events;
};
const x = (f) => f.body.translation().x;
const z = (f) => f.body.translation().z;

test('a big roll slides a wobbler downhill', () => {
  const sim = stage();
  const f = place(sim, 0, 0, 2);
  sim.m.surge.next = 0;
  const events = run(sim, 1);
  const { dir } = events.find((e) => e.type === 'surge');
  run(sim, 60 * (P.TILT.warn + 2.6));
  assert.equal(Math.sign(sim.m.tilt), dir);
  assert.ok(-x(f) * dir > 1.5, `slid ${x(f)} with tilt ${dir}`);
  sim.free();
});

test('the cannon warns, then hits only what is in its lane', () => {
  const sim = stage();
  sim.m.cannon.next = 0;
  run(sim, 1);
  sim.m.cannon.x = 2;
  const hit = place(sim, 0, 2, 1);
  const safe = place(sim, 1, 5.5, 1);
  const events = run(sim, 60 * P.CANNON.warn - 5);
  assert.ok(!events.some((e) => e.type === 'blasted'), 'nothing flies during the warning');
  events.push(...run(sim, 80));
  assert.deepEqual(events.filter((e) => e.type === 'blasted').map((e) => e.id), [0]);
  assert.ok(z(hit) > 2.5 || hit.state === 'out', 'sent across the deck');
  assert.equal(safe.state, 'normal');
  assert.ok(P.CANNON.warn >= 2);
  sim.free();
});

test('a wave shoves and soaks whoever it reaches', () => {
  const sim = stage();
  sim.m.wave.next = 0;
  run(sim, 1);
  Object.assign(sim.m.wave, { x: -4, side: 1 });
  const wet = place(sim, 0, -4, 2);
  const dry = place(sim, 1, 6, 2);
  const events = run(sim, 60 * P.WAVE.warn + 20);
  assert.ok(events.some((e) => e.type === 'wave' && e.stage === 'crash'));
  assert.ok(wet.slipUntil > sim.time);
  assert.ok(!(dry.slipUntil > sim.time));
  assert.ok(z(wet) < 0.6, `shoved to ${z(wet)}`);
  sim.free();
});

test('a gust pushes the way the warning said', () => {
  const sim = stage();
  sim.m.gust.next = 0;
  const [{ dir }] = run(sim, 1).filter((e) => e.type === 'gust');
  const f = place(sim, 0, 0, 2);
  run(sim, 60 * (P.GUST.warn + P.GUST.length));
  assert.ok(x(f) * dir > 1.5, `pushed to ${x(f)}, wind ${dir}`);
  sim.free();
});

test('going over the side ends in the sea; the plank holds you', () => {
  const sim = stage(false);
  const onPlank = place(sim, 0, -3.6, 7.5);
  const over = place(sim, 1, 3, 6.2);
  const events = run(sim, 120);
  assert.equal(over.state, 'out');
  assert.equal(events.find((e) => e.type === 'out').cause, 'sharks');
  assert.notEqual(onPlank.state, 'out');
  sim.free();
});

test('the rope ladder leads up to the crow’s nest', () => {
  const sim = stage();
  const l = P.LADDERS[0];
  const f = place(sim, 0, l.x, l.z + 0.5, STAND, Math.PI);
  run(sim, 5);
  run(sim, 2, (inputs) => (inputs[0].climb = true));
  assert.equal(f.state, 'ladder');
  run(sim, 150, (inputs) => (inputs[0].mz = f.state === 'ladder' ? -1 : 0));
  assert.ok(f.body.translation().y > P.NEST.y + 0.6, `at ${f.body.translation().y}`);
  assert.equal(f.state, 'normal');
  sim.free();
});

test('bot matches on the ship finish, and somebody climbs the mast', () => {
  let mast = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const match = new Match({ map: 'pirate', seed, players: [0, 1, 2, 3].map(() => ({ bot: true, difficulty: 'normal' })) });
    let n = 0;
    while (match.phase !== 'matchEnd' && n++ < 60 * 60 * 10) {
      for (const e of match.step()) if (e.type === 'ledge' && e.kind === 'ladder') mast++;
    }
    assert.equal(match.phase, 'matchEnd');
    assert.equal(match.wins[match.champion()], Math.max(...match.wins));
  }
  assert.ok(mast > 0, 'nobody went up the ropes');
});
