// Every number that decides how the plane feels lives here.
// Units: 1 unit = 1 pixel of map art. Speeds are units/second, angles radians.

export const WORLD = 2304;
export const STEP = 1 / 60;

export const DEFAULTS = {
  cruise: 190, //       speed with no key held
  fast: 255, //         W
  slow: 120, //         S
  accel: 1.6, //        how quickly speed reaches its target
  turnRate: 1.35, //    max turn in normal flight, rad/s
  turnResponse: 3.2, // how quickly the turn builds up: low = heavy plane
  grip: 4.5, //         how quickly the plane starts flying where the nose points
  driftRadius: 270, //  size of the drift arc: high = wide
  driftAngle: 62, //    how far the nose swings into the drift, degrees
  driftSwing: 2.3, //   how fast the nose swings in, rad/s
  boostSpeed: 460, //   speed during boost
  boostTime: 0.8, //    how long one boost lasts, s
  boostDelay: 2.4, //   wait after a boost ends, s
  fireDelay: 0.2, //    wait between shots, s
  bulletSpeed: 620,
  bulletLife: 0.7,
};

export type Tune = typeof DEFAULTS;
export const tune: Tune = { ...DEFAULTS };

export const MAX_HP = 6;
export const RESPAWN = 2.2;
export const SHIELD = 1.6;
export const HIT_RADIUS = 11;
