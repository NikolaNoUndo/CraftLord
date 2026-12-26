import { MAX_HP, WORLD, tune } from './config';
import { type Plane, type Sim, angleTo, wrap } from './sim';

/** A bot presses the same "keys" a player does; it has no special powers. */
export class Bot {
  target = -1;
  private rethink = 0;
  private wobble = 0;
  private panic = 0;
  private lastHp = MAX_HP;
  private circling = 0;
  private extend = 0;
  private cool = false;

  constructor(private sim: Sim, private me: Plane, private skill: number, private crew: Bot[] = []) {}

  think(dt: number) {
    const { sim, me } = this, i = me.input;
    if (!me.alive) { this.target = -1; this.lastHp = MAX_HP; return; }
    if (me.hp < this.lastHp && sim.rng() < 0.5) this.panic = 0.4 + sim.rng() * 0.5;
    this.lastHp = me.hp;
    this.panic -= dt; this.rethink -= dt; this.extend -= dt;
    if (this.rethink <= 0 || !sim.planes[this.target]?.alive) {
      this.rethink = 2.5 + sim.rng() * 2;
      this.wobble = (sim.rng() - 0.5) * (1.1 - this.skill) * 0.3;
      this.target = this.pick();
    }

    let aim = angleTo(me, { x: WORLD / 2, y: WORLD / 2 }), dist = 1e9;
    const t = sim.planes[this.target];
    if (t?.alive) {
      dist = Math.hypot(t.x - me.x, t.y - me.y);
      const lead = (dist / (tune.bulletSpeed + tune.cruise * 0.5)) * (0.5 + 0.5 * this.skill);
      // Follow the curve of a turning plane, so flying circles is no hiding place.
      const bend = t.spin * lead * 0.5 * this.skill, c = Math.cos(bend), s = Math.sin(bend);
      aim = angleTo(me, { x: t.x + (t.vx * c - t.vy * s) * lead, y: t.y + (t.vx * s + t.vy * c) * lead }) + this.wobble;
    }
    // A crate on the way is worth a small detour.
    if (dist > 180) for (const c of sim.pickups) {
      const a = angleTo(me, c), useful = c.kind === 'heal' ? me.hp < 50 : me.weapon === 'gun';
      if (useful && Math.hypot(c.x - me.x, c.y - me.y) < 230 && Math.abs(wrap(a - me.h)) < 0.9) aim = a;
    }
    if (this.panic > 0) aim = me.h + (me.id % 2 ? 1.3 : -1.3);
    else if (dist < 58) aim += 1.2;
    // Two equal planes can circle forever: fly out straight, then come back.
    this.circling = dist < 300 && Math.abs(wrap(aim - me.h)) > 0.6 ? this.circling + dt : 0;
    if (this.circling > 2 + me.id * 0.2) { this.circling = 0; this.extend = 0.8 + sim.rng() * 0.6; }
    if (this.extend > 0) aim = me.h;

    const off = wrap(aim - me.h);
    i.turn = Math.max(-1, Math.min(1, (off - me.spin * 0.14) * 3.5)) * (0.75 + 0.25 * this.skill);
    i.drift = !me.tired && this.extend <= 0 && this.panic <= 0 && Math.abs(off) > 1.5 - this.skill * 0.5 && dist < 420;
    // Bots never use full throttle, so W always lets you catch one.
    i.thrust = dist > 420 ? 0.7 : Math.abs(off) > 0.6 ? -0.8 : dist < 140 ? -0.4 : 0.15;
    i.boost = (dist > 460 && dist < 1e8 && Math.abs(off) < 0.6) || this.panic > 0.75;
    if (me.hot) this.cool = true;
    if (me.heat < 0.25) this.cool = false;
    i.fire = !this.cool && this.panic <= 0 && this.extend <= 0 && dist < 120 + 75 * this.skill && !(me.heat > 0.8 && dist > 90)
      && Math.abs(off) < 0.05 + 14 / dist && !!t && t.shield <= 0
      // Against people bots shoot in bursts, which leaves time to dodge.
      && (t.bot || (sim.left + me.id * 0.7) % 1.9 < 0.9);
  }

  /** Closest and most in front wins. One or two bots always hunt each human. */
  private pick(): number {
    let best = -1, score = 1e9;
    for (const p of this.sim.planes) {
      if (p === this.me || !p.alive) continue;
      let s = Math.hypot(p.x - this.me.x, p.y - this.me.y) * (0.7 + this.sim.rng() * 0.6);
      s *= 1 + 0.4 * Math.abs(wrap(angleTo(this.me, p) - this.me.h));
      if (!p.bot) s *= this.crew.filter((b) => b !== this && b.target === p.id).length < 2 ? 0.45 : 2.2;
      if (s < score) { score = s; best = p.id; }
    }
    return best;
  }
}
