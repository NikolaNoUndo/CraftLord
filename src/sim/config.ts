// Every number that decides how the plane feels lives here.
// Units: 1 unit = 1 pixel of map art. Speeds are units/second, angles radians.

export const WORLD = 1536;
export const STEP = 1 / 60;

export const DEFAULTS = {
  cruise: 105, //      speed with no key held
  fast: 145, //        W
  slow: 62, //         S
  accel: 1.9, //       how quickly speed reaches its target
  turnRate: 2.5, //    max turn, rad/s
  turnResponse: 7, //  how quickly the turn builds up
  grip: 5, //          how quickly sideways slide dies (normal flight)
  driftGrip: 0.65, //  the same while drifting: low = long slide
  driftTurn: 1.65, //  turn multiplier while drifting
  boostSpeed: 285, //  speed during boost
  boostTime: 0.8, //   how long one boost lasts, s
  boostDelay: 2.4, //  wait after a boost ends, s
  fireDelay: 0.2, //   wait between shots, s
  bulletSpeed: 400,
  bulletLife: 0.85,
};

export type Tune = typeof DEFAULTS;
export const tune: Tune = { ...DEFAULTS };

export const MAX_HP = 6;
export const RESPAWN = 2.2;
export const SHIELD = 1.6;
export const HIT_RADIUS = 10;
