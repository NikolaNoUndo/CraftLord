// The game rules. No graphics, no browser: the same file can later run on a
// server for multiplayer. A plane only ever receives an Input, so a player at
// the keyboard, a bot and a friend over the network are all handled the same.
import { CHASE, HIT_RADIUS, LOW_HP, MATCH_TIME, MAX_HP, NET_RADIUS, PERFECT, PICK_RADIUS, POINTS, PRIZE, RAM_DAMAGE, ROCKET_DAMAGE, ROLL, SHIELD, STEP, WEAPON_TIME, WORLD, ZEP, tune, worth } from './config';
import { makeRng } from './rng';

export interface Input {
  turn: number; //   -1 left .. 1 right
  thrust: number; // -1 slow .. 1 fast
  drift: boolean;
  boost: boolean;
  fire: boolean;
  roll: boolean;
}
export const idle = (): Input => ({ turn: 0, thrust: 0, drift: false, boost: false, fire: false, roll: false });

export type Weapon = 'gun' | 'triple' | 'rapid' | 'rocket';
export type PickupKind = 'triple' | 'rapid' | 'rocket' | 'heal';
export const PICKUPS: PickupKind[] = ['triple', 'rapid', 'rocket', 'heal'];

export interface Plane {
  id: number;
  name: string;
  bot: boolean;
  far: boolean; //           a person who plays over the network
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
  driftTime: number;
  stamina: number; //        drift bar, 0..1
  lock: number; //           the plane this one hangs on to, -1 = none
  hold: number; //           how firmly, 0..1
  lockWait: number; //       shaken off: seconds until it can grab again
  tired: boolean; //         bar ran dry: no drift until it is half full again
  heat: number; //           guns, 0..1
  hot: boolean; //           overheated: no fire until cold
  kick: number; //           time left of the push after a drift
  slip: number; //           sideways speed
  weapon: Weapon;
  weaponLeft: number;
  power: number; //          time left of the airship's prize
  score: number;
  kills: number;
  deaths: number;
  dealt: number; //          damage done this match
  hurtBy: Record<number, number>; // damage taken in this life, per attacker
  ramWait: number;
  streak: number; //         quick kills in a row
  run: number; //            kills in this life, raises the score of the next
  roll: number; //           time left of a barrel roll
  rollWait: number;
  rollDir: number;
  dodged: boolean;
  lastKill: number;
  input: Input;
}

export interface Bullet {
  owner: number; // -1 = the airship
  x: number; y: number;
  px: number; py: number;
  vx: number; vy: number;
  life: number;
  full: number; //  life it started with
  sharp: boolean; // may bend towards targets
  rocket: boolean;
}
export interface Pickup { id: number; kind: PickupKind; x: number; y: number; life: number }
export interface Airship { x: number; y: number; px: number; py: number; h: number; hp: number; alive: boolean; wait: number; fireWait: number }

export type GameEvent =
  | { type: 'shot'; id: number; x: number; y: number; rocket: boolean }
  | { type: 'hit'; id: number; by: number; x: number; y: number; amount: number; tail: boolean }
  | { type: 'ram'; x: number; y: number }
  | { type: 'hot'; id: number }
  | { type: 'kill'; id: number; by: number; x: number; y: number }
  | { type: 'boost' | 'spawn' | 'roll' | 'dodge'; id: number }
  | { type: 'kick'; id: number; perfect: boolean }
  | { type: 'pickup'; id: number; kind: PickupKind; x: number; y: number }
  | { type: 'blast'; x: number; y: number }
  | { type: 'zepIn' }
  | { type: 'zepShot'; x: number; y: number; h: number }
  | { type: 'zepHit'; by: number; x: number; y: number; amount: number }
  | { type: 'zepDown'; by: number; x: number; y: number }
  | { type: 'shaken'; id: number; by: number }
  | { type: 'end' };

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const angleTo = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.atan2(b.x - a.x, -(b.y - a.y));
const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
const toward = (from: number, to: number, rate: number) => to + (from - to) * Math.exp(-rate * STEP);

