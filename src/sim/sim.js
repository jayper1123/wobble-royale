// One round of physics. step(inputs) advances exactly one tick and returns events.
import RAPIER from '@dimforge/rapier3d-compat';
import * as C from './constants.js';
import * as A from './arenaData.js';
import { makeRng } from './rng.js';
import { updateFighter, knockOut, releaseHold, leaveClimb } from './fighter.js';

export { RAPIER };
let ready = null;
export function initPhysics() {
  ready ??= RAPIER.init();
  return ready;
}

const ALL = 0xffff;
// A fighter's only membership bit is its own, so "don't collide with whoever is
// holding you" is a single bit cleared from the held collider's filter.
const G_STATIC = 1;
const G_PROP = 4;
const fighterBit = (i) => 8 << i;
export const groups = (member, filter) => ((member << 16) | filter) >>> 0;

export class Sim {
  constructor({ seed = 1, count = 4, assist = [] } = {}) {
    this.rng = makeRng(seed);
    this.tick = 0;
    this.time = 0;
    this.events = [];
    this.netIntact = true;
    this.trail = []; // recent fighter positions, only kept for online lag compensation
    this.world = new RAPIER.World({ x: 0, y: C.GRAVITY, z: 0 });
    this.world.timestep = C.DT;
    this.#buildStatic();
    this.#buildCrate();
    this.#buildPlank();
    this.props = A.PROP_SPAWNS.map((s, i) => this.#spawnProp(s, i));

    const order = [0, 1, 2, 3];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    this.fighters = [];
    for (let i = 0; i < count; i++) {
      const [x, z] = A.SPAWNS[order[i]];
      this.fighters.push(this.#spawnFighter(i, x, z, assist[i] ?? true));
    }
    this.world.step();
  }

  free() {
    this.world.free();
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

  #fixedBox(x, y, z, hx, hy, hz) {
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.8).setCollisionGroups(groups(G_STATIC, ALL)),
    );
  }

