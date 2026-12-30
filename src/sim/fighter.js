// Per-fighter control and state machine. Every action reads from an input frame.
// States: normal, stunned, ko, thrown, hang, climbup, ladder, ride, duck, out. "Held" is heldBy !== null.
import * as C from './constants.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { groups } from './physics.js';

const { DT } = C;
const ALL = 0xffff;
const DOWN = { x: 0, y: -1, z: 0 };
const FRIENDLY = 0.35; // knockback and dizziness dealt to a teammate
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function facing(f) {
  return [Math.sin(f.yaw), Math.cos(f.yaw)];
}

function turnTowards(f, angle, rate) {
  let d = angle - f.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  f.yaw += clamp(d, -rate * DT, rate * DT);
}

function probeGround(sim, f) {
  const p = f.body.translation();
  const vy = f.body.linvel().y;
  let hitKind = null;
  if (vy < 4) {
    for (const [ox, oz] of [[0, 0], [0.26, 0], [-0.26, 0], [0, 0.26], [0, -0.26]]) {
      const ray = new RAPIER.Ray({ x: p.x + ox, y: p.y, z: p.z + oz }, DOWN);
      const hit = sim.world.castRay(ray, C.HALF + 0.14, true, undefined, undefined, undefined, f.body);
      if (!hit) continue;
      if (f.holding && hit.collider.handle === heldObject(sim, f).collider.handle) continue;
      hitKind = sim.map.surfaceKind(sim, hit.collider);
      break;
    }
  }
  const was = f.grounded;
  f.grounded = hitKind !== null;
  if (f.grounded) {
    f.groundKind = hitKind;
    if (!was && f.airTime > 0.25) sim.emit('land', { id: f.id, x: p.x, y: p.y - C.HALF, z: p.z });
    f.airTime = 0;
  } else f.airTime += DT;
}

export function heldObject(sim, f) {
  if (!f.holding) return null;
  return f.holding.kind === 'fighter' ? sim.fighters[f.holding.id] : sim.props[f.holding.id];
}

