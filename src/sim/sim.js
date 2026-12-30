// One round of physics. step(inputs) advances exactly one tick and returns events.
import RAPIER from '@dimforge/rapier3d-compat';
import * as C from './constants.js';
import * as A from './arenaData.js';
import { makeRng } from './rng.js';
import { updateFighter, knockOut, releaseHold, leaveClimb } from './fighter.js';
import { ALL, G_PROP, fighterBit, groups } from './physics.js';
import { mapById } from './maps/index.js';

export { RAPIER, groups };
let ready = null;
export function initPhysics() {
  ready ??= RAPIER.init();
  return ready;
}

export class Sim {
  constructor({ seed = 1, count = 4, assist = [], teams = [], map = 'rooftop' } = {}) {
    this.map = mapById(map);
    this.seed = seed;
    this.rng = makeRng(seed);
    this.tick = 0;
    this.time = 0;
    this.events = [];
    this.trail = []; // recent fighter positions, only kept for online lag compensation
    this.world = new RAPIER.World({ x: 0, y: C.GRAVITY, z: 0 });
    this.world.timestep = C.DT;
    this.map.build(this);
    this.props = this.map.props.map((s, i) => this.#spawnProp(s, i));

    this.fighters = [];
    const spots = this.#spawnSpots(count, teams);
    for (let i = 0; i < count; i++) this.fighters.push(this.#spawnFighter(i, ...spots[i], assist[i] ?? true, teams[i] ?? null));
    this.world.step();
  }

  free() {
    this.world.free();
  }

  /** Where everyone starts: shuffled, and in team games each team on its own side. */
  #spawnSpots(count, teams) {
    const shuffle = (list) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    const all = this.map.spawns;
    // Up to four use the first four spots; bigger games use all eight.
    if (teams[0] === undefined || teams[0] === null) return shuffle(all.slice(0, count > 4 ? all.length : 4));
    const across = [...all].sort((a, b) => a[0] - b[0]);
    const sides = [shuffle(across.slice(0, 4)), shuffle(across.slice(4))];
    // A team of five or more (custom games) borrows from the other half.
    return Array.from({ length: count }, (_, i) => sides[teams[i]].pop() ?? sides[1 - teams[i]].pop());
  }

  /** Whether two fighter ids are on the same team. */
  friends(a, b) {
    const team = this.fighters[a].team;
    return a !== b && team !== null && this.fighters[b].team === team;
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  /**
   * Where `other` was on `viewer`'s screen. Online players see opponents a little in
   * the past (`viewer.viewLag` ticks), so their punches and grabs are judged there.
   * Offline and for bots the lag is 0 and this is simply the current position.
   */
  seen(viewer, other) {
    if (!viewer.viewLag || !this.trail.length) return other.body.translation();
    return this.trail[Math.max(0, this.trail.length - 1 - viewer.viewLag)][other.id];
  }

  alive() {
    return this.fighters.filter((f) => f.state !== 'out');
  }

  #spawnProp([kind, x, y, z, orient], id) {
    const def = A.PROP_KINDS[kind];
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinearDamping(0.1).setAngularDamping(0.25);
    const h = Math.SQRT1_2;
    if (orient === 'x') desc.setRotation({ x: 0, y: 0, z: h, w: h });
    if (orient === 'z') desc.setRotation({ x: h, y: 0, z: 0, w: h });
    const body = this.world.createRigidBody(desc);
    let col;
    if (def.shape === 'box') col = RAPIER.ColliderDesc.cuboid(...def.half);
    else if (def.shape === 'cone') col = RAPIER.ColliderDesc.cone(def.hh, def.r);
    else if (def.shape === 'ball') col = RAPIER.ColliderDesc.ball(def.r);
    else col = RAPIER.ColliderDesc.cylinder(def.hh, def.r);
    col.setMass(def.mass).setFriction(0.7).setRestitution(0.2).setCollisionGroups(groups(G_PROP, ALL));
    const collider = this.world.createCollider(col, body);
    return { id, kind, def, body, collider, member: G_PROP, heldBy: null, flying: null, gone: false };
  }

  #spawnFighter(i, x, z, assist, team) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, C.HALF + 0.02, z).setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.6),
    );
    body.setEnabledRotations(false, false, false, true);
    const member = fighterBit(i);
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(C.BODY.halfHeight, C.BODY.radius)
        .setMass(1)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setCollisionGroups(groups(member, ALL)),
      body,
    );
    return {
      id: i,
      team,
      body,
      collider,
      member,
      assist,
      yaw: Math.atan2(-x, -z),
      state: 'normal',
      t: 0,
      grounded: true,
      groundKind: 'roof',
      airTime: 0,
      jumpBuffer: 0,
      stamina: 1,
      daze: 0,
      sinceHit: 10,
      koLeft: 0,
      stunLeft: 0,
      lastHitBy: null,
      lastHow: null, // 'punch' | 'bonk' | 'grab' | 'throw' | 'prop', for the kill feed
      hazard: null, // the last thing without an owner that hit us, and when
      hazardTick: 0,
      lastHitTick: -9999,
      thrownBy: null, // whoever last threw us, until we are safely back on our feet
      safeFor: 0,
      holding: null,
      holdTime: 0,
      heldBy: null,
      escape: 0,
      wiggleDir: [0, 0],
      grabLock: 0,
      punch: null,
      punchCd: [0, 0],
      butt: null,
      buttCd: 0,
      hang: null,
      ladder: null,
      climb: null,
      mount: null,
      viewLag: 0,
      flying: null,
      emote: null,
      prev: {},
      stats: { kos: 0, throws: 0, hits: 0, grabs: 0, climbs: 0, saves: 0, teamkills: 0 },
      outTick: null,
      outCause: null,
    };
  }

  pos(o) {
    return o.body.translation();
  }

  step(inputs) {
    this.events = [];
    this.tick++;
    this.time = this.tick * C.DT;

    this.map.preStep?.(this);
    for (const f of this.fighters) if (f.state !== 'out') updateFighter(this, f, inputs[f.id]);
    this.world.step();
    this.map.postStep?.(this);
    this.#flyingHits();
    this.map.hazards(this);
    if (this.fighters.some((f) => f.viewLag)) {
      this.trail.push(this.fighters.map((f) => ({ ...f.body.translation() })));
      if (this.trail.length > 30) this.trail.shift();
    }
    return this.events;
  }

  /** Thrown props, thrown fighters and fast barrels knock over whoever they touch. */
  #flyingHits() {
    const movers = [];
    for (const p of this.props) if (!p.gone && p.heldBy === null) movers.push([p, p.kind === 'barrel' ? 0.9 : 0.75]);
    for (const f of this.fighters) if (f.state !== 'out' && f.flying && f.heldBy === null) movers.push([f, 1.05]);

    for (const [m, radius] of movers) {
      const v = m.body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (m.flying) {
        m.flying.t += C.DT;
        if (m.flying.t > 0.2 && m.flying.t < 0.25) m.collider.setCollisionGroups(groups(m.member, ALL));
        if (m.flying.t > 2.5 || (m.flying.t > 0.4 && speed < 2)) {
          m.collider.setCollisionGroups(groups(m.member, ALL));
          m.flying = null;
        }
      }
      const roller = !m.flying && m.kind === 'barrel' && speed > 3.6;
      if (!(m.flying && speed > 4.5) && !roller) continue;
      const hitSet = m.flying ? m.flying.hit : (m.rollHit ??= new Set());
      const a = m.body.translation();
      for (const t of this.fighters) {
        if (t === m || t.state === 'out' || t.heldBy !== null || hitSet.has(t.id)) continue;
        if (m.flying && m.flying.by === t.id && m.flying.t < 0.6) continue;
        const b = t.body.translation();
        if (Math.hypot(a.x - b.x, a.z - b.z) > radius + 0.25 || Math.abs(a.y - b.y) > 1.3) continue;
        hitSet.add(t.id);
        const inv = 1 / (Math.hypot(v.x, v.z) || 1);
        const by = m.flying ? m.flying.by : null;
        const heavy = !m.def || !!m.def.heavy;
        t.body.setLinvel({ x: v.x * inv * (heavy ? 9 : 6), y: heavy ? 4.5 : 3, z: v.z * inv * (heavy ? 9 : 6) }, true);
        leaveClimb(this, t);
        releaseHold(this, t);
        t.daze += heavy ? 2.2 : 1.3;
        t.sinceHit = 0;
        if (by !== null && by !== t.id && !this.friends(by, t.id)) {
          t.lastHitBy = by;
          t.lastHitTick = this.tick;
          t.lastHow = m.def ? 'prop' : 'throw';
          this.fighters[by].stats.throws++;
        } else if (by === null || by === t.id) {
          t.hazard = 'prop';
          t.hazardTick = this.tick;
        }
        if (t.daze >= C.DAZE.ko) knockOut(this, t);
        else if (t.state !== 'ko') {
          t.state = 'stunned';
          t.stunLeft = 0.45;
        }
        this.emit('thunk', { x: b.x, y: b.y + 0.4, z: b.z, by, target: t.id });
      }
    }
    for (const p of this.props) if (p.rollHit && Math.hypot(p.body.linvel().x, p.body.linvel().z) < 1.5) p.rollHit = null;
  }

  removeProp(pr) {
    if (pr.heldBy !== null) releaseHold(this, this.fighters[pr.heldBy]);
    pr.gone = true;
    pr.body.setEnabled(false);
  }

  eliminate(f, cause) {
    const p = { ...f.body.translation() };
    releaseHold(this, f);
    if (f.heldBy !== null) releaseHold(this, this.fighters[f.heldBy]);
    leaveClimb(this, f);
    f.state = 'out';
    f.outTick = this.tick;
    f.outCause = cause;
    f.emote = null;
    f.body.setEnabled(false);
    let by = null;
    let teamkill = false;
    if (f.lastHitBy !== null && this.tick - f.lastHitTick < 7 / C.DT) {
      by = f.lastHitBy;
      this.fighters[by].stats.kos++;
      teamkill = this.friends(by, f.id);
      if (teamkill) this.fighters[by].stats.teamkills++;
    }
    // Thrown out by your own side: that hands the other team the round.
    const teamThrow = f.thrownBy !== null && this.friends(f.thrownBy, f.id);
    if (cause === 'cement') this.emit('splash', { x: p.x, y: A.MIXER.rim, z: p.z });
    // A hazard counts if it is recent, and nobody has had a go at them since.
    const hazard = f.hazard !== null && this.tick - f.hazardTick < 5 / C.DT && (by === null || f.hazardTick >= f.lastHitTick) ? f.hazard : null;
    // The server picks the kill-feed line, so every screen reads the same one.
    const n = (Math.imul(this.seed ^ (this.tick * 31 + f.id), 2654435761) >>> 8) % 997;
    const how = by === null ? null : f.lastHow;
    const mate = teamThrow ? f.thrownBy : null;
    this.emit('out', { id: f.id, cause, by, how, hazard, mate, teamkill, teamThrow, n, x: p.x, y: p.y, z: p.z });
  }

  /** Compact state hash, used by the determinism test (and later by netcode desync checks). */
  hash() {
    let h = 2166136261;
    const mix = (n) => {
      h = Math.imul(h ^ (Math.round(n * 1000) | 0), 16777619) >>> 0;
    };
    for (const o of [...this.fighters, ...this.props]) {
      const p = o.body.translation();
      mix(p.x);
      mix(p.y);
      mix(p.z);
    }
    return h;
  }
}
