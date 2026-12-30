// Pirate Ship art. The ship is built level; the camera rolls (see Stage.roll) and the
// sea is turned the other way, so the horizon stays put and the deck visibly tilts.
import * as THREE from 'three';
import * as P from '../sim/pirateData.js';
import { ballZ } from '../sim/maps/pirate.js';
import { HALF } from '../sim/constants.js';
import { part, mesh, toon, box, cyl, sphere, cone, torus, canvasTexture, worldBox, strut } from './toon.js';
import { makeRng } from '../sim/rng.js';

const INK = '#2b2546';
const HULL = '#8a5232';
const HULL_DARK = '#6b3d27';
const TRIM = '#ffc22e';
const IRON = '#3d3a55';
const ROPE = '#d9b77c';
const CLOTH = '#fff4e0';
const RED = '#d9434f';
const FIN = '#5d6b86';

const WARN = 1;
const ACT = 2;

const wrap = (x, span) => ((((x + span / 2) % span) + span) % span) - span / 2;

export function buildPirate(scene, root) {
  const rng = makeRng(41);
  const walkables = [];
  const occluders = [];
  const D = P.DECK;

  scene.background = canvasTexture(16, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#3f6fc4');
    grad.addColorStop(0.5, '#9fd0ee');
    grad.addColorStop(1, '#ffd3b0');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog('#b9dbe8', 55, 140);

  const painted = (draw) => {
    const t = canvasTexture(128, 128, draw);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return toon({ map: t });
  };
  const deckMat = painted((g) => {
    for (let y = 0; y < 128; y += 32) {
      g.fillStyle = y % 64 ? '#c58a4e' : '#d59c60';
      g.fillRect(0, y, 128, 30);
      g.fillStyle = '#7d4d2a';
      g.fillRect(0, y + 30, 128, 2);
      g.fillRect((y * 5 + 20) % 128, y, 3, 30);
    }
  });
  const hullMat = painted((g) => {
    for (let y = 0; y < 128; y += 26) {
      g.fillStyle = y % 52 ? HULL : '#96603c';
      g.fillRect(0, y, 128, 24);
      g.fillStyle = HULL_DARK;
      g.fillRect(0, y + 24, 128, 2);
    }
  });
  const slab = (x0, x1, y0, y1, z0, z1, side, top, tile = 2.5) => {
    const m = new THREE.Mesh(worldBox(x1 - x0, y1 - y0, z1 - z0, tile), [side, side, top, side, side, side]);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    return m;
  };

  // ---- deck, hull, bow and stern
  walkables.push(slab(D.x0, D.x1, -0.6, 0, D.z0, D.z1, hullMat, deckMat));
  slab(D.x0 + 0.2, D.x1 - 0.2, -6, -0.6, D.z0 + 0.2, D.z1 - 0.2, hullMat, hullMat);
  const bits = [];
  for (const side of [-1, 1]) {
    bits.push(part(box(D.x1 - D.x0, 0.2, 0.16, 0.05), TRIM, { p: [0, -0.55, side * (D.z1 + 0.02)] }));
    bits.push(part(box(D.x1 - D.x0 - 0.4, 0.24, 0.14, 0.05), HULL_DARK, { p: [0, -1.9, side * (D.z1 - 0.14)] }));
    for (let x = -8; x <= 8; x += 3.2) {
      bits.push(part(cyl(0.34, 0.34, 0.1, 14), TRIM, { p: [x, -1.25, side * (D.z1 - 0.16)], r: [Math.PI / 2, 0, 0] }));
      bits.push(part(cyl(0.24, 0.24, 0.14, 14), INK, { p: [x, -1.25, side * (D.z1 - 0.16)], r: [Math.PI / 2, 0, 0] }));
    }
  }
  // The prow sits below the deck line, so it never looks like somewhere to stand.
  const prow = new THREE.Shape([new THREE.Vector2(0, -4.9), new THREE.Vector2(3.4, 0), new THREE.Vector2(0, 4.9)]);
  const prowGeo = new THREE.ExtrudeGeometry(prow, { depth: 3.6, bevelEnabled: false }).rotateX(Math.PI / 2);
  bits.push(part(prowGeo, HULL, { p: [D.x1 - 0.1, -0.7, 0] }));
  bits.push(strut([D.x1 + 1.5, -0.8, 0], [D.x1 + 5.6, 0.7, 0], 0.16, HULL_DARK));
  bits.push(part(sphere(0.32), TRIM, { p: [D.x1 + 3.3, -0.9, 0] }));
  // The stern, with lit windows.
  bits.push(part(box(1.4, 3.4, 9.2, 0.2), HULL_DARK, { p: [D.x0 - 0.6, -2.5, 0] }));
  for (const z of [-2.8, 0, 2.8]) {
    bits.push(part(box(0.12, 1.1, 1.5, 0.05), TRIM, { p: [D.x0 - 1.32, -1.9, z] }));
    bits.push(part(box(0.14, 0.86, 1.24, 0.05), '#ffe9a8', { p: [D.x0 - 1.34, -1.9, z] }));
  }
  root.add(mesh(bits));

  // ---- the plank
  walkables.push(slab(P.PLANK.x0, P.PLANK.x1, -0.16, 0, P.PLANK.z0, P.PLANK.z1, deckMat, deckMat, 1.6));
  root.add(mesh([P.PLANK.z0 + 0.25, P.PLANK.z0 + 0.6].flatMap((z) => [P.PLANK.x0 + 0.15, P.PLANK.x1 - 0.15].map((x) => part(sphere(0.06), IRON, { p: [x, 0.02, z] })))));

  // ---- bulwarks
  const rail = [];
  for (const [x0, x1, z0, z1] of P.RAILS) {
    const w = x1 - x0;
    const d = z1 - z0;
    const along = w > d;
    rail.push(part(box(w + 0.04, 0.12, d + 0.04, 0.04), TRIM, { p: [(x0 + x1) / 2, P.RAIL_HEIGHT - 0.05, (z0 + z1) / 2] }));
    const len = along ? w : d;
    const n = Math.max(2, Math.round(len / 0.8));
    for (let i = 0; i < n; i++) {
      const at = 0.1 + (i / (n - 1)) * (len - 0.2);
      rail.push(part(cyl(0.08, 0.1, P.RAIL_HEIGHT, 8), HULL, { p: along ? [x0 + at, P.RAIL_HEIGHT / 2, (z0 + z1) / 2] : [(x0 + x1) / 2, P.RAIL_HEIGHT / 2, z0 + at] }));
    }
  }
  root.add(mesh(rail));

  // ---- mast, crow's nest, rope ladder
  const { x: mx, z: mz, h: mh, r: mr } = P.MAST;
  const N = P.NEST;
  const fadable = () => toon({ vertexColors: true, transparent: true });
  const mast = mesh(
    [
      part(cyl(mr * 0.75, mr, mh, 14), HULL_DARK, { p: [mx, mh / 2, mz] }),
      part(cyl(0.12, 0.12, 6, 10), HULL, { p: [mx, mh - 0.25, mz + 0.32], r: [0, 0, Math.PI / 2] }),
      part(sphere(0.2), TRIM, { p: [mx, mh + 0.1, mz] }),
    ],
    { material: fadable() },
  );
  const nestBits = [part(box(N.x1 - N.x0, N.thick, N.z1 - N.z0, 0.06), '#b9793f', { p: [(N.x0 + N.x1) / 2, N.y - N.thick / 2, (N.z0 + N.z1) / 2] })];
  for (const z of [N.z0, N.z1]) nestBits.push(part(box(N.x1 - N.x0 + 0.1, 0.1, 0.12, 0.03), TRIM, { p: [(N.x0 + N.x1) / 2, N.y - 0.04, z] }));
  for (const x of [N.x0, N.x1]) nestBits.push(part(box(0.12, 0.1, N.z1 - N.z0 + 0.1, 0.03), TRIM, { p: [x, N.y - 0.04, (N.z0 + N.z1) / 2] }));
  for (const x of [N.x0 + 0.1, N.x1 - 0.1]) nestBits.push(strut([x, N.y - N.thick, N.z0 + 0.1], [mx, N.y - 1.2, mz], 0.07, HULL));
  const nest = mesh(nestBits, { material: fadable(), receive: true });
  root.add(mast, nest);
  walkables.push(nest);
  occluders.push(mast, nest);

  const ladder = [];
  const l = P.LADDERS[0];
  for (const dx of [-0.34, 0.34]) ladder.push(strut([l.x + dx, 0, l.z + 0.06], [l.x + dx, l.top, l.z + 0.06], 0.04, ROPE));
  for (let y = 0.3; y < l.top; y += 0.34) ladder.push(strut([l.x - 0.34, y, l.z + 0.06], [l.x + 0.34, y, l.z + 0.06], 0.032, ROPE));
  // Shrouds, kept behind the mast so they never cross the fight.
  for (const x of [-4.8, 7.2]) ladder.push(strut([mx, mh - 0.4, mz], [x, 0.1, D.z0 + 0.1], 0.028, ROPE));
  root.add(mesh(ladder, { shadow: false }));

  // ---- the sail, high enough to hide nothing but sea
  const sailGeo = new THREE.PlaneGeometry(4.4, 2, 12, 6);
  const sailRest = sailGeo.attributes.position.array.slice();
  const sailTex = canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = CLOTH;
    g.fillRect(0, 0, w, h);
    g.fillStyle = RED;
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 24, h);
    // our own emblem: a surprised little fish
    g.fillStyle = CLOTH;
    g.beginPath();
    g.arc(128, 64, 40, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(122, 64, 26, 17, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(144, 64);
    g.lineTo(164, 48);
    g.lineTo(164, 80);
    g.fill();
    g.fillStyle = CLOTH;
    g.beginPath();
    g.arc(110, 59, 6, 0, Math.PI * 2);
    g.fill();
  });
  const sail = new THREE.Mesh(sailGeo, toon({ map: sailTex, side: THREE.DoubleSide, transparent: true }));
  sail.position.set(mx, 5.5, mz + 0.45);
  sail.castShadow = true;
  root.add(sail);
  occluders.push(sail); // fades when a wobbler is behind it
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.6, 8, 2), toon({ color: INK, side: THREE.DoubleSide }));
  const flagRest = flag.geometry.attributes.position.array.slice();
  flag.position.set(mx + 0.55, mh + 0.5, mz);
  root.add(flag, mesh([strut([mx, mh, mz], [mx, mh + 0.9, mz], 0.04, HULL_DARK)]));

  // ---- the cannon, on a shelf just outside the back rail
  root.add(mesh([part(box(2 * P.CANNON.lane + 2, 0.24, 1.3, 0.08), HULL_DARK, { p: [0, -0.5, D.z0 - 0.7] })]));
  const muzzleZ = D.z0 + 0.15;
  const cannon = mesh([
    part(cyl(0.3, 0.42, 1.7, 16), IRON, { p: [0, P.CANNON.y, muzzleZ - 0.85], r: [Math.PI / 2, 0, 0] }),
    part(torus(0.31, 0.07), INK, { p: [0, P.CANNON.y, muzzleZ] }),
    part(torus(0.4, 0.08), TRIM, { p: [0, P.CANNON.y, muzzleZ - 1.4] }),
    part(sphere(0.2), IRON, { p: [0, P.CANNON.y, muzzleZ - 1.8] }),
    part(box(0.9, 0.8, 1.1, 0.12), RED, { p: [0, -0.05, muzzleZ - 1.0] }),
    ...[-0.52, 0.52].flatMap((x) => [-1.35, -0.65].map((z) => part(cyl(0.26, 0.26, 0.14, 14), INK, { p: [x, -0.18, muzzleZ + z], r: [0, 0, Math.PI / 2] }))),
  ]);
  root.add(cannon);
  const spark = new THREE.Mesh(sphere(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffe14d' }));
  root.add(spark);
  const ball = mesh([part(sphere(P.CANNON.r), INK), part(sphere(0.09), '#8b93a7', { p: [-0.13, 0.2, 0.2] })]);
  root.add(ball);
  const laneMat = new THREE.MeshBasicMaterial({ color: '#ff3045', transparent: true, opacity: 0.45, depthWrite: false });
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, D.z1 - D.z0).rotateX(-Math.PI / 2), laneMat);
  lane.position.y = 0.025;
  root.add(lane);

  // ---- wave water: a swell alongside, then a sheet across the deck
  const waterMat = toon({ color: '#5fb8e8', transparent: true, opacity: 0.8 });
  const swell = new THREE.Mesh(sphere(1, 20, 12), waterMat);
  root.add(swell);
  const sheetMat = new THREE.MeshBasicMaterial({ color: '#bfeaff', transparent: true, opacity: 0.6, depthWrite: false });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(P.WAVE.half * 2, 1).rotateX(-Math.PI / 2), sheetMat);
  root.add(sheet);
  const foam = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85 }), 24);
  foam.frustumCulled = false;
  root.add(foam);

  // ---- wind streaks for gusts
  const streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.04, 0.04), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }), 18);
  streaks.frustumCulled = false;
  root.add(streaks);
  const lanes = Array.from({ length: 18 }, () => ({ x: rng.range(0, 34), y: rng.range(0.4, 3), z: rng.range(-5, 5), len: rng.range(0.8, 2.6), v: rng.range(16, 26) }));

  // ---- the sea and everything that stays level with it
  const sea = new THREE.Group();
  root.add(sea);
  const seaTex = canvasTexture(
    256,
    256,
    (g) => {
      g.fillStyle = '#2f7fb8';
      g.fillRect(0, 0, 256, 256);
      const dots = ['#4b9ccc', '#2a6fa6', '#8ecdea'];
      for (let i = 0; i < 230; i++) {
        g.fillStyle = dots[i % dots.length];
        g.fillRect(rng() * 256, rng() * 256, 8 + rng() * 24, 3 + rng() * 4);
      }
    },
    { repeat: [12, 9] },
  );
  const water = new THREE.Mesh(new THREE.PlaneGeometry(260, 200).rotateX(-Math.PI / 2), toon({ map: seaTex }));
  water.position.y = P.SEA_Y;
  water.receiveShadow = true;
  sea.add(water);

  const island = (x, z, s) =>
    mesh(
      [
        part(sphere(3.2, 18, 10), '#e8c98a', { s: [1.4, 0.4, 1] }),
        part(cyl(0.25, 0.4, 4, 8), '#8a5a33', { p: [0.4, 2.4, 0], r: [0, 0, -0.15] }),
        ...[0, 1.26, 2.51, 3.77, 5.03].map((a) => part(sphere(1.1, 10, 8), '#3f9a63', { p: [0.7 + Math.cos(a), 4.4, Math.sin(a)], s: [1.3, 0.18, 0.55], r: [0, -a, -0.25] })),
      ].map((g) => g.scale(s, s, s).translate(x, P.SEA_Y, z)),
      { shadow: false },
    );
  sea.add(island(-30, -34, 1.2), island(24, -44, 1.5), island(48, -20, 0.9));

  const clouds = Array.from({ length: 6 }, (_, i) => {
    const c = mesh([0, 1.6, -1.5, 0.6].map((dx, j) => part(sphere(1.3 - j * 0.18, 12, 8), '#ffffff', { p: [dx * 1.3, j === 3 ? 0.7 : 0, 0], s: [1.2, 0.7, 1] })), { shadow: false });
    c.userData = { x: i * 24, y: rng.range(4, 9), z: rng.range(-60, -38) };
    sea.add(c);
    return c;
  });

  const finGeo = () => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.6, 0);
    shape.quadraticCurveTo(-0.15, 0.75, 0.45, 1.05);
    shape.quadraticCurveTo(0.35, 0.5, 0.55, 0);
    return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).translate(0, 0, -0.06);
  };
  const wake = new THREE.RingGeometry(0.55, 0.75, 20).rotateX(-Math.PI / 2);
  const fins = [0, 0.37, 0.71].map((offset, i) => {
    const g = new THREE.Group();
    g.add(mesh([part(finGeo(), FIN)], { shadow: false }));
    const ring = new THREE.Mesh(wake, new THREE.MeshBasicMaterial({ color: '#e4f6ff', transparent: true, opacity: 0.55, depthWrite: false }));
    ring.position.y = 0.03;
    ring.scale.set(1.3, 1, 0.8);
    g.add(ring);
    g.userData = { offset, rx: 13.5 + i * 0.9, rz: 8.6 + i * 0.8, dir: i === 1 ? -1 : 1 };
    sea.add(g);
    return g;
  });

  // A whole shark, for when somebody lands in the water.
  const shark = mesh([
    part(sphere(0.6, 18, 12), FIN, { s: [2.1, 0.9, 0.9] }),
    part(sphere(0.52, 16, 10), '#dfe6f2', { p: [0.1, -0.14, 0], s: [1.9, 0.7, 0.92] }),
    part(finGeo(), FIN, { p: [-0.1, 0.4, 0] }),
    part(cone(0.42, 0.9, 4), FIN, { p: [-1.5, 0.1, 0], r: [0, 0, Math.PI / 2], s: [1.3, 1, 0.3] }),
    ...[-1, 1].flatMap((side) => [
      part(sphere(0.13), '#ffffff', { p: [0.78, 0.2, side * 0.4] }),
      part(sphere(0.07), INK, { p: [0.84, 0.21, side * 0.5] }),
    ]),
  ]);
  shark.visible = false;
  sea.add(shark);
  let leap = null;

  const dummy = new THREE.Object3D();
  const put = (inst, i, x, y, z, sx, sy = sx, sz = sx) => {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  };
  let wet = 0;

  return {
    walkables,
    occluders,
    camera: { cx: 0, cz: 0.8, x0: -11, x1: 11, z0: -6, z1: 8, halfW: 11.5, near: 24, far: 33, farPortrait: 48, menuX: -1, menu: 30, menuPortrait: 50 },
    showcase: new THREE.Vector3(-4.6, HALF, 1.4),
    /** A wobbler went over the side: up pops a shark to see what the splash was. */
    event(e) {
      if (e.type !== 'out' || e.cause !== 'sharks') return;
      // Into the sea's own (level) coordinates.
      const p = new THREE.Vector3(e.x, e.y, e.z).applyAxisAngle(new THREE.Vector3(0, 0, 1), -sea.rotation.z);
      leap = { t: 0, x: p.x, z: p.z, dir: p.x > 0 ? -1 : 1 };
    },
    update(dt, time, view) {
      const m = view.sim.m;
      sea.rotation.z = -(view.map.tilt ?? 0);
      seaTex.offset.set((time * 0.035) % 1, Math.sin(time * 0.4) * 0.02);
      water.position.y = P.SEA_Y + Math.sin(time * 1.3) * 0.07;
      for (const c of clouds) c.position.set(wrap(c.userData.x - time * 0.6, 144), c.userData.y, c.userData.z);
      for (const f of fins) {
        const u = f.userData;
        const a = (time * 0.16 * u.dir + u.offset) * Math.PI * 2;
        f.position.set(Math.cos(a) * u.rx, P.SEA_Y + 0.05 + Math.sin(time * 2 + u.offset * 9) * 0.06, Math.sin(a) * u.rz);
        f.rotation.y = Math.atan2(-Math.cos(a) * u.rz * u.dir, -Math.sin(a) * u.rx * u.dir);
      }

      shark.visible = !!leap;
      if (leap) {
        leap.t += dt / 1.3;
        const k = leap.t;
        shark.position.set(leap.x + leap.dir * (k - 0.5) * 3, P.SEA_Y - 1 + Math.sin(k * Math.PI) * 3, leap.z);
        shark.rotation.set(0, leap.dir > 0 ? 0 : Math.PI, Math.cos(k * Math.PI) * 1.1);
        if (k >= 1) leap = null;
      }

      // Sail and flag: a gentle breathing, wild flapping when a gust is on the way.
      const { gust, wave, cannon: shot } = m;
      const flap = gust.phase === WARN ? 1 : gust.phase === ACT ? 0.55 : 0.12;
      const belly = gust.phase === ACT ? 0.55 : 0.28;
      const pos = sailGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = sailRest[i * 3];
        const y = sailRest[i * 3 + 1];
        const curve = Math.cos((x / 4.4) * Math.PI) * Math.cos((y / 2) * 1.9);
        pos.setZ(i, curve * belly + Math.sin(x * 2.6 - time * (6 + flap * 12) * (gust.dir || 1)) * 0.14 * flap * (1 - y));
        pos.setX(i, x + (gust.phase === ACT ? gust.dir * 0.16 * (1 - y) : 0));
      }
      pos.needsUpdate = true;
      sailGeo.computeVertexNormals();
      const fp = flag.geometry.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        const x = flagRest[i * 3];
        fp.setZ(i, Math.sin(x * 6 - time * 9) * 0.12 * (x + 0.55));
      }
      fp.needsUpdate = true;
      const side = gust.phase ? gust.dir : 1;
      flag.position.x = mx + side * 0.55;
      flag.scale.x = side;

      streaks.visible = gust.phase === ACT;
      if (streaks.visible) {
        lanes.forEach((s, i) => put(streaks, i, wrap(s.x + gust.dir * time * s.v, 34), s.y, s.z, s.len, 1, 1));
        streaks.instanceMatrix.needsUpdate = true;
      }

      // Cannon: rolls to its firing spot while the fuse burns.
      const armed = shot.phase !== 0;
      cannon.position.x += ((shot.x ?? 0) - cannon.position.x) * Math.min(1, dt * 5);
      lane.visible = armed;
      lane.position.x = shot.x;
      laneMat.opacity = shot.phase === ACT ? 0.55 : 0.22 + 0.3 * (Math.floor(time * 6) % 2);
      spark.visible = shot.phase === WARN;
      spark.position.set(cannon.position.x, P.CANNON.y + 0.5, muzzleZ - 1.6);
      spark.scale.setScalar(0.6 + Math.random() * 0.8);
      const recoil = shot.phase === ACT ? Math.max(0, 1 - shot.t * 4) * 0.45 : 0;
      cannon.position.z = -recoil;
      ball.visible = shot.phase === ACT;
      if (ball.visible) ball.position.set(shot.x, P.CANNON.y, ballZ(shot));

      // Waves.
      swell.visible = wave.phase === WARN;
      if (swell.visible) {
        const k = Math.min(1, wave.t / P.WAVE.warn);
        swell.position.set(wave.x, P.SEA_Y + 0.4 + k * 2.6, wave.side * (D.z1 + 2.2 - k * 1.4));
        swell.scale.set(P.WAVE.half * (0.5 + 0.5 * k), 0.5 + k * 1.3, 0.8 + k * 0.6);
      }
      const rush = wave.phase === ACT ? Math.min(1, wave.t / 0.45) : 0;
      wet = wave.phase === ACT ? Math.max(0, 1 - wave.t / P.WAVE.length) : 0;
      sheet.visible = wet > 0;
      if (sheet.visible) {
        const reach = rush * (D.z1 - D.z0);
        sheet.scale.z = Math.max(0.1, reach);
        sheet.position.set(wave.x, 0.04, wave.side * (D.z1 - reach / 2));
        sheetMat.opacity = 0.15 + 0.5 * wet;
      }
      foam.visible = wave.phase === WARN || (wave.phase === ACT && wave.t < 0.9);
      if (foam.visible) {
        for (let i = 0; i < 24; i++) {
          const across = wave.x + (((i * 7) % 24) / 23 - 0.5) * P.WAVE.half * 2;
          if (wave.phase === WARN) {
            const k = Math.min(1, wave.t / P.WAVE.warn);
            put(foam, i, across, P.SEA_Y + 0.6 + k * 3.4 + Math.sin(time * 9 + i) * 0.2, wave.side * (D.z1 + 1.6 - k), 0.08 + k * 0.14);
          } else {
            const k = wave.t / 0.9;
            const z = wave.side * (D.z1 - k * 10 - (i % 3) * 0.6);
            put(foam, i, across, 0.3 + Math.sin(k * Math.PI) * (0.8 + (i % 4) * 0.35), z, 0.24 * (1 - k) + 0.04);
          }
        }
        foam.instanceMatrix.needsUpdate = true;
      }
      ball.updateMatrixWorld();
    },
  };
}
