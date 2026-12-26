// Every number that decides how the game feels lives here.
// Units: 1 unit = 1 pixel of map art. Speeds are units/second, angles radians.

export const TILE = 32;
export const WORLD = 60 * TILE;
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
  driftMax: 0.95, //    how long one full drift bar lasts, s
  driftFill: 1.9, //    how long an empty drift bar takes to fill, s
  boostSpeed: 400, //   speed during boost
  boostTime: 0.55, //   how long one boost lasts, s
  boostDelay: 1.6, //   wait after a boost ends, s
  fireDelay: 0.13, //   wait between shots, s
  heatTime: 1.7, //     seconds of steady fire before the guns overheat
  bulletSpeed: 600,
  bulletLife: 0.3, //   short range: you have to get close
  damage: 11, //        up close; half of that at the end of the range
  assist: 1.3, //       how much bullets bend towards a target, rad/s
};

export type Tune = typeof DEFAULTS;
export const tune: Tune = { ...DEFAULTS };

export const MAX_HP = 100;
export const RESPAWN = 1.8;
export const SHIELD = 1.4;
export const HIT_RADIUS = 12;
export const PICK_RADIUS = 24;
export const MATCH_TIME = 180;
export const COOL_TIME = 1.1; // hot guns to cold, s
export const POINTS = { kill: 100, streak: 50, assist: 40, zep: 300 };
export const ROCKET_DAMAGE = 38;
export const RAM_DAMAGE = 24;
export const LOW_HP = 30; //     below this the plane burns and slows down
export const WEAPON_TIME = 9;
export const ZEP = { hp: 420, first: 18, again: 30, speed: 34, half: 62, side: 17 };
