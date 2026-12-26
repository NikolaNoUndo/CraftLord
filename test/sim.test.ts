import { expect, test } from 'vitest';
import { Bot } from '../src/sim/bot';
import { MATCH_SCORE, MAX_HP, WORLD, ZEP, tune } from '../src/sim/config';
import { Sim, wrap } from '../src/sim/sim';

function solo() {
  const s = new Sim(3);
  const p = s.add('P', false);
  p.x = p.y = WORLD / 2; p.h = 0; p.vx = 0; p.vy = -tune.cruise;
  const quiet = () => { s.pickups = []; s.zep.wait = 99; };
  return { s, p, run: (t: number) => { for (let i = 0; i < Math.round(t * 60); i++) { quiet(); s.step(); } } };
}
const speed = (p: { vx: number; vy: number }) => Math.hypot(p.vx, p.vy);
const travel = (p: { vx: number; vy: number }) => Math.atan2(p.vx, -p.vy);

test('W speeds up, S slows down', () => {
  const a = solo(); a.p.input.thrust = 1; a.run(3);
  expect(speed(a.p)).toBeCloseTo(tune.fast, 0);
  a.p.input.thrust = -1; a.run(3);
  expect(speed(a.p)).toBeCloseTo(tune.slow, 0);
});

/** Seconds until the plane really flies back the way it came. */
function turnAround(drift: boolean) {
  const { p, run } = solo();
  let t = 0, seen = 0, last = 0, far = 0;
  p.input.turn = 1; p.input.drift = drift;
  while (seen < 2.9 && t < 6) {
    if (drift && Math.abs(p.h) > 2.6) { p.input.drift = false; p.input.turn = 0; }
    run(1 / 60); t += 1 / 60;
    seen += wrap(travel(p) - last); last = travel(p);
    far = Math.max(far, Math.hypot(p.x - WORLD / 2, p.y - WORLD / 2));
  }
  return { t, far };
}
test('turning around: normal is calm, drift is quick, both stay on screen', () => {
  const n = turnAround(false), d = turnAround(true);
  expect(n.t).toBeGreaterThan(1.3); expect(n.t).toBeLessThan(2.1);
  expect(d.t).toBeLessThan(1.25);
  expect(n.far).toBeLessThan(210); expect(d.far).toBeLessThan(210);
});

test('letting go of a drift gives a push', () => {
  const { s, p, run } = solo(); p.input.turn = 1; p.input.drift = true; run(0.5);
  p.input.turn = 0; p.input.drift = false; run(0.05);
  expect(s.events.some((e) => e.type === 'kick')).toBe(true);
  expect(speed(p)).toBeGreaterThan(tune.cruise * 1.3);
  run(0.6); expect(Math.abs(wrap(travel(p) - p.h))).toBeLessThan(0.08);
});

test('boost fires once, then must wait', () => {
  const { s, p, run } = solo(); p.input.boost = true;
  run(0.4); expect(speed(p)).toBeGreaterThan(tune.fast * 1.5);
  run(tune.boostTime + tune.boostDelay - 0.5);
  expect(s.events.filter((e) => e.type === 'boost')).toHaveLength(1);
  run(0.3); expect(s.events.filter((e) => e.type === 'boost')).toHaveLength(2);
});

test('holding fire respects the delay', () => {
  const { s, p, run } = solo(); p.input.fire = true; run(2);
  const n = s.events.filter((e) => e.type === 'shot').length;
  expect(n).toBeGreaterThan(10); expect(n).toBeLessThanOrEqual(2 / tune.fireDelay + 1);
});

test('shooting down a plane scores and it comes back', () => {
  const { s, p, run } = solo();
  const e = s.add('E', false); e.shield = 0; e.hp = 2;
  e.x = p.x + 14; e.y = p.y - 160; e.h = 0; e.vx = 0; e.vy = -tune.cruise;
  p.input.fire = true; run(0.8);
  expect(e.alive).toBe(false); expect(p.score).toBe(1);
  p.input.fire = false; run(2.2);
  expect(e.alive).toBe(true); expect(e.hp).toBe(MAX_HP);
});

test('crates change the weapon for a while', () => {
  const { s, p, run } = solo();
  s.pickups = [{ id: 1, kind: 'triple', x: p.x, y: p.y, life: 9 }]; s.step();
  expect(p.weapon).toBe('triple');
  s.events.length = 0; p.input.fire = true; s.step();
  expect(s.bullets).toHaveLength(3);
  run(10); expect(p.weapon).toBe('gun');
});

test('the airship can be shot down for bonus points', () => {
  const s = new Sim(5), p = s.add('P', false);
  s.zep.wait = 0; s.step(); expect(s.zep.alive).toBe(true);
  for (let i = 0; i < ZEP.hp; i++) {
    s.bullets.push({ owner: 0, x: s.zep.x, y: s.zep.y, px: 0, py: 0, vx: 1, vy: 0, life: 1, rocket: false });
    p.hp = MAX_HP; s.step();
  }
  expect(s.zep.alive).toBe(false); expect(p.score).toBe(ZEP.score);
});

test('nobody escapes the map, even at full boost', () => {
  const a = solo(); a.p.input.boost = true; a.p.input.thrust = 1;
  let far = 0;
  for (let i = 0; i < 60 * 60; i++) { a.s.step(); far = Math.max(far, -a.p.x, -a.p.y, a.p.x - WORLD, a.p.y - WORLD); }
  expect(far).toBeLessThan(330);
});

test('a full match of bots: lively, finite, repeatable, ends with a result', () => {
  const play = (seed: number) => {
    const s = new Sim(seed), crew: Bot[] = [];
    [0.6, 0.75, 0.45, 0.65, 0.3, 0.55, 0.5, 0.4].forEach((k, i) => crew.push(new Bot(s, s.add('B' + i, true), k, crew)));
    for (let i = 0; i < 60 * 181 && !s.over; i++) { for (const b of crew) b.think(1 / 60); s.step(); }
    return s;
  };
  const a = play(7), b = play(7);
  expect(a.over).toBe(true);
  expect(a.planes.reduce((n, p) => n + p.deaths, 0)).toBeGreaterThan(20);
  expect(Math.max(...a.planes.map((p) => p.score))).toBeLessThanOrEqual(MATCH_SCORE + ZEP.score);
  expect(a.planes.every((p) => Number.isFinite(p.x + p.y + p.h))).toBe(true);
  expect(a.planes.map((p) => [p.x, p.score])).toEqual(b.planes.map((p) => [p.x, p.score]));
});
