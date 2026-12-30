import test from 'node:test';
import assert from 'node:assert/strict';
import { initPhysics, Sim } from '../src/sim/sim.js';
import { Match } from '../src/sim/match.js';
import { emptyInput } from '../src/sim/input.js';
import * as C from '../src/sim/constants.js';
import * as A from '../src/sim/arenaData.js';

await initPhysics();

const idle = () => [0, 1, 2, 3].map(emptyInput);
const run = (sim, ticks, inputFn) => {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const inputs = idle();
    inputFn?.(inputs, i);
    events.push(...sim.step(inputs));
  }
  return events;
};
const place = (sim, id, x, z, yaw = 0, y = C.HALF + 0.02) => {
  const f = sim.fighters[id];
  f.body.setTranslation({ x, y, z }, true);
  f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  f.yaw = yaw;
  return f;
};
/** Clear stage: no props, bystanders parked far apart. */
const stage = (seed = 1) => {
  const sim = new Sim({ seed });
  for (const p of sim.props) {
    p.gone = true;
    p.body.setEnabled(false);
  }
  place(sim, 2, -9, -2);
  place(sim, 3, 9, -2);
  return sim;
};

test('same seed and inputs give the same result', () => {
  const play = () => {
    const match = new Match({ seed: 42, players: [0, 1, 2, 3].map(() => ({ bot: true, difficulty: 'normal' })) });
    for (let i = 0; i < 900; i++) match.step();
    return match.sim.hash();
  };
  assert.equal(play(), play());
});

test('grab lands from any reasonable range and angle', () => {
  let ok = 0;
  let total = 0;
  for (const dist of [0.9, 1.1, 1.3, 1.5, 1.7]) {
    for (const off of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const sim = stage();
      place(sim, 0, 0, 0, 0);
      place(sim, 1, Math.sin(off) * dist, Math.cos(off) * dist, Math.PI);
      run(sim, 2);
      run(sim, 3, (i) => (i[0].grab = true));
      total++;
      if (sim.fighters[0].holding?.id === 1) ok++;
      sim.free();
    }
  }
  assert.equal(ok, total, `grabbed ${ok}/${total}`);
});

test('throw sends the victim the way you push, further with charge', () => {
  const flight = (hold) => {
    const sim = stage();
    place(sim, 0, -2, 0, Math.PI / 2);
    place(sim, 1, -0.9, 0, -Math.PI / 2);
    run(sim, 2);
    run(sim, hold, (i) => (i[0].grab = true));
    run(sim, 1, (i) => (i[0].mx = 1));
    const start = sim.fighters[1].body.translation().x;
    run(sim, 90);
    const end = sim.fighters[1].body.translation().x;
    sim.free();
    return end - start;
  };
  const tap = flight(4);
  const charged = flight(65);
  assert.ok(tap > 1.5, `tap throw moved ${tap}`);
  assert.ok(charged > tap + 1, `charged ${charged} vs tap ${tap}`);
});

test('throwing someone off the roof eliminates them and credits the KO', () => {
  const sim = stage();
  place(sim, 0, 8.6, 0, Math.PI / 2);
  place(sim, 1, 9.7, 0, -Math.PI / 2);
  run(sim, 2);
  run(sim, 50, (i) => (i[0].grab = true));
  const events = run(sim, 200, (i) => (i[0].mx = i[0].mx || 0));
  assert.ok(events.some((e) => e.type === 'out' && e.id === 1), 'victim is out');
  assert.equal(sim.fighters[0].stats.kos, 1);
  assert.equal(sim.fighters[0].stats.throws, 1);
  assert.equal(sim.fighters[0].state, 'normal');
});

test('enough punches knock someone out for three seconds, then they wake', () => {
  const sim = stage();
  // Start near the back so six punches of knockback don't carry anyone off the front.
  place(sim, 0, 0, -5.8, 0);
  place(sim, 1, 0, -4.7, Math.PI);
  let koAt = null;
  let wokeAt = null;
  for (let t = 0; t < 900 && wokeAt === null; t++) {
    const events = run(sim, 1, (i) => {
      if (koAt !== null) return;
      // Chase and alternate fists.
      const a = sim.fighters[0].body.translation();
      const b = sim.fighters[1].body.translation();
      if (Math.hypot(b.x - a.x, b.z - a.z) > 1.2) {
        i[0].mx = Math.sign(b.x - a.x) * Math.min(1, Math.abs(b.x - a.x));
        i[0].mz = Math.sign(b.z - a.z) * Math.min(1, Math.abs(b.z - a.z));
      }
      i[0].punchL = t % 24 === 0;
      i[0].punchR = t % 24 === 12;
    });
    if (events.some((e) => e.type === 'ko' && e.id === 1)) koAt = sim.time;
    if (events.some((e) => e.type === 'wake' && e.id === 1)) wokeAt = sim.time;
  }
  assert.ok(koAt !== null, 'got knocked out');
  assert.ok(Math.abs(wokeAt - koAt - C.DAZE.koTime) < 0.1, `woke after ${wokeAt - koAt}s`);
});

