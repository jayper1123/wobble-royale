// Bots only see sim state and only act through an input frame, like any player.
import * as C from '../sim/constants.js';
import * as A from '../sim/arenaData.js';
import { emptyInput } from '../sim/input.js';
import { makeRng } from '../sim/rng.js';
import { heldObject } from '../sim/fighter.js';

const DIFFICULTY = {
  easy: { rest: 3.4, think: 0.42, aim: 0.55, punch: 0.45, grab: 0.3, butt: 0.04, mistake: 0.07, recover: 0.5, wiggle: 0.35, climbDelay: 0.9, leader: 0.1 },
  normal: { rest: 2.6, think: 0.26, aim: 0.28, punch: 0.65, grab: 0.45, butt: 0.06, mistake: 0.035, recover: 0.8, wiggle: 0.22, climbDelay: 0.45, leader: 0.25 },
  hard: { rest: 1.3, think: 0.13, aim: 0.1, punch: 0.92, grab: 0.72, butt: 0.13, mistake: 0.012, recover: 0.95, wiggle: 0.13, climbDelay: 0.18, leader: 0.4 },
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Can a bot stand here without dying? */
function safe(sim, x, z, y) {
  if (y < 1.6 && Math.hypot(x - A.MIXER.x, z - A.MIXER.z) < A.MIXER.outer + 0.25) return false;
  return A.supportAt(x, z, y, sim.crate) !== null;
}

/** Turn a desired heading into one that doesn't walk into a hazard. */
function avoid(sim, p, dx, dz) {
  const feet = p.y - C.HALF;
  const base = Math.atan2(dx, dz);
  for (const off of [0, 0.5, -0.5, 1.05, -1.05, 1.6, -1.6, 2.4, -2.4]) {
    const a = base + off;
    const x = Math.sin(a);
    const z = Math.cos(a);
    if (safe(sim, p.x + x * 0.8, p.z + z * 0.8, feet) && safe(sim, p.x + x * 1.5, p.z + z * 1.5, feet)) return [x, z];
  }
  return [0, 0];
}

/** Places you can throw someone to get rid of them. `range` is how close to be before letting go. */
function disposals(p) {
  return [
    { x: A.ROOF.x0 - 2, z: p.z, d: p.x - A.ROOF.x0, range: 2.6 },
    { x: A.ROOF.x1 + 2, z: p.z, d: A.ROOF.x1 - p.x, range: 2.6 },
    { x: p.x, z: A.ROOF.z0 - 2, d: p.z - A.ROOF.z0, range: 2.6 },
    { x: p.x, z: A.ROOF.z1 + 2, d: A.ROOF.z1 - p.z, range: 2.6 },
    { x: A.MIXER.x, z: A.MIXER.z, d: Math.hypot(p.x - A.MIXER.x, p.z - A.MIXER.z), range: 3.6, soft: true },
    { x: (A.HOLE.x0 + A.HOLE.x1) / 2, z: (A.HOLE.z0 + A.HOLE.z1) / 2, d: Math.hypot(p.x - 4.05, p.z + 2.15), range: 3.4, soft: true },
  ];
}

export function createBot(id, difficulty, seed) {
  const rng = makeRng(seed * 31 + id * 977 + 5);
  const d = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
  const bot = {
    id,
    d,
    nextThink: rng.range(0, 0.4),
    target: null,
    prop: null,
    dump: null,
    move: [0, 0],
    press: {},
    grabbing: false,
    grabUntil: 0,
    careless: 0,
    willRecover: null,
    hangSince: null,
    wiggle: 0,
    wiggleSign: 1,
    lastKos: 0,
    wins: [],
    celebrate: 0,
    restUntil: 0,
    strafe: 1,
    stuck: 0,

    update(sim, wins = []) {
      this.wins = wins;
      const f = sim.fighters[id];
      const out = emptyInput();
      if (f.state === 'out' || f.state === 'ko') {
        this.grabbing = false;
        return out;
      }
      const p = f.body.translation();
      const feet = p.y - C.HALF;
      const now = sim.time;
      this.press = {};

      const overVoid = A.supportAt(p.x, p.z, Math.max(feet, 0), sim.crate) === null;
      const falling = !f.grounded && (feet < -0.25 || (overVoid && f.body.linvel().y < -1));

      if (f.heldBy !== null) return this.struggle(sim, f, out);
      if (f.state === 'hang') return this.hanging(sim, f, out);
      this.hangSince = null;
      if (falling) {
        this.willRecover ??= rng.chance(d.recover);
        out.grab = this.willRecover;
        // Steer back towards the middle while falling.
        const m = Math.hypot(p.x, p.z) || 1;
        out.mx = -p.x / m;
        out.mz = -p.z / m;
        return out;
      }
      this.willRecover = null;

      if (f.stats.kos > this.lastKos) {
        this.lastKos = f.stats.kos;
        if (rng.chance(0.6)) this.celebrate = now + 1.1;
      }
      if (now < this.celebrate && !f.holding) {
        out.emote = 1 + (Math.floor(this.celebrate * 7) % 4);
        return out;
      }

      if (f.holding) return this.carrying(sim, f, out);

      if (now >= this.nextThink) {
        this.nextThink = now + d.think * rng.range(0.7, 1.4);
        this.think(sim, f);
      }
      Object.assign(out, this.press);
      [out.mx, out.mz] = this.move;
      // Look where you're going every tick, unless this is one of those moments.
      if (!this.careless && f.state === 'normal' && f.grounded && feet < 1 && (out.mx || out.mz)) {
        const len = Math.hypot(out.mx, out.mz);
        if (len > 0.5) [out.mx, out.mz] = avoid(sim, p, out.mx / len, out.mz / len);
      }
      out.grab = now < this.grabUntil;
      return out;
    },

    think(sim, f) {
      const p = f.body.translation();
      const feet = p.y - C.HALF;
      const foes = sim.fighters.filter((o) => o.id !== id && o.state !== 'out' && o.heldBy !== id);
      if (!foes.length) {
        this.move = [0, 0];
        return;
      }
      if (this.careless > 0) this.careless--;
      else if (rng.chance(d.mistake * 0.4)) this.careless = 2; // stops looking where it's going

      const scored = foes.map((o) => {
        const q = o.body.translation();
        let s = dist(p, q) + Math.abs(q.y - p.y) * 1.5;
        if (o.state === 'ko' || o.state === 'stunned') s -= 2.5;
        if (o.state === 'hang') s -= 1;
        if (this.target === o.id) s -= 1.2;
        const best = Math.max(0, ...this.wins);
        const leading = best > 0 && this.wins[o.id] === best; // whoever is winning the match
        if (leading && rng.chance(d.leader)) s -= 3;
        return [s, o];
      });
      scored.sort((a, b) => a[0] - b[0]);
      const t = scored[0][1];
      this.target = t.id;
      const q = t.body.translation();
      const range = dist(p, q);
      const rise = q.y - p.y;
      let gx = q.x;
      let gz = q.z;

      // Sometimes fetch something to throw.
      if (this.prop === null && range > 4 && rng.chance(0.14)) {
        const near = sim.props.filter((pr) => !pr.gone && pr.heldBy === null && dist(p, pr.body.translation()) < 3.5);
        if (near.length) this.prop = rng.pick(near).id;
      }
      if (this.prop !== null) {
        const pr = sim.props[this.prop];
        const r = pr.body.translation();
        if (pr.gone || pr.heldBy !== null || dist(p, r) > 5 || range < 1.8) this.prop = null;
        else {
          gx = r.x;
          gz = r.z;
          if (dist(p, r) < 1.3) this.grabUntil = sim.time + 0.3;
        }
      }

      let dx = gx - p.x;
      let dz = gz - p.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const noise = rng.range(-d.aim, d.aim);
      [dx, dz] = [dx * Math.cos(noise) - dz * Math.sin(noise), dx * Math.sin(noise) + dz * Math.cos(noise)];

      // Target is higher up: use the ladder, or jump and grab the edge.
      if (rise > 1.1 && this.prop === null) {
        const ladder = A.LADDERS[0];
        const onScaffold = A.inRect(q.x, q.z, A.SCAFFOLD, 0.6);
        if (onScaffold) {
          const lx = ladder.x + ladder.nx * 0.5 - p.x;
          const lz = ladder.z + ladder.nz * 0.5 - p.z;
          const l = Math.hypot(lx, lz);
          if (l < 0.7) {
            this.move = [-ladder.nx, -ladder.nz];
            this.press.climb = true;
            return;
          }
          dx = lx / l;
          dz = lz / l;
        } else if (range < 3) {
          this.press.jump = true;
          this.grabUntil = sim.time + 0.7;
        }
      }

      if (f.state === 'ladder') {
        this.move = [0, -1];
        return;
      }

      this.move = this.careless ? [dx, dz] : avoid(sim, p, dx, dz);
      // Don't strut off the scaffold or crate into nothing.
      if (!this.careless && feet > 1.5 && !safe(sim, p.x + this.move[0], p.z + this.move[1], 0.1)) this.move = [0, 0];

      const v = f.body.linvel();
      this.stuck = Math.hypot(v.x, v.z) < 0.8 && range > 1.8 ? this.stuck + 1 : 0;
      if (this.stuck > 2) {
        this.press.jump = true;
        this.stuck = 0;
      }

      // Catch a breath between flurries: circle the target instead of mashing.
      const resting = sim.time < this.restUntil && t.state !== 'ko';
      if (resting && range < 3 && this.prop === null && Math.abs(rise) < 1.3) {
        const away = range < 2 ? -0.7 : 0.1;
        this.move = avoid(sim, p, -dz * this.strafe + dx * away, dx * this.strafe + dz * away);
      } else if (this.prop === null && range < 1.75 && Math.abs(rise) < 1.3) {
        if (rng.chance(0.4)) {
          this.restUntil = sim.time + d.rest * rng.range(0.6, 1.5);
          this.strafe = rng.chance(0.5) ? 1 : -1;
        }
        const helpless = t.state === 'ko' || t.state === 'stunned';
        const roll = rng();
        const warmup = sim.time < 6; // square up first; nobody gets yeeted in the opening seconds
        if (!warmup && ((t.state === 'ko' && rng.chance(d.grab + 0.35)) || roll < (helpless ? d.grab + 0.3 : d.grab * 0.12))) {
          this.grabUntil = sim.time + 0.35;
          this.move = [dx, dz];
        } else if (!warmup && rng.chance(d.butt)) this.press.headbutt = true;
        else if (rng.chance(d.punch)) {
          this.press[rng.chance(0.5) ? 'punchL' : 'punchR'] = true;
          if (range < 1.1) this.move = [dx * 0.25, dz * 0.25];
        }
      } else if (rng.chance(d.mistake * 0.5)) {
        this.press[rng.chance(0.3) ? 'headbutt' : 'punchR'] = true; // swinging at air
      }
      if (rng.chance(0.02) || (range > 2 && range < 3.5 && rng.chance(d.mistake))) this.press.jump = true;
    },

    carrying(sim, f, out) {
      const p = f.body.translation();
      const held = heldObject(sim, f);
      const isFighter = f.holding.kind === 'fighter';
      this.grabUntil = 0;
      this.prop = null;
      out.grab = true;

      if (!isFighter) {
        const foe = sim.fighters[this.target ?? 0];
        const t = foe && foe.id !== id && foe.state !== 'out' ? foe : sim.fighters.find((o) => o.id !== id && o.state !== 'out');
        if (!t) {
          out.grab = false;
          return out;
        }
        const q = t.body.translation();
        const range = dist(p, q) || 1;
        const a = Math.atan2(q.x - p.x, q.z - p.z) + Math.sin(sim.time * 7 + id) * d.aim * 0.4;
        out.mx = Math.sin(a);
        out.mz = Math.cos(a);
        if ((range < 6.5 && f.holdTime > 0.25 + d.think) || f.holdTime > 2.5) out.grab = false;
        else [out.mx, out.mz] = avoid(sim, p, out.mx, out.mz);
        return out;
      }

      if (!this.dump || this.dump.for !== held.id) {
        const options = disposals(p).map((o) => ({ ...o, score: o.d + rng.range(0, 2.5) + (o.soft ? -1 : 0) }));
        options.sort((a, b) => a.score - b.score);
        this.dump = { ...options[0], for: held.id };
      }
      const spot = disposals(p).find((o) => o.soft === this.dump.soft && (o.soft ? o.x === this.dump.x : Math.abs(o.x - this.dump.x) < 0.01 || Math.abs(o.z - this.dump.z) < 0.01)) ?? this.dump;
      const dx = this.dump.x - p.x || 0;
      const dz = this.dump.z - p.z || 0;
      const len = Math.hypot(dx, dz) || 1;
      out.mx = dx / len;
      out.mz = dz / len;
      const toSpot = this.dump.soft ? Math.hypot(dx, dz) : spot.d;
      const brink = !safe(sim, p.x + out.mx * 1.1, p.z + out.mz * 1.1, p.y - C.HALF);
      const panic = f.stamina < 0.25 || held.escape > 0.75;
      if ((toSpot < this.dump.range && f.holdTime > 0.18) || brink || panic || f.holdTime > 4) {
        out.grab = false;
        this.dump = null;
      } else if (this.dump.soft) [out.mx, out.mz] = avoid(sim, p, out.mx, out.mz);
      return out;
    },

    struggle(sim, f, out) {
      this.wiggle -= C.DT;
      if (this.wiggle <= 0) {
        this.wiggle = d.wiggle * rng.range(0.8, 1.5);
        this.wiggleSign *= -1;
        if (rng.chance(d.punch * 0.45)) out[rng.chance(0.5) ? 'punchL' : 'punchR'] = true;
        if (rng.chance(d.butt)) out.headbutt = true;
      }
      out.mx = this.wiggleSign;
      out.grab = rng.chance(d.recover);
      return out;
    },

    hanging(sim, f, out) {
      this.hangSince ??= sim.time;
      this.willRecover ??= rng.chance(d.recover);
      out.grab = this.willRecover;
      if (sim.time - this.hangSince > d.climbDelay) {
        if (this.willRecover) out.climb = Math.floor(sim.time * 10) % 2 === 0;
        else out.grab = false;
      }
      return out;
    },
  };
  return bot;
}
