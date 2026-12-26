// Every number that decides how the game feels lives here.
// Units: 1 unit = 1 pixel of map art. Speeds are units/second, angles radians.

export const WORLD = 1536;
export const STEP = 1 / 60;

export const DEFAULTS = {
  cruise: 165, //       speed with no key held
  fast: 215, //         W
  slow: 105, //         S
  accel: 2.6, //        how quickly speed reaches its target
  turnRate: 1.95, //    max turn in normal flight, rad/s
  turnResponse: 6, //   how quickly the turn builds up: low = heavy plane
  grip: 6.5, //         how quickly the plane starts flying where the nose points
  driftRadius: 115, //  size of the drift arc: high = wide
  driftAngle: 130, //   how far the nose swings into the drift, degrees
  driftSwing: 6.6, //   how fast the nose swings in, rad/s
  driftKick: 120, //    extra speed when you let go of a drift
  boostSpeed: 400, //   speed during boost
  boostTime: 0.55, //   how long one boost lasts, s
  boostDelay: 1.6, //   wait after a boost ends, s
  fireDelay: 0.13, //   wait between shots, s
  bulletSpeed: 640,
  bulletLife: 0.6,
  assist: 2.4, //       how much bullets bend towards a target, rad/s
};

export type Tune = typeof DEFAULTS;
export const tune: Tune = { ...DEFAULTS };

export const MAX_HP = 8;
export const RESPAWN = 1.8;
export const SHIELD = 1.4;
export const HIT_RADIUS = 12;
export const PICK_RADIUS = 24;
export const MATCH_TIME = 180;
export const MATCH_SCORE = 15;
export const WEAPON_TIME = 9;
export const ZEP = { hp: 45, first: 18, again: 30, speed: 34, half: 62, side: 17, score: 3 };
