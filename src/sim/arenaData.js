// Construction Site Rooftop layout. Shared by physics, bots and rendering.
// x = left/right, y = up, z = towards the camera. Roof surface is y = 0.

export const ROOF = { x0: -11, x1: 11, z0: -7, z1: 7 };
export const HOLE = { x0: 2.8, x1: 5.3, z0: -3.4, z1: -0.9 };
/** Roof slabs around the elevator shaft: [x0, x1, z0, z1] */
export const ROOF_BLOCKS = [
  [ROOF.x0, HOLE.x0, ROOF.z0, ROOF.z1],
  [HOLE.x1, ROOF.x1, ROOF.z0, ROOF.z1],
  [HOLE.x0, HOLE.x1, ROOF.z0, HOLE.z0],
  [HOLE.x0, HOLE.x1, HOLE.z1, ROOF.z1],
];
export const BUILDING_DEPTH = 14;

/**
 * Low curbs on parts of the roof edge. They catch stumbles; jumps, headbutts
 * and throws clear them. The gaps are where the danger is. [x0, x1, z0, z1]
 */
export const CURB_HEIGHT = 0.38;
export const CURBS = [
  [-11, -4.5, -7, -6.72],
  [0.5, 6.5, -7, -6.72],
  [-11, -10.72, -6.72, -3.4],
  [-11, -10.72, 4.2, 7],
  [10.72, 11, -7, -4.8],
  [10.72, 11, 3.2, 7],
  [-10.72, -5.5, 6.72, 7],
  [-1.5, 3.5, 6.72, 7],
  [7.5, 10.72, 6.72, 7],
];

export const SCAFFOLD = { x0: -10.4, x1: -5.8, z0: -6.8, z1: -4.4, y: 2.2, thick: 0.2 };
export const LADDERS = [{ x: -6.8, z: -4.4, nx: 0, nz: 1, top: 2.2 }];

export const CRANE = { x: 13.0, z: -2.6, arm: 5.6, y: 5.0, period: 34, startAngle: Math.PI };
export const CRATE = { hx: 1.35, hy: 0.16, hz: 1.35, top: 2.3 };

export const MIXER = { x: -6.4, z: 2.8, inner: 1.12, outer: 1.36, rim: 0.7 };
export const NET = { x0: -14.6, x1: -11.2, z0: -2.6, z1: 3.6, y: -2.6 };
export const PLANK = { x: -1.4, y: 0.42, z: 3.8, hx: 2.1, hy: 0.08, hz: 0.55, limit: 0.2 };

export const SPAWNS = [
  [-3.8, -1.4],
  [0.2, -3.4],
  [1.4, 1.6],
  [6.8, 0.8],
  // five to eight players
  [-8.6, -1.2],
  [-3.2, 5.2],
  [4.4, 3.2],
  [8.4, -2.8],
];

export const PROP_KINDS = {
  cone: { shape: 'cone', hh: 0.34, r: 0.28, mass: 0.22, carry: 'front' },
  brick: { shape: 'box', half: [0.26, 0.12, 0.15], mass: 0.14, carry: 'front' },
  barrel: { shape: 'cylinder', hh: 0.52, r: 0.42, mass: 0.9, carry: 'over', heavy: true, walk: 0.76 },
  crate: { shape: 'box', half: [0.37, 0.37, 0.37], mass: 0.65, carry: 'over', heavy: true, walk: 0.82 },
  suitcase: { shape: 'box', half: [0.36, 0.23, 0.15], mass: 0.35, carry: 'front' },
  coal: { shape: 'box', half: [0.18, 0.15, 0.18], mass: 0.16, carry: 'front' },
  chest: { shape: 'box', half: [0.45, 0.3, 0.3], mass: 0.9, carry: 'over', heavy: true, walk: 0.76 },
  bucket: { shape: 'cylinder', hh: 0.24, r: 0.24, mass: 0.2, carry: 'front' },
  cannonball: { shape: 'ball', r: 0.22, mass: 0.6, carry: 'front', heavy: true, walk: 0.88 },
  fish: { shape: 'box', half: [0.38, 0.09, 0.13], mass: 0.18, carry: 'front' },
  plank: { shape: 'box', half: [1.0, 0.07, 0.17], mass: 0.35, carry: 'over' },
  toolbox: { shape: 'box', half: [0.36, 0.2, 0.19], mass: 0.45, carry: 'front' },
};

