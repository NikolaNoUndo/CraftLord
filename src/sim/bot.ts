import { WORLD, tune } from './config';
import { type Plane, type Sim, wrap } from './sim';

/** A bot presses the same "keys" a player does; it has no special powers. */
export class Bot {
  private target = -1;
  private rethink = 0;
  private wobble = 0;
  private panic = 0;
  private lastHp = 0;

  constructor(private sim: Sim, private me: Plane, private skill: number) {}

  think(dt: number) {
    const { sim, me } = this;
    const i = me.input;
    if (!me.alive) { this.target = -1; this.lastHp = 99; return; }

    if (me.hp < this.lastHp) this.panic = 0.6 + sim.rng() * 0.8;
    this.lastHp = me.hp;
    this.panic -= dt;
    this.rethink -= dt;
    if (this.rethink <= 0 || !sim.planes[this.target]?.alive) {
      this.rethink = 1.5 + sim.rng() * 2;
      this.wobble = (sim.rng() - 0.5) * (1.1 - this.skill) * 0.5;
      this.target = this.pick();
    }

    let aim = Math.atan2(WORLD / 2 - me.x, -(WORLD / 2 - me.y));
    let dist = 1e9;
    const t = sim.planes[this.target];
    if (t?.alive) {
      dist = Math.hypot(t.x - me.x, t.y - me.y);
      const lead = (dist / tune.bulletSpeed) * this.skill;
      aim = Math.atan2(t.x + t.vx * lead - me.x, -(t.y + t.vy * lead - me.y)) + this.wobble;
    }
    // Shot at: break away hard. Too close: peel off instead of ramming.
    if (this.panic > 0) aim = me.h + (me.id % 2 ? 1.6 : -1.6);
    else if (dist < 45) aim += 1.4;

    const off = wrap(aim - me.h);
    i.turn = Math.max(-1, Math.min(1, off * 3));
    i.drift = Math.abs(off) > 1.5 && dist < 260;
    i.thrust = dist < 110 && Math.abs(off) < 0.6 ? -0.4 : 1;
    i.boost = (this.panic > 0.5 || (dist > 380 && dist < 1e8)) && Math.abs(off) < 1.7;
    i.fire = this.panic <= 0 && dist < 60 + 200 * this.skill && Math.abs(off) < 0.16 && !(t && t.shield > 0);
  }

  private pick(): number {
    let best = -1, score = 1e9;
    for (const p of this.sim.planes) {
      if (p === this.me || !p.alive) continue;
      const s = Math.hypot(p.x - this.me.x, p.y - this.me.y) * (0.7 + this.sim.rng() * 0.6);
      if (s < score) { score = s; best = p.id; }
    }
    return best;
  }
}
