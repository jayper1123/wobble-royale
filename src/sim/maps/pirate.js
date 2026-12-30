// Pirate Ship: a rolling deck, wind gusts off the sail, waves over the side and a
// cannon that fires across the deck. All of it is scheduled and judged here.
import RAPIER from '@dimforge/rapier3d-compat';
import * as C from '../constants.js';
import * as P from '../pirateData.js';
import { ALL, G_STATIC, groups, fixedBox } from '../physics.js';
import { releaseHold, leaveClimb, knockOut } from '../fighter.js';
import { makeRng } from '../rng.js';

const { DT } = C;

export const IDLE = 0;
export const WARN = 1;
export const ACT = 2;

const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** idle -> warn -> act -> idle. Returns the phase just entered, or 0. */
function cycle(sim, e, cfg, lasts) {
  if (e.phase === IDLE) {
    if (sim.time < e.next) return 0;
    e.phase = WARN;
    e.t = 0;
    e.n++;
    return WARN;
  }
  e.t += DT;
  if (e.phase === WARN && e.t >= cfg.warn) {
    e.phase = ACT;
    e.t = 0;
    return ACT;
  }
  if (e.phase === ACT && e.t >= lasts) {
    e.phase = IDLE;
    e.next = sim.time + sim.m.rng.range(...cfg.every);
  }
  return 0;
}

const flightTime = (P.CANNON.reach - P.CANNON.z) / P.CANNON.speed;

/** Knock someone off their feet, whatever they were doing. */
function launch(sim, f, vx, vy, vz, daze) {
  releaseHold(sim, f);
  if (f.heldBy !== null) releaseHold(sim, sim.fighters[f.heldBy]);
  leaveClimb(sim, f);
  f.punch = f.butt = f.emote = null;
  f.daze += daze;
  f.sinceHit = 0;
  if (f.daze >= C.DAZE.ko) knockOut(sim, f);
  else if (f.state !== 'ko') {
    f.state = 'thrown';
    f.t = 0;
    f.body.setEnabledRotations(true, true, true, true);
    f.body.setAngvel({ x: sim.rng.range(-5, 5), y: sim.rng.range(-3, 3), z: sim.rng.range(-6, 6) }, true);
  }
  f.body.setLinvel({ x: vx, y: vy, z: vz }, true);
}

function schedule(sim) {
  const m = sim.m;
  const { surge, gust, wave, cannon } = m;

  if (cycle(sim, surge, P.TILT, P.TILT.length) === WARN) {
    surge.dir = m.rng() < 0.5 ? -1 : 1;
    sim.emit('surge', { dir: surge.dir });
  }
  // A lazy roll all the time, plus the occasional big one.
  const swell = surge.phase === ACT ? Math.sin((surge.t / P.TILT.length) * Math.PI) * P.TILT.surge * surge.dir : 0;
  m.tilt = Math.sin((sim.time / P.TILT.period) * Math.PI * 2 + m.sway) * P.TILT.base + swell;

  const gusted = cycle(sim, gust, P.GUST, P.GUST.length);
  if (gusted === WARN) {
    gust.dir = m.rng() < 0.5 ? -1 : 1;
    sim.emit('gust', { stage: 'warn', dir: gust.dir });
  } else if (gusted === ACT) sim.emit('gust', { stage: 'blow', dir: gust.dir });

  const waved = cycle(sim, wave, P.WAVE, P.WAVE.length);
  if (waved === WARN) {
    wave.side = m.rng() < 0.5 ? -1 : 1;
    wave.x = m.rng.range(-6, 6);
    sim.emit('wave', { stage: 'warn', x: wave.x, y: 0, z: wave.side * P.DECK.z1 });
  } else if (waved === ACT) {
    sim.emit('wave', { stage: 'crash', x: wave.x, y: 0.3, z: wave.side * (P.DECK.z1 - 1) });
    crash(sim);
  }

  const fired = cycle(sim, cannon, P.CANNON, flightTime);
  if (fired === WARN) {
    // Aimed near somebody, so it matters; the warning gives them time to move.
    const alive = sim.alive();
    const target = alive.length ? m.rng.pick(alive).body.translation().x : 0;
    cannon.x = Math.max(-P.CANNON.lane, Math.min(P.CANNON.lane, target + m.rng.range(-0.8, 0.8)));
    cannon.hit.clear();
    sim.emit('cannon', { stage: 'warn', x: cannon.x, y: 0.5, z: P.CANNON.z });
  } else if (fired === ACT) sim.emit('cannon', { stage: 'fire', x: cannon.x, y: P.CANNON.y, z: P.CANNON.z });
}

