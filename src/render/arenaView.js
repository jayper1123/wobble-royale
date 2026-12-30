// Construction Site Rooftop art. Static geometry is merged; only a few things move.
import * as THREE from 'three';
import * as A from '../sim/arenaData.js';
import { part, mesh, merge, toon, box, cyl, sphere, cone, torus, canvasTexture, outlineMaterial, worldBox, strut, disposeTree } from './toon.js';
import { buildTrain } from './trainView.js';
import { buildPirate } from './pirateView.js';
import { HALF } from '../sim/constants.js';
import { makeRng } from '../sim/rng.js';

const YELLOW = '#ffc22e';
const ORANGE = '#ff6b2c';
const STEEL = '#8b93a7';
const WOOD = '#d99a52';
const WOOD_DARK = '#a86c34';
const INK = '#2b2546';

const stripes = (repeat) =>
  canvasTexture(
    64,
    64,
    (g) => {
      g.fillStyle = '#ffc22e';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#2b2546';
      for (let x = -64; x < 128; x += 32) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + 16, 0);
        g.lineTo(x + 80, 64);
        g.lineTo(x + 64, 64);
        g.fill();
      }
    },
    { repeat },
  );

const BUILDERS = { rooftop: buildRooftop, train: buildTrain, pirate: buildPirate };

/** The scenery for one map. `dispose()` takes it all down again. */
export function buildArena(scene, id = 'rooftop') {
  const root = new THREE.Group();
  scene.add(root);
  const arena = (BUILDERS[id] ?? buildRooftop)(scene, root);
  return {
    ...arena,
    id,
    dispose() {
      disposeTree(root);
      root.removeFromParent();
      scene.background?.dispose?.();
    },
  };
}

