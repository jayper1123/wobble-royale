// Moving Train layout. Shared by physics, bots and rendering.
// The train drives towards +x, so the wind pushes towards -x. Car roofs are at y = 0.

/** Half the width of a car. */
export const CAR_Z = 2.8;
export const PASSENGER = { x0: -13.1, x1: -5.6 };
export const CARGO = { x0: -3.8, x1: 3.8 };
export const ENGINE = { x0: 5.6, x1: 13.1 };
/** Back to front. */
export const CARS = [PASSENGER, CARGO, ENGINE];

/** The open cargo wagon has a low floor in the middle, between two short end decks. */
export const WELL = { x0: -2.1, x1: 2.1, y: -1.1 };
export const WALL = { top: -0.6, thick: 0.25 };
export const CAR_BOTTOM = -2.2;

/** Handrails along the car sides: [x0, x1]. They fold away on bridges. */
export const RAIL_HEIGHT = 0.38;
export const RAILS = [
  [-12.6, -10.0],
  [-8.4, -6.2],
  [6.2, 8.4],
  [10.0, 12.4],
];

export const CHIMNEY = { x: 11.7, z: 0, r: 0.5, h: 1.3 };

/** Tracks are down here; anyone who gets this low has left the train. */
export const TRACK_Y = -3.6;
export const FALL_Y = -3.0;

export const WIND = { ground: 0.4, air: 0.9, tumble: 1.6 };

export const TUNNEL = {
  warn: 3.2,
  speed: 21,
  from: 20,
  to: -20,
  /** A body centre above this gets swept off its feet. */
  height: -0.12,
  first: [13, 17],
  every: [17, 24],
};
export const TURN = { length: 2.4, push: 1.9, prop: 2.6, first: [6, 9], every: [11, 17] };
export const BRIDGE = { warn: 2, length: 9, first: [23, 29], every: [27, 35] };

const car = (x0, x1, y, kind, edges = 'nsew') => {
  const all = {
    s: { ax: x0, az: CAR_Z, bx: x1, bz: CAR_Z, y, nx: 0, nz: 1, kind },
    n: { ax: x0, az: -CAR_Z, bx: x1, bz: -CAR_Z, y, nx: 0, nz: -1, kind },
    w: { ax: x0, az: -CAR_Z, bx: x0, bz: CAR_Z, y, nx: -1, nz: 0, kind },
    e: { ax: x1, az: -CAR_Z, bx: x1, bz: CAR_Z, y, nx: 1, nz: 0, kind },
  };
  return [...edges].map((e) => all[e]);
};

/** Grabbable edges: every car roof, both cargo end decks and the cargo wagon's side walls. */
export const LEDGES = [
  ...car(PASSENGER.x0, PASSENGER.x1, 0, 'roof'),
  ...car(CARGO.x0, WELL.x0, 0, 'roof'),
  ...car(WELL.x1, CARGO.x1, 0, 'roof'),
  ...car(WELL.x0, WELL.x1, WALL.top, 'wall', 'ns'),
  ...car(ENGINE.x0, ENGINE.x1, 0, 'roof'),
].map((l, i) => ({ ...l, id: i }));

/** [kind, x, y, z, orientation] */
export const PROP_SPAWNS = [
  // passenger roof: luggage and a barrel
  ['suitcase', -11.9, 0.24, -1.6],
  ['suitcase', -11.9, 0.7, -1.6],
  ['suitcase', -8.6, 0.24, 1.7],
  ['barrel', -6.8, 0.54, -1.5],
  ['cone', -12.2, 0.35, 1.9],
  // cargo wagon: crates and barrels down in the well
  ['crate', -1.1, -0.72, -1.5],
  ['crate', 1.2, -0.72, 1.4],
  ['crate', 1.2, 0.03, 1.4],
  ['barrel', -1.2, -0.56, 1.5],
  ['cone', 3.0, 0.35, -2.0],
  // engine: the coal pile behind the cab
  ['coal', 6.2, 0.16, -1.9],
  ['coal', 6.6, 0.16, -1.9],
  ['coal', 7.0, 0.16, -1.9],
  ['coal', 6.4, 0.48, -1.9],
  ['coal', 6.8, 0.48, -1.9],
  ['coal', 6.6, 0.8, -1.9],
  ['barrel', 9.6, 0.43, 1.6, 'x'],
  ['cone', 12.4, 0.35, -1.8],
];

export const SPAWNS = [
  [-10.4, 0.6],
  [-7.6, -0.6],
  [7.8, 0.7],
  [10.2, -0.7],
  // Five to eight players. The wind blows towards -x, so nobody starts near a back edge.
  [-9.0, -1.4],
  [-6.3, 0.9],
  [3.35, 0.3],
  [12.3, 1.4],
];

const within = (x, z, c, pad = 0) => x > c.x0 - pad && x < c.x1 + pad && Math.abs(z) < CAR_Z + pad;

/** Height of the walkable surface under (x, z) at or below y, or null over a drop. */
export function supportAt(x, z, y) {
  if (within(x, z, WELL)) return y > WELL.y - 0.3 ? WELL.y : null;
  if (CARS.some((c) => within(x, z, c))) return y > -0.3 ? 0 : null;
  return null;
}

/** Which car (0 back, 1 middle, 2 front) a point belongs to; gaps count as the nearer car. */
export const carAt = (x) => (x < (PASSENGER.x1 + CARGO.x0) / 2 ? 0 : x < (CARGO.x1 + ENGINE.x0) / 2 ? 1 : 2);