test('a held fighter can wiggle free', () => {
  const sim = stage();
  place(sim, 0, 0, 0, 0);
  place(sim, 1, 0, 1.1, Math.PI);
  run(sim, 2);
  const events = run(sim, 180, (i, t) => {
    i[0].grab = true;
    i[1].mx = Math.floor(t / 8) % 2 ? 1 : -1;
  });
  assert.ok(events.some((e) => e.type === 'escape' && e.id === 1));
});

for (const [name, key] of [['punching the grabber', 'punchL'], ['headbutting', 'headbutt']]) {
  test(`${name} breaks you free`, () => {
    const sim = stage();
    place(sim, 0, 0, 0, 0);
    place(sim, 1, 0, 1.1, Math.PI);
    run(sim, 2);
    run(sim, 6, (i) => (i[0].grab = true));
    assert.equal(sim.fighters[1].heldBy, 0);
    const events = run(sim, 100, (i, t) => {
      i[0].grab = true;
      i[1][key] = t % 30 === 0;
    });
    assert.ok(events.some((e) => e.type === 'escape' && e.id === 1) || events.some((e) => e.type === 'headbutt' && e.id === 1));
    assert.equal(sim.fighters[1].heldBy, null);
  });
}

test('E climbs onto another wobbler, jump leaps off', () => {
  const sim = stage();
  const me = place(sim, 0, 0, 0, 0);
  place(sim, 1, 0, 1.1, Math.PI);
  run(sim, 2);
  run(sim, 30, (i) => (i[0].climb = true));
  assert.equal(me.state, 'ride');
  assert.ok(me.body.translation().y > 2, `riding at y=${me.body.translation().y}`);
  run(sim, 1, (i) => (i[0].jump = true));
  assert.equal(me.state, 'normal');
});

test('the seesaw plank tilts under a wobbler', () => {
  const sim = stage();
  place(sim, 0, A.PLANK.x + 1.6, A.PLANK.z, 0, 1.6);
  run(sim, 60);
  assert.ok(Math.abs(sim.plank.rotation().z) > 0.05, `tilt ${sim.plank.rotation().z}`);
});

const climbCases = {
  'roof edge from outside': { at: [11.55, 1], face: -Math.PI / 2, y: -0.2, push: [-1, 0], lands: 0 },
  'scaffold from the ground': { at: [-9, -3.85], face: Math.PI, jump: true, push: [0, -1], lands: A.SCAFFOLD.y },
  'elevator shaft edge': { at: [4.05, -1.45], face: 0, y: -0.2, push: [0, 1], lands: 0 },
};
for (const [name, c] of Object.entries(climbCases)) {
  test(`climb: ${name}`, () => {
    const sim = stage();
    const f = place(sim, 0, c.at[0], c.at[1], c.face, c.y ?? C.HALF + 0.02);
    f.assist = false;
    run(sim, 1, (i) => (i[0].jump = !!c.jump));
    let t = 0;
    while (f.state !== 'hang' && t++ < 40) run(sim, 1, (i) => (i[0].grab = true));
    assert.equal(f.state, 'hang', 'caught the edge');
    // Push towards the edge until back on your feet, then let go of the stick.
    for (let n = 0; n < 80 && f.state !== 'normal'; n++) {
      run(sim, 1, (i) => {
        i[0].grab = true;
        i[0].mx = c.push[0];
        i[0].mz = c.push[1];
      });
    }
    run(sim, 20);
    assert.equal(f.state, 'normal');
    assert.ok(Math.abs(f.body.translation().y - C.HALF - c.lands) < 0.5, `ended at y=${f.body.translation().y}`);
  });
}

test('jumping for the scaffold catches the ledge, not the barrel on top of it', () => {
  const sim = new Sim({ seed: 1 });
  const f = place(sim, 0, -9, -3.8, Math.PI);
  run(sim, 2, (i) => (i[0].jump = true));
  run(sim, 30, (i) => (i[0].grab = true));
  assert.equal(f.holding, null);
  assert.equal(f.state, 'hang');
});

test('climb: jump onto the swinging crane crate', () => {
  const sim = stage();
  const crate = sim.crate;
  const f = place(sim, 0, crate.x - A.CRATE.hx - 0.5, crate.z, Math.PI / 2);
  run(sim, 1, (i) => (i[0].jump = true));
  let t = 0;
  while (f.state !== 'hang' && t++ < 40) run(sim, 1, (i) => (i[0].grab = true));
  assert.equal(f.state, 'hang');
  for (let n = 0; n < 90 && f.state !== 'normal'; n++) {
    run(sim, 1, (i) => {
      i[0].grab = true;
      i[0].mx = 1;
    });
  }
  run(sim, 20);
  const p = f.body.translation();
  assert.ok(p.y - C.HALF > A.CRATE.top - 0.2, `on the crate, feet at ${p.y - C.HALF}`);
});