export class Sim {
  planes: Plane[] = [];
  bullets: Bullet[] = [];
  pickups: Pickup[] = [];
  zep: Airship = { x: 0, y: 0, px: 0, py: 0, h: 0, hp: 0, alive: false, wait: ZEP.first, fireWait: 0 };
  events: GameEvent[] = [];
  left = MATCH_TIME;
  over = false;
  /** A guest's copy of a match: planes fly and bullets show, but only the host decides who is hit. */
  copy = false;
  private dropWait = 1;
  private nextId = 1;
  rng: () => number;

  constructor(seed = 1) {
    this.rng = makeRng(seed);
  }

  /** New match, same planes. */
  restart() {
    this.bullets = []; this.pickups = [];
    this.zep.alive = false; this.zep.wait = ZEP.first;
    this.left = MATCH_TIME; this.over = false; this.dropWait = 1;
    for (const p of this.planes) { p.score = p.kills = p.deaths = p.dealt = p.streak = p.run = 0; p.lastKill = -99; Object.assign(p.input, idle()); p.alive = false; }
    for (const p of this.planes) this.spawn(p);
  }

  add(name: string, bot: boolean): Plane {
    const p: Plane = {
      id: this.planes.length, name, bot, far: false,
      x: 0, y: 0, vx: 0, vy: 0, h: 0, spin: 0, px: 0, py: 0, ph: 0,
      hp: MAX_HP, alive: false, respawn: 0, shield: 0,
      boostLeft: 0, boostWait: 0, fireWait: 0, gun: 1,
      lock: -1, hold: 0, lockWait: 0, drifting: false, driftTime: 0, stamina: 1, tired: false, heat: 0, hot: false, kick: 0, slip: 0, weapon: 'gun', weaponLeft: 0, power: 0,
      score: 0, kills: 0, deaths: 0, dealt: 0, hurtBy: {}, ramWait: 0, streak: 0, run: 0, roll: 0, rollWait: 0, rollDir: 1, dodged: false, lastKill: -99, input: idle(),
    };
    this.planes.push(p);
    this.spawn(p);
    return p;
  }

  /** Come back near the fight, but never right on top of someone. */
  spawn(p: Plane) {
    const others = this.planes.filter((o) => o !== p && o.alive);
    let best = 1e9;
    for (let i = 0; i < 40; i++) {
      const x = WORLD * (0.14 + 0.72 * this.rng()), y = WORLD * (0.14 + 0.72 * this.rng());
      let near = 400;
      for (const o of others) near = Math.min(near, Math.hypot(o.x - x, o.y - y));
      const bad = Math.abs(near - 340);
      if (bad < best) { best = bad; p.x = x; p.y = y; }
    }
    let aim = { x: WORLD / 2, y: WORLD / 2 }, d = 1e9;
    for (const o of others) { const q = Math.hypot(o.x - p.x, o.y - p.y); if (q < d) { d = q; aim = o; } }
    p.h = angleTo(p, aim);
    p.vx = Math.sin(p.h) * tune.cruise;
    p.vy = -Math.cos(p.h) * tune.cruise;
    p.px = p.x; p.py = p.y; p.ph = p.h;
    p.spin = p.slip = p.boostLeft = p.boostWait = p.fireWait = p.driftTime = p.kick = p.weaponLeft = p.power = 0;
    p.lock = -1; p.hold = p.lockWait = 0;
    p.stamina = 1; p.heat = 0; p.tired = p.hot = false; p.hurtBy = {}; p.ramWait = p.run = p.roll = p.rollWait = 0;
    p.weapon = 'gun';
    p.hp = MAX_HP; p.alive = true; p.shield = SHIELD; p.drifting = false;
    this.events.push({ type: 'spawn', id: p.id });
  }

  /** Only the flying, with no bullets or sounds: catches up from an older state. */
  replay() {
    const e = this.events.length, b = this.bullets.length;
    this.left = Math.max(0, this.left - STEP);
    for (const p of this.planes) if (p.alive) this.fly(p); else p.respawn -= STEP;
    this.events.length = e; this.bullets.length = b;
  }

