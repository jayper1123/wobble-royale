// Moving Train rules, run headless.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initPhysics, Sim } from '../src/sim/sim.js';
import { Match } from '../src/sim/match.js';
import { emptyInput } from '../src/sim/input.js';
import * as C from '../src/sim/constants.js';
import * as T from '../src/sim/trainData.js';

await initPhysics();

/** A quiet train: no props and nothing scheduled, so each test triggers what it wants. */
const stage = (assist = true) => {
  const sim = new Sim({ seed: 1, map: 'train', assist: [assist, assist, assist, assist] });
  for (const p of sim.props) {
    p.gone = true;
    p.body.setEnabled(false);
  }
  Object.assign(sim.m, { nextTunnel: 999, nextTurn: 999, nextBridge: 999 });
  return sim;
};
const place = (sim, id, x, z, y = C.HALF + 0.02, yaw = 0) => {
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

test('the wind carries a wobbler who stands around towards the back', () => {
  const sim = stage();
  const f = place(sim, 0, -8, 0);
  run(sim, 180);
  const moved = -8 - f.body.translation().x;
  assert.ok(moved > 0.6 && moved < 2.5, `drifted ${moved}`);
  sim.free();
});

test('falling into the gap between cars eliminates', () => {
  const sim = stage(false);
  const f = place(sim, 0, -4.7, 0);
  const events = run(sim, 90);
  assert.equal(f.state, 'out');
  assert.equal(events.find((e) => e.type === 'out' && e.id === 0).cause, 'tracks');
  sim.free();
});

test('a jump clears the gap, and an edge can be caught and climbed', () => {
  const sim = stage();
  const f = place(sim, 0, -7.2, 0);
  run(sim, 100, (inputs, i) => {
    inputs[0].mx = 1;
    inputs[0].jump = i >= 14 && i < 18;
  });
  assert.ok(f.body.translation().x > T.CARGO.x0, `landed at ${f.body.translation().x}`);
  assert.notEqual(f.state, 'out');
  // Off the side of the passenger car: assist grabs the edge, then push back up.
  place(sim, 1, -9, T.CAR_Z + 0.45, 0.4, Math.PI);
  run(sim, 30);
  assert.equal(sim.fighters[1].state, 'hang');
  run(sim, 60, (inputs) => (inputs[1].mz = -1));
  assert.equal(sim.fighters[1].stats.climbs, 1);
  assert.ok(sim.fighters[1].body.translation().y > 0.6);
  sim.free();
});

test('a tunnel sweeps whoever stands tall, and only them', () => {
  const sim = stage();
  const standing = place(sim, 0, -7, 0);
  const ducking = place(sim, 1, -11, 1.5);
  const low = place(sim, 2, 0, 0, T.WELL.y + C.HALF + 0.02);
  const hanging = place(sim, 3, 9, T.CAR_Z + 0.45, 0.4, Math.PI);
  run(sim, 30);
  assert.equal(hanging.state, 'hang');
  sim.m.nextTunnel = 0;
  const keys = (inputs) => {
    inputs[1].grab = true; // hold on to the floor
    inputs[3].grab = true; // and to the edge
    hanging.stamina = 1;
    // Keep the wind from walking the test subjects off their marks.
    inputs[0].mx = standing.state === 'normal' ? 0.07 : 0;
  };
  const events = run(sim, 60 * 4, keys); // the warning, and the arch on its way
  assert.equal(ducking.state, 'duck');
  events.push(...run(sim, 90, keys));
  assert.deepEqual(events.filter((e) => e.type === 'swept').map((e) => e.id), [0], 'swept once, and nobody else');
  assert.notEqual(low.state, 'out');
  assert.deepEqual(events.filter((e) => e.type === 'tunnel').map((e) => e.stage), ['warn', 'pass']);
  assert.ok(events.findIndex((e) => e.type === 'tunnel') < events.findIndex((e) => e.type === 'swept'));
  // Once it has gone by you are back on your feet.
  assert.equal(ducking.state, 'normal');
  sim.free();
});

test('the warning lasts long enough to react', () => {
  assert.ok(T.TUNNEL.warn >= 2.5);
});

test('grab still grabs when no tunnel is coming', () => {
  const sim = stage();
  place(sim, 0, -9, 0, C.HALF + 0.02, Math.PI / 2);
  place(sim, 1, -8, 0, C.HALF + 0.02, -Math.PI / 2);
  run(sim, 20, (inputs) => (inputs[0].grab = true));
  assert.deepEqual(sim.fighters[0].holding, { kind: 'fighter', id: 1 });
  sim.free();
});

test('on a bridge the handrails fold away, then come back', () => {
  const sim = stage();
  assert.equal(sim.m.railsUp, true);
  sim.m.nextBridge = 0;
  run(sim, 60 * (T.BRIDGE.warn + 1));
  assert.equal(sim.m.railsUp, false);
  assert.ok(sim.m.rails.every((c) => !c.isEnabled()));
  run(sim, 60 * T.BRIDGE.length);
  assert.equal(sim.m.railsUp, true);
  sim.free();
});

test('turns slide the cargo sideways', () => {
  const sim = new Sim({ seed: 1, map: 'train' });
  Object.assign(sim.m, { nextTunnel: 999, nextTurn: 999, nextBridge: 999 });
  run(sim, 60);
  const crate = sim.props.find((p) => p.kind === 'crate');
  const z = crate.body.translation().z;
  sim.m.nextTurn = 0;
  run(sim, 150);
  assert.ok(Math.abs(crate.body.translation().z - z) > 0.4, `slid ${crate.body.translation().z - z}`);
  sim.free();
});

test('bot matches on the train finish, and bots cross between cars', () => {
  let crossings = 0;
  for (const seed of [1, 2, 3, 4]) {
    const match = new Match({ map: 'train', seed, players: [0, 1, 2, 3].map(() => ({ bot: true, difficulty: 'normal' })) });
    let n = 0;
    const car = [];
    while (match.phase !== 'matchEnd' && n++ < 60 * 60 * 10) {
      match.step();
      for (const f of match.sim.fighters) {
        if (f.state !== 'normal' || !f.grounded) continue;
        const now = T.carAt(f.body.translation().x);
        if (car[f.id] !== undefined && car[f.id] !== now) crossings++;
        car[f.id] = now;
      }
    }
    assert.equal(match.phase, 'matchEnd');
    assert.equal(match.wins[match.champion()], Math.max(...match.wins));
  }
  assert.ok(crossings > 5, `${crossings} crossings`);
});
