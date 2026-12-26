import { WORLD, tune } from './config';
import { type Plane, type Sim, wrap } from './sim';

/** A bot presses the same "keys" a player does; it has no special powers. */
export class Bot {
  private target = -1;
  private rethink = 0;
  private wobble = 0;
  private panic = 0;
  private lastHp = 0;
  private circling = 0;
  private extend = 0;

  constructor(private sim: Sim, private me: Plane, private skill: number) {}

  think(dt: number) {
    const { sim, me } = this;
    const i = me.input;
    if (!me.alive) { this.target = -1; this.lastHp = 99; return; }

    if (me.hp < this.lastHp) this.panic = 0.4 + sim.rng() * 0.6;
    this.lastHp = me.hp;
    this.panic -= dt;
    this.rethink -= dt;
    if (this.rethink <= 0 || !sim.planes[this.target]?.alive) {
      this.rethink = 3 + sim.rng() * 2;
      this.wobble = (sim.rng() - 0.5) * (1.1 - this.skill) * 0.16;
      this.target = this.pick();
    }

    let aim = Math.atan2(WORLD / 2 - me.x, -(WORLD / 2 - me.y));
    let dist = 1e9;
    const t = sim.planes[this.target];
    if (t?.alive) {
      dist = Math.hypot(t.x - me.x, t.y - me.y);
      const lead = (dist / (tune.bulletSpeed + tune.cruise * 0.5)) * (0.55 + 0.45 * this.skill);
      aim = Math.atan2(t.x + t.vx * lead - me.x, -(t.y + t.vy * lead - me.y)) + this.wobble;
    }
    // Shot at: break away hard. Too close: peel off instead of ramming.
    if (this.panic > 0) aim = me.h + (me.id % 2 ? 1.6 : -1.6);
    else if (dist < 60) aim += 1.4;

    // Two equal planes can circle each other forever. After a while the bot
    // flies out straight, gains room and comes back for another pass.
    this.extend -= dt;
    this.circling = dist < 320 && Math.abs(wrap(aim - me.h)) > 0.6 ? this.circling + dt : 0;
    if (this.circling > 2.6 + me.id * 0.3) { this.circling = 0; this.extend = 1.3 + sim.rng() * 0.8; }
    if (this.extend > 0) aim = me.h;

    // The plane is heavy: ease off early or it swings past the target.
    const off = wrap(aim - me.h);
    i.turn = Math.max(-1, Math.min(1, (off - me.spin * 0.25) * 4));
    i.drift = this.extend <= 0 && this.panic <= 0 && Math.abs(off) > 0.5 && dist < 420;
    // Slow planes turn tighter, so brake for the turn, then chase.
    i.thrust = dist > 450 ? 1 : Math.abs(off) > 0.5 ? -1 : dist < 170 ? -0.5 : 0.7;
    i.boost = (this.panic > 0.6 || this.extend > 0.8 || (dist > 520 && dist < 1e8)) && Math.abs(off) < 1.7;
    i.fire = this.panic <= 0 && dist < 170 + 260 * this.skill && this.extend <= 0 && Math.abs(off) < 0.07 + 16 / dist && !(t && t.shield > 0);
  }

  private pick(): number {
    let best = -1, score = 1e9;
    for (const p of this.sim.planes) {
      if (p === this.me || !p.alive) continue;
      const s = Math.hypot(p.x - this.me.x, p.y - this.me.y) * (0.7 + this.sim.rng() * 0.6)
        * (1 + 0.6 * Math.abs(wrap(Math.atan2(p.x - this.me.x, -(p.y - this.me.y)) - this.me.h)));
      if (s < score) { score = s; best = p.id; }
    }
    return best;
  }
}
