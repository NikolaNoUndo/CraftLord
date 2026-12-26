// A stand-in for a person at a keyboard: keys are only down or up, the eyes are late,
// and the hands are not exact. Used to check that a chase can be held, and shaken off.
import { Bot } from '../src/sim/bot';
import { PERFECT, tune } from '../src/sim/config';
import { type Plane, Sim, angleTo, wrap } from '../src/sim/sim';

export const CREW = [0.85, 0.65, 0.75, 0.45, 0.65, 0.5, 0.35]; // the same bots as in the game

export type Hand = 'pro' | 'mid' | 'low';
// late eyes (s), time between decisions (s), aiming error (rad), brakes and times drifts 0..1
const HANDS: Record<Hand, [number, number, number, number]> = { pro: [0.14, 0.06, 0.05, 1], mid: [0.2, 0.09, 0.1, 0.5], low: [0.28, 0.14, 0.2, 0] };

export class Human {
  target = -1;
  private seen: { x: number; y: number; vx: number; vy: number; alive: boolean }[][] = [];
  private wait = 0; private keep = 0; private err = 0; private errWait = 0; private smart = false;
  constructor(private sim: Sim, private me: Plane, private hand: Hand) {}
  think(dt: number) {
    const { sim, me } = this, [late, beat, error, know] = HANDS[this.hand], i = me.input;
    this.seen.push(sim.planes.map((p) => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, alive: p.alive })));
    if (this.seen.length > Math.round(late / dt)) this.seen.shift();
    this.keep -= dt; this.wait -= dt; this.errWait -= dt;
    if (this.errWait <= 0) { this.errWait = 0.35 + sim.rng() * 0.3; this.err = (sim.rng() - 0.5) * 2 * error; this.smart = sim.rng() < know; }
    if (!me.alive) { this.target = -1; Object.assign(i, { turn: 0, fire: false, drift: false, boost: false }); return; }
    if (this.wait > 0) return; // fingers move only a few times a second
    this.wait = beat;
    const now = this.seen[0], off = (p: { x: number; y: number }) => wrap(angleTo(me, p) - me.h);
    if (this.keep <= 0 || !sim.planes[this.target]?.alive) {
      let best = 1e9; this.keep = 5;
      for (const p of sim.planes) if (p !== me && p.alive) { const s = Math.hypot(p.x - me.x, p.y - me.y) * (1 + Math.abs(off(p))); if (s < best) { best = s; this.target = p.id; } }
    }
    const t = now[this.target];
    if (!t) return;
    const d = Math.hypot(t.x - me.x, t.y - me.y), lead = d < 260 ? d / (tune.bulletSpeed + 75) : 0.3, a = wrap(off({ x: t.x + t.vx * (lead + late * know), y: t.y + t.vy * (lead + late * know) }) + this.err);
    const soon = a - me.spin * 0.1; // they let go of the key a little early
    i.turn = Math.abs(soon) < 0.07 ? 0 : Math.sign(soon);
    if (me.drifting) i.drift = Math.abs(a) > 0.35 && me.driftTime < (this.smart ? (PERFECT.from + PERFECT.to) / 2 : 0.8);
    else i.drift = Math.abs(a) > 1.5 && me.stamina > 0.6 && !me.tired;
    i.thrust = d > 230 ? 1 : this.smart && (d < 75 || Math.abs(a) > 0.7) ? -1 : 0;
    i.boost = d > 420 && Math.abs(a) < 0.4;
    i.fire = d < tune.bulletSpeed * tune.bulletLife + 40 && Math.abs(a) < 0.24 && !me.hot && me.heat < 0.9;
    i.roll = this.smart && sim.bullets.some((b) => b.owner !== me.id && Math.hypot(b.x - me.x, b.y - me.y) < 60) && sim.rng() < 0.3;
  }
}

/** What a chase looks like for this pair of hands, over a few matches. */
export function chases(hand: Hand | 'lazy', games = 8) {
  let near = 0, alive = 0, shots = 0, hits = 0, kills = 0, deaths = 0, place = 0, time = 0, down = 0, shook = 0, lost = 0; const runs: number[] = [];
  for (let seed = 1; seed <= games; seed++) {
    const s = new Sim(seed), me = s.add('ME', false), crew: Bot[] = [], you = new Human(s, me, hand === 'lazy' ? 'mid' : hand);
    CREW.forEach((k, i) => crew.push(new Bot(s, s.add('B' + i, true), k, crew)));
    let run = 0, gap = 0, on = -1, trick = 0;
    while (!s.over) {
      if (hand === 'lazy') Object.assign(me.input, { turn: 0, thrust: 1, fire: !me.hot }); else you.think(1 / 60);
      for (const b of crew) b.think(1 / 60);
      s.step();
      for (const e of s.events) { if (e.type === 'shot' && e.id === 0) shots++; if (e.type === 'hit' && e.by === 0) hits++; }
      s.events.length = 0; time += 1 / 60;
      if (!me.alive) { run = 0; on = -1; continue; }
      alive++;
      const end = (why: 'down' | 'shook' | 'lost') => { if (run > 0.35) { runs.push(run); if (why === 'down') down++; else if (why === 'shook') shook++; else lost++; } run = 0; gap = 0; on = -1; };
      // Somebody in front, close enough to matter: that is a chase.
      const ok = (p: Plane) => p.alive && Math.hypot(p.x - me.x, p.y - me.y) < 250 && Math.abs(wrap(angleTo(me, p) - me.h)) < 0.45;
      const cur = s.planes[on] && ok(s.planes[on]) ? on : -1;
      if (cur >= 0) { run += 1 / 60; gap = 0; near++; }
      else if (on >= 0 && s.planes[on].alive && (gap += 1 / 60) < 0.3) run += 1 / 60;
      else if (on >= 0) end(!s.planes[on].alive ? 'down' : trick > 0 ? 'shook' : 'lost');
      if (on < 0) on = s.planes.find((p) => p !== me && ok(p) && Math.abs(wrap(p.h - me.h)) < 1.1)?.id ?? -1; // behind it, not just passing by
      const o = s.planes[on]; trick = o && (o.roll > 0 || o.boostLeft > 0) ? 1 : trick - 1 / 60;
    }
    kills += me.kills; deaths += me.deaths; place += [...s.planes].sort((a, b) => b.score - a.score).indexOf(me) + 1;
  }
  runs.sort((a, b) => a - b); const f = (v: number) => +v.toFixed(2), q = (k: number) => f(runs[Math.floor(runs.length * k)] ?? 0);
  return { hand, front: f(near / alive), half: q(0.5), long: q(0.85), down: f(down / runs.length), shook: f(shook / runs.length), lost: f(lost / runs.length), hit: f(hits / Math.max(1, shots)), kills: f(kills / games), deaths: f(deaths / games), place: f(place / games) };
}