  step() {
    if (this.copy) {
      this.left = Math.max(0, this.left - STEP);
      for (const p of this.planes) if (p.alive) this.fly(p); else p.respawn = Math.max(0, p.respawn - STEP);
      const z = this.zep;
      z.px = z.x; z.py = z.y;
      if (z.alive) { z.x += Math.sin(z.h) * ZEP.speed * STEP; z.y -= Math.cos(z.h) * ZEP.speed * STEP; }
      this.moveBullets();
      for (const c of this.pickups) c.life -= STEP;
      return;
    }
    if (!this.over) {
      this.left -= STEP;
      if (this.left <= 0) {
        this.left = Math.max(0, this.left);
        this.over = true;
        this.events.push({ type: 'end' });
      }
    }
    for (const p of this.planes) {
      if (p.alive) this.fly(p);
      else if ((p.respawn -= STEP) <= 0) this.spawn(p);
    }
    this.ram();
    this.moveAirship();
    this.moveBullets();
    this.movePickups();
  }

  /**
   * Keys are only up or down, so nobody could keep a turning plane in front by hand.
   * People get help with that: the plane grabs whoever is close ahead and goes along
   * with most of their movement. Aiming stays with the player, and the one in front
   * can shake the hunter off. Bots steer smoothly anyway and get none of this.
   */
  private grab(p: Plane) {
    p.lockWait = Math.max(0, p.lockWait - STEP);
    if (p.bot) return;
    const seen = (t: Plane, reach: number, cone: number) => t !== p && t.alive && t.shield <= 0 && Math.hypot(t.x - p.x, t.y - p.y) < reach && Math.abs(wrap(angleTo(p, t) - p.h)) < cone;
    if (p.lock >= 0 && !seen(this.planes[p.lock], CHASE.reach * 1.25, CHASE.lose + clamp(1 - Math.hypot(this.planes[p.lock].x - p.x, this.planes[p.lock].y - p.y) / 110, 0, 1) * 1.1)) { p.lock = -1; p.hold = 0; }
    if (p.lock < 0 && p.lockWait <= 0) {
      let best = 1e9;
      for (const t of this.planes) if (seen(t, CHASE.reach, CHASE.cone)) { const s = Math.hypot(t.x - p.x, t.y - p.y) * (1 + 2 * Math.abs(wrap(angleTo(p, t) - p.h))); if (s < best) { best = s; p.lock = t.id; } }
    }
    if (p.lock < 0) return;
    // Steering away means: not this one.
    const off = wrap(angleTo(p, this.planes[p.lock]) - p.h), away = p.input.turn * off < 0 && Math.abs(off) > 0.22;
    p.hold = clamp(p.hold + (away ? -STEP / 0.25 : STEP / CHASE.grab), 0, 1);
    if (away && p.hold <= 0) { p.lock = -1; p.lockWait = 0.35; }
  }
  /** A roll throws off everybody on your tail for a moment. (Boost and drift do it by distance and angle.) */
  private shake(p: Plane) {
    for (const h of this.planes) if (h.lock === p.id) { h.lock = -1; h.hold = 0; h.lockWait = CHASE.shaken; this.events.push({ type: 'shaken', id: h.id, by: p.id }); }
  }

