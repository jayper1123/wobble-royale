// Moving Train: wind, sharp turns that slide cargo around, bridges that drop the
// handrails, and tunnel arches that sweep anyone who is still standing tall.
// Everything is scheduled and decided here, so online the server is in charge of it.
import RAPIER from '@dimforge/rapier3d-compat';
import * as C from '../constants.js';
import * as T from '../trainData.js';
import { ALL, G_STATIC, groups, fixedBox } from '../physics.js';
import { releaseHold, leaveClimb, knockOut } from '../fighter.js';
import { makeRng } from '../rng.js';

const { DT } = C;

/** Tunnel phases. */
export const IDLE = 0;
export const WARN = 1;
export const PASS = 2;

const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

function setRails(sim, up) {
  if (sim.m.railsUp === up) return;
  sim.m.railsUp = up;
  for (const c of sim.m.rails) c.setEnabled(up);
}

function schedule(sim) {
  const m = sim.m;
  const { tunnel, turn, bridge } = m;

  if (tunnel.phase === IDLE) {
    if (sim.time >= m.nextTunnel) {
      tunnel.phase = WARN;
      tunnel.t = 0;
      tunnel.x = T.TUNNEL.from;
      tunnel.n++;
      sim.emit('tunnel', { stage: 'warn' });
    }
  } else if (tunnel.phase === WARN) {
    tunnel.t += DT;
    if (tunnel.t >= T.TUNNEL.warn) {
      tunnel.phase = PASS;
      tunnel.t = 0;
      sim.emit('tunnel', { stage: 'pass' });
    }
  } else {
    tunnel.t += DT;
    tunnel.last = tunnel.x;
    tunnel.x -= T.TUNNEL.speed * DT;
    if (tunnel.x <= T.TUNNEL.to) {
      tunnel.phase = IDLE;
      tunnel.x = T.TUNNEL.from;
      m.nextTunnel = sim.time + m.rng.range(...T.TUNNEL.every);
    }
  }

  if (turn.t < 0) {
    if (sim.time >= m.nextTurn) {
      turn.t = 0;
      turn.dir = m.rng() < 0.5 ? -1 : 1;
      sim.emit('turn', { dir: turn.dir });
    }
  } else {
    turn.t += DT;
    // Swell and fade, so the lurch can be read and braced against.
    turn.k = turn.dir * Math.sin(Math.min(1, turn.t / T.TURN.length) * Math.PI);
    if (turn.t >= T.TURN.length) {
      turn.t = -1;
      turn.k = 0;
      m.nextTurn = sim.time + m.rng.range(...T.TURN.every);
    }
  }

  if (bridge.phase === 0) {
    if (sim.time >= m.nextBridge) {
      bridge.phase = 1;
      bridge.t = 0;
      sim.emit('bridge', { stage: 'warn' });
    }
  } else {
    bridge.t += DT;
    if (bridge.phase === 1 && bridge.t >= T.BRIDGE.warn) {
      bridge.phase = 2;
      bridge.t = 0;
      sim.emit('bridge', { stage: 'down' });
    } else if (bridge.phase === 2 && bridge.t >= T.BRIDGE.length) {
      bridge.phase = 0;
      m.nextBridge = sim.time + m.rng.range(...T.BRIDGE.every);
      sim.emit('bridge', { stage: 'end' });
    }
  }
}

/** The arch has just crossed this x. */
const crossed = (tunnel, x) => x <= tunnel.last && x > tunnel.x;

function sweep(sim) {
  const { tunnel } = sim.m;
  if (tunnel.phase !== PASS) return;
  for (const f of sim.fighters) {
    if (f.state === 'out') continue;
    const p = f.body.translation();
    // Once each: someone flung backwards can cross the arch's path a second time.
    if (f.tunnelSeen === tunnel.n || !crossed(tunnel, p.x)) continue;
    f.tunnelSeen = tunnel.n;
    if (p.y <= T.TUNNEL.height) continue;
    // Flat on your face, clutching the floor or hanging off the side: it misses you.
    if (f.state === 'duck' || f.state === 'hang' || f.state === 'ko') continue;
    releaseHold(sim, f);
    if (f.heldBy !== null) releaseHold(sim, sim.fighters[f.heldBy]);
    leaveClimb(sim, f);
    f.punch = f.butt = f.emote = null;
    f.daze += 2.5;
    f.sinceHit = 0;
    f.hazard = 'tunnel';
    f.hazardTick = sim.tick;
    sim.emit('swept', { id: f.id, x: p.x, y: p.y + 0.5, z: p.z });
    if (f.daze >= C.DAZE.ko) knockOut(sim, f);
    else {
      f.state = 'thrown';
      f.t = 0;
      f.body.setEnabledRotations(true, true, true, true);
      f.body.setAngvel({ x: sim.rng.range(-4, 4), y: sim.rng.range(-3, 3), z: sim.rng.range(5, 9) }, true);
    }
    f.body.setLinvel({ x: -9.5, y: 5, z: sim.rng.range(-1.5, 1.5) }, true);
  }
  for (const pr of sim.props) {
    if (pr.gone || pr.heldBy !== null) continue;
    const p = pr.body.translation();
    if (crossed(tunnel, p.x) && p.y > T.TUNNEL.height + 0.25) pr.body.setLinvel({ x: -5, y: 3, z: sim.rng.range(-1, 1) }, true);
  }
}