function setTumble(f, on, rng) {
  f.body.setEnabledRotations(on, on, on, true);
  if (on && rng) f.body.setAngvel({ x: rng.range(-5, 5), y: rng.range(-3, 3), z: rng.range(-5, 5) }, true);
  if (!on) {
    f.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    f.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
}

export function releaseHold(sim, f) {
  const o = heldObject(sim, f);
  if (!o) return;
  f.holding = null;
  f.holdTime = 0;
  o.heldBy = null;
  o.body.setGravityScale(1, true);
  o.collider.setCollisionGroups(groups(o.member, ALL));
}

/** Leave any climbing/hanging/riding pose and return to normal physics. */
export function leaveClimb(sim, f) {
  if (f.state === 'hang' || f.state === 'climbup' || f.state === 'ladder' || f.state === 'ride') {
    f.body.setGravityScale(1, true);
    if (f.state === 'ride') f.collider.setCollisionGroups(groups(f.member, ALL));
    f.hang = f.climb = f.ladder = null;
    f.mount = null;
    f.state = 'normal';
  }
  for (const other of sim.fighters) {
    if (other !== f && other.state === 'ride' && other.mount === f.id) {
      leaveClimb(sim, other);
      other.body.setLinvel({ x: 0, y: 4, z: 0 }, true);
    }
  }
}

export function knockOut(sim, f) {
  if (f.state === 'out' || f.state === 'ko') return;
  leaveClimb(sim, f);
  releaseHold(sim, f);
  f.state = 'ko';
  f.koLeft = C.DAZE.koTime;
  f.daze = 0;
  f.emote = f.punch = f.butt = null;
  setTumble(f, true, sim.rng);
  const p = f.body.translation();
  sim.emit('ko', { id: f.id, x: p.x, y: p.y, z: p.z });
}

function wakeUp(sim, f) {
  setTumble(f, false);
  f.state = 'normal';
  f.daze = 0;
  f.escape = 0;
  if (f.heldBy === null) {
    const v = f.body.linvel();
    const p = f.body.translation();
    f.body.setTranslation({ x: p.x, y: p.y + 0.3, z: p.z }, true);
    f.body.setLinvel({ x: v.x * 0.4, y: 3.4, z: v.z * 0.4 }, true);
  }
  sim.emit('wake', { id: f.id });
}

/** Shared damage path for punches and headbutts. */
function applyHit(sim, a, t, dx, dz, spec, butt) {
  const p = t.body.translation();
  const friend = sim.friends(a.id, t.id);
  // Teammates shove each other about, but far less, and can't knock them off a ledge.
  const soft = friend ? FRIENDLY : 1;
  // A teammate's tap never takes the knockout credit off an enemy, or becomes one.
  if (!friend) {
    t.thrownBy = null;
    t.lastHitBy = a.id;
    t.lastHitTick = sim.tick;
    t.lastHow = butt ? 'bonk' : 'punch';
  }
  t.sinceHit = 0;
  a.stats.hits++;
  t.emote = null;
  const fromHeld = a.heldBy === t.id;
  if (fromHeld) {
    // Fighting back against your grabber works you loose.
    a.escape += butt ? 1 : C.GRAB.escapePunch;
  } else if (t.holding && !friend) releaseHold(sim, t);
  if (t.state === 'duck') t.state = 'normal';

  if (t.state === 'hang') {
    t.stamina -= friend ? 0.05 : butt ? 1 : 0.34;
    if (!friend && (t.stamina <= 0 || butt)) {
      leaveClimb(sim, t);
      t.body.setLinvel({ x: dx * 3, y: 1, z: dz * 3 }, true);
    }
  } else {
    leaveClimb(sim, t);
    const k = (fromHeld && !butt ? 0.2 : 1) * soft;
    if (t.heldBy === null) t.body.setLinvel({ x: dx * spec.knock * k, y: spec.up * k, z: dz * spec.knock * k }, true);
    else if (t.heldBy !== a.id) t.escape += 0.25;
  }
  t.daze += spec.daze * soft;
  if (t.daze >= C.DAZE.ko) knockOut(sim, t);
  else if (t.state === 'normal' || t.state === 'stunned') {
    if (t.heldBy === null) {
      t.state = 'stunned';
      t.stunLeft = spec.stun * soft;
    }
  }
  sim.emit(butt ? 'headbutt' : 'punch', { id: a.id, target: t.id, hit: true, x: p.x - dx * 0.3, y: p.y + 0.45, z: p.z - dz * 0.3 });
}

function strikeTarget(sim, a, range, minDot, enemiesOnly = false) {
  if (a.heldBy !== null) return sim.fighters[a.heldBy];
  if (a.state === 'ride') return sim.fighters[a.mount];
  const [fx, fz] = facing(a);
  const p = a.body.translation();
  let best = null;
  let bestScore = Infinity;
  for (const t of sim.fighters) {
    if (t === a || t.state === 'out') continue;
    const friend = sim.friends(a.id, t.id);
    if (friend && enemiesOnly) continue;
    const q = sim.seen(a, t);
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > range || Math.abs(q.y - p.y) > 1.5) continue;
    const dot = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
    if (d > 0.75 && dot < minDot) continue;
    // With an enemy and a friend both in reach, hit the enemy.
    const score = d - dot * 0.4 + (friend ? 0.9 : 0);
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

/** Aim assist: turn to face a nearby opponent when you start a strike. */
function autoFace(sim, f) {
  const t = strikeTarget(sim, f, 2.3, -0.2, true);
  if (!t) return;
  const p = f.body.translation();
  const q = t.body.translation();
  f.yaw = Math.atan2(q.x - p.x, q.z - p.z);
}

function punchProps(sim, f) {
  const [fx, fz] = facing(f);
  const p = f.body.translation();
  for (const pr of sim.props) {
    if (pr.gone || pr.heldBy !== null) continue;
    const q = pr.body.translation();
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.4 || Math.abs(q.y - p.y) > 1.3 || (dx * fx + dz * fz) / (d || 1) < 0.4) continue;
    const m = pr.def.mass;
    pr.body.applyImpulse({ x: fx * 6 * m, y: 3 * m, z: fz * 6 * m }, true);
    sim.emit('tap', { x: q.x, y: q.y, z: q.z });
  }
}

function strikes(sim, f, pressed) {
  f.punchCd[0] -= DT;
  f.punchCd[1] -= DT;
  f.buttCd -= DT;
  const canAct = (f.state === 'normal' || f.state === 'ride') && !f.holding;

  if (canAct && !f.butt) {
    for (const [hand, key] of [[0, 'punchL'], [1, 'punchR']]) {
      if (pressed(key) && f.punchCd[hand] <= 0 && !(f.punch && f.punch.t < 0.12)) {
        f.punch = { hand, t: 0, done: false };
        f.punchCd[hand] = C.PUNCH.cooldown;
        f.emote = null;
        if (f.heldBy !== null) f.escape += 0.08;
        else if (f.state === 'normal') autoFace(sim, f);
        sim.emit('swing', { id: f.id });
      }
    }
  }
  // Headbutt also works while holding someone: bonk them point blank.
  if ((f.state === 'normal' || f.state === 'ride') && pressed('headbutt') && f.buttCd <= 0) {
    f.butt = { t: 0, done: false };
    f.buttCd = C.HEADBUTT.cooldown;
    f.punch = f.emote = null;
    if (!f.holding && f.heldBy === null && f.state === 'normal') {
      autoFace(sim, f);
      const [fx, fz] = facing(f);
      f.body.setLinvel({ x: fx * C.HEADBUTT.lunge, y: Math.max(f.body.linvel().y, 2.6), z: fz * C.HEADBUTT.lunge }, true);
    }
    sim.emit('lunge', { id: f.id });
  }

  if (f.punch) {
    const pu = f.punch;
    pu.t += DT;
    if (!pu.done && pu.t >= C.PUNCH.windup) {
      const t = strikeTarget(sim, f, C.PUNCH.range, 0.35);
      if (t) {
        pu.done = true;
        const p = f.body.translation();
        const q = t.body.translation();
        const d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        applyHit(sim, f, t, (q.x - p.x) / d, (q.z - p.z) / d, C.PUNCH, false);
      } else if (pu.t >= C.PUNCH.windup + 0.08) {
        pu.done = true;
        punchProps(sim, f);
      }
    }
    if (f.punch && pu.t >= C.PUNCH.duration) f.punch = null;
  }

  if (f.butt) {
    const b = f.butt;
    b.t += DT;
    if (!b.done && b.t >= C.HEADBUTT.windup) {
      const held = f.holding && f.holding.kind === 'fighter' ? sim.fighters[f.holding.id] : null;
      const t = held ?? strikeTarget(sim, f, C.HEADBUTT.range, 0.3);
      if (t) {
        b.done = true;
        if (held) releaseHold(sim, f);
        if (f.heldBy !== null) breakFree(sim, f);
        const p = f.body.translation();
        const q = t.body.translation();
        let dx = q.x - p.x;
        let dz = q.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        dx /= d;
        dz /= d;
        applyHit(sim, f, t, dx, dz, C.HEADBUTT, true);
        // Headbutts cost the attacker too.
        f.body.setLinvel({ x: -dx * 5, y: 3, z: -dz * 5 }, true);
        f.daze = Math.min(f.daze + 0.8, C.DAZE.ko - 0.5);
        f.sinceHit = 0;
        if (f.state === 'normal') {
          f.state = 'stunned';
          f.stunLeft = 0.25;
        }
      } else if (b.t > C.HEADBUTT.windup + 0.12) {
        b.done = true;
        if (f.state === 'normal') {
          f.state = 'stunned';
          f.stunLeft = 0.3; // whiffed: you stumble
        }
      }
    }
    if (f.butt && b.t >= C.HEADBUTT.duration) f.butt = null;
  }
}

/** Closest grabbable fighter or prop in front of f. Exported for tests and the grab hint. */
export function findGrabTarget(sim, f) {
  const reach = f.assist ? C.GRAB.assistReach : C.GRAB.reach;
  const [fx, fz] = facing(f);
  const p = f.body.translation();
  let best = null;
  let bestScore = Infinity;
  const consider = (kind, o, bonus, extra) => {
    // `sim.seen` is absent on the client's mirror, which only uses this for the grab hint.
    const now = o.body.translation();
    const q = kind === 'fighter' && sim.seen ? sim.seen(f, o) : now;
    // Lag compensation never reaches further than the hands could then carry.
    if (q !== now && Math.hypot(now.x - p.x, now.z - p.z) > reach + extra + 0.9) return;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    const rel = q.y - (p.y - C.HALF);
    // Props a storey up are not in reach, even if they're close on the map.
    if (d > reach + extra || rel < -0.5 || rel > (kind === 'prop' ? 1.95 : 2.6)) return;
    const dot = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
    if (d > 0.95 && dot < (f.assist ? 0 : 0.35)) return;
    const score = d + (1 - dot) * 0.45 - bonus;
    if (score < bestScore) {
      bestScore = score;
      best = { kind, id: o.id };
    }
  };
  for (const t of sim.fighters) {
    if (t !== f && t.state !== 'out' && t.heldBy === null && !(t.state === 'ride' && t.mount === f.id)) {
      // Teammates can be grabbed (saves!), but an enemy in reach comes first.
      const friend = f.team !== null && f.team !== undefined && t.team === f.team;
      consider('fighter', t, friend && t.state !== 'hang' ? 0.1 : 0.45, 0.15);
    }
  }
  for (const pr of sim.props) if (!pr.gone && pr.heldBy === null) consider('prop', pr, 0, pr.kind === 'plank' ? 0.5 : 0);
  return best;
}

function startHold(sim, f, target) {
  const o = target.kind === 'fighter' ? sim.fighters[target.id] : sim.props[target.id];
  if (target.kind === 'fighter') {
    leaveClimb(sim, o);
    releaseHold(sim, o);
    o.escape = 0;
    o.punch = o.butt = o.emote = null;
    if (o.state === 'stunned' || o.state === 'thrown' || o.state === 'duck') {
      if (o.state === 'thrown') setTumble(o, false);
      o.state = 'normal';
    }
    // Picking a teammate up isn't an attack; throwing them is.
    if (!sim.friends(f.id, o.id)) {
      o.lastHitBy = f.id;
      o.lastHitTick = sim.tick;
      o.lastHow = 'grab';
    }
  }
  o.flying = null;
  o.heldBy = f.id;
  o.body.setGravityScale(0, true);
  o.collider.setCollisionGroups(groups(o.member, ALL & ~f.member));
  f.holding = target;
  f.holdTime = 0;
  f.emote = f.punch = null;
  f.stats.grabs++;
  const p = o.body.translation();
  sim.emit('grab', { id: f.id, target: target.kind === 'fighter' ? target.id : null, x: p.x, y: p.y, z: p.z });
}

function throwHeld(sim, f, input) {
  const o = heldObject(sim, f);
  const isFighter = f.holding.kind === 'fighter';
  // Only bots ask for this: set a teammate down instead of flinging them.
  if (isFighter && input.gentle && sim.friends(f.id, o.id)) {
    releaseHold(sim, f);
    f.grabLock = 0.8;
    return;
  }
  const charge = clamp(f.holdTime / C.GRAB.chargeTime, 0, 1);
  let [dx, dz] = facing(f);
  const m = Math.hypot(input.mx, input.mz);
  if (m > 0.3) {
    dx = input.mx / m;
    dz = input.mz / m;
    f.yaw = Math.atan2(dx, dz);
  }
  const s = !isFighter ? C.GRAB.propThrow : o.state === 'ko' ? C.GRAB.dizzyThrow : C.GRAB.fighterThrow;
  const speed = s.min + (s.max - s.min) * charge;
  const up = s.upMin + (s.upMax - s.upMin) * charge;
  const hv = f.body.linvel();
  releaseHold(sim, f);
  // Stay non-colliding with the thrower for a moment so throws never snag on your own head.
  o.collider.setCollisionGroups(groups(o.member, ALL & ~f.member));
  o.flying = { by: f.id, t: 0, hit: new Set() };
  o.body.setLinvel({ x: dx * speed + hv.x * 0.35, y: up, z: dz * speed + hv.z * 0.35 }, true);
  if (isFighter) {
    o.lastHitBy = f.id;
    o.lastHitTick = sim.tick;
    o.lastHow = 'throw';
    o.thrownBy = f.id;
    o.safeFor = 0;
    f.stats.throws++;
    if (o.state !== 'ko') {
      o.state = 'thrown';
      o.t = 0;
    }
    setTumble(o, true, sim.rng);
  } else {
    o.body.setAngvel({ x: sim.rng.range(-8, 8), y: sim.rng.range(-8, 8), z: sim.rng.range(-8, 8) }, true);
  }
  f.grabLock = 0.25;
  const p = o.body.translation();
  sim.emit('throw', { id: f.id, target: isFighter ? o.id : null, charge, x: p.x, y: p.y, z: p.z });
}

/** Drive whatever we're holding to the carry point in our hands. */
function carry(sim, f) {
  const o = heldObject(sim, f);
  const p = f.body.translation();
  const q = o.body.translation();
  const v = f.body.linvel();
  const [fx, fz] = facing(f);
  const isFighter = f.holding.kind === 'fighter';
  const overhead = isFighter ? o.state === 'ko' : o.def.carry === 'over';
  const fwd = overhead ? 0.15 : isFighter ? 1.02 : 0.8;
  const up = overhead ? (isFighter ? 1.45 : 1.6) : isFighter ? 0.45 : 0.15;
  const tx = p.x + fx * fwd;
  const ty = p.y + up;
  const tz = p.z + fz * fwd;
  const ex = tx - q.x;
  const ey = ty - q.y;
  const ez = tz - q.z;
  if (Math.hypot(ex, ey, ez) > 2.6) {
    releaseHold(sim, f);
    f.grabLock = 0.3;
    return;
  }
  const k = 16;
  o.body.setLinvel({ x: ex * k + v.x, y: clamp(ey * k + v.y, -14, 14), z: ez * k + v.z }, true);
  if (isFighter) {
    if (o.state === 'ko') {
      // Lift knocked-out fighters flat over your head.
      const h = f.yaw / 2;
      const s = Math.SQRT1_2;
      o.yaw = 0;
      o.body.setRotation({ x: Math.sin(h) * s, y: Math.sin(h) * s, z: Math.cos(h) * s, w: Math.cos(h) * s }, true);
      o.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    } else o.yaw = Math.atan2(-fx, -fz);
  } else {
    o.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }
}

function breakFree(sim, f) {
  const h = sim.fighters[f.heldBy];
  releaseHold(sim, h);
  h.grabLock = 0.8;
  if (h.state === 'normal') {
    h.state = 'stunned';
    h.stunLeft = 0.35;
  }
  const p = f.body.translation();
  const q = h.body.translation();
  const d = Math.hypot(p.x - q.x, p.z - q.z) || 1;
  f.body.setLinvel({ x: ((p.x - q.x) / d) * 4, y: 4, z: ((p.z - q.z) / d) * 4 }, true);
  f.escape = 0;
  f.stats.saves++;
  sim.emit('escape', { id: f.id, x: p.x, y: p.y, z: p.z });
}

// ---------------------------------------------------------------- climbing

export const currentLedges = (sim) => sim.map.ledges(sim);
const ledgeById = (sim, id) => sim.map.ledge(sim, id);

function findLedge(sim, f, extra = 0) {
  const p = f.body.translation();
  const feet = p.y - C.HALF;
  const reach = (f.assist ? C.LEDGE.assistReach : C.LEDGE.reach) + (f.state === 'thrown' ? 0.35 : 0) + extra;
  let best = null;
  let bestD = reach;
  for (const l of currentLedges(sim)) {
    const above = l.y - feet;
    if (above < C.LEDGE.minAboveFeet || above > C.LEDGE.maxAboveFeet) continue;
    const ex = l.bx - l.ax;
    const ez = l.bz - l.az;
    const u = clamp(((p.x - l.ax) * ex + (p.z - l.az) * ez) / (ex * ex + ez * ez), 0.06, 0.94);
    const cx = l.ax + ex * u;
    const cz = l.az + ez * u;
    const d = Math.hypot(p.x - cx, p.z - cz);
    const side = (p.x - cx) * l.nx + (p.z - cz) * l.nz;
    if (side < -0.15 || d > bestD) continue;
    bestD = d;
    best = { id: l.id, u, ledge: l };
  }
  return best;
}

function startHang(sim, f, found, manual) {
  releaseHold(sim, f);
  if (f.heldBy !== null) breakFree(sim, f);
  setTumble(f, false);
  f.flying = null;
  f.collider.setCollisionGroups(groups(f.member, ALL));
  f.state = 'hang';
  f.t = 0;
  f.hang = { id: found.id, u: found.u, manual, away: 0 };
  f.punch = f.butt = f.emote = null;
  f.body.setGravityScale(0, true);
  sim.emit('ledge', { id: f.id, kind: found.ledge.kind });
}

function startClimbUp(sim, f) {
  const l = ledgeById(sim, f.hang.id);
  const ex = l.bx - l.ax;
  const ez = l.bz - l.az;
  const from = f.body.translation();
  f.climb = { id: l.id, u: f.hang.u, from: { x: from.x - (l.ax + ex * f.hang.u), y: from.y - l.y, z: from.z - (l.az + ez * f.hang.u) } };
  f.hang = null;
  f.state = 'climbup';
  f.t = 0;
  sim.emit('climbup', { id: f.id });
}

function nearbyLadder(sim, f) {
  const p = f.body.translation();
  const feet = p.y - C.HALF;
  return sim.map.ladders.find((l) => Math.hypot(p.x - (l.x + l.nx * 0.45), p.z - (l.z + l.nz * 0.45)) < 0.8 && feet < l.top - 0.4 && feet > -0.5);
}

function startLadder(sim, f, ladder) {
  f.state = 'ladder';
  f.ladder = ladder;
  f.t = 0;
  f.punch = f.butt = f.emote = null;
  f.body.setGravityScale(0, true);
  f.yaw = Math.atan2(-ladder.nx, -ladder.nz);
  sim.emit('ledge', { id: f.id, kind: 'ladder' });
}

function startRide(sim, f, t) {
  releaseHold(sim, f);
  f.state = 'ride';
  f.mount = t.id;
  f.t = 0;
  f.punch = f.emote = null;
  f.body.setGravityScale(0, true);
  f.collider.setCollisionGroups(groups(f.member, ALL & ~t.member));
  sim.emit('ride', { id: f.id, target: t.id });
}

/** E / grab: try to get hold of something climbable. */
function tryClimb(sim, f, manualLedge) {
  const ledge = findLedge(sim, f);
  if (ledge) {
    startHang(sim, f, ledge, manualLedge);
    return true;
  }
  const ladder = nearbyLadder(sim, f);
  if (ladder) {
    startLadder(sim, f, ladder);
    return true;
  }
  return false;
}

function updateHang(sim, f, input, pressed) {
  const l = ledgeById(sim, f.hang.id);
  const ex = l.bx - l.ax;
  const ez = l.bz - l.az;
  const len = Math.hypot(ex, ez);
  f.stamina -= C.STAMINA.hang * DT;
  // Shimmy along the edge.
  const along = (input.mx * ex + input.mz * ez) / len;
  f.hang.u = clamp(f.hang.u + (along * 1.6 * DT) / len, 0.05, 0.95);
  const tx = l.ax + ex * f.hang.u + l.nx * (C.BODY.radius + 0.04);
  const tz = l.az + ez * f.hang.u + l.nz * (C.BODY.radius + 0.04);
  const ty = l.y - 0.72;
  const p = f.body.translation();
  const cv = sim.map.ledgeVelocity(sim, l);
  f.body.setLinvel({ x: (tx - p.x) * 18 + cv.x, y: (ty - p.y) * 18, z: (tz - p.z) * 18 + cv.z }, true);
  if (l.kind === 'crate') f.groundKind = 'crate';
  turnTowards(f, Math.atan2(-l.nx, -l.nz), 20);

  if (input.grab) f.hang.manual = true;
  const inward = -(input.mx * l.nx + input.mz * l.nz);
  if (f.t > 0.16 && (inward > 0.6 || pressed('jump') || pressed('climb'))) return startClimbUp(sim, f);
  f.hang.away = inward < -0.7 ? f.hang.away + DT : 0;
  const letGo = f.stamina <= 0 || (f.hang.manual && !input.grab && f.t > 0.12) || (!f.hang.manual && f.hang.away > 0.35);
  if (letGo) {
    leaveClimb(sim, f);
    f.grabLock = 0.3;
    f.body.setLinvel({ x: l.nx * 1.5, y: 0, z: l.nz * 1.5 }, true);
  }
}

function updateClimbUp(sim, f) {
  const l = ledgeById(sim, f.climb.id);
  const ex = l.bx - l.ax;
  const ez = l.bz - l.az;
  const ax = l.ax + ex * f.climb.u;
  const az = l.az + ez * f.climb.u;
  const k = clamp(f.t / C.LEDGE.climbTime, 0, 1);
  const up = clamp(k / 0.65, 0, 1);
  const over = clamp((k - 0.5) / 0.5, 0, 1);
  const fr = f.climb.from;
  const x = ax + fr.x * (1 - over) - l.nx * 0.55 * over;
  const z = az + fr.z * (1 - over) - l.nz * 0.55 * over;
  const y = l.y + fr.y + (C.HALF + 0.08 - fr.y) * up;
  f.body.setTranslation({ x, y, z }, true);
  f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  if (l.kind === 'crate') f.groundKind = 'crate';
  if (k >= 1) {
    f.stats.climbs++;
    leaveClimb(sim, f);
    sim.emit('climbed', { id: f.id });
  }
}

function updateLadder(sim, f, input, pressed) {
  const l = f.ladder;
  const p = f.body.translation();
  const inward = -(input.mx * l.nx + input.mz * l.nz);
  f.stamina -= C.STAMINA.climb * DT * (Math.abs(inward) > 0.3 ? 1 : 0.4);
  f.body.setLinvel({ x: (l.x + l.nx * 0.45 - p.x) * 12, y: clamp(inward, -1, 1) * 2.9, z: (l.z + l.nz * 0.45 - p.z) * 12 }, true);
  if (p.y - C.HALF >= l.top - 0.75) {
    // Reached the top: finish with the normal pull-up.
    const found = findLedge(sim, f);
    if (found) {
      f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      f.state = 'hang';
      f.hang = { id: found.id, u: found.u, manual: false, away: 0 };
      f.ladder = null;
      startClimbUp(sim, f);
      return;
    }
  }
  const atBottom = p.y - C.HALF < 0.08 && inward < -0.3;
  if (pressed('jump') || f.stamina <= 0 || atBottom) {
    leaveClimb(sim, f);
    f.grabLock = 0.4;
    f.body.setLinvel({ x: l.nx * 3, y: atBottom ? 0 : 4, z: l.nz * 3 }, true);
  }
}

function updateRide(sim, f, input, pressed) {
  const t = sim.fighters[f.mount];
  const p = f.body.translation();
  const q = t.body.translation();
  const v = t.body.linvel();
  f.stamina -= C.STAMINA.ride * DT;
  f.body.setLinvel({ x: (q.x - p.x) * 16 + v.x, y: (q.y + 1.5 - p.y) * 16 + v.y, z: (q.z - p.z) * 16 + v.z }, true);
  if (Math.hypot(input.mx, input.mz) > 0.3) turnTowards(f, Math.atan2(input.mx, input.mz), C.MOVE.turnRate);
  if (pressed('jump') || pressed('climb') || f.stamina <= 0 || t.state === 'ko' || Math.abs(q.y + 1.5 - p.y) > 2) {
    const [fx, fz] = facing(f);
    const jump = f.stamina > 0;
    leaveClimb(sim, f);
    f.body.setLinvel({ x: fx * 4, y: jump ? 7.5 : 2, z: fz * 4 }, true);
  }
}

// ---------------------------------------------------------------- normal control

function steer(sim, f, input, accel, decel, speed) {
  const v = f.body.linvel();
  let { mx, mz } = input;
  const m = Math.hypot(mx, mz);
  if (m > 1) {
    mx /= m;
    mz /= m;
  }
  // Everything is relative to what carries you: a swinging crate, or wind on a train roof.
  const { x: bx, z: bz } = sim.map.drift(sim, f);
  const rx = v.x - bx;
  const rz = v.z - bz;
  const tx = mx * speed;
  const tz = mz * speed;
  const dx = tx - rx;
  const dz = tz - rz;
  const dist = Math.hypot(dx, dz);
  const rate = (m > 0.1 ? accel : decel) * DT * (sim.map.grip?.(sim, f) ?? 1);
  const k = dist > rate ? rate / dist : 1;
  f.body.setLinvel({ x: rx + dx * k + bx, y: v.y, z: rz + dz * k + bz }, true);
}

function updateNormal(sim, f, input, pressed) {
  const o = heldObject(sim, f);
  const isFighter = f.holding?.kind === 'fighter';
  let mul = 1;
  if (o) mul = isFighter ? (o.state === 'ko' ? 0.76 : 0.66) : (o.def.walk ?? 0.95);
  if (f.butt) mul = 0;

  if (!f.butt) {
    const accel = f.grounded ? C.MOVE.accel : C.MOVE.airAccel;
    const decel = f.grounded ? C.MOVE.decel : C.MOVE.airAccel * 0.3;
    steer(sim, f, input, accel, decel, C.MOVE.speed * mul);
    if (Math.hypot(input.mx, input.mz) > 0.2 && !f.punch) turnTowards(f, Math.atan2(input.mx, input.mz), C.MOVE.turnRate);
  }

  if (pressed('jump')) f.jumpBuffer = C.MOVE.jumpBuffer;
  if (f.jumpBuffer > 0 && f.airTime <= C.MOVE.coyote && f.body.linvel().y < 2) {
    const v = f.body.linvel();
    f.body.setLinvel({ x: v.x, y: C.MOVE.jumpV * (o ? (isFighter ? 0.82 : 0.9) : 1), z: v.z }, true);
    f.jumpBuffer = 0;
    f.airTime = 1;
    f.grounded = false;
    f.emote = null;
    sim.emit('jump', { id: f.id });
  }

  if (f.holding) {
    f.holdTime += DT;
    f.stamina -= (isFighter ? C.STAMINA.holdFighter : C.STAMINA.holdProp) * DT;
    if (pressed('climb') && isFighter && o.state !== 'ko') return startRide(sim, f, o);
    if (!input.grab) return throwHeld(sim, f, input);
    if (f.stamina <= 0) {
      releaseHold(sim, f);
      f.grabLock = 0.8;
      return;
    }
    return;
  }

  // A tunnel is coming: Grab means get down and hold on to the floor.
  if (input.grab && f.grounded && sim.map.mustDuck?.(sim)) {
    f.state = 'duck';
    f.t = 0;
    f.punch = f.butt = f.emote = null;
    sim.emit('duck', { id: f.id });
    return;
  }

  if (input.grab && f.grabLock <= 0 && f.stamina > C.STAMINA.minToGrab) {
    const v = f.body.linvel();
    // Jumping at an edge means you want the edge: catch it near the top of the
    // jump, and don't snatch up loose objects on the way there.
    const atEdge = !f.grounded && findLedge(sim, f) !== null;
    if (atEdge && v.y < 1 && tryClimb(sim, f, true)) return;
    const target = findGrabTarget(sim, f);
    if (target && !(atEdge && target.kind === 'prop')) return startHold(sim, f, target);
    if (tryClimb(sim, f, true)) return;
  }

  if (pressed('climb') && f.stamina > C.STAMINA.minToGrab) {
    if (tryClimb(sim, f, false)) return;
    const near = findGrabTarget(sim, f);
    if (near?.kind === 'fighter') return startRide(sim, f, sim.fighters[near.id]);
  }

  // Auto-grab assist: catch yourself when you slip off.
  // The wider reach matters: at a full run you are well past the edge before you drop.
  if (f.assist && !f.grounded && f.body.linvel().y < -1.5 && f.stamina > C.STAMINA.minToGrab && f.grabLock <= 0) {
    const found = findLedge(sim, f, 0.25);
    if (found) {
      const l = found.ledge;
      const p = f.body.translation();
      const lethal = sim.map.supportAt(sim, p.x, p.z, p.y) === null;
      const pushingAway = input.mx * l.nx + input.mz * l.nz > 0.5;
      if (l.y - (p.y - C.HALF) > 0.35 && (lethal || !pushingAway)) return startHang(sim, f, found, false);
    }
  }

  if (input.emote && !f.prev.emote && f.grounded) {
    f.emote = { type: input.emote, t: 0 };
    sim.emit('emote', { id: f.id, emote: input.emote });
  }
  if (f.emote) {
    f.emote.t += DT;
    if (f.emote.t > 2.4 || Math.hypot(input.mx, input.mz) > 0.3) f.emote = null;
  }
}

function updateHeld(sim, f, input, pressed) {
  if (f.state === 'ko') return;
  const h = sim.fighters[f.heldBy];
  f.escape += C.GRAB.escapePassive * DT;
  const m = Math.hypot(input.mx, input.mz);
  if (m > 0.5) {
    const dot = (input.mx * f.wiggleDir[0] + input.mz * f.wiggleDir[1]) / m;
    if (dot < 0.2) {
      f.escape += C.GRAB.escapeWiggle;
      f.wiggleDir = [input.mx / m, input.mz / m];
      sim.emit('wiggle', { id: f.id });
    }
  }
  if (pressed('jump')) f.escape += C.GRAB.escapeWiggle;
  // Cling to an edge to tear yourself out of someone's arms.
  if (input.grab && f.escape > 0.25 && f.stamina > C.STAMINA.minToGrab) {
    const found = findLedge(sim, f);
    if (found) return startHang(sim, f, found, true);
  }
  strikes(sim, f, pressed);
  if (f.heldBy !== null && f.escape >= 1 && h.holding) breakFree(sim, f);
}

export function updateFighter(sim, f, input) {
  const pressed = (k) => !!input[k] && !f.prev[k];
  f.t += DT;
  f.jumpBuffer -= DT;
  f.grabLock -= DT;
  f.sinceHit += DT;
  if (f.sinceHit > C.DAZE.decayDelay) f.daze = Math.max(0, f.daze - C.DAZE.decay * DT);
  probeGround(sim, f);
  if (f.thrownBy !== null) {
    f.safeFor = f.grounded && f.state === 'normal' && f.heldBy === null ? f.safeFor + DT : 0;
    if (f.safeFor > 0.4) f.thrownBy = null;
  }
  if (f.grounded && !f.holding && f.state === 'normal') f.stamina = Math.min(1, f.stamina + C.STAMINA.regen * DT);
  f.stamina = Math.max(0, f.stamina);

  if (f.state === 'ko') {
    f.koLeft -= DT;
    if (f.koLeft <= 0) wakeUp(sim, f);
  } else if (f.heldBy !== null) {
    updateHeld(sim, f, input, pressed);
  } else {
    switch (f.state) {
      case 'normal':
        updateNormal(sim, f, input, pressed);
        break;
      case 'stunned':
        f.stunLeft -= DT;
        steer(sim, f, { mx: 0, mz: 0 }, 0, f.grounded ? C.MOVE.stunDecel : 4, 0);
        if (input.grab && !f.grounded && f.stamina > C.STAMINA.minToGrab) tryClimb(sim, f, true);
        if (f.state === 'stunned' && f.stunLeft <= 0) f.state = 'normal';
        break;
      case 'thrown': {
        if (input.grab && f.t > 0.18 && f.stamina > C.STAMINA.minToGrab && tryClimb(sim, f, true)) break;
        const v = f.body.linvel();
        const speed = Math.hypot(v.x, v.y, v.z);
        if (f.t > 0.35 && (f.grounded || Math.abs(v.y) < 0.5) && (speed < 4.5 || f.t > 1.4)) {
          setTumble(f, false);
          f.flying = null;
          f.collider.setCollisionGroups(groups(f.member, ALL));
          f.state = 'stunned';
          f.stunLeft = 0.3;
          const p = f.body.translation();
          f.body.setTranslation({ x: p.x, y: p.y + 0.2, z: p.z }, true);
        }
        break;
      }
      case 'duck':
        steer(sim, f, { mx: 0, mz: 0 }, 0, C.MOVE.decel, 0);
        // Held tight: no wind, no lurch.
        if (f.grounded) f.body.setLinvel({ x: 0, y: f.body.linvel().y, z: 0 }, true);
        if (!input.grab || !sim.map.mustDuck(sim)) {
          f.state = 'normal';
          f.grabLock = 0.25; // still holding the button must not snatch something up
        }
        break;
      case 'hang':
        updateHang(sim, f, input, pressed);
        break;
      case 'climbup':
        updateClimbUp(sim, f);
        break;
      case 'ladder':
        updateLadder(sim, f, input, pressed);
        break;
      case 'ride':
        updateRide(sim, f, input, pressed);
        break;
    }
    if (f.heldBy === null) strikes(sim, f, pressed);
  }
  if (f.holding && f.state !== 'out') carry(sim, f);
  f.prev = { ...input };
}
