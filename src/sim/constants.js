// All gameplay tuning lives here. No rendering imports allowed anywhere in src/sim.
export const DT = 1 / 60;
export const GRAVITY = -24;

export const BODY = { radius: 0.42, halfHeight: 0.48 };
/** Distance from a fighter's body centre to its feet. */
export const HALF = BODY.radius + BODY.halfHeight;

export const MOVE = {
  speed: 5.6,
  accel: 34,
  decel: 24, // lower than accel on purpose: a little slide makes it wobbly
  airAccel: 14,
  stunDecel: 11,
  turnRate: 16,
  jumpV: 8.8,
  coyote: 0.12,
  jumpBuffer: 0.12,
};

export const PUNCH = { windup: 0.07, duration: 0.26, cooldown: 0.36, range: 1.5, knock: 6, up: 2.8, daze: 1, stun: 0.3 };
export const HEADBUTT = { windup: 0.1, duration: 0.34, cooldown: 1.5, range: 1.55, knock: 10, up: 4.4, daze: 2.6, stun: 0.55, lunge: 6.5 };
export const DAZE = { ko: 5.5, decayDelay: 1.6, decay: 0.55, koTime: 3 };

export const GRAB = {
  reach: 1.5,
  assistReach: 1.85,
  chargeTime: 1.0,
  // Dizzy fighters fly further than awake ones: knock them out first for the big yeet.
  fighterThrow: { min: 4.8, max: 9.2, upMin: 4.4, upMax: 6.6 },
  dizzyThrow: { min: 7.5, max: 13.5, upMin: 5.2, upMax: 7.4 },
  propThrow: { min: 10, max: 18, upMin: 3, upMax: 5 },
  escapePassive: 0.27, // per second
  escapeWiggle: 0.11, // per direction change / jump
  escapePunch: 0.42,
};

export const STAMINA = { regen: 0.42, hang: 0.19, climb: 0.22, holdFighter: 0.15, holdProp: 0.02, ride: 0.2, minToGrab: 0.18 };

export const LEDGE = { reach: 0.85, assistReach: 1.05, maxAboveFeet: 2.12, minAboveFeet: 0.3, climbTime: 0.46 };

export const ROUND = { time: 90, intro: 2.4, outro: 3.2, winsNeeded: 3, maxRounds: 5 };