const brickPile = (x, z) => {
  const out = [];
  for (let layer = 0; layer < 3; layer++) {
    const n = 3 - layer;
    for (let i = 0; i < n; i++) out.push(['brick', x + (i - (n - 1) / 2) * 0.56, 0.13 + layer * 0.245, z]);
  }
  return out;
};

/** [kind, x, y, z, orientation] — orientation 'x' lays a barrel on its side along x (rolls along z). */
export const PROP_SPAWNS = [
  ['cone', -2.2, 0.35, -6.2],
  ['cone', 6.4, 0.35, -0.4],
  ['cone', 1.6, 0.35, -2.4],
  ['cone', -9.4, 0.35, 0.2],
  ...brickPile(8.6, -5.6),
  ...brickPile(-3.6, 1.2),
  ['barrel', -8.6, 2.55, -5.6, 'x'],
  ['barrel', 9.4, 0.43, 4.6, 'x'],
  ['barrel', -1.0, 0.43, -3.0, 'z'],
  ['plank', 5.8, 0.08, 4.9],
  ['plank', -9.0, 0.08, 5.6],
  ['toolbox', 0.6, 0.21, 0.2],
];

/** Grabbable edges. n = outward horizontal normal (the side you hang on). */
function rectLedges(x0, x1, z0, z1, y, kind, outward = 1) {
  return [
    { ax: x0, az: z1, bx: x1, bz: z1, y, nx: 0, nz: outward, kind },
    { ax: x0, az: z0, bx: x1, bz: z0, y, nx: 0, nz: -outward, kind },
    { ax: x0, az: z0, bx: x0, bz: z1, y, nx: -outward, nz: 0, kind },
    { ax: x1, az: z0, bx: x1, bz: z1, y, nx: outward, nz: 0, kind },
  ];
}

export const STATIC_LEDGES = [
  ...rectLedges(ROOF.x0, ROOF.x1, ROOF.z0, ROOF.z1, 0, 'roof'),
  ...rectLedges(HOLE.x0, HOLE.x1, HOLE.z0, HOLE.z1, 0, 'shaft', -1),
  ...rectLedges(SCAFFOLD.x0, SCAFFOLD.x1, SCAFFOLD.z0, SCAFFOLD.z1, SCAFFOLD.y, 'scaffold'),
].map((l, i) => ({ ...l, id: i }));

/** Crate edges at the crate's current centre. ids start after the static ones. */
export function crateLedges(cx, cz) {
  return rectLedges(cx - CRATE.hx, cx + CRATE.hx, cz - CRATE.hz, cz + CRATE.hz, CRATE.top, 'crate').map((l, i) => ({
    ...l,
    id: STATIC_LEDGES.length + i,
  }));
}

export function craneCrate(time) {
  const a = CRANE.startAngle + (time / CRANE.period) * Math.PI * 2;
  return { angle: a, x: CRANE.x + Math.cos(a) * CRANE.arm, z: CRANE.z + Math.sin(a) * CRANE.arm };
}

export const inRect = (x, z, r, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;

/** Height of the walkable surface under (x, z) at or below y, or null over a drop. */
export function supportAt(x, z, y, crate) {
  let best = null;
  if (inRect(x, z, ROOF) && !inRect(x, z, HOLE) && y > -0.3) best = 0;
  if (inRect(x, z, SCAFFOLD) && y > SCAFFOLD.y - 0.3) best = SCAFFOLD.y;
  if (crate && Math.abs(x - crate.x) < CRATE.hx && Math.abs(z - crate.z) < CRATE.hz && y > CRATE.top - 0.3) best = CRATE.top;
  return best;
}