test('hanging drains stamina until you drop', () => {
  const sim = stage();
  const f = place(sim, 0, 11.55, 1, -Math.PI / 2, -0.2);
  run(sim, 5, (i) => (i[0].grab = true));
  assert.equal(f.state, 'hang');
  const events = run(sim, 60 * 8, (i) => (i[0].grab = true));
  assert.ok(events.some((e) => e.type === 'out' && e.id === 0), 'fell after stamina ran out');
});

test('auto-grab assist catches a fighter walking off the roof', () => {
  const sim = stage();
  const f = place(sim, 0, 10.6, 0, Math.PI / 2);
  run(sim, 25, (i) => (i[0].mx = 1));
  run(sim, 30);
  assert.equal(f.state, 'hang');
});

test('cement mixer eliminates', () => {
  const sim = stage();
  place(sim, 0, A.MIXER.x, A.MIXER.z, 0, 3);
  const events = run(sim, 60);
  assert.ok(events.some((e) => e.type === 'out' && e.cause === 'cement'));
});

test('elevator shaft eliminates', () => {
  const sim = stage();
  place(sim, 0, 4.05, -2.15, 0, 1.5);
  sim.fighters[0].assist = false;
  const events = run(sim, 90);
  assert.ok(events.some((e) => e.type === 'out' && e.cause === 'shaft'));
});

test('safety net bounces exactly once, then breaks', () => {
  const sim = stage();
  place(sim, 0, -12.6, 0, 0, 0.5);
  sim.fighters[0].assist = false;
  const first = run(sim, 40);
  assert.ok(first.some((e) => e.type === 'net'));
  assert.equal(sim.netIntact, false);
  place(sim, 0, -12.6, 0, 0, 0.5);
  const second = run(sim, 120);
  assert.ok(!second.some((e) => e.type === 'net'));
  assert.ok(second.some((e) => e.type === 'out'));
});

test('props can be picked up and thrown into someone', () => {
  const sim = stage();
  const brick = sim.props.find((p) => p.kind === 'brick');
  brick.gone = false;
  brick.body.setEnabled(true);
  brick.body.setTranslation({ x: 0, y: 0.15, z: 0.9 }, true);
  place(sim, 0, 0, 0, 0);
  place(sim, 1, 0, 4.5, Math.PI);
  run(sim, 2);
  run(sim, 30, (i) => (i[0].grab = true));
  assert.equal(sim.fighters[0].holding?.kind, 'prop');
  const events = run(sim, 60);
  assert.ok(events.some((e) => e.type === 'thunk' && e.target === 1));
});

test('carrying something never pushes the carrier around', () => {
  for (const kind of ['barrel', 'plank', 'toolbox', 'fighter']) {
    const sim = stage();
    const f = place(sim, 0, -2, -1, 0);
    if (kind === 'fighter') place(sim, 1, -2, 0.1, Math.PI);
    else {
      const prop = sim.props.find((p) => p.kind === kind);
      prop.gone = false;
      prop.body.setEnabled(true);
      prop.body.setTranslation({ x: -2, y: 0.5, z: 0.1 }, true);
      place(sim, 1, 9, 3);
    }
    run(sim, 2);
    const start = { ...f.body.translation() };
    run(sim, 60, (i) => (i[0].grab = true));
    assert.ok(f.holding, `still holding the ${kind}`);
    const end = f.body.translation();
    assert.ok(Math.hypot(end.x - start.x, end.z - start.z) < 0.25, `${kind} shoved the carrier`);
    sim.free();
  }
});

test('when the timer runs out the fighter closest to the centre wins', () => {
  const match = new Match({ seed: 3, players: [0, 1, 2, 3].map(() => ({ bot: false })) });
  for (let i = 0; i < 200; i++) match.step();
  place(match.sim, 2, 0, 0.5);
  match.roundTime = C.ROUND.time - 0.05;
  for (let i = 0; i < 10; i++) match.step();
  assert.equal(match.phase, 'roundEnd');
  assert.equal(match.winner, 2);
});

test('bot matches finish with a champion', () => {
  for (const seed of [1, 2, 3]) {
    const match = new Match({ seed, players: [0, 1, 2, 3].map(() => ({ bot: true, difficulty: 'normal' })) });
    let n = 0;
    while (match.phase !== 'matchEnd' && n++ < 60 * 60 * 10) match.step();
    assert.equal(match.phase, 'matchEnd');
    assert.ok(match.history.length <= C.ROUND.maxRounds);
    assert.ok(Math.max(...match.wins) <= C.ROUND.winsNeeded);
    assert.equal(match.wins[match.champion()], Math.max(...match.wins));
  }
});
