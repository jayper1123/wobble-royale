// Construction Site Rooftop: curbs, scaffold, crane crate, seesaw, cement vat and safety net.
import RAPIER from '@dimforge/rapier3d-compat';
import * as C from '../constants.js';
import * as A from '../arenaData.js';
import { ALL, G_STATIC, groups, fixedBox } from '../physics.js';
import { releaseHold } from '../fighter.js';

const STILL = { x: 0, z: 0 };

function buildStatic(world) {
  const d = A.BUILDING_DEPTH;
  for (const [x0, x1, z0, z1] of A.ROOF_BLOCKS) fixedBox(world, (x0 + x1) / 2, -d / 2, (z0 + z1) / 2, (x1 - x0) / 2, d / 2, (z1 - z0) / 2);
  const h = A.CURB_HEIGHT / 2;
  for (const [x0, x1, z0, z1] of A.CURBS) fixedBox(world, (x0 + x1) / 2, h, (z0 + z1) / 2, (x1 - x0) / 2, h, (z1 - z0) / 2);
  const s = A.SCAFFOLD;
  fixedBox(world, (s.x0 + s.x1) / 2, s.y - s.thick / 2, (s.z0 + s.z1) / 2, (s.x1 - s.x0) / 2, s.thick / 2, (s.z1 - s.z0) / 2);
  // Cement vat rim: a ring of short walls. Walk into it and you stop; get thrown over it and you're done.
  const m = A.MIXER;
  const seg = 12;
  const r = (m.inner + m.outer) / 2;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid((m.outer - m.inner) / 2, m.rim / 2, (Math.PI * m.outer) / seg)
        .setTranslation(m.x + Math.cos(a) * r, m.rim / 2, m.z + Math.sin(a) * r)
        .setRotation({ x: 0, y: Math.sin(-a / 2), z: 0, w: Math.cos(-a / 2) })
        .setCollisionGroups(groups(G_STATIC, ALL)),
    );
  }
}

function buildCrate(sim) {
  const c = A.craneCrate(0);
  sim.crate = { x: c.x, z: c.z, angle: c.angle, vx: 0, vz: 0 };
  sim.crate.body = sim.world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, A.CRATE.top - A.CRATE.hy, c.z),
  );
  sim.crate.collider = sim.world.createCollider(
    RAPIER.ColliderDesc.cuboid(A.CRATE.hx, A.CRATE.hy, A.CRATE.hz).setFriction(0.9).setCollisionGroups(groups(G_STATIC, ALL)),
    sim.crate.body,
  );
}

function buildPlank(sim) {
  const p = A.PLANK;
  const anchor = sim.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, p.y, p.z));
  const body = sim.world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setAngularDamping(1.5).setCanSleep(false),
  );
  sim.world.createCollider(
    RAPIER.ColliderDesc.cuboid(p.hx, p.hy, p.hz).setMass(2.4).setFriction(0.9).setCollisionGroups(groups(G_STATIC, ALL)),
    body,
  );
  const joint = sim.world.createImpulseJoint(
    RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }),
    anchor,
    body,
    true,
  );
  joint.setLimits(-p.limit, p.limit);
  sim.plank = body;
}