  private fly(p: Plane) {
    const i = p.input;
    p.px = p.x; p.py = p.y; p.ph = p.h;
    p.shield = Math.max(0, p.shield - STEP);
    p.fireWait = Math.max(0, p.fireWait - STEP);
    p.kick = Math.max(0, p.kick - STEP);
    p.ramWait = Math.max(0, p.ramWait - STEP);
    // Guns only cool while the trigger is released: hold it and they stay jammed.
    if (!i.fire) p.heat = Math.max(0, p.heat - STEP / tune.coolTime);
    if (p.heat <= 0) p.hot = false;
    if (p.power > 0) { p.power = Math.max(0, p.power - STEP); p.hp = Math.min(MAX_HP, p.hp + PRIZE.heal * STEP); }
    if (p.weapon !== 'gun' && (p.weaponLeft -= STEP) <= 0) p.weapon = 'gun';

    // Barrel roll: a short sidestep that bullets pass under. Timing is all.
    if (p.roll > 0) p.roll = Math.max(0, p.roll - STEP);
    else if (p.rollWait > 0) p.rollWait = Math.max(0, p.rollWait - STEP);
    else if (i.roll) {
      p.roll = ROLL.time; p.rollWait = ROLL.wait; p.dodged = false;
      p.rollDir = i.turn < 0 ? -1 : 1;
      this.events.push({ type: 'roll', id: p.id });
      this.shake(p);
    }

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

    let speed = Math.hypot(p.vx, p.vy);
    let dir = Math.atan2(p.vx, -p.vy); //  where the plane is really going
    let slip = wrap(p.h - dir); //         how far the nose points away from that
    const turn = clamp(i.turn);
    const out = Math.max(-p.x, -p.y, p.x - WORLD, p.y - WORLD, 0);
    const was = p.drifting;
    // Drifting uses up a bar. Holding the key does not work: once the bar runs
    // dry the plane has to fly straight for a while.
    if (p.stamina <= 0) p.tired = true;
    if (p.tired && p.stamina >= 0.5 && !i.drift) p.tired = false;
    p.drifting = i.drift && !p.tired && out <= 0;
    p.stamina = clamp(p.stamina + (p.drifting ? -STEP / tune.driftMax : i.drift ? 0 : STEP / tune.driftFill), 0, 1);

    this.grab(p);
    const prey = p.lock >= 0 && p.hold > 0 ? this.planes[p.lock] : undefined, hold = p.hold * Math.min(1, tune.follow * 2);
    let want: number, path = 0, pace = 0;
    if (p.drifting) {
      // Drift: the nose whips round towards driftAngle while the plane keeps its
      // speed and sweeps along an arc. This is the quick way to turn around.
      p.driftTime += STEP;
      const max = (tune.driftAngle * Math.PI) / 180;
      path = (speed / tune.driftRadius) * clamp(slip / max, -1.3, 1.3);
      const room = clamp((turn * max - slip) / 0.5);
      want = path + (turn ? room * tune.driftSwing : 0);
    } else {
      if (was) {
        // Letting go: the plane grips and shoots off where the nose points.
        if (p.driftTime > 0.25) {
          // Well timed: a stronger push, half the drift bar back, cooler guns.
          const perfect = p.driftTime >= PERFECT.from && p.driftTime <= PERFECT.to;
          p.kick = perfect ? 0.55 : 0.35;
          speed += tune.driftKick * (perfect ? 1.4 : 0.5);
          if (perfect) { p.stamina = Math.min(1, p.stamina + 0.5); if (!p.hot) p.heat = Math.max(0, p.heat - 0.5); }
          this.events.push({ type: 'kick', id: p.id, perfect });
        }
        p.driftTime = 0;
      }
      // Slow planes turn much tighter: braking for a corner is worth learning.
      want = turn * tune.turnRate * (1.5 - 0.5 * Math.min(2, speed / tune.cruise));
      if (prey) {
        // The spot to shoot at, and how fast it moves across the view.
        const dx = prey.x - p.x, dy = prey.y - p.y, d = Math.max(45, Math.hypot(dx, dy)), t = d / (tune.bulletSpeed + speed * 0.5);
        const off = wrap(angleTo(p, { x: prey.x + prey.vx * t, y: prey.y + prey.vy * t }) - p.h), most = tune.turnRate * 1.35;
        const drift = clamp((dx * (prey.vy - p.vy) - dy * (prey.vx - p.vx)) / (d * d), -1.9, 1.9);
        const near = clamp(1 - Math.abs(off) / 0.3, 0, 1);
        want = clamp(want * (1 - CHASE.calm * near * hold) + (drift * tune.follow + clamp(off, -0.4, 0.4) * CHASE.pull * (turn * off < 0 ? 0 : 1)) * hold, -most, most);
        // Hands off the throttle: keep a good distance behind it.
        if (!i.thrust) pace = hold * (clamp(Math.hypot(prey.vx, prey.vy) + (d - CHASE.gap) * 1.1, tune.slow, tune.fast) - tune.cruise);
      }
    }
    // Past the edge of the map the wind turns you back towards the middle.
    if (out > 0) {
      const home = wrap(angleTo(p, { x: WORLD / 2, y: WORLD / 2 }) - p.h);
      const force = Math.min(1, out / 80);
      want = want * (1 - force) + clamp(home * 2) * 3.4 * force;
    }
    p.spin = toward(p.spin, want, p.drifting || out > 0 ? tune.turnResponse * 2.5 : tune.turnResponse);
    p.h = wrap(p.h + p.spin * STEP);

    slip = wrap(p.h - dir);
    dir += p.drifting ? path * STEP : slip * (1 - Math.exp(-tune.grip * (p.kick > 0 ? 1.7 : 1) * STEP));
    const target = p.boostLeft > 0 ? tune.boostSpeed
      : i.thrust > 0 ? tune.cruise + (tune.fast - tune.cruise) * i.thrust
      : tune.cruise + (tune.cruise - tune.slow) * i.thrust + pace;
    const push = p.boostLeft > 0 ? tune.accel * 4 : p.drifting ? tune.accel * 0.35 : tune.accel;
    const v = toward(speed, target * (p.drifting ? 0.9 : 1) * (p.hp < LOW_HP ? 0.88 : 1), push);
    p.vx = Math.sin(dir) * v;
    p.vy = -Math.cos(dir) * v;
    const side = p.roll > 0 ? p.rollDir * ROLL.push * STEP : 0;
    p.x += p.vx * STEP + Math.cos(p.h) * side;
    p.y += p.vy * STEP + Math.sin(p.h) * side;
    const fx = Math.sin(p.h), fy = -Math.cos(p.h);
    p.slip = p.vx * -fy + p.vy * fx;

    if (i.fire && p.fireWait <= 0 && !p.hot && p.roll <= 0 && !this.over) this.shoot(p, fx, fy);
  }