  #buildStatic() {
    const d = A.BUILDING_DEPTH;
    for (const [x0, x1, z0, z1] of A.ROOF_BLOCKS) this.#fixedBox((x0 + x1) / 2, -d / 2, (z0 + z1) / 2, (x1 - x0) / 2, d / 2, (z1 - z0) / 2);
    const h = A.CURB_HEIGHT / 2;
    for (const [x0, x1, z0, z1] of A.CURBS) this.#fixedBox((x0 + x1) / 2, h, (z0 + z1) / 2, (x1 - x0) / 2, h, (z1 - z0) / 2);
    const s = A.SCAFFOLD;
    this.#fixedBox((s.x0 + s.x1) / 2, s.y - s.thick / 2, (s.z0 + s.z1) / 2, (s.x1 - s.x0) / 2, s.thick / 2, (s.z1 - s.z0) / 2);
    // Cement vat rim: a ring of short walls. Walk into it and you stop; get thrown over it and you're done.
    const m = A.MIXER;
    const seg = 12;
    const r = (m.inner + m.outer) / 2;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid((m.outer - m.inner) / 2, m.rim / 2, (Math.PI * m.outer) / seg)
          .setTranslation(m.x + Math.cos(a) * r, m.rim / 2, m.z + Math.sin(a) * r)
          .setRotation({ x: 0, y: Math.sin(-a / 2), z: 0, w: Math.cos(-a / 2) })
          .setCollisionGroups(groups(G_STATIC, ALL)),
      );
    }
  }

  #buildCrate() {
    const c = A.craneCrate(0);
    this.crate = { x: c.x, z: c.z, angle: c.angle, vx: 0, vz: 0 };
    this.crate.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, A.CRATE.top - A.CRATE.hy, c.z),
    );
    this.crate.collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(A.CRATE.hx, A.CRATE.hy, A.CRATE.hz).setFriction(0.9).setCollisionGroups(groups(G_STATIC, ALL)),
      this.crate.body,
    );
  }

  #buildPlank() {
    const p = A.PLANK;
    const anchor = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, p.y, p.z));
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setAngularDamping(1.5).setCanSleep(false),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(p.hx, p.hy, p.hz).setMass(2.4).setFriction(0.9).setCollisionGroups(groups(G_STATIC, ALL)),
      body,
    );
    const joint = this.world.createImpulseJoint(
      RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }),
      anchor,
      body,
      true,
    );
    joint.setLimits(-p.limit, p.limit);
    this.plank = body;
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
    else col = RAPIER.ColliderDesc.cylinder(def.hh, def.r);
    col.setMass(def.mass).setFriction(0.7).setRestitution(0.2).setCollisionGroups(groups(G_PROP, ALL));
    const collider = this.world.createCollider(col, body);
    return { id, kind, def, body, collider, member: G_PROP, heldBy: null, flying: null, gone: false };
  }

  #spawnFighter(i, x, z, assist) {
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
      lastHitTick: -9999,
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
      stats: { kos: 0, throws: 0, hits: 0, grabs: 0, climbs: 0, saves: 0 },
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

    const c = A.craneCrate(this.time);
    this.crate.vx = (c.x - this.crate.x) / C.DT;
    this.crate.vz = (c.z - this.crate.z) / C.DT;
    Object.assign(this.crate, { x: c.x, z: c.z, angle: c.angle });
    this.crate.body.setNextKinematicTranslation({ x: c.x, y: A.CRATE.top - A.CRATE.hy, z: c.z });

    for (const f of this.fighters) if (f.state !== 'out') updateFighter(this, f, inputs[f.id]);
    this.world.step();
    this.#flyingHits();
    this.#hazards();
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
        const heavy = m.kind === 'barrel' || !m.def;
        t.body.setLinvel({ x: v.x * inv * (heavy ? 9 : 6), y: heavy ? 4.5 : 3, z: v.z * inv * (heavy ? 9 : 6) }, true);
        leaveClimb(this, t);
        releaseHold(this, t);
        t.daze += heavy ? 2.2 : 1.3;
        t.sinceHit = 0;
        if (by !== null && by !== t.id) {
          t.lastHitBy = by;
          t.lastHitTick = this.tick;
          this.fighters[by].stats.throws++;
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

  #hazards() {
    const m = A.MIXER;
    for (const f of this.fighters) {
      if (f.state === 'out') continue;
      const p = f.body.translation();
      const v = f.body.linvel();
      if (Math.hypot(p.x - m.x, p.z - m.z) < m.inner && p.y < C.HALF + 0.65) this.eliminate(f, 'cement');
      else if (p.y < -3.2 && A.inRect(p.x, p.z, A.HOLE, 0.2)) this.eliminate(f, 'shaft');
      else if (this.netIntact && A.inRect(p.x, p.z, A.NET) && v.y < 0 && p.y - C.HALF < A.NET.y && p.y > A.NET.y - 1.5) {
        this.netIntact = false;
        releaseHold(this, f);
        f.body.setLinvel({ x: 6.2, y: 16, z: v.z * 0.3 }, true);
        if (f.state !== 'ko') {
          f.state = 'normal';
          f.body.setGravityScale(1, true);
        }
        this.emit('net', { x: p.x, y: A.NET.y, z: p.z, id: f.id });
      } else if (p.y < -7.5) this.eliminate(f, f.groundKind === 'crate' ? 'crane' : 'fall');
    }
    for (const pr of this.props) {
      if (pr.gone) continue;
      const p = pr.body.translation();
      const inVat = Math.hypot(p.x - m.x, p.z - m.z) < m.inner && p.y < 0.55;
      if (p.y < -9 || inVat) {
        if (inVat) this.emit('splash', { x: p.x, y: m.rim, z: p.z, small: true });
        if (pr.heldBy !== null) releaseHold(this, this.fighters[pr.heldBy]);
        pr.gone = true;
        pr.body.setEnabled(false);
      }
    }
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
    if (f.lastHitBy !== null && this.tick - f.lastHitTick < 7 / C.DT) {
      by = f.lastHitBy;
      this.fighters[by].stats.kos++;
    }
    if (cause === 'cement') this.emit('splash', { x: p.x, y: A.MIXER.rim, z: p.z });
    this.emit('out', { id: f.id, cause, by, x: p.x, y: p.y, z: p.z });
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