function buildRooftop(scene, root) {
  const rng = makeRng(7);
  const walkables = [];
  const occluders = [];

  scene.background = canvasTexture(16, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#3f9dee');
    grad.addColorStop(0.55, '#96dbff');
    grad.addColorStop(1, '#ffe4b0');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog('#b9d8f2', 46, 120);

  // ---- the building we are standing on
  const roofTex = canvasTexture(
    128,
    128,
    (g) => {
      g.fillStyle = '#cfc8c4';
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 260; i++) {
        g.fillStyle = rng() < 0.5 ? '#c3bbb8' : '#d9d3ce';
        g.fillRect(rng() * 128, rng() * 128, 3, 3);
      }
      g.strokeStyle = '#b3aaa8';
      g.lineWidth = 3;
      g.strokeRect(0, 0, 128, 128);
    },
    {},
  );
  roofTex.wrapS = roofTex.wrapT = THREE.RepeatWrapping;
  const wallTex = canvasTexture(128, 128, (g) => {
    g.fillStyle = '#e8936a';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#fbe7cf';
    g.fillRect(24, 28, 80, 76);
    g.fillStyle = '#5b86c9';
    g.fillRect(31, 35, 66, 62);
    g.fillStyle = '#9fd0f5';
    g.fillRect(31, 35, 66, 24);
    g.fillStyle = '#fbe7cf';
    g.fillRect(61, 35, 6, 62);
  });
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  const roofMat = toon({ map: roofTex });
  const wallMat = toon({ map: wallTex });
  for (const [x0, x1, z0, z1] of A.ROOF_BLOCKS) {
    const b = new THREE.Mesh(worldBox(x1 - x0, A.BUILDING_DEPTH, z1 - z0, 2.5), [wallMat, wallMat, roofMat, wallMat, wallMat, wallMat]);
    b.position.set((x0 + x1) / 2, -A.BUILDING_DEPTH / 2, (z0 + z1) / 2);
    b.receiveShadow = true;
    root.add(b);
    walkables.push(b);
  }

  // Dark lining and cables inside the elevator shaft.
  const H = A.HOLE;
  const hw = H.x1 - H.x0;
  const hd = H.z1 - H.z0;
  const cx = (H.x0 + H.x1) / 2;
  const cz = (H.z0 + H.z1) / 2;
  const shaftMat = new THREE.MeshBasicMaterial({ color: '#1a1530' });
  for (const [w, x, z, ry] of [[hw, cx, H.z0 + 0.01, 0], [hw, cx, H.z1 - 0.01, Math.PI], [hd, H.x0 + 0.01, cz, Math.PI / 2], [hd, H.x1 - 0.01, cz, -Math.PI / 2]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, A.BUILDING_DEPTH - 0.02), shaftMat);
    p.position.set(x, -A.BUILDING_DEPTH / 2 - 0.02, z);
    p.rotation.y = ry;
    root.add(p);
  }
  root.add(mesh([strut([cx - 0.3, 0.4, cz], [cx - 0.3, -10, cz], 0.035, '#6b6585'), strut([cx + 0.3, 0.4, cz], [cx + 0.3, -10, cz], 0.035, '#6b6585')], { shadow: false }));

  // Hazard frame around the shaft.
  const tape = stripes([1, 1]);
  tape.wrapS = tape.wrapT = THREE.RepeatWrapping;
  const tapeMat = toon({ map: tape, polygonOffset: true, polygonOffsetFactor: -2 });
  const floorStripe = (x, z, w, d) => {
    const m = new THREE.Mesh(worldBox(w, 0.012, d, 0.7), tapeMat);
    m.position.set(x, 0.007, z);
    m.receiveShadow = true;
    root.add(m);
  };
  floorStripe(cx, H.z0 - 0.17, hw + 0.68, 0.3);
  floorStripe(cx, H.z1 + 0.17, hw + 0.68, 0.3);
  floorStripe(H.x0 - 0.17, cz, 0.3, hd);
  floorStripe(H.x1 + 0.17, cz, 0.3, hd);

  // Curbs.
  const curbMat = toon({ map: tape });
  for (const [x0, x1, z0, z1] of A.CURBS) {
    const m = new THREE.Mesh(worldBox(x1 - x0, A.CURB_HEIGHT, z1 - z0, 0.8), curbMat);
    m.position.set((x0 + x1) / 2, A.CURB_HEIGHT / 2, (z0 + z1) / 2);
    m.castShadow = m.receiveShadow = true;
    root.add(m);
    walkables.push(m);
  }

  // ---- scaffold and ladder
  const S = A.SCAFFOLD;
  const pipes = [];
  for (const x of [S.x0 + 0.1, (S.x0 + S.x1) / 2, S.x1 - 0.1])
    for (const z of [S.z0 + 0.1, S.z1 - 0.1]) pipes.push(strut([x, 0, z], [x, S.y, z], 0.07, STEEL));
  for (const z of [S.z0 + 0.1]) {
    pipes.push(strut([S.x0 + 0.1, 0.1, z], [(S.x0 + S.x1) / 2, S.y - 0.2, z], 0.045, STEEL));
    pipes.push(strut([(S.x0 + S.x1) / 2, S.y - 0.2, z], [S.x1 - 0.1, 0.1, z], 0.045, STEEL));
  }
  const L = A.LADDERS[0];
  for (const dx of [-0.32, 0.32]) pipes.push(strut([L.x + dx, 0, L.z + 0.06], [L.x + dx, L.top + 0.35, L.z + 0.06], 0.055, ORANGE));
  for (let y = 0.3; y < L.top; y += 0.34) pipes.push(strut([L.x - 0.32, y, L.z + 0.06], [L.x + 0.32, y, L.z + 0.06], 0.04, ORANGE));
  root.add(mesh(pipes));
  const deckParts = [];
  const planks = 5;
  const depth = (S.z1 - S.z0) / planks;
  for (let i = 0; i < planks; i++)
    deckParts.push(part(box(S.x1 - S.x0, S.thick, depth - 0.04, 0.03), i % 2 ? WOOD : '#e3a85f', { p: [(S.x0 + S.x1) / 2, S.y - S.thick / 2, S.z0 + depth * (i + 0.5)] }));
  const deck = mesh(deckParts, { receive: true, material: toon({ vertexColors: true, transparent: true }) });
  root.add(deck);
  walkables.push(deck);
  occluders.push(deck);

  // ---- cement mixer: the vat you do not want to visit
  const M = A.MIXER;
  const vat = [
    part(cyl(M.outer, M.outer, M.rim, 32, true), ORANGE, { p: [M.x, M.rim / 2, M.z] }),
    part(cyl(M.inner, M.inner, M.rim, 32, true), '#c94f1b', { p: [M.x, M.rim / 2, M.z], s: [-1, 1, 1] }),
    part(torus((M.inner + M.outer) / 2, 0.13), YELLOW, { p: [M.x, M.rim, M.z], r: [Math.PI / 2, 0, 0] }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    vat.push(part(sphere(0.07), INK, { p: [M.x + Math.cos(a) * (M.outer + 0.02), M.rim * 0.45, M.z + Math.sin(a) * (M.outer + 0.02)] }));
  }
  root.add(mesh(vat, { receive: true, material: toon({ vertexColors: true, side: THREE.DoubleSide }) }));
  const cementGeo = new THREE.CircleGeometry(M.inner, 40).rotateX(-Math.PI / 2);
  const cement = new THREE.Mesh(cementGeo, toon({ color: '#9a9aa8' }));
  cement.position.set(M.x, M.rim * 0.66, M.z);
  cement.receiveShadow = true;
  root.add(cement);
  const paddle = mesh([part(box(M.inner * 1.8, 0.14, 0.14), STEEL), part(box(0.14, 0.14, M.inner * 1.8), STEEL), part(cyl(0.16, 0.16, 0.6), INK, { p: [0, 0.15, 0] })]);
  paddle.position.set(M.x, M.rim * 0.66, M.z);
  root.add(paddle);
  // The drum truck parked off the edge, pouring into the vat.
  const drum = mesh([
    part(cyl(0.55, 1.0, 1.0, 20), YELLOW, { p: [0, 0.5, 0] }),
    part(cyl(1.0, 0.7, 0.8, 20), ORANGE, { p: [0, -0.4, 0] }),
    part(box(0.18, 1.7, 0.1), INK, { p: [0, 0, 0.93] }),
    part(box(0.18, 1.7, 0.1), INK, { p: [0, 0, -0.93] }),
  ]);
  const drumPivot = new THREE.Group();
  drumPivot.position.set(-12.3, 1.3, 5.6);
  drumPivot.scale.setScalar(0.7);
  drumPivot.rotation.set(-0.5, 0.55, -0.95);
  drumPivot.add(drum);
  root.add(drumPivot);
  root.add(
    mesh([
      strut([-12.3, 0.8, 5.6], [-11, -3, 5], 0.14, STEEL),
      strut([-11.8, 1.7, 5.3], [M.x - 0.9, 1.7, M.z + 1.0], 0.13, '#b7bdcb'),
    ]),
  );
  const pour = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 1.2, 10), toon({ color: '#9a9aa8' }));
  pour.position.set(M.x - 0.8, 1.15, M.z + 0.85);
  root.add(pour);

  // ---- crane
  const K = A.CRANE;
  const mast = [];
  const top = K.y + 0.6;
  for (let y = -6; y < top; y += 1.2) {
    for (const [dx, dz] of [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]]) mast.push(strut([K.x + dx, y, K.z + dz], [K.x + dx, y + 1.2, K.z + dz], 0.08, YELLOW));
    mast.push(strut([K.x - 0.4, y, K.z + 0.4], [K.x + 0.4, y + 1.2, K.z + 0.4], 0.045, YELLOW));
    mast.push(strut([K.x + 0.4, y, K.z + 0.4], [K.x + 0.4, y + 1.2, K.z - 0.4], 0.045, YELLOW));
    mast.push(strut([K.x - 0.4, y + 1.2, K.z + 0.4], [K.x + 0.4, y + 1.2, K.z + 0.4], 0.045, YELLOW));
  }
  const mastMesh = mesh(mast, { material: toon({ vertexColors: true, transparent: true }) });
  root.add(mastMesh);
  occluders.push(mastMesh);

  const jibParts = [];
  for (const dz of [-0.25, 0.25]) jibParts.push(strut([-3, 0, dz], [K.arm + 0.5, 0, dz], 0.09, YELLOW));
  jibParts.push(strut([-3, 0.7, 0], [K.arm + 0.5, 0.25, 0], 0.08, YELLOW));
  for (let x = -3; x < K.arm; x += 0.8) {
    jibParts.push(strut([x, 0, -0.25], [x + 0.4, 0.55, 0], 0.035, YELLOW), strut([x + 0.4, 0.55, 0], [x + 0.8, 0, 0.25], 0.035, YELLOW));
  }
  jibParts.push(part(box(1.3, 0.8, 0.9), '#5a5478', { p: [-2.6, -0.3, 0] }));
  jibParts.push(part(box(1.1, 1.0, 1.0), ORANGE, { p: [0, -0.6, 0] }));
  jibParts.push(part(box(0.5, 0.45, 0.05), '#bfe6ff', { p: [0.3, -0.5, 0.51] }));
  jibParts.push(part(box(0.5, 0.25, 0.6), INK, { p: [K.arm, -0.18, 0] }));
  const jib = mesh(jibParts);
  jib.position.set(K.x, K.y, K.z);
  root.add(jib);

  // Crate platform plus its cables, moved together.
  const C = A.CRATE;
  const crate = new THREE.Group();
  const crateParts = [part(box(C.hx * 2, C.hy * 2, C.hz * 2, 0.06), WOOD)];
  for (const z of [-0.9, -0.3, 0.3, 0.9]) crateParts.push(part(box(C.hx * 2 - 0.1, 0.02, 0.06), WOOD_DARK, { p: [0, C.hy + 0.005, z] }));
  for (const [x, z, w, d] of [[0, C.hz - 0.06, C.hx * 2 + 0.06, 0.16], [0, -C.hz + 0.06, C.hx * 2 + 0.06, 0.16], [C.hx - 0.06, 0, 0.16, C.hz * 2], [-C.hx + 0.06, 0, 0.16, C.hz * 2]])
    crateParts.push(part(box(w, C.hy * 2 + 0.06, d, 0.04), ORANGE, { p: [x, 0, z] }));
  const crateMesh = mesh(crateParts, { receive: true });
  crate.add(crateMesh);
  const cableTop = K.y - (C.top - C.hy);
  const cables = [];
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) cables.push(strut([x * (C.hx - 0.08), C.hy, z * (C.hz - 0.08)], [0, cableTop - 1.6, 0], 0.028, INK));
  cables.push(strut([0, cableTop - 1.6, 0], [0, cableTop - 0.2, 0], 0.035, INK), part(torus(0.16, 0.06, 4.6), STEEL, { p: [0, cableTop - 1.62, 0] }));
  crate.add(mesh(cables));
  root.add(crate);
  walkables.push(crateMesh);

  // ---- seesaw plank
  const P = A.PLANK;
  const seesaw = mesh([
    part(box(P.hx * 2, P.hy * 2, P.hz * 2, 0.04), '#e3a85f'),
    part(box(0.06, P.hy * 2 + 0.01, P.hz * 2 + 0.01), WOOD_DARK, { p: [-P.hx + 0.3, 0, 0] }),
    part(box(0.06, P.hy * 2 + 0.01, P.hz * 2 + 0.01), WOOD_DARK, { p: [P.hx - 0.3, 0, 0] }),
  ]);
  root.add(seesaw);
  root.add(mesh([part(cyl(0.3, 0.3, 1.2, 16), '#4a7fd6', { p: [P.x, 0.12, P.z], r: [Math.PI / 2, 0, 0] })]));

  // ---- safety net
  const N = A.NET;
  const netPts = [];
  const sag = (x, z) => N.y - Math.sin(((x - N.x0) / (N.x1 - N.x0)) * Math.PI) * Math.sin(((z - N.z0) / (N.z1 - N.z0)) * Math.PI) * 0.45;
  const seg = 10;
  for (let i = 0; i <= seg; i++)
    for (let j = 0; j < seg; j++) {
      const x = N.x0 + ((N.x1 - N.x0) * i) / seg;
      const z = N.z0 + ((N.z1 - N.z0) * i) / seg;
      const za = N.z0 + ((N.z1 - N.z0) * j) / seg;
      const zb = N.z0 + ((N.z1 - N.z0) * (j + 1)) / seg;
      const xa = N.x0 + ((N.x1 - N.x0) * j) / seg;
      const xb = N.x0 + ((N.x1 - N.x0) * (j + 1)) / seg;
      netPts.push(x, sag(x, za), za, x, sag(x, zb), zb, xa, sag(xa, z), z, xb, sag(xb, z), z);
    }
  const netGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(netPts, 3));
  const net = new THREE.LineSegments(netGeo, new THREE.LineBasicMaterial({ color: '#ff6b2c' }));
  root.add(net);
  const netFrame = mesh([
    strut([N.x0, N.y, N.z0], [N.x0, N.y, N.z1], 0.08, STEEL),
    strut([N.x0, N.y, N.z0], [A.ROOF.x0, N.y, N.z0], 0.08, STEEL),
    strut([N.x0, N.y, N.z1], [A.ROOF.x0, N.y, N.z1], 0.08, STEEL),
    strut([N.x0, N.y, N.z0], [A.ROOF.x0, N.y - 2, N.z0], 0.06, STEEL),
    strut([N.x0, N.y, N.z1], [A.ROOF.x0, N.y - 2, N.z1], 0.06, STEEL),
  ]);
  root.add(netFrame);

  // ---- site banner behind the roof
  const banner = canvasTexture(1024, 192, (g, w, h) => {
    g.fillStyle = '#ffc22e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b2546';
    g.fillRect(12, 12, w - 24, h - 24);
    g.fillStyle = '#ffc22e';
    g.font = '110px "Lilita One", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('WOBBLE CONSTRUCTION CO.', w / 2, h / 2 + 6, w - 70);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.6), new THREE.MeshBasicMaterial({ map: banner }));
  sign.position.set(1.6, 2.5, -8.3);
  root.add(sign);
  root.add(mesh([strut([-2.4, -4, -8.4], [-2.4, 3.3, -8.4], 0.12, STEEL), strut([5.6, -4, -8.4], [5.6, 3.3, -8.4], 0.12, STEEL)]));

  // ---- city skyline: one instanced mesh
  const cityTex = canvasTexture(64, 128, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 64, 128);
    g.fillStyle = '#b6c8e8';
    for (let y = 8; y < 124; y += 16) for (let x = 8; x < 60; x += 18) g.fillRect(x, y, 10, 9);
  });
  const count = 70;
  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon({ map: cityTex }), count);
  const palette = ['#f6a58a', '#9cc4f2', '#c3a7f0', '#8fd9c4', '#f7d08a', '#f29bb5'];
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const near = i < 26;
    const x = rng.range(-60, 62);
    const z = near ? rng.range(-42, -22) : rng.range(-80, -46);
    const h = rng.range(6, near ? 17 : 34);
    const w = rng.range(3.5, 7);
    m4.makeScale(w, h, rng.range(3, 6)).setPosition(x, -20 + h / 2, z);
    city.setMatrixAt(i, m4);
    city.setColorAt(i, col.set(rng.pick(palette)));
  }
  root.add(city);
  const street = new THREE.Mesh(new THREE.PlaneGeometry(260, 200).rotateX(-Math.PI / 2), toon({ color: '#7d86b8' }));
  street.position.y = -20;
  root.add(street);

  let netBreak = 0;
  const plankPos = new THREE.Vector3();

  return {
    walkables,
    occluders,
    /** How the camera frames this map. */
    camera: { cx: 0.8, cz: -0.3, x0: -13, x1: 17, z0: -11, z1: 8, halfW: 11, far: 31, farPortrait: 46, menuX: -4.5, menu: 27, menuPortrait: 44 },
    /** Where the wobbler stands behind the menus. */
    showcase: new THREE.Vector3(0.4, HALF, 5.6),
    /** view = interpolated crate / plank transforms from the game loop */
    update(dt, time, view) {
      jib.rotation.y = -view.crate.angle;
      crate.position.set(view.crate.x, A.CRATE.top - A.CRATE.hy, view.crate.z);
      seesaw.position.copy(plankPos.copy(view.plankPos));
      seesaw.quaternion.copy(view.plankQuat);
      drum.rotation.y = time * 2.2;
      paddle.rotation.y = time * 1.7;
      cement.position.y = M.rim * 0.66 + Math.sin(time * 3) * 0.012;
      pour.scale.x = pour.scale.z = 1 + Math.sin(time * 14) * 0.15;
      if (view.netIntact) {
        netBreak = 0;
        net.visible = true;
        net.position.y = 0;
        net.scale.set(1, 1, 1);
      } else {
        netBreak += dt;
        net.visible = netBreak < 1.3;
        net.position.y = -netBreak * netBreak * 5;
        net.scale.z = 1 - Math.min(0.6, netBreak * 0.5);
      }
      crate.updateMatrixWorld(true); // the landing rings ray-cast against it
    },
  };
}