  // Bullets go where the nose points, so you can shoot sideways in a drift.
  private shoot(p: Plane, fx: number, fy: number) {
    const w = p.weapon;
    p.fireWait = tune.fireDelay * (w === 'rapid' ? 0.5 : w === 'triple' ? 1.3 : w === 'rocket' ? 3.6 : 1);
    p.gun = -p.gun;
    if (w !== 'rocket') {
      // Firing in a drift heats the guns twice as fast.
      p.heat += (tune.fireDelay / tune.heatTime) * (w === 'rapid' ? 0.4 : 1) * (p.drifting ? 2 : 1);
      if (p.heat >= 1) { p.heat = 1; p.hot = true; this.events.push({ type: 'hot', id: p.id }); }
    }
    const spray = p.drifting ? (this.rng() - 0.5) * 0.3 : 0; // sliding guns are not steady
    const own = Math.max(0, p.vx * fx + p.vy * fy) * 0.5;
    for (const a of w === 'triple' ? [-0.16, 0, 0.16] : [0]) {
      const s = Math.sin(p.h + a + spray), c = -Math.cos(p.h + a + spray), v = (w === 'rocket' ? 330 : tune.bulletSpeed) + own;
      const side = w === 'triple' ? 0 : 5 * p.gun;
      const x = p.x + fx * 12 - fy * side, y = p.y + fy * 12 + fx * side;
      const life = w === 'rocket' ? 0.95 : tune.bulletLife;
      this.bullets.push({ owner: p.id, x, y, px: x, py: y, vx: s * v, vy: c * v, life, full: life, sharp: !p.drifting && Math.abs(p.spin) < 1.2, rocket: w === 'rocket' });
      this.events.push({ type: 'shot', id: p.id, x, y, rocket: w === 'rocket' });
    }
  }

  /** Bullets bend slightly towards a target in front of them, rockets a lot. */
  private bend(b: Bullet) {
    const own = this.planes[b.owner];
    if (!own || (!b.sharp && !b.rocket)) return;
    const rate = b.rocket ? 4.6 : tune.assist * (own.bot ? 0.35 : 1);
    const reach = b.rocket ? 320 : 190, cone = b.rocket ? 1.1 : 0.3;
    const dir = Math.atan2(b.vx, -b.vy);
    let best = reach, off = 0;
    const look = (x: number, y: number, vx: number, vy: number) => {
      const d = Math.hypot(x - b.x, y - b.y), t = d / Math.hypot(b.vx, b.vy);
      const o = wrap(angleTo(b, { x: x + vx * t, y: y + vy * t }) - dir);
      if (d < best && Math.abs(o) < cone) { best = d; off = o; }
    };
    for (const p of this.planes) if (p.alive && p.id !== b.owner && p.shield <= 0) look(p.x, p.y, p.vx, p.vy);
    if (this.zep.alive) look(this.zep.x, this.zep.y, 0, 0);
    if (!off) return;
    const n = dir + clamp(off, -rate * STEP, rate * STEP), v = Math.hypot(b.vx, b.vy);
    b.vx = Math.sin(n) * v; b.vy = -Math.cos(n) * v;
  }

