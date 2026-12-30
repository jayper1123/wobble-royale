// Pirate Ship layout. Shared by physics, bots and rendering.
// Coordinates are the deck's own: the deck stays at y = 0 and, when the ship rolls,
// it is gravity and the sea that lean. The bow is towards +x.

export const DECK = { x0: -10, x1: 10, z0: -5, z1: 5 };
export const PLANK = { x0: -4.3, x1: -2.9, z0: 5, z1: 8.4 };

export const RAIL_HEIGHT = 0.38;
/** Bulwarks, with openings to get thrown through: [x0, x1, z0, z1] */
export const RAILS = [
  [-10, -6.2, -5, -4.74],
  [-3.6, 2.4, -5, -4.74],
  [5.4, 10, -5, -4.74],
  [-10, -6.6, 4.74, 5],
  [-1.4, 2.8, 4.74, 5],
  [6.2, 10, 4.74, 5],
  [-10, -9.74, -4.74, -1.8],
  [-10, -9.74, 1.8, 4.74],
  [9.74, 10, -4.74, -1.8],
  [9.74, 10, 1.8, 4.74],
];

export const MAST = { x: 1.2, z: -1.4, r: 0.28, h: 6.6 };
export const NEST = { x0: 0, x1: 2.4, z0: -2.6, z1: -0.2, y: 3, thick: 0.2 };
export const LADDERS = [{ x: 1.2, z: -0.2, nx: 0, nz: 1, top: 3 }];

/** How far below a level deck the water is. */
export const SEA_Y = -3.4;

export const TILT = { base: 0.05, period: 7.5, surge: 0.15, warn: 1.2, length: 4.6, first: [10, 13], every: [13, 19] };
export const GUST = { warn: 1.5, length: 2.4, push: 2.8, first: [6, 9], every: [13, 19] };
export const WAVE = { warn: 1.7, length: 2.4, half: 3.4, shove: 6.5, slip: 2.2, grip: 0.14, first: [15, 19], every: [15, 22] };
export const CANNON = { z: -4.4, speed: 17, reach: 9, y: 0.7, r: 0.4, warn: 2.2, lane: 8, first: [11, 14], every: [9, 14] };

export const SPAWNS = [
  [-6.4, -0.8],
  [6.4, 0.8],
  [-2.2, 2.6],
  [4.2, -2.8],
  // five to eight players
  [-8.4, 0.4],
  [-3.2, -1.6],
  [2.0, 0.9],
  [8.2, 2.4],
];

/** [kind, x, y, z, orientation]. A barrel laid along z rolls along the deck when it tilts. */
export const PROP_SPAWNS = [
  ['barrel', -7.6, 0.43, 2.2, 'z'],
  ['barrel', 7.4, 0.43, -1.8, 'z'],
  ['barrel', -8.4, 0.53, -3.6],
  ['crate', 5.0, 0.38, 3.6],
  ['crate', 5.0, 1.13, 3.6],
  ['chest', -5.0, 0.31, -3.4],
  ['bucket', -0.8, 0.25, 3.2],
  ['cannonball', 8.6, 0.23, -3.4],
  ['cannonball', 8.1, 0.23, -3.4],
  ['cannonball', 8.35, 0.63, -3.4],
  ['fish', -1.8, 0.1, -3.6],
  ['fish', 3.4, 0.1, 1.6],
  ['fish', -6.8, 0.1, 3.8],
];

const rect = (r, y, kind, edges) => {
  const all = {
    s: { ax: r.x0, az: r.z1, bx: r.x1, bz: r.z1, y, nx: 0, nz: 1, kind },
    n: { ax: r.x0, az: r.z0, bx: r.x1, bz: r.z0, y, nx: 0, nz: -1, kind },
    w: { ax: r.x0, az: r.z0, bx: r.x0, bz: r.z1, y, nx: -1, nz: 0, kind },
    e: { ax: r.x1, az: r.z0, bx: r.x1, bz: r.z1, y, nx: 1, nz: 0, kind },
  };
  return [...edges].map((e) => all[e]);
};

export const LEDGES = [...rect(DECK, 0, 'roof', 'nsew'), ...rect(PLANK, 0, 'plank', 'swe'), ...rect(NEST, NEST.y, 'nest', 'nsew')].map((l, i) => ({ ...l, id: i }));

export const inRect = (x, z, r, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;

export function supportAt(x, z, y) {
  if (inRect(x, z, NEST) && y > NEST.y - 0.3) return NEST.y;
  if ((inRect(x, z, DECK) || inRect(x, z, PLANK)) && y > -0.3) return 0;
  return null;
}

/** Height above the sea, seen level, of a point on a deck rolled by `tilt`. */
export const level = (x, y, tilt) => x * Math.sin(tilt) + y * Math.cos(tilt);
