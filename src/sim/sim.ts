// The game rules. No graphics, no browser: the same file can later run on a
// server for multiplayer. A plane only ever receives an Input, so a player at
// the keyboard, a bot and a friend over the network are all handled the same.
import { HIT_RADIUS, MAX_HP, RESPAWN, SHIELD, STEP, WORLD, tune } from './config';
import { makeRng } from './rng';

export interface Input {
  turn: number; //   -1 left .. 1 right
  thrust: number; // -1 slow .. 1 fast
  drift: boolean;
  boost: boolean;
  fire: boolean;
}
export const idle = (): Input => ({ turn: 0, thrust: 0, drift: false, boost: false, fire: false });

export interface Plane {
  id: number;
  name: string;
  bot: boolean;
  x: number; y: number; //   y grows towards the south
  vx: number; vy: number;
  h: number; //              heading, 0 = north, clockwise
  spin: number; //           current turn speed
  px: number; py: number; ph: number; // previous step, for smooth drawing
  hp: number;
  alive: boolean;
  respawn: number;
  shield: number;
  boostLeft: number;
  boostWait: number;
  fireWait: number;
  gun: number; //            which wing shoots next
  drifting: boolean;
  slip: number; //           sideways speed
  kills: number;
  deaths: number;
  input: Input;
}

export interface Bullet {
  owner: number;
  x: number; y: number;
  px: number; py: number;
  vx: number; vy: number;
  life: number;
}

export type GameEvent =
  | { type: 'shot'; id: number; x: number; y: number }
  | { type: 'hit'; id: number; by: number; x: number; y: number }
  | { type: 'kill'; id: number; by: number; x: number; y: number }
  | { type: 'boost'; id: number }
  | { type: 'spawn'; id: number };

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (from: number, to: number, rate: number) =>
  to + (from - to) * Math.exp(-rate * STEP);

export class Sim {
  planes: Plane[] = [];
  bullets: Bullet[] = [];
  events: GameEvent[] = [];
  time = 0;
  rng: () => number;

  constructor(seed = 1) {
    this.rng = makeRng(seed);
  }

  add(name: string, bot: boolean): Plane {
    const p: Plane = {
      id: this.planes.length, name, bot,
      x: 0, y: 0, vx: 0, vy: 0, h: 0, spin: 0, px: 0, py: 0, ph: 0,
      hp: MAX_HP, alive: true, respawn: 0, shield: 0,
      boostLeft: 0, boostWait: 0, fireWait: 0, gun: 1,
      drifting: false, slip: 0, kills: 0, deaths: 0, input: idle(),
    };
    this.planes.push(p);
    this.spawn(p);
    return p;
  }

  /** Try a few random places and keep the one furthest from everybody else. */
  spawn(p: Plane) {
    let best = -1;
    for (let i = 0; i < 8; i++) {
      const x = WORLD * (0.15 + 0.7 * this.rng());
      const y = WORLD * (0.15 + 0.7 * this.rng());
      let near = 1e9;
      for (const o of this.planes)
        if (o !== p && o.alive) near = Math.min(near, Math.hypot(o.x - x, o.y - y));
      if (near > best) { best = near; p.x = x; p.y = y; }
    }
    p.h = Math.atan2(WORLD / 2 - p.x, -(WORLD / 2 - p.y));
    p.vx = Math.sin(p.h) * tune.cruise;
    p.vy = -Math.cos(p.h) * tune.cruise;
    p.px = p.x; p.py = p.y; p.ph = p.h;
    p.spin = p.slip = p.boostLeft = p.boostWait = p.fireWait = 0;
    p.hp = MAX_HP; p.alive = true; p.shield = SHIELD; p.drifting = false;
    this.events.push({ type: 'spawn', id: p.id });
  }

  step() {
    this.time += STEP;
    for (const p of this.planes) {
      if (p.alive) this.fly(p);
      else if ((p.respawn -= STEP) <= 0) this.spawn(p);
    }
    this.moveBullets();
  }