export const train = {
  id: 'train',
  props: T.PROP_SPAWNS,
  spawns: T.SPAWNS,
  ladders: [],
  fallLine: T.WELL.y - 0.25,

  build(sim) {
    const w = sim.world;
    const depth = -T.CAR_BOTTOM;
    const block = (x0, x1, top) => fixedBox(w, (x0 + x1) / 2, (top + T.CAR_BOTTOM) / 2, 0, (x1 - x0) / 2, (top + depth) / 2, T.CAR_Z);
    block(T.PASSENGER.x0, T.PASSENGER.x1, 0);
    block(T.CARGO.x0, T.WELL.x0, 0);
    block(T.WELL.x0, T.WELL.x1, T.WELL.y);
    block(T.WELL.x1, T.CARGO.x1, 0);
    block(T.ENGINE.x0, T.ENGINE.x1, 0);
    for (const side of [-1, 1]) {
      const z = side * (T.CAR_Z - T.WALL.thick / 2);
      fixedBox(w, 0, (T.WALL.top + T.WELL.y) / 2, z, (T.WELL.x1 - T.WELL.x0) / 2, (T.WALL.top - T.WELL.y) / 2, T.WALL.thick / 2);
    }
    const rails = [];
    for (const [x0, x1] of T.RAILS)
      for (const side of [-1, 1]) rails.push(fixedBox(w, (x0 + x1) / 2, T.RAIL_HEIGHT / 2, side * (T.CAR_Z - 0.14), (x1 - x0) / 2, T.RAIL_HEIGHT / 2, 0.14));
    const c = T.CHIMNEY;
    w.createCollider(
      RAPIER.ColliderDesc.cylinder(c.h / 2, c.r).setTranslation(c.x, c.h / 2, c.z).setCollisionGroups(groups(G_STATIC, ALL)),
    );

    const rng = makeRng(sim.seed * 17 + 101);
    sim.m = {
      rng,
      rails,
      railsUp: true,
      tunnel: { phase: IDLE, t: 0, x: T.TUNNEL.from, last: T.TUNNEL.from, n: 0 },
      turn: { t: -1, dir: 1, k: 0 },
      bridge: { phase: 0, t: 0 },
      nextTunnel: rng.range(...T.TUNNEL.first),
      nextTurn: rng.range(...T.TURN.first),
      nextBridge: rng.range(...T.BRIDGE.first),
    };
  },

  preStep(sim) {
    const m = sim.m;
    // A client's prediction copy takes all of this from the server's snapshot instead.
    if (!sim.frozen) schedule(sim);
    setRails(sim, m.bridge.phase !== 2);

    const k = m.turn.k;
    if (Math.abs(k) > 0.3) {
      for (const pr of sim.props) {
        if (pr.gone || pr.heldBy !== null) continue;
        const v = pr.body.linvel();
        const target = k * T.TURN.prop;
        if (Math.abs(v.y) < 0.7 && Math.abs(v.z) < Math.abs(target))
          pr.body.setLinvel({ x: v.x, y: v.y, z: approach(v.z, target, 0.55) }, true);
      }
    }
    // Tumbling bodies don't steer, so the wind and the lurch push them directly.
    for (const f of sim.fighters) {
      if (f.heldBy !== null || (f.state !== 'ko' && f.state !== 'thrown')) continue;
      const v = f.body.linvel();
      if (f.grounded && Math.abs(k) < 0.3) continue;
      f.body.setLinvel({ x: v.x - T.WIND.tumble * DT, y: v.y, z: v.z + k * 5 * DT }, true);
    }
  },

  postStep(sim) {
    if (!sim.frozen) sweep(sim);
  },

  hazards(sim) {
    for (const f of sim.fighters) {
      if (f.state === 'out') continue;
      if (f.body.translation().y < T.FALL_Y) sim.eliminate(f, 'tracks');
    }
    for (const pr of sim.props) if (!pr.gone && pr.body.translation().y < T.FALL_Y) sim.removeProp(pr);
  },

  // ---- online: the server writes this state, clients read and replay it
  write(w, sim) {
    const { tunnel, turn, bridge } = sim.m;
    w.u8(tunnel.phase);
    w.u16(Math.round(tunnel.t * 100));
    w.i16(tunnel.x * 100);
    w.u8(tunnel.n & 255);
    w.i16(turn.k * 1000);
    w.u8(bridge.phase);
  },
  read: (r) => ({
    tunnel: { phase: r.u8(), t: r.u16() / 100, x: r.i16() / 100, n: r.u8() },
    turn: { k: r.i16() / 1000 },
    bridge: { phase: r.u8() },
  }),
  mirror(sim) {
    sim.m = { tunnel: { phase: IDLE, t: 0, x: T.TUNNEL.from, n: 0 }, turn: { k: 0 }, bridge: { phase: 0 } };
  },
  apply(sim, a, b, t, lerp) {
    const next = b.tunnel.phase === a.tunnel.phase ? b : a;
    sim.m.tunnel = { ...a.tunnel, x: lerp.num(a.tunnel.x, next.tunnel.x, t) };
    sim.m.turn.k = lerp.num(a.turn.k, b.turn.k, t);
    sim.m.bridge.phase = a.bridge.phase;
  },
  restore(sim, m) {
    Object.assign(sim.m.tunnel, m.tunnel);
    sim.m.turn.k = m.turn.k;
    sim.m.bridge.phase = m.bridge.phase;
  },

  /** Numbers the renderer blends between ticks. */
  visual: (sim) => ({ arch: sim.m.tunnel.x, turn: sim.m.turn.k }),

  /** While this is true, Grab means "get down and hold on". */
  mustDuck: (sim) => sim.m.tunnel.phase !== IDLE,
  /** A tunnel is coming. Returns true when this tick's keys are all about surviving it. */
  survive(sim, bot, f, out, rng, d) {
    const { tunnel } = sim.m;
    if (tunnel.phase === IDLE) return false;
    if (bot.tunnelSeen !== tunnel.n) {
      bot.tunnelSeen = tunnel.n;
      bot.ducks = rng.chance(d.recover * 0.85); // not every bot keeps its head
      bot.duckAt = rng.range(0.35, 1.4);
    }
    if (!bot.ducks) return false;
    const p = f.body.translation();
    const passed = tunnel.phase === PASS && tunnel.x < p.x - 1;
    const soon = tunnel.phase === PASS || tunnel.t > T.TUNNEL.warn - bot.duckAt;
    // Letting go of grab throws whatever we hold; the duck comes on a later tick.
    if (passed || !soon || p.y <= T.TUNNEL.height || f.holding) return false;
    out.grab = f.grounded;
    return true;
  },

  // ---- surfaces and climbing
  surfaceKind: () => 'roof',
  ledges: () => T.LEDGES,
  ledge: (sim, id) => T.LEDGES[id],
  ledgeVelocity: () => ({ x: 0, z: 0 }),
  drift: (sim, f) => ({ x: -(f.grounded ? T.WIND.ground : T.WIND.air), z: sim.m.turn.k * T.TURN.push * (f.grounded ? 1 : 0.5) }),
  supportAt: (sim, x, z, y) => T.supportAt(x, z, y),

  // ---- what bots need to know
  safe: (sim, x, z, y) => T.supportAt(x, z, Math.max(y, 0)) !== null,
  disposals(sim, p) {
    const car = T.CARS[T.carAt(p.x)];
    const open = sim.m.bridge.phase === 2 ? -1.5 : 0; // rails down: the sides look tempting
    return [
      // over the side
      { x: p.x, z: -T.CAR_Z - 2, d: p.z + T.CAR_Z + open, range: 2.4 },
      { x: p.x, z: T.CAR_Z + 2, d: T.CAR_Z - p.z + open, range: 2.4 },
      // into a gap, or off the back of the train
      { x: car.x0 - 0.9, z: p.z, d: p.x - car.x0, range: 2.4 },
      ...(car === T.ENGINE ? [] : [{ x: car.x1 + 0.9, z: p.z, d: car.x1 - p.x, range: 2.4 }]),
    ];
  },
  ladderTo: () => null,
  /** Where to head when there's nothing under you. */
  recoverPoint(sim, p) {
    const car = T.CARS[T.carAt(p.x)];
    return { x: Math.max(car.x0 + 0.7, Math.min(car.x1 - 0.7, p.x)), z: 0 };
  },
  /** Which section of the map a point is on; bots jump the gaps between sections. */
  section: (x) => T.carAt(x),
};
