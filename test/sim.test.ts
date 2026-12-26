import { expect, test } from 'vitest';
import { Bot } from '../src/sim/bot';
import { MAX_HP, WORLD, tune } from '../src/sim/config';
import { Sim, wrap } from '../src/sim/sim';

function solo() {
  const s = new Sim(3);
  const p = s.add('P', false);
  p.x = p.y = WORLD / 2; p.h = 0; p.vx = 0; p.vy = -tune.cruise;
  return { s, p, run: (t: number) => { for (let i = 0; i < Math.round(t * 60); i++) s.step(); } };
}
const speed = (p: { vx: number; vy: number }) => Math.hypot(p.vx, p.vy);
const slideAngle = (p: { vx: number; vy: number; h: number }) => Math.abs(wrap(Math.atan2(p.vx, -p.vy) - p.h));

test('W speeds up, S slows down', () => {
  const a = solo(); a.p.input.thrust = 1; a.run(6);
  expect(speed(a.p)).toBeCloseTo(tune.fast, 0);
  a.p.input.thrust = -1; a.run(6);
  expect(speed(a.p)).toBeCloseTo(tune.slow, 0);
});

test('normal turning is slow, drift is a wide arc with the nose turned in', () => {
  const a = solo(); a.p.input.turn = 1; a.run(1);
  expect(a.p.h).toBeLessThan(1.3); // under 75 degrees in the first second
  const b = solo(); b.p.input.turn = 1; b.p.input.drift = true; b.run(1.2);
  const radius = (o: typeof a) => {
    const d0 = Math.atan2(o.p.vx, -o.p.vy); o.run(0.5);
    return (speed(o.p) * 0.5) / Math.abs(wrap(Math.atan2(o.p.vx, -o.p.vy) - d0));
  };
  const rn = radius(a), rd = radius(b);
  console.log('radius normal', rn | 0, 'drift', rd | 0);
  expect(rd).toBeGreaterThan(rn * 1.4);
  expect(slideAngle(b.p)).toBeGreaterThan(0.8);
  expect(speed(b.p)).toBeGreaterThan(tune.cruise * 0.9);
  b.p.input.turn = 0; b.p.input.drift = false; b.run(1.2);
  expect(slideAngle(b.p)).toBeLessThan(0.06);
});

test('boost fires once, then must wait', () => {
  const { s, p, run } = solo(); p.input.boost = true;
  run(0.5); expect(speed(p)).toBeGreaterThan(tune.fast * 1.6);
  run(tune.boostTime + tune.boostDelay - 0.7);
  expect(s.events.filter((e) => e.type === 'boost')).toHaveLength(1);
  run(0.3);
  expect(s.events.filter((e) => e.type === 'boost')).toHaveLength(2);
});

test('holding fire respects the delay', () => {
  const { s, p, run } = solo(); p.input.fire = true; run(2);
  const n = s.events.filter((e) => e.type === 'shot').length;
  expect(Math.abs(n - 2 / tune.fireDelay)).toBeLessThanOrEqual(1);
});

test('shooting down a plane scores and it comes back', () => {
  const { s, p, run } = solo();
  const e = s.add('E', false); s.planes[1].shield = 0; e.hp = 1;
  e.x = p.x; e.y = p.y - 100; e.h = 0; e.vx = 0; e.vy = -tune.cruise;
  p.input.fire = true; run(1);
  expect(e.alive).toBe(false); expect(p.kills).toBe(1);
  p.input.fire = false; run(2.5);
  expect(e.alive).toBe(true); expect(e.hp).toBe(MAX_HP);
});

test('nobody escapes the map, even at full boost', () => {
  const a = solo(); a.p.input.boost = true; a.p.input.thrust = 1;
  let far = 0;
  for (let i = 0; i < 60 * 60; i++) { a.s.step(); far = Math.max(far, -a.p.x, -a.p.y, a.p.x - WORLD, a.p.y - WORLD); }
  expect(far).toBeLessThan(420);
});

test('bots fight: kills happen, everything stays finite, same seed = same match', () => {
  const play = () => {
    const s = new Sim(7);
    const bots = [0.4, 0.5, 0.6, 0.7, 0.8, 0.5].map((k, i) => new Bot(s, s.add('B' + i, true), k));
    for (let i = 0; i < 60 * 180; i++) { for (const b of bots) b.think(1 / 60); s.step(); }
    return s;
  };
  const a = play(), b = play();
  const kills = a.planes.reduce((n, p) => n + p.kills, 0);
  console.log('kills in 3 min:', kills, a.planes.map((p) => p.kills));
  expect(kills).toBeGreaterThan(3);
  expect(a.planes.every((p) => Number.isFinite(p.x + p.y + p.h))).toBe(true);
  expect(a.planes.map((p) => [p.x, p.kills])).toEqual(b.planes.map((p) => [p.x, p.kills]));
});