export const rooftop = {
  id: 'rooftop',
  props: A.PROP_SPAWNS,
  spawns: A.SPAWNS,
  ladders: A.LADDERS,
  /** Below this (feet height) you are certainly not standing on anything. */
  fallLine: -0.25,

  build(sim) {
    buildStatic(sim.world);
    buildCrate(sim);
    buildPlank(sim);
    sim.netIntact = true;
  },

  preStep(sim) {
    const c = A.craneCrate(sim.time);
    sim.crate.vx = (c.x - sim.crate.x) / C.DT;
    sim.crate.vz = (c.z - sim.crate.z) / C.DT;
    Object.assign(sim.crate, { x: c.x, z: c.z, angle: c.angle });
    sim.crate.body.setNextKinematicTranslation({ x: c.x, y: A.CRATE.top - A.CRATE.hy, z: c.z });
  },

  hazards(sim) {
    const m = A.MIXER;
    for (const f of sim.fighters) {
      if (f.state === 'out') continue;
      const p = f.body.translation();
      const v = f.body.linvel();
      if (Math.hypot(p.x - m.x, p.z - m.z) < m.inner && p.y < C.HALF + 0.65) sim.eliminate(f, 'cement');
      else if (p.y < -3.2 && A.inRect(p.x, p.z, A.HOLE, 0.2)) sim.eliminate(f, 'shaft');
      else if (sim.netIntact && A.inRect(p.x, p.z, A.NET) && v.y < 0 && p.y - C.HALF < A.NET.y && p.y > A.NET.y - 1.5) {
        sim.netIntact = false;
        releaseHold(sim, f);
        f.body.setLinvel({ x: 6.2, y: 16, z: v.z * 0.3 }, true);
        if (f.state !== 'ko') {
          f.state = 'normal';
          f.body.setGravityScale(1, true);
        }
        sim.emit('net', { x: p.x, y: A.NET.y, z: p.z, id: f.id });
      } else if (p.y < -7.5) sim.eliminate(f, f.groundKind === 'crate' ? 'crane' : 'fall');
    }
    for (const pr of sim.props) {
      if (pr.gone) continue;
      const p = pr.body.translation();
      const inVat = Math.hypot(p.x - m.x, p.z - m.z) < m.inner && p.y < 0.55;
      if (p.y < -9 || inVat) {
        if (inVat) sim.emit('splash', { x: p.x, y: m.rim, z: p.z, small: true });
        sim.removeProp(pr);
      }
    }
  },

  // ---- online: the server writes this state, clients read and replay it
  write(w, sim) {
    w.u8(sim.netIntact ? 1 : 0);
    w.f32(sim.crate.x);
    w.f32(sim.crate.z);
    w.f32(sim.crate.angle);
    w.quat(sim.plank.rotation());
    w.vec(sim.plank.translation());
  },
  read: (r) => ({ netIntact: r.u8() === 1, crate: { x: r.f32(), z: r.f32(), angle: r.f32() }, plank: { q: r.quat(), p: r.vec() } }),
  /** A client's copy of the sim: the fields the renderer reads. */
  mirror(sim, makeBody) {
    sim.netIntact = true;
    sim.crate = { x: 0, z: 0, angle: 0 };
    sim.plank = makeBody();
  },
  apply(sim, a, b, t, lerp) {
    sim.netIntact = a.netIntact;
    for (const k of ['x', 'z', 'angle']) sim.crate[k] = lerp.num(a.crate[k], b.crate[k], t);
    lerp.vec(sim.plank.p, a.plank.p, b.plank.p, t);
    lerp.quat(sim.plank.q, a.plank.q, b.plank.q, t);
  },
  /** Put the prediction copy where the snapshot says the world is. */
  restore(sim, m) {
    sim.netIntact = m.netIntact;
    sim.crate.x = m.crate.x;
    sim.crate.z = m.crate.z;
    sim.crate.body.setTranslation({ x: m.crate.x, y: sim.crate.body.translation().y, z: m.crate.z }, true);
  },

  // ---- surfaces and climbing
  surfaceKind: (sim, collider) => (collider.handle === sim.crate.collider.handle ? 'crate' : 'roof'),
  ledges: (sim) => A.STATIC_LEDGES.concat(A.crateLedges(sim.crate.x, sim.crate.z)),
  ledge: (sim, id) => (id < A.STATIC_LEDGES.length ? A.STATIC_LEDGES[id] : A.crateLedges(sim.crate.x, sim.crate.z)[id - A.STATIC_LEDGES.length]),
  ledgeVelocity: (sim, l) => (l.kind === 'crate' ? { x: sim.crate.vx, z: sim.crate.vz } : STILL),
  /** How fast whatever is under your feet is moving. */
  drift: (sim, f) => (f.grounded && f.groundKind === 'crate' ? { x: sim.crate.vx, z: sim.crate.vz } : STILL),
  supportAt: (sim, x, z, y) => A.supportAt(x, z, y, sim.crate),

  // ---- what bots need to know
  safe(sim, x, z, y) {
    if (y < 1.6 && Math.hypot(x - A.MIXER.x, z - A.MIXER.z) < A.MIXER.outer + 0.25) return false;
    return A.supportAt(x, z, y, sim.crate) !== null;
  },
  /** Places you can throw someone to get rid of them. `range` is how close to be before letting go. */
  disposals(sim, p) {
    return [
      { x: A.ROOF.x0 - 2, z: p.z, d: p.x - A.ROOF.x0, range: 2.6 },
      { x: A.ROOF.x1 + 2, z: p.z, d: A.ROOF.x1 - p.x, range: 2.6 },
      { x: p.x, z: A.ROOF.z0 - 2, d: p.z - A.ROOF.z0, range: 2.6 },
      { x: p.x, z: A.ROOF.z1 + 2, d: A.ROOF.z1 - p.z, range: 2.6 },
      { x: A.MIXER.x, z: A.MIXER.z, d: Math.hypot(p.x - A.MIXER.x, p.z - A.MIXER.z), range: 3.6, soft: true },
      { x: (A.HOLE.x0 + A.HOLE.x1) / 2, z: (A.HOLE.z0 + A.HOLE.z1) / 2, d: Math.hypot(p.x - 4.05, p.z + 2.15), range: 3.4, soft: true },
    ];
  },
  ladderTo: (sim, q) => (A.inRect(q.x, q.z, A.SCAFFOLD, 0.6) ? A.LADDERS[0] : null),
};