  private moveBullets() {
    const z = this.zep, zs = Math.sin(z.h), zc = -Math.cos(z.h);
    for (const b of this.bullets) {
      this.bend(b);
      b.px = b.x; b.py = b.y;
      b.x += b.vx * STEP; b.y += b.vy * STEP;
      b.life -= STEP;
      if (z.alive && b.owner >= 0 && b.life > 0) {
        const dx = b.x - z.x, dy = b.y - z.y;
        if (Math.abs(dx * zs + dy * zc) < ZEP.half && Math.abs(-dx * zc + dy * zs) < ZEP.side) {
          b.life = 0;
          if (!this.copy) this.hurtAirship(b);
          continue;
        }
      }
      for (const p of this.planes) {
        if (!p.alive || p.id === b.owner || b.life <= 0) continue;
        if (Math.hypot(p.x - b.x, p.y - b.y) > (this.planes[b.owner]?.far ? NET_RADIUS : HIT_RADIUS)) continue;
        if (p.roll > 0) {
          if (!p.dodged && !this.copy) { p.dodged = true; p.rollWait *= 0.5; if (!p.hot) p.heat = Math.max(0, p.heat - 0.3); this.events.push({ type: 'dodge', id: p.id }); }
          continue;
        }
        const near = b.life / b.full;
        b.life = 0;
        if (this.copy) continue;
        if (b.rocket) this.events.push({ type: 'blast', x: b.x, y: b.y });
        if (p.shield > 0) continue;
        this.hurt(p, b, near);
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  /** Close shots hurt more, and so do shots into the tail. */
  private hurt(p: Plane, b: Bullet, near: number) {
    const tail = !b.rocket && Math.abs(wrap(Math.atan2(b.vx, -b.vy) - p.h)) < 0.6;
    const amount = b.rocket ? ROCKET_DAMAGE : tune.damage * (0.5 + 0.5 * Math.min(1, near + 0.15)) * (tail ? 1.5 : 1);
    const k = (this.planes[b.owner]?.power ?? 0) > 0 ? PRIZE.damage : 1;
    p.vx += b.vx * 0.04; p.vy += b.vy * 0.04;
    this.damage(p, Math.max(1, Math.round(amount * k)), b.owner, tail);
  }

  private damage(p: Plane, amount: number, by: number, tail = false) {
    const real = Math.min(amount, p.hp), k = this.planes[by];
    p.hp -= real;
    if (k) { k.dealt += real; p.hurtBy[by] = (p.hurtBy[by] ?? 0) + real; }
    this.events.push({ type: 'hit', id: p.id, by, x: p.x, y: p.y, amount, tail });
    if (p.hp > 0) return;
    p.alive = false;
    p.respawn = tune.respawn;
    p.deaths++;
    p.streak = 0;
    if (k && !this.over) {
      k.kills++;
      k.streak = k.lastKill - this.left < 5 && k.streak > 0 ? k.streak + 1 : 1;
      k.lastKill = this.left;
      k.score += Math.round(POINTS.kill * worth(k.run));
      k.run++;
      if (k.alive) k.hp = Math.min(MAX_HP, k.hp + 15); // a small reward for staying in the fight
      for (const [id, d] of Object.entries(p.hurtBy)) if (+id !== by && d >= 30) this.planes[+id].score += POINTS.assist;
    }
    this.events.push({ type: 'kill', id: p.id, by, x: p.x, y: p.y });
    if (this.rng() < 0.55) this.drop(p.x, p.y);
  }

  /** Planes that crash into each other both take damage and bounce apart. */
  private ram() {
    for (const a of this.planes) for (const b of this.planes) {
      if (b.id <= a.id || !a.alive || !b.alive || a.shield > 0 || b.shield > 0 || a.roll > 0 || b.roll > 0 || a.ramWait > 0 || b.ramWait > 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      if (d > 17) continue;
      a.ramWait = b.ramWait = 0.7;
      a.vx -= (dx / d) * 130; a.vy -= (dy / d) * 130;
      b.vx += (dx / d) * 130; b.vy += (dy / d) * 130;
      this.events.push({ type: 'ram', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      this.damage(a, RAM_DAMAGE, b.id);
      this.damage(b, RAM_DAMAGE, a.id);
    }
  }

  // ---- crates --------------------------------------------------------------
  private drop(x: number, y: number) {
    const kind = PICKUPS[Math.floor(this.rng() * PICKUPS.length)];
    this.pickups.push({ id: this.nextId++, kind, x: clamp(x, 40, WORLD - 40), y: clamp(y, 40, WORLD - 40), life: 16 });
  }
  private movePickups() {
    if ((this.dropWait -= STEP) <= 0) {
      this.dropWait = 1.6;
      if (this.pickups.length < 20) this.drop(WORLD * (0.1 + 0.8 * this.rng()), WORLD * (0.1 + 0.8 * this.rng()));
    }
    for (const c of this.pickups) {
      c.life -= STEP;
      for (const p of this.planes) {
        if (!p.alive || c.life <= 0 || Math.hypot(p.x - c.x, p.y - c.y) > PICK_RADIUS) continue;
        c.life = 0;
        if (c.kind === 'heal') p.hp = MAX_HP;
        else { p.weapon = c.kind; p.weaponLeft = WEAPON_TIME; p.fireWait = 0; }
        this.events.push({ type: 'pickup', id: p.id, kind: c.kind, x: c.x, y: c.y });
      }
    }
    this.pickups = this.pickups.filter((c) => c.life > 0);
  }

  // ---- the airship: slow, tough, worth several points -----------------------
  private moveAirship() {
    const z = this.zep;
    if (!z.alive) {
      if ((z.wait -= STEP) > 0 || this.over) return;
      const a = this.rng() * 6.283;
      z.x = z.px = WORLD / 2 + Math.sin(a) * WORLD * 0.5;
      z.y = z.py = WORLD / 2 - Math.cos(a) * WORLD * 0.5;
      z.h = angleTo(z, { x: WORLD * (0.35 + 0.3 * this.rng()), y: WORLD * (0.35 + 0.3 * this.rng()) });
      z.hp = ZEP.hp; z.alive = true; z.fireWait = 1;
      this.events.push({ type: 'zepIn' });
      return;
    }
    z.px = z.x; z.py = z.y;
    z.x += Math.sin(z.h) * ZEP.speed * STEP;
    z.y -= Math.cos(z.h) * ZEP.speed * STEP;
    const m = 150;
    if (z.x < m || z.y < m || z.x > WORLD - m || z.y > WORLD - m)
      z.h = wrap(z.h + clamp(wrap(angleTo(z, { x: WORLD / 2, y: WORLD / 2 }) - z.h) * 2) * 0.35 * STEP);
    if ((z.fireWait -= STEP) > 0) return;
    z.fireWait = 0.55;
    let best = 270, t: Plane | undefined;
    for (const p of this.planes) { const d = Math.hypot(p.x - z.x, p.y - z.y); if (p.alive && p.shield <= 0 && d < best) { best = d; t = p; } }
    if (!t) return;
    const a = angleTo(z, t) + (this.rng() - 0.5) * 0.25;
    this.events.push({ type: 'zepShot', x: z.x, y: z.y, h: a });
    this.zepBullet(z.x, z.y, a);
  }
  zepBullet(x: number, y: number, a: number) {
    this.bullets.push({ owner: -1, x, y, px: x, py: y, vx: Math.sin(a) * 260, vy: -Math.cos(a) * 260, life: 0.95, full: 0.95, sharp: false, rocket: false });
  }
  private hurtAirship(b: Bullet) {
    const z = this.zep;
    const amount = Math.min(z.hp, b.rocket ? ROCKET_DAMAGE * 1.5 : tune.damage);
    z.hp -= amount;
    this.planes[b.owner].dealt += amount;
    if (b.rocket) this.events.push({ type: 'blast', x: b.x, y: b.y });
    if (z.hp > 0) { this.events.push({ type: 'zepHit', by: b.owner, x: b.x, y: b.y, amount: Math.round(amount) }); return; }
    z.alive = false; z.wait = ZEP.again;
    const w = this.planes[b.owner];
    if (!this.over) w.score += POINTS.zep;
    if (w.alive) { w.hp = MAX_HP; w.power = PRIZE.time; }
    for (let i = 0; i < 3; i++) this.drop(z.x + (i - 1) * 45, z.y + (this.rng() - 0.5) * 60);
    this.events.push({ type: 'zepDown', by: b.owner, x: z.x, y: z.y });
  }
}