/** The wave hits: everyone standing in it is shoved across the deck and left slipping. */
function crash(sim) {
  const { wave } = sim.m;
  for (const f of sim.fighters) {
    if (f.state === 'out' || !f.grounded || f.state === 'hang' || f.state === 'ladder') continue;
    const p = f.body.translation();
    if (Math.abs(p.x - wave.x) > P.WAVE.half || p.y > 2) continue;
    const v = f.body.linvel();
    f.slipUntil = sim.time + P.WAVE.slip;
    f.body.setLinvel({ x: v.x, y: Math.max(v.y, 1.5), z: v.z - wave.side * P.WAVE.shove }, true);
  }
  for (const pr of sim.props) {
    if (pr.gone || pr.heldBy !== null) continue;
    const p = pr.body.translation();
    if (Math.abs(p.x - wave.x) > P.WAVE.half || p.y > 2) continue;
    pr.body.setLinvel({ x: sim.rng.range(-1, 1), y: 2, z: -wave.side * 3.5 }, true);
  }
}

export const ballZ = (cannon) => P.CANNON.z + 0.6 + cannon.t * P.CANNON.speed;

function cannonball(sim) {
  const { cannon } = sim.m;
  if (cannon.phase !== ACT) return;
  const z = ballZ(cannon);
  for (const f of sim.fighters) {
    if (f.state === 'out' || cannon.hit.has(f.id)) continue;
    const p = f.body.translation();
    // A good jump clears it.
    if (Math.abs(p.x - cannon.x) > P.CANNON.r + C.BODY.radius || Math.abs(p.z - z) > 0.7 || Math.abs(p.y - P.CANNON.y) > 1.15) continue;
    cannon.hit.add(f.id);
    launch(sim, f, sim.rng.range(-2, 2), 6, 11, 3);
    f.hazard = 'cannon';
    f.hazardTick = sim.tick;
    sim.emit('blasted', { id: f.id, x: p.x, y: p.y + 0.4, z: p.z });
  }
  for (const pr of sim.props) {
    if (pr.gone || pr.heldBy !== null) continue;
    const p = pr.body.translation();
    if (Math.abs(p.x - cannon.x) < 0.9 && Math.abs(p.z - z) < 0.6 && Math.abs(p.y - P.CANNON.y) < 1) pr.body.setLinvel({ x: sim.rng.range(-3, 3), y: 4, z: 9 }, true);
  }
}

