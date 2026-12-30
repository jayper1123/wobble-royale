// Moving Train art. The train stands still; the country goes past it.
import * as THREE from 'three';
import * as T from '../sim/trainData.js';
import { HALF } from '../sim/constants.js';
import { part, mesh, toon, box, cyl, sphere, cone, canvasTexture, worldBox, strut } from './toon.js';
import { makeRng } from '../sim/rng.js';

const SPEED = 18; // how fast the world goes by
const INK = '#2b2546';
const STEEL = '#8b93a7';
const IRON = '#3d3a55';
const BRASS = '#ffc22e';
const RED = '#d9434f';
const TEAL = '#1f7a80';
const WOOD = '#c98d4b';

const wrap = (x, span) => ((((x + span / 2) % span) + span) % span) - span / 2;

const painted = (w, h, draw) => {
  const t = canvasTexture(w, h, draw);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return toon({ map: t });
};

/** A box with its own side, top and end materials, in world-unit UVs. */
function crateBox(x0, x1, y0, y1, z0, z1, side, top, tile = 2.5) {
  const m = new THREE.Mesh(worldBox(x1 - x0, y1 - y0, z1 - z0, tile), [side, side, top, side, side, side]);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = m.receiveShadow = true;
  return m;
}

export function buildTrain(scene, root) {
  const rng = makeRng(23);
  const walkables = [];

  scene.background = canvasTexture(16, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#5aa9e6');
    grad.addColorStop(0.55, '#c4e4f7');
    grad.addColorStop(1, '#ffd9a0');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog('#e3d3b4', 50, 135);

  // ---- materials
  const roofMat = painted(128, 128, (g) => {
    g.fillStyle = '#aab4c8';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#c2cbdc';
    g.fillRect(0, 0, 128, 10);
    g.fillStyle = '#8c96ad';
    for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 3, 128);
  });
  const plankMat = painted(128, 128, (g) => {
    g.fillStyle = '#d99a52';
    g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 32) {
      g.fillStyle = y % 64 ? '#cc8d46' : '#e3a85f';
      g.fillRect(0, y, 128, 30);
      g.fillStyle = '#8f5a2b';
      g.fillRect(0, y + 30, 128, 2);
      g.fillRect((y * 3) % 128, y, 3, 30);
    }
  });
  const passengerSide = painted(128, 128, (g) => {
    g.fillStyle = RED;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#fbe7cf';
    g.fillRect(0, 6, 128, 8);
    g.fillRect(22, 26, 84, 54);
    g.fillStyle = '#5b86c9';
    g.fillRect(28, 32, 72, 42);
    g.fillStyle = '#ffe9a8';
    g.fillRect(28, 56, 72, 18);
    g.fillStyle = '#fbe7cf';
    g.fillRect(0, 100, 128, 6);
  });
  const freightSide = painted(128, 128, (g) => {
    g.fillStyle = '#5f8f57';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#4c7846';
    for (let x = 0; x < 128; x += 22) g.fillRect(x, 0, 3, 128);
    g.strokeStyle = '#3f6a3b';
    g.lineWidth = 9;
    g.strokeRect(0, 8, 128, 112);
  });
  const engineSide = painted(128, 128, (g) => {
    g.fillStyle = TEAL;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = BRASS;
    g.fillRect(0, 10, 128, 6);
    g.fillRect(0, 104, 128, 6);
  });
  const ironMat = toon({ color: IRON });

  // ---- the three cars: each deck is where you stand
  const deck = (...args) => {
    const m = crateBox(...args);
    root.add(m);
    walkables.push(m);
    return m;
  };
  const Z = T.CAR_Z;
  deck(T.PASSENGER.x0, T.PASSENGER.x1, T.CAR_BOTTOM, 0, -Z, Z, passengerSide, roofMat);
  deck(T.CARGO.x0, T.WELL.x0, T.CAR_BOTTOM, 0, -Z, Z, freightSide, plankMat);
  deck(T.WELL.x1, T.CARGO.x1, T.CAR_BOTTOM, 0, -Z, Z, freightSide, plankMat);
  deck(T.WELL.x0, T.WELL.x1, T.CAR_BOTTOM, T.WELL.y, -Z, Z, freightSide, plankMat);
  for (const side of [-1, 1]) {
    const z = side * (Z - T.WALL.thick / 2);
    root.add(crateBox(T.WELL.x0, T.WELL.x1, T.WELL.y, T.WALL.top, z - T.WALL.thick / 2, z + T.WALL.thick / 2, freightSide, plankMat));
  }
  // Engine: a flat plate on top, with the cab and boiler slung underneath.
  const E = T.ENGINE;
  deck(E.x0, E.x1, -0.25, 0, -Z, Z, engineSide, roofMat);
  root.add(crateBox(E.x0, E.x0 + 3, T.CAR_BOTTOM, -0.25, -Z + 0.1, Z - 0.1, engineSide, ironMat));
  root.add(
    mesh([
      part(cyl(1.05, 1.05, 4.4, 22), TEAL, { p: [E.x0 + 5.2, -1.3, 0], r: [0, 0, Math.PI / 2] }),
      ...[0.3, 1.8, 3.3].map((dx) => part(cyl(1.1, 1.1, 0.14, 22), BRASS, { p: [E.x0 + 3.4 + dx, -1.3, 0], r: [0, 0, Math.PI / 2] })),
      part(cyl(1.12, 1.12, 0.3, 22), INK, { p: [E.x1 - 0.1, -1.3, 0], r: [0, 0, Math.PI / 2] }),
      part(sphere(0.3), '#fff3b0', { p: [E.x1 + 0.12, -0.65, 0] }),
      part(box(4.6, 0.3, 4.6), IRON, { p: [E.x0 + 5.2, -2.3, 0] }),
      // cowcatcher
      ...[-1.6, -0.8, 0, 0.8, 1.6].map((z) => strut([E.x1 - 0.1, -1.9, z * 0.7], [E.x1 + 1.3, -3.3, z * 1.2], 0.08, BRASS)),
      strut([E.x1 + 1.3, -3.3, -2], [E.x1 + 1.3, -3.3, 2], 0.1, BRASS),
    ]),
  );
  // Trim along the roof edges, couplers, and running gear.
  const trim = [];
  for (const c of T.CARS)
    for (const side of [-1, 1]) trim.push(part(box(c.x1 - c.x0, 0.14, 0.14, 0.05), '#fbe7cf', { p: [(c.x0 + c.x1) / 2, -0.09, side * (Z + 0.02)] }));
  for (const [a, b] of [[T.PASSENGER.x1, T.CARGO.x0], [T.CARGO.x1, T.ENGINE.x0]]) {
    trim.push(part(box(b - a + 0.3, 0.22, 0.3), IRON, { p: [(a + b) / 2, -1.9, 0] }));
    trim.push(part(sphere(0.24), STEEL, { p: [(a + b) / 2, -1.9, 0] }));
  }
  for (const c of T.CARS)
    for (const x of [c.x0 + 1.9, c.x1 - 1.9]) trim.push(part(box(2.6, 0.35, 3.6), IRON, { p: [x, -2.45, 0] }));
  root.add(mesh(trim));

  const wheelGeo = mesh([
    part(cyl(0.62, 0.62, 0.22, 20), INK, { r: [Math.PI / 2, 0, 0] }),
    part(box(1.0, 0.12, 0.26), STEEL),
    part(box(0.12, 1.0, 0.26), STEEL),
  ]).geometry;
  const wheels = [];
  for (const c of T.CARS)
    for (const x of [c.x0 + 1.2, c.x0 + 2.6, c.x1 - 2.6, c.x1 - 1.2])
      for (const z of [-1.9, 1.9]) {
        const w = mesh(wheelGeo, { shadow: false });
        w.position.set(x, T.TRACK_Y + 0.66, z);
        root.add(w);
        wheels.push(w);
      }

  // ---- chimney and its smoke
  const C = T.CHIMNEY;
  const chimney = mesh(
    [
      part(cyl(C.r * 0.8, C.r, C.h, 18), IRON, { p: [C.x, C.h / 2, C.z] }),
      part(cyl(C.r * 1.15, C.r * 0.8, 0.26, 18), INK, { p: [C.x, C.h, C.z] }),
      part(cyl(C.r * 1.02, C.r * 1.02, 0.12, 18), BRASS, { p: [C.x, 0.3, C.z] }),
    ],
    { material: toon({ vertexColors: true, transparent: true }) },
  );
  root.add(chimney);
  const puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#f4f1fa', transparent: true, opacity: 0.55, depthWrite: false }), 16);
  puffs.frustumCulled = false;
  root.add(puffs);

  // ---- handrails: they fold away on bridges
  const railMat = toon({ color: BRASS });
  const rails = [];
  for (const [x0, x1] of T.RAILS)
    for (const side of [-1, 1]) {
      const bits = [part(box(x1 - x0, 0.09, 0.11, 0.04), '#ffffff', { p: [(x0 + x1) / 2, T.RAIL_HEIGHT, 0] })];
      for (let x = x0 + 0.1; x <= x1; x += (x1 - x0 - 0.2) / 2) bits.push(part(cyl(0.05, 0.05, T.RAIL_HEIGHT, 8), '#ffffff', { p: [x, T.RAIL_HEIGHT / 2, 0] }));
      const rail = mesh(bits, { material: railMat });
      rail.position.set(0, 0, side * (Z - 0.14));
      rail.userData.side = side;
      root.add(rail);
      rails.push(rail);
    }

  // ---- warning lamps
  const lampMat = new THREE.MeshBasicMaterial({ color: '#6b2430' });
  const posts = [];
  for (const x of [T.PASSENGER.x0 + 0.4, T.CARGO.x0 + 0.3, T.CARGO.x1 - 0.3, T.ENGINE.x1 - 0.4]) {
    posts.push(part(cyl(0.05, 0.07, 0.7, 8), IRON, { p: [x, 0.35, -Z + 0.14] }));
    const lamp = new THREE.Mesh(sphere(0.18), lampMat);
    lamp.position.set(x, 0.8, -Z + 0.14);
    root.add(lamp);
  }
  root.add(mesh(posts));

  // ---- the tunnel arch
  const stripes = canvasTexture(256, 64, (g) => {
    g.fillStyle = BRASS;
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = INK;
    for (let x = -64; x < 256; x += 48) {
      g.beginPath();
      g.moveTo(x, 64);
      g.lineTo(x + 24, 64);
      g.lineTo(x + 88, 0);
      g.lineTo(x + 64, 0);
      g.fill();
    }
  });
  const stone = toon({ color: '#8f8798', transparent: true, opacity: 0.88 });
  const hazard = toon({ map: stripes, transparent: true, opacity: 0.95 });
  const arch = new THREE.Group();
  stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping;
  const slab = (w, h, d, y, z, material) => {
    const m = new THREE.Mesh(worldBox(w, h, d, 2.2), material);
    m.position.set(0, y, z);
    m.castShadow = true;
    arch.add(m);
    return m;
  };
  const low = T.TUNNEL.height + HALF; // the underside of the lintel
  for (const z of [-4.1, 4.1]) slab(1.3, low + 1.5 - T.TRACK_Y, 1.1, (low + 1.5 + T.TRACK_Y) / 2, z, stone);
  slab(1.2, 0.34, 9.4, low + 0.17, 0, hazard);
  slab(1.35, 1.25, 9.6, low + 0.96, 0, stone);
  slab(0.6, 0.1, 9.65, low + 1.62, 0, hazard); // the camera looks down on it
  arch.visible = false;
  root.add(arch);

  // ---- ground, track and everything that rushes past
  const speckled = (base, dots, repeat) =>
    canvasTexture(
      256,
      256,
      (g) => {
        g.fillStyle = base;
        g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 260; i++) {
          g.fillStyle = dots[i % dots.length];
          g.fillRect(rng() * 256, rng() * 256, 6 + rng() * 26, 3 + rng() * 6);
        }
      },
      { repeat },
    );
  const groundTex = speckled('#c3b06a', ['#b3a05c', '#d0bf7c', '#9fb065'], [12, 8]);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 160).rotateX(-Math.PI / 2), toon({ map: groundTex }));
  ground.position.y = T.TRACK_Y - 0.25;
  ground.receiveShadow = true;
  root.add(ground);
  const waterTex = speckled('#3f86c9', ['#6fb0e4', '#3274b3', '#bfe6ff'], [10, 7]);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(240, 160).rotateX(-Math.PI / 2), toon({ map: waterTex }));
  water.position.y = -17;
  root.add(water);

  root.add(mesh([-1.9, 1.9].map((z) => part(box(130, 0.16, 0.18, 0.04), STEEL, { p: [0, T.TRACK_Y, z] })), { shadow: false }));

  /** Copies of one thing spread along the line and recycled as they pass. */
  const conveyor = (geometry, material, spots, span) => {
    const m = new THREE.InstancedMesh(geometry, material, spots.length);
    m.frustumCulled = false;
    root.add(m);
    const at = new THREE.Object3D();
    return {
      mesh: m,
      move(distance) {
        spots.forEach((s, i) => {
          at.position.set(wrap(s.x - distance, span), s.y, s.z);
          at.scale.set(s.s ?? 1, s.h ?? s.s ?? 1, s.s ?? 1);
          at.rotation.y = s.r ?? 0;
          at.updateMatrix();
          m.setMatrixAt(i, at.matrix);
        });
        m.instanceMatrix.needsUpdate = true;
      },
    };
  };
  const vertex = (bits) => mesh(bits).geometry;
  const sleepers = conveyor(
    new THREE.BoxGeometry(0.5, 0.16, 5.4),
    toon({ color: '#7d5a3c' }),
    Array.from({ length: 60 }, (_, i) => ({ x: i * 1.5, y: T.TRACK_Y - 0.14, z: 0 })),
    90,
  );
  const vertexMat = mesh(vertex([part(box(1, 1, 1), '#ffffff')])).material;
  const pole = vertex([
    part(cyl(0.09, 0.13, 4.6, 8), '#6e4b32', { p: [0, 2.3, 0] }),
    part(box(0.1, 0.12, 1.5), '#6e4b32', { p: [0, 4.3, 0] }),
    part(box(0.1, 0.12, 1.1), '#6e4b32', { p: [0, 3.9, 0] }),
  ]);
  const poles = conveyor(pole, vertexMat, Array.from({ length: 8 }, (_, i) => ({ x: i * 14, y: T.TRACK_Y, z: -6.2 })), 112);
  const signal = vertex([
    part(cyl(0.08, 0.1, 3.4, 8), IRON, { p: [0, 1.7, 0] }),
    part(box(0.5, 1.1, 0.4, 0.1), INK, { p: [0, 3.6, 0] }),
    part(sphere(0.15), '#ff4d5a', { p: [0, 3.9, 0.2] }),
    part(sphere(0.15), '#2fc66b', { p: [0, 3.35, 0.2] }),
  ]);
  const signals = conveyor(signal, vertexMat, [{ x: 0, y: T.TRACK_Y, z: -4.8 }, { x: 47, y: T.TRACK_Y, z: -4.8 }], 94);
  const tree = vertex([
    part(cyl(0.16, 0.24, 1.2, 8), '#6e4b32', { p: [0, 0.6, 0] }),
    part(cone(1.1, 1.9, 10), '#3f9a63', { p: [0, 2.0, 0] }),
    part(cone(0.8, 1.5, 10), '#56b377', { p: [0, 2.9, 0] }),
  ]);
  const trees = conveyor(
    tree,
    vertexMat,
    Array.from({ length: 34 }, () => ({ x: rng.range(0, 130), y: T.TRACK_Y - 0.3, z: rng.range(-20, -8), s: rng.range(0.6, 1.25) })),
    130,
  );
  const bush = vertex([part(sphere(0.6, 10, 8), '#8ea857', { s: [1.3, 0.7, 1] }), part(sphere(0.42, 10, 8), '#a2bb66', { p: [0.55, 0.12, 0.2] })]);
  const bushes = conveyor(
    bush,
    vertexMat,
    Array.from({ length: 30 }, () => ({ x: rng.range(0, 110), y: T.TRACK_Y - 0.1, z: rng.range(4.5, 16), s: rng.range(0.6, 1.3) })),
    110,
  );
  const butte = vertex([
    part(cyl(2.6, 4.4, 4, 7), '#d1845b', { p: [0, 2, 0] }),
    part(cyl(2.2, 2.5, 1.6, 7), '#e6a06c', { p: [0, 4.8, 0] }),
    part(cyl(2.3, 2.3, 0.3, 7), '#b9c46f', { p: [0, 5.7, 0] }),
  ]);
  const buttes = conveyor(
    butte,
    vertexMat,
    Array.from({ length: 14 }, (_, i) => ({ x: i * 11 + rng.range(-3, 3), y: T.TRACK_Y - 0.4, z: rng.range(-38, -24), s: rng.range(0.6, 1.15), r: rng.range(0, 6) })),
    154,
  );
  const signs = ['WOBBLE JCT.', 'MILE 42', 'NO STANDING'].map((label, i) => {
    const face = canvasTexture(256, 96, (g, w, h) => {
      g.fillStyle = '#fff7e2';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = INK;
      g.lineWidth = 10;
      g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = INK;
      g.font = '42px "Lilita One", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, w / 2, h / 2 + 3, w - 26);
    });
    const group = new THREE.Group();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.1), new THREE.MeshBasicMaterial({ map: face }));
    board.position.y = 2.6;
    group.add(board, mesh([strut([-1, 0, -0.05], [-1, 2.6, -0.05], 0.08, IRON), strut([1, 0, -0.05], [1, 2.6, -0.05], 0.08, IRON)]));
    group.position.set(0, T.TRACK_Y, -7);
    group.userData.start = 20 + i * 41;
    root.add(group);
    return group;
  });
  // Bridge: timber piers down to the river.
  const pier = vertex([
    ...[-2.3, 2.3].map((z) => strut([0, 0, z], [0, -13.5, z * 1.9], 0.22, WOOD)),
    strut([0, -2, -2.7], [0, -9, 3.5], 0.11, WOOD),
    strut([0, -2, 2.7], [0, -9, -3.5], 0.11, WOOD),
    part(box(0.5, 0.35, 6), '#8f5a2b', { p: [0, -0.15, 0] }),
  ]);
  const piers = conveyor(pier, vertexMat, Array.from({ length: 16 }, (_, i) => ({ x: i * 6, y: T.TRACK_Y - 0.1, z: 0 })), 96);

  // Streaks of wind, so the push towards the back of the train can be seen.
  const streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.035, 0.035), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }), 16);
  streaks.frustumCulled = false;
  root.add(streaks);
  const lanes = Array.from({ length: 16 }, () => ({ x: rng.range(0, 44), y: rng.range(0.4, 2.8), z: rng.range(-4, 4), len: rng.range(0.8, 2.4), v: rng.range(20, 30) }));

  const dummy = new THREE.Object3D();
  let fold = 0;

  return {
    walkables,
    occluders: [chimney],
    camera: { cx: 0, cz: 0, x0: -14.5, x1: 14.5, z0: -6, z1: 6, halfW: 11.5, near: 24, far: 34, farPortrait: 48, menuX: -1, menu: 30, menuPortrait: 50 },
    showcase: new THREE.Vector3(-9.3, HALF, 1.3),
    update(dt, time, view) {
      const m = view.sim.m;
      const distance = time * SPEED;
      const bridge = m.bridge.phase === 2;
      ground.visible = trees.mesh.visible = bushes.mesh.visible = buttes.mesh.visible = !bridge;
      poles.mesh.visible = signals.mesh.visible = !bridge;
      for (const s of signs) s.visible = !bridge;
      water.visible = piers.mesh.visible = bridge;
      // Round a bend the whole landscape swings the other way.
      const swing = -(view.map.turn ?? 0) * 1.6;
      for (const c of [poles, signals, trees, bushes, buttes]) c.mesh.position.z = swing;

      groundTex.offset.x = (distance / 20) % 1;
      waterTex.offset.x = (distance / 24) % 1;
      sleepers.move(distance);
      poles.move(distance);
      signals.move(distance);
      trees.move(distance);
      bushes.move(distance);
      buttes.move(distance);
      piers.move(distance);
      for (const s of signs) s.position.x = wrap(s.userData.start - distance, 123);
      for (const w of wheels) w.rotation.z = -distance / 0.62;

      for (let i = 0; i < 16; i++) {
        const age = (time * 0.9 + i / 16) % 1;
        dummy.position.set(C.x - age * 13, C.h + 0.25 + age * 2.4 + Math.sin(i * 7) * 0.2, Math.sin(i * 3.7) * age * 1.4);
        dummy.scale.setScalar(0.18 + age * 0.55 * (1 - age * 0.3));
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        puffs.setMatrixAt(i, dummy.matrix);
      }
      puffs.instanceMatrix.needsUpdate = true;
      lanes.forEach((l, i) => {
        dummy.position.set(wrap(l.x - time * l.v, 44), l.y, l.z);
        dummy.scale.set(l.len, 1, 1);
        dummy.updateMatrix();
        streaks.setMatrixAt(i, dummy.matrix);
      });
      streaks.instanceMatrix.needsUpdate = true;

      fold += ((bridge ? 1 : 0) - fold) * Math.min(1, dt * 7);
      for (const r of rails) r.rotation.x = r.userData.side * fold * 2.3;
      const blink = Math.floor(time * 6) % 2 === 0;
      railMat.color.set(m.bridge.phase === 1 && blink ? '#ff4d5a' : BRASS);

      const { phase, t } = m.tunnel;
      lampMat.color.set(phase !== 0 && blink ? '#ff3045' : '#6b2430');
      arch.visible = phase !== 0;
      // While the bell rings the arch is still a long way up the line, coming closer.
      arch.position.x = phase === 1 ? T.TUNNEL.from + Math.max(0, T.TUNNEL.warn - t) * 7 : (view.map.arch ?? T.TUNNEL.from);
    },
  };
}