  private fly(p: Plane) {
    const i = p.input;
    p.px = p.x; p.py = p.y; p.ph = p.h;
    p.shield = Math.max(0, p.shield - STEP);
    p.fireWait = Math.max(0, p.fireWait - STEP);

    // Boost: one fixed burst, then a wait before the next one.
    if (p.boostLeft > 0) {
      p.boostLeft -= STEP;
      if (p.boostLeft <= 0) { p.boostLeft = 0; p.boostWait = tune.boostDelay; }
    } else if (p.boostWait > 0) {
      p.boostWait = Math.max(0, p.boostWait - STEP);
    } else if (i.boost) {
      p.boostLeft = tune.boostTime;
      this.events.push({ type: 'boost', id: p.id });
    }
    const speed = Math.hypot(p.vx, p.vy);
    let dir = Math.atan2(p.vx, -p.vy); //  where the plane is really going
    let slip = wrap(p.h - dir); //         how far the nose points away from that
    const turn = Math.max(-1, Math.min(1, i.turn));
    const out = Math.max(-p.x, -p.y, p.x - WORLD, p.y - WORLD, 0);
    p.drifting = i.drift && out <= 0;

    let want: number, path: number;
    if (p.drifting) {
      // Drift: the nose swings into the turn up to driftAngle and holds there,
      // while the plane keeps its speed and sweeps along a wide arc.
      const max = (tune.driftAngle * Math.PI) / 180;
      path = (speed / tune.driftRadius) * Math.max(-1.3, Math.min(1.3, slip / max));
      if (p.boostLeft > 0) path *= 1.5;
      const room = Math.max(-1, Math.min(1, (turn * max - slip) / 0.35));
      want = path + (turn ? room * tune.driftSwing : 0);
    } else {
      // Normal flight: a heavy plane that turns slowly, wider when it is fast.
      want = turn * tune.turnRate * (1.15 - 0.15 * Math.min(2, speed / tune.cruise));
      path = 0;
    }
    // Past the edge of the map the wind turns you back towards the middle.
    if (out > 0) {
      const home = wrap(Math.atan2(WORLD / 2 - p.x, -(WORLD / 2 - p.y)) - p.h);
      const force = Math.min(1, out / 90);
      want = want * (1 - force) + Math.max(-1, Math.min(1, home * 2)) * 3 * force;
    }
    p.spin = toward(p.spin, want, p.drifting || out > 0 ? tune.turnResponse * 2.5 : tune.turnResponse);
    p.h = wrap(p.h + p.spin * STEP);

    slip = wrap(p.h - dir);
    dir += p.drifting ? path * STEP : slip * (1 - Math.exp(-tune.grip * STEP));
    const target = p.boostLeft > 0 ? tune.boostSpeed
      : i.thrust > 0 ? tune.cruise + (tune.fast - tune.cruise) * i.thrust
      : tune.cruise + (tune.cruise - tune.slow) * i.thrust;
    const push = p.boostLeft > 0 ? tune.accel * 4 : p.drifting ? tune.accel * 0.4 : tune.accel;
    const v = toward(speed, target * (p.drifting ? 0.94 : 1), push);
    p.vx = Math.sin(dir) * v;
    p.vy = -Math.cos(dir) * v;
    p.x += p.vx * STEP;
    p.y += p.vy * STEP;
    const fx = Math.sin(p.h), fy = -Math.cos(p.h);
    p.slip = p.vx * -fy + p.vy * fx;

    if (i.fire && p.fireWait <= 0) {
      p.fireWait = tune.fireDelay;
      p.gun = -p.gun;
      const bx = p.x + fx * 11 - fy * 5 * p.gun;
      const by = p.y + fy * 11 + fx * 5 * p.gun;
      // Bullets go where the nose points, so you can shoot sideways in a drift.
      const v = tune.bulletSpeed + Math.max(0, p.vx * fx + p.vy * fy) * 0.5;
      this.bullets.push({ owner: p.id, x: bx, y: by, px: bx, py: by, vx: fx * v, vy: fy * v, life: tune.bulletLife });
      this.events.push({ type: 'shot', id: p.id, x: bx, y: by });
    }
  }

  private moveBullets() {
    for (const b of this.bullets) {
      b.px = b.x; b.py = b.y;
      b.x += b.vx * STEP; b.y += b.vy * STEP;
      b.life -= STEP;
      for (const p of this.planes) {
        if (!p.alive || p.id === b.owner || b.life <= 0) continue;
        if (Math.hypot(p.x - b.x, p.y - b.y) > HIT_RADIUS) continue;
        b.life = 0;
        if (p.shield > 0) continue;
        p.hp--;
        p.vx += b.vx * 0.04; p.vy += b.vy * 0.04;
        const e = { id: p.id, by: b.owner, x: p.x, y: p.y };
        if (p.hp > 0) { this.events.push({ type: 'hit', ...e }); continue; }
        p.alive = false;
        p.respawn = RESPAWN;
        p.deaths++;
        this.planes[b.owner].kills++;
        this.events.push({ type: 'kill', ...e });
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }
}