export const pirate = {
  id: 'pirate',
  props: P.PROP_SPAWNS,
  spawns: P.SPAWNS,
  ladders: P.LADDERS,
  fallLine: -0.25,

  build(sim) {
    const w = sim.world;
    const box = (r, top, depth) => fixedBox(w, (r.x0 + r.x1) / 2, top - depth / 2, (r.z0 + r.z1) / 2, (r.x1 - r.x0) / 2, depth / 2, (r.z1 - r.z0) / 2);
    box(P.DECK, 0, 2.4);
    box(P.PLANK, 0, 0.16);
    box(P.NEST, P.NEST.y, P.NEST.thick);
    for (const [x0, x1, z0, z1] of P.RAILS) box({ x0, x1, z0, z1 }, P.RAIL_HEIGHT, P.RAIL_HEIGHT);
    w.createCollider(
      RAPIER.ColliderDesc.cylinder(P.MAST.h / 2, P.MAST.r).setTranslation(P.MAST.x, P.MAST.h / 2, P.MAST.z).setCollisionGroups(groups(G_STATIC, ALL)),
    );
    const rng = makeRng(sim.seed * 23 + 311);
    const event = (first) => ({ phase: IDLE, t: 0, n: 0, next: rng.range(...first) });
    sim.m = {
      rng,
      tilt: 0,
      sway: rng.range(0, Math.PI * 2),
      surge: { ...event(P.TILT.first), dir: 1 },
      gust: { ...event(P.GUST.first), dir: 1 },
      wave: { ...event(P.WAVE.first), x: 0, side: 1 },
      cannon: { ...event(P.CANNON.first), x: 0, hit: new Set() },
    };
  },

  preStep(sim) {
    const m = sim.m;
    // A client's prediction copy takes all of this from the server's snapshot instead.
    if (!sim.frozen) schedule(sim);
    // The deck holds still and gravity leans instead.
    sim.world.gravity = { x: C.GRAVITY * Math.sin(m.tilt), y: C.GRAVITY * Math.cos(m.tilt), z: 0 };

    const hard = Math.abs(m.tilt) > 0.09;
    for (const pr of sim.props) {
      if (pr.gone || pr.heldBy !== null) continue;
      if (Math.abs(m.tilt) > 0.03) pr.body.wakeUp();
      if (!hard || pr.kind === 'barrel' || pr.kind === 'cannonball') continue; // those roll by themselves
      const v = pr.body.linvel();
      const target = -m.tilt * 16;
      if (Math.abs(v.y) < 0.7 && Math.abs(v.x) < Math.abs(target)) pr.body.setLinvel({ x: approach(v.x, target, 0.5), y: v.y, z: v.z }, true);
    }
    // Out cold you still slide, but not so fast that a knockout is always the end.
    for (const f of sim.fighters) {
      if (f.state !== 'ko' || f.heldBy !== null || !f.grounded) continue;
      const v = f.body.linvel();
      f.body.setLinvel({ x: v.x * 0.955, y: v.y, z: v.z * 0.955 }, true);
    }
  },

  postStep(sim) {
    if (!sim.frozen) cannonball(sim);
  },

  hazards(sim) {
    const { tilt } = sim.m;
    for (const f of sim.fighters) {
      if (f.state === 'out') continue;
      const p = f.body.translation();
      if (P.level(p.x, p.y, tilt) < P.SEA_Y || p.y < -7) sim.eliminate(f, 'sharks');
    }
    for (const pr of sim.props) {
      if (pr.gone) continue;
      const p = pr.body.translation();
      if (P.level(p.x, p.y, tilt) < P.SEA_Y || p.y < -7) {
        sim.emit('splash', { x: p.x, y: P.SEA_Y, z: p.z, small: true });
        sim.removeProp(pr);
      }
    }
  },

  // ---- surfaces and climbing
  surfaceKind: () => 'roof',
  ledges: () => P.LEDGES,
  ledge: (sim, id) => P.LEDGES[id],
  ledgeVelocity: () => ({ x: 0, z: 0 }),
  supportAt: (sim, x, z, y) => P.supportAt(x, z, y),
  /** Downhill on a rolling deck, plus whatever the sail is doing. */
  drift(sim, f) {
    const { tilt, gust } = sim.m;
    const steep = Math.abs(tilt);
    let slide = -Math.sign(tilt) * (steep * 5 + Math.max(0, steep - 0.09) * 30);
    // Up in the crow's nest there is a mast to lean on.
    if (f.grounded && f.body.translation().y > 2) slide *= 0.4;
    const wind = gust.phase === ACT ? gust.dir * P.GUST.push * Math.sin(Math.min(1, gust.t / P.GUST.length) * Math.PI * 0.8 + 0.3) : 0;
    return { x: slide + wind, z: 0 };
  },
  /** How well your feet hold: barely at all just after a wave. */
  grip: (sim, f) => (f.slipUntil > sim.time ? P.WAVE.grip : 1),

  // ---- online: the server writes this state, clients read and replay it
  write(w, sim) {
    const { tilt, surge, gust, wave, cannon } = sim.m;
    w.f32(tilt);
    for (const e of [surge, gust, wave, cannon]) {
      w.u8(e.phase);
      w.u16(Math.round(e.t * 100));
      w.u8(e.n & 255);
    }
    w.i8(surge.dir);
    w.i8(gust.dir);
    w.i8(wave.side);
    w.i16(wave.x * 100);
    w.i16(cannon.x * 100);
  },
  read(r) {
    const tilt = r.f32();
    const [surge, gust, wave, cannon] = [0, 1, 2, 3].map(() => ({ phase: r.u8(), t: r.u16() / 100, n: r.u8() }));
    surge.dir = r.i8();
    gust.dir = r.i8();
    wave.side = r.i8();
    wave.x = r.i16() / 100;
    cannon.x = r.i16() / 100;
    return { tilt, surge, gust, wave, cannon };
  },
  mirror(sim) {
    const event = { phase: IDLE, t: 0, n: 0 };
    sim.m = { tilt: 0, surge: { ...event, dir: 1 }, gust: { ...event, dir: 1 }, wave: { ...event, x: 0, side: 1 }, cannon: { ...event, x: 0 } };
  },
  apply(sim, a, b, t, lerp) {
    sim.m.tilt = lerp.num(a.tilt, b.tilt, t);
    for (const k of ['surge', 'gust', 'wave', 'cannon']) {
      sim.m[k] = { ...a[k], t: b[k].phase === a[k].phase ? lerp.num(a[k].t, b[k].t, t) : a[k].t };
    }
  },
  restore(sim, m) {
    sim.m.tilt = m.tilt;
    Object.assign(sim.m.gust, m.gust);
  },
  /** Numbers the renderer blends between ticks. */
  visual: (sim) => ({ tilt: sim.m.tilt }),

  // ---- what bots need to know
  safe(sim, x, z, y) {
    if (z > P.PLANK.z1 - 1.2 && y < 1) return false; // the far end of the plank
    return P.supportAt(x, z, Math.max(y, 0)) !== null;
  },
  disposals(sim, p) {
    const d = P.DECK;
    return [
      { x: d.x0 - 2, z: p.z, d: p.x - d.x0, range: 2.6 },
      { x: d.x1 + 2, z: p.z, d: d.x1 - p.x, range: 2.6 },
      { x: p.x, z: d.z0 - 2, d: p.z - d.z0, range: 2.6 },
      { x: p.x, z: d.z1 + 2, d: d.z1 - p.z, range: 2.6 },
      // walk them to the plank
      { x: (P.PLANK.x0 + P.PLANK.x1) / 2, z: P.PLANK.z1 + 1.5, d: Math.hypot(p.x + 3.6, p.z - 6), range: 3.6, soft: true },
    ];
  },
  ladderTo: (sim, q) => (q.y > 2 && P.inRect(q.x, q.z, P.NEST, 0.6) ? P.LADDERS[0] : null),
  /** A high spot worth climbing to now and then. */
  perch: { ladder: P.LADDERS[0], height: P.NEST.y },
  /** Get out of the cannon's lane, or fight the slope when it's steep. */
  survive(sim, bot, f, out, rng, d) {
    const p = f.body.translation();
    const { cannon, tilt } = sim.m;
    if (cannon.phase !== IDLE) {
      if (bot.shotSeen !== cannon.n) {
        bot.shotSeen = cannon.n;
        bot.dodges = rng.chance(d.recover);
      }
      const off = p.x - cannon.x;
      if (bot.dodges && p.y < 2 && Math.abs(off) < 1.3 && !(cannon.phase === ACT && ballZ(cannon) > p.z + 1) && f.state === 'normal') {
        out.mx = Math.sign(off) || (p.x > 0 ? -1 : 1);
        out.grab = !!f.holding;
        return true;
      }
    }
    const low = tilt > 0 ? p.x - P.DECK.x0 : P.DECK.x1 - p.x;
    if (Math.abs(tilt) > 0.1 && low < 4.5 && f.grounded && !f.holding && f.state === 'normal' && d.recover > 0.6) {
      out.mx = Math.sign(tilt); // uphill
      out.mz = -Math.sign(p.z) * 0.3;
      return true;
    }
    return false;
  },
};
