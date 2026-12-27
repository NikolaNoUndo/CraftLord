import { MAX_HP, PERFECT, WORLD, tune } from './config';
import { type Plane, type Sim, angleTo, wrap } from './sim';

/**
 * A bot presses the same "keys" a player does; it has no special powers.
 * skill (0..1) decides how steady it aims, how fast it reacts and how often it
 * uses the tricks: braking in turns, timed drifts and barrel rolls.
 */
export class Bot {
  target = -1;
  private rethink = 0;
  private wobble = 0;
  private wobbleWait = 0;
  private panic = 0;
  private side = 1;
  private lastHp = MAX_HP;
  private circling = 0;
  private extend = 0;
  private cool = false;
  private dodge = false;
  private trick = false;
  private tailed = 0; //  how long a person has been right behind
  private ready = 0; //   how long the guns have been on target

  constructor(private sim: Sim, readonly me: Plane, private skill: number, private crew: Bot[] = []) {}

  think(dt: number) {
    const { sim, me, skill } = this, i = me.input;
    if (!me.alive) { this.target = -1; this.lastHp = MAX_HP; this.panic = 0; return; }
    if (me.hp < this.lastHp && this.panic <= 0 && this.tailed <= 0 && sim.rng() < 0.35 + skill * 0.3) {
      this.panic = 0.35 + sim.rng() * 0.4;
      this.side = sim.rng() < 0.5 ? -1 : 1;
      this.dodge = sim.rng() < skill * 0.8;
    }
    this.lastHp = me.hp;
    this.panic -= dt; this.rethink -= dt; this.extend -= dt; this.wobbleWait -= dt;
    i.roll = this.dodge && this.panic > 0;
    if (me.roll > 0 || this.panic <= 0) this.dodge = false;
    if (this.wobbleWait <= 0) {
      this.wobbleWait = 0.45;
      this.wobble = (sim.rng() - 0.5) * 2 * (0.03 + (1 - skill) * 0.2);
      this.trick = sim.rng() < 0.25 + skill * 0.7;
    }
    if (this.rethink <= 0 || !sim.planes[this.target]?.alive) {
      this.rethink = 2 + sim.rng() * 2;
      this.target = this.pick();
    }

    let aim = angleTo(me, { x: WORLD / 2, y: WORLD / 2 }), dist = 1e9;
    const t = sim.planes[this.target];
    if (t?.alive) {
      dist = Math.hypot(t.x - me.x, t.y - me.y);
      const lead = (dist / (tune.bulletSpeed + tune.cruise * 0.5)) * (0.4 + 0.6 * skill);
      // Follow the curve of a turning plane, so flying circles is no hiding place.
      const bend = t.spin * lead * 0.5 * skill, c = Math.cos(bend), s = Math.sin(bend);
      aim = angleTo(me, { x: t.x + (t.vx * c - t.vy * s) * lead, y: t.y + (t.vx * s + t.vy * c) * lead }) + this.wobble;
    }
    // A crate on the way is worth a small detour.
    if (dist > 170) for (const c of sim.pickups) {
      const a = angleTo(me, c), useful = c.kind === 'heal' ? me.hp < 55 : me.weapon === 'gun';
      if (useful && Math.hypot(c.x - me.x, c.y - me.y) < 230 && Math.abs(wrap(a - me.h)) < 0.9) aim = a;
    }
    // Somebody hangs on the tail: swing left and right so that it can be read and
    // followed, and after a while try to break away with a real trick.
    const hunter = sim.planes.find((p) => p.lock === me.id && p.hold > 0.5 && Math.hypot(p.x - me.x, p.y - me.y) < 230);
    this.tailed = hunter ? this.tailed + dt : 0;
    if (hunter && this.panic <= 0) {
      const beat = 1.5 + (1 - skill) * 0.7;
      aim = me.h + Math.sign(Math.sin((sim.left * Math.PI) / beat + me.id)) * (0.12 + skill * 0.3);
      if (this.tailed > 3.6 - skill * 1.6 + (me.id % 3) * 0.4) {
        this.tailed = 0; this.panic = 0.5 + sim.rng() * 0.3; this.side = sim.rng() < 0.5 ? -1 : 1;
        this.dodge = sim.rng() < 0.35 + skill * 0.3; this.trick = !this.dodge && me.boostWait <= 0;
      }
    }
    if (this.panic > 0) aim = me.h + 1.3 * this.side;
    else if (dist < 42) aim += 1.2;
    // Two equal planes can circle forever: fly out straight, then come back.
    this.circling = dist < 300 && Math.abs(wrap(aim - me.h)) > 0.6 ? this.circling + dt : 0;
    if (this.circling > 1.8 + me.id * 0.2) { this.circling = 0; this.extend = 0.6 + sim.rng() * 0.5; }
    if (this.extend > 0) aim = me.h;

    const off = wrap(aim - me.h), size = Math.abs(off);
    i.turn = size < 0.03 ? 0 : Math.max(-1, Math.min(1, off * (3 + skill * 4)));
    if (me.drifting) i.drift = me.driftTime < (this.trick ? (PERFECT.from + PERFECT.to) / 2 : 0.7) && size > 0.12;
    else i.drift = !me.tired && me.stamina > 0.5 && this.trick && this.extend <= 0 && this.panic <= 0 && size > 1.2 && dist < 420;
    // Bots never use quite full throttle, so W always lets you catch one.
    i.thrust = dist > 420 ? 0.8 : size > 0.5 ? -0.3 - skill * 0.7 : dist < 90 ? -0.6 : 0.6;
    i.boost = (dist > 430 && dist < 1e8 && size < 0.5) || (this.panic > 0.4 && this.trick);
    if (me.hot || me.heat > 0.9) this.cool = true;
    if (me.heat < 0.25) this.cool = false;
    // They need a moment to settle on a target.
    this.ready = size < 0.05 + 13 / dist ? this.ready + dt : 0;
    i.fire = !this.cool && (t?.bot || this.ready > 0.3 - skill * 0.2) && this.panic <= 0 && this.extend <= 0 && dist < tune.bulletSpeed * tune.bulletLife + 15
      && size < 0.05 + 13 / dist && !!t && t.shield <= 0
      // Against people bots shoot in bursts, which leaves time to dodge.
      && (t.bot || (sim.left + me.id * 0.7) % 2.2 < 0.7 + skill * 0.6);
  }

  /** Closest and most in front wins. One bot likes to hunt each human. */
  private pick(): number {
    let best = -1, score = 1e9;
    for (const p of this.sim.planes) {
      if (p === this.me || !p.alive) continue;
      let s = Math.hypot(p.x - this.me.x, p.y - this.me.y) * (0.7 + this.sim.rng() * 0.6);
      s *= 1 + 0.4 * Math.abs(wrap(angleTo(this.me, p) - this.me.h));
      if (!p.bot) s *= this.crew.filter((b) => b !== this && b.target === p.id).length < 1 ? 0.6 : 2.2;
      if (s < score) { score = s; best = p.id; }
    }
    return best;
  }
}