// ---------------------------------------------------------------- props
export function buildProp(kind) {
  const def = A.PROP_KINDS[kind];
  const parts = [];
  if (kind === 'cone') {
    parts.push(part(box(0.56, 0.08, 0.56), ORANGE, { p: [0, -def.hh + 0.04, 0] }));
    parts.push(part(cone(def.r * 0.85, def.hh * 2), ORANGE));
    parts.push(part(cyl(0.1, 0.145, 0.14, 16, true), '#ffffff', { p: [0, -0.02, 0] }));
  } else if (kind === 'brick') {
    parts.push(part(box(def.half[0] * 2, def.half[1] * 2, def.half[2] * 2, 0.04), '#e0533d'));
    for (const x of [-0.11, 0.11]) parts.push(part(cyl(0.045, 0.045, 0.02, 10), '#a83825', { p: [x, def.half[1], 0] }));
  } else if (kind === 'barrel') {
    parts.push(part(cyl(def.r * 0.93, def.r * 0.93, def.hh * 2, 22), '#3f86e0'));
    parts.push(part(sphere(def.r, 22, 12), '#3f86e0', { s: [1, 0.7, 1] }));
    for (const y of [-def.hh + 0.06, -0.17, 0.17, def.hh - 0.06]) parts.push(part(torus(def.r * 0.96, 0.045), '#27579b', { p: [0, y, 0], r: [Math.PI / 2, 0, 0] }));
    parts.push(part(box(0.3, 0.26, 0.05), '#ffc22e', { p: [0, 0, def.r * 0.98] }));
  } else if (kind === 'crate') {
    const [h] = def.half;
    parts.push(part(box(h * 1.9, h * 1.9, h * 1.9, 0.03), '#d99a52'));
    for (const y of [-h, h]) for (const z of [-h, h]) parts.push(part(box(h * 2.02, 0.09, 0.09, 0.02), '#a86c34', { p: [0, y * 0.97, z * 0.97] }));
    for (const x of [-h, h]) for (const z of [-h, h]) parts.push(part(box(0.09, h * 2.02, 0.09, 0.02), '#a86c34', { p: [x * 0.97, 0, z * 0.97] }));
    for (const x of [-h, h]) for (const y of [-h, h]) parts.push(part(box(0.09, 0.09, h * 2.02, 0.02), '#a86c34', { p: [x * 0.97, y * 0.97, 0] }));
    parts.push(part(box(h * 2.3, 0.08, 0.02), '#a86c34', { p: [0, 0, h * 0.97], r: [0, 0, 0.75] }));
  } else if (kind === 'suitcase') {
    const [x, y, z] = def.half;
    parts.push(part(box(x * 2, y * 1.8, z * 2, 0.08), '#2fa7a0', { p: [0, -y * 0.1, 0] }));
    for (const dx of [-x * 0.55, x * 0.55]) parts.push(part(box(0.07, y * 1.83, z * 2.03, 0.02), '#8a5a33', { p: [dx, -y * 0.1, 0] }));
    parts.push(part(torus(0.11, 0.032, Math.PI), '#2b2546', { p: [0, y * 0.8, 0] }));
    parts.push(part(box(0.18, 0.13, 0.02), '#ffc22e', { p: [0.08, 0, z * 1.01], r: [0, 0, 0.2] }));
  } else if (kind === 'coal') {
    parts.push(part(new THREE.DodecahedronGeometry(0.21), '#2e2b3a', { s: [1, 0.85, 1] }));
    parts.push(part(new THREE.DodecahedronGeometry(0.09), '#4b4760', { p: [0.09, 0.08, 0.06] }));
  } else if (kind === 'chest') {
    const [x, y, z] = def.half;
    parts.push(part(box(x * 2, y * 1.3, z * 2, 0.06), '#8a5232', { p: [0, -y * 0.35, 0] }));
    parts.push(part(cyl(z, z, x * 2, 18), '#a86c34', { p: [0, y * 0.3, 0], r: [0, 0, Math.PI / 2], s: [0.62, 1, 1] }));
    for (const dx of [-x * 0.7, x * 0.7]) {
      parts.push(part(box(0.1, y * 1.33, z * 2.04, 0.02), '#ffc22e', { p: [dx, -y * 0.35, 0] }));
      parts.push(part(cyl(z * 1.02, z * 1.02, 0.1, 18), '#ffc22e', { p: [dx, y * 0.3, 0], r: [0, 0, Math.PI / 2], s: [0.62, 1, 1] }));
    }
    parts.push(part(box(0.18, 0.2, 0.05, 0.03), '#ffe9a8', { p: [0, 0.02, z] }));
  } else if (kind === 'bucket') {
    parts.push(part(cyl(def.r, def.r * 0.8, def.hh * 2, 18, true), '#e0a92e'));
    parts.push(part(cyl(def.r * 0.8, def.r * 0.8, 0.05, 18), '#b98a22', { p: [0, -def.hh + 0.03, 0] }));
    parts.push(part(cyl(def.r * 0.9, def.r * 0.9, 0.04, 18), '#8fd0ee', { p: [0, def.hh * 0.6, 0] }));
    parts.push(part(torus(def.r, 0.028), '#8b93a7', { p: [0, def.hh, 0], r: [Math.PI / 2, 0, 0] }));
    parts.push(part(cyl(0.035, 0.035, 0.75, 8), '#d99a52', { p: [0.1, def.hh + 0.22, 0], r: [0, 0, -0.45] }));
    parts.push(part(sphere(0.13, 10, 8), '#f4ecff', { p: [-0.07, def.hh - 0.04, 0], s: [1.2, 0.6, 1.2] }));
  } else if (kind === 'cannonball') {
    parts.push(part(sphere(def.r), '#3d3a55'));
    parts.push(part(sphere(def.r * 0.22), '#8b93a7', { p: [-def.r * 0.4, def.r * 0.55, def.r * 0.6] }));
  } else if (kind === 'fish') {
    const [x, y, z] = def.half;
    parts.push(part(sphere(1, 16, 10), '#6fc3d4', { p: [0.06, 0, 0], s: [x * 0.82, y, z] }));
    parts.push(part(sphere(1, 12, 8), '#e9f6f8', { p: [0.06, -y * 0.35, 0], s: [x * 0.7, y * 0.75, z * 1.01] }));
    parts.push(part(cone(0.14, 0.22, 4), '#3f93a8', { p: [-x + 0.08, 0, 0], r: [0, 0, -Math.PI / 2], s: [1, 1, 0.4] }));
    for (const side of [-1, 1]) {
      parts.push(part(sphere(0.045), '#ffffff', { p: [x * 0.55, y * 0.5, side * z * 0.7] }));
      parts.push(part(sphere(0.022), '#2b2546', { p: [x * 0.58, y * 0.55, side * z * 0.95] }));
    }
  } else if (kind === 'plank') {
    parts.push(part(box(def.half[0] * 2, def.half[1] * 2, def.half[2] * 2, 0.03), '#eab368'));
    for (const x of [-0.82, 0.82]) parts.push(part(sphere(0.04), STEEL, { p: [x, def.half[1], 0] }));
  } else {
    const [x, y, z] = def.half;
    parts.push(part(box(x * 2, y * 1.6, z * 2, 0.06), '#e8323f', { p: [0, -y * 0.2, 0] }));
    parts.push(part(box(x * 2.02, 0.05, z * 2.02), '#8f1a24', { p: [0, y * 0.25, 0] }));
    parts.push(part(torus(0.15, 0.04, Math.PI), '#4a4a5c', { p: [0, y * 0.6, 0] }));
    parts.push(part(box(0.1, 0.1, 0.03), '#d8dde6', { p: [0, y * 0.2, z] }));
  }
  const geometry = merge(parts);
  const m = mesh(geometry);
  const o = new THREE.Mesh(geometry, outlineMaterial);
  o.userData.outline = true;
  m.add(o);
  return m;
}

