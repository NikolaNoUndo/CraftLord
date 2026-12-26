// Stand-ins for people of different skill, used to check that skill decides.
import { Bot } from '../src/sim/bot';
import { MAX_HP, PERFECT, WORLD, tune } from '../src/sim/config';
import { type Plane, Sim, angleTo, wrap } from '../src/sim/sim';

export const CREW = [0.85, 0.65, 0.75, 0.45, 0.65, 0.5, 0.35];
type Level = 'pro' | 'mid' | 'low';
// reaction time (s), aiming error (rad), knows the tricks 0..1
const LEVELS: Record<Level, [number, number, number]> = { pro: [0.1, 0.03, 1], mid: [0.2, 0.12, 0.4], low: [0.32, 0.26, 0] };

export class Pilot {
  private seen: { x: number; y: number; vx: number; vy: number; spin: number; alive: boolean; shield: number; hp: number; id: number }[][] = [];
  private t = 0; private err = 0; private hold = false; private trick = false; private target = -1;
  constructor(private sim: Sim, private me: Plane, private level: Level) {}
  think(dt: number) {
    const { sim, me } = this, [lag, error, know] = LEVELS[this.level], i = me.input;
    // People see things a moment late.
    this.seen.push(sim.planes.map((p) => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, spin: p.spin, alive: p.alive, shield: p.shield, hp: p.hp, id: p.id })));
    if (this.seen.length > Math.round(lag / dt)) this.seen.shift();
    const now = this.seen[0];
    this.t += dt;
    if (this.t > 0.4) { this.t = 0; this.err = (sim.rng() - 0.5) * 2 * error; this.trick = sim.rng() < know; }
    if (!me.alive) { this.target = -1; return; }
    let best = 1e9;
    for (const p of now) {
      if (p.id === me.id || !p.alive || p.shield > 0.3) continue;
      const s = Math.hypot(p.x - me.x, p.y - me.y) * (1 + 0.5 * Math.abs(wrap(angleTo(me, p) - me.h))) * (know > 0.5 ? 0.6 + (0.4 * p.hp) / MAX_HP : 1) * (p.id === this.target ? 0.7 : 1);
      if (s < best) { best = s; this.target = p.id; }
    }
    const t = now[this.target];
    let aim = angleTo(me, { x: WORLD / 2, y: WORLD / 2 }), d = 999;
    if (t) {
      d = Math.hypot(t.x - me.x, t.y - me.y);
      const lead = (d / (tune.bulletSpeed + 70)) * (this.level === 'low' ? 0.3 : 1) + (know ? lag : 0), b = (t.spin * lead) / 2, c = Math.cos(b), s = Math.sin(b);
      aim = angleTo(me, { x: t.x + (t.vx * c - t.vy * s) * lead, y: t.y + (t.vx * s + t.vy * c) * lead }) + this.err;
    }
    if (know > 0.5 && me.hp < 45) for (const k of sim.pickups) if (k.kind === 'heal' && Math.hypot(k.x - me.x, k.y - me.y) < 420) aim = angleTo(me, k);
    if (d > 200) for (const k of sim.pickups) if (me.weapon === 'gun' && k.kind !== 'heal' && Math.hypot(k.x - me.x, k.y - me.y) < 200) aim = angleTo(me, k);
    const off = wrap(aim - me.h);
    i.turn = Math.abs(off) < 0.03 ? 0 : Math.max(-1, Math.min(1, off * 7));
    // Drift for the big turns, and let go in time.
    if (me.drifting) this.hold = me.driftTime < (know > 0.5 ? (PERFECT.from + PERFECT.to) / 2 : 0.75) && Math.abs(off) > 0.12;
    else this.hold = Math.abs(off) > 1.2 && me.stamina > 0.5 && (this.trick || this.level === 'low');
    i.drift = this.hold;
    i.thrust = know === 0 ? 1 : Math.abs(off) > 0.5 ? -1 : d < 80 ? -0.7 : 1;
    i.boost = d > 420 && Math.abs(off) < 0.4;
    const range = tune.bulletSpeed * tune.bulletLife + 20;
    i.fire = know === 0 ? d < 260 && Math.abs(off) < 0.6 : d < range && Math.abs(off) < 0.06 + 11 / d && !(me.heat > 0.85);
    // Roll when a bullet is about to land.
    i.roll = this.trick && sim.bullets.some((b) => {
      if (b.owner === me.id) return false;
      const x = me.x - b.x, y = me.y - b.y, dist = Math.hypot(x, y), v = Math.hypot(b.vx, b.vy);
      return dist < 80 && (x * b.vx + y * b.vy) / (dist * v) > 0.97;
    });
  }
}

export function trial(make: (s: Sim, me: Plane) => { think(dt: number): void }, games = 12) {
  let place = 0, wins = 0, score = 0, kills = 0, deaths = 0, all = 0;
  for (let seed = 1; seed <= games; seed++) {
    const s = new Sim(seed), me = s.add('ME', false), you = make(s, me), crew: Bot[] = [];
    CREW.forEach((k, i) => crew.push(new Bot(s, s.add('B' + i, true), k, crew)));
    while (!s.over) { you.think(1 / 60); for (const b of crew) b.think(1 / 60); s.step(); s.events.length = 0; }
    const p = [...s.planes].sort((a, b) => b.score - a.score).indexOf(me) + 1;
    place += p; wins += +(p === 1); score += me.score; kills += me.kills; deaths += me.deaths; all += s.planes.reduce((n, q) => n + q.kills, 0);
  }
  const f = (v: number) => +(v / games).toFixed(2);
  return { place: f(place), wins: f(wins), score: f(score), kills: f(kills), deaths: f(deaths), all: f(all) };
}
