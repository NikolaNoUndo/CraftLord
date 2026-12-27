// Every number that decides how the game feels lives here.
// Units: 1 unit = 1 pixel of map art. Speeds are units/second, angles radians.

export const TILE = 32;
export const WORLD = 90 * TILE;
export const STEP = 1 / 60;

export const DEFAULTS = {
  cruise: 150, //       speed with no key held
  fast: 205, //         W
  slow: 85, //         S
  accel: 5, //        how quickly speed reaches its target
  turnRate: 2.1, //    max turn in normal flight, rad/s
  turnResponse: 12,//   how quickly the turn builds up: low = heavy plane
  grip: 8, //         how quickly the plane starts flying where the nose points
  driftRadius: 105, //  size of the drift arc: high = wide
  driftAngle: 130, //   how far the nose swings into the drift, degrees
  driftSwing: 6.6, //   how fast the nose swings in, rad/s
  driftKick: 120, //    extra speed when you let go of a drift
  driftMax: 0.95, //    how long one full drift bar lasts, s
  driftFill: 1.9, //    how long an empty drift bar takes to fill, s
  boostSpeed: 330, //   speed during boost
  boostTime: 0.5, //   how long one boost lasts, s
  boostDelay: 1.6, //   wait after a boost ends, s
  fireDelay: 0.13, //   wait between shots, s
  heatTime: 2, //       seconds of steady fire before the guns overheat
  coolTime: 1.1, //     hot guns to cold, s
  respawn: 3.4, //      wait after being shot down, s
  bulletSpeed: 560,
  bulletLife: 0.31, //   short range: you have to get close
  damage: 8,  //        up close; half of that at the end of the range
  assist: 0.45, //      how much bullets bend towards a target, rad/s
  follow: 0.5, //       how much of a target's movement the plane follows by itself, 0..1
};

export type Tune = typeof DEFAULTS;
export const tune: Tune = { ...DEFAULTS };

export const MAX_HP = 100;
export const SHIELD = 1.4;
export const HIT_RADIUS = 12;
export const NET_RADIUS = 17; // for people who play over the network: they aim at a slightly older picture
export const PICK_RADIUS = 24;
export const MATCH_TIME = 180;
/** Holding on to a plane in front of you. It can shake you off with a roll, or run with boost and drift. */
export const CHASE = { reach: 270, cone: 0.55, lose: 0.95, grab: 0.3, shaken: 0.7, pull: 1.3, calm: 0.35, gap: 115 };
export const POINTS = { kill: 100, assist: 40, zep: 300 };
/** Each kill without being shot down raises the value of the next one. */
export const worth = (run: number) => Math.min(3, 1 + run * 0.25);
/** Let go of a drift inside this window (seconds) for a perfect one. */
export const PERFECT = { from: 0.4, to: 0.6 };
export const ROLL = { time: 0.42, wait: 3, push: 150 }; // barrel roll: bullets miss you
export const ROCKET_DAMAGE = 38;
export const RAM_DAMAGE = 24;
export const LOW_HP = 30; //     below this the plane burns and slows down
export const WEAPON_TIME = 9;
export const ZEP = { hp: 330, first: 18, again: 30, speed: 46, half: 62, side: 17 };
/** Whoever shoots the airship down: life back to full at once and kept coming back, and double damage. */
export const PRIZE = { time: 15, damage: 2, heal: 22 }; // s, times, life per second
