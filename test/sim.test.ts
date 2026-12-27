import { expect, test } from 'vitest';
import { writeFileSync } from 'node:fs';
import { CREW, chases } from './human';
import { Bot } from '../src/sim/bot';
import { MAX_HP, POINTS, WORLD, tune } from '../src/sim/config';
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
    if (drift && Math.abs(p.h) > 2.95) { p.input.drift = false; p.input.turn = 0; }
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
  const { s, p, run } = solo(); p.input.fire = true; run(1.4);
  const n = s.events.filter((e) => e.type === 'shot').length;
  expect(n).toBeGreaterThan(8); expect(n).toBeLessThanOrEqual(1.4 / tune.fireDelay + 1);
});

test('shooting down a plane scores and it comes back', () => {
  const { s, p, run } = solo();
  const e = s.add('E', false); e.shield = 0; e.hp = 15;
  e.x = p.x + 14; e.y = p.y - 120; e.h = 0; e.vx = 0; e.vy = -tune.cruise;
  p.input.fire = true; run(0.8);
  expect(e.alive).toBe(false); expect(p.kills).toBe(1); expect(p.score).toBe(POINTS.kill);
  p.input.fire = false; run(tune.respawn + 0.2);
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
  for (let i = 0; i < 60 && s.zep.alive; i++) {
    s.bullets.push({ owner: 0, x: s.zep.x, y: s.zep.y, px: 0, py: 0, vx: 1, vy: 0, life: 1, full: 1, sharp: false, rocket: false });
    p.hp = MAX_HP; s.step();
  }
  expect(s.zep.alive).toBe(false); expect(p.score).toBe(POINTS.zep);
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
  expect(a.left).toBe(0);
  expect(a.planes.every((p) => Number.isFinite(p.x + p.y + p.h))).toBe(true);
  expect(a.planes.map((p) => [p.x, p.score])).toEqual(b.planes.map((p) => [p.x, p.score]));
});

test('guns overheat and bullets have a short range', () => {
  const { s, p, run } = solo(); p.input.fire = true; run(3);
  expect(s.events.some((e) => e.type === 'hot')).toBe(true);
  p.input.fire = false; run(1.5); expect(p.hot).toBe(false);
  p.input.fire = true; s.step(); const b = s.bullets.at(-1)!, x = b.x, y = b.y; p.input.fire = false;
  while (b.life > 0) s.step();
  expect(Math.hypot(b.x - x, b.y - y)).toBeLessThan(230);
});

test('drift runs out when the key is just held down', () => {
  const { p, run } = solo(); p.input.drift = true; p.input.turn = 1; run(1.2);
  expect(p.drifting).toBe(false); run(5); expect(p.drifting).toBe(false);
  p.input.drift = false; run(1.1); p.input.drift = true; run(0.1); expect(p.drifting).toBe(true);
});

test('tail shots and close shots do more damage, ramming hurts both', () => {
  const s = new Sim(2), a = s.add('A', false), b = s.add('B', false);
  const shot = (h: number, life: number) => {
    Object.assign(b, { x: 500, y: 500, h, vx: 0, vy: 0, hp: MAX_HP, shield: 0, alive: true }); a.x = a.y = 1200; a.shield = 0;
    s.bullets = [{ owner: 0, x: 500, y: 510, px: 0, py: 0, vx: 0, vy: -100, life, full: 1, sharp: false, rocket: false }]; s.step();
    return MAX_HP - b.hp;
  };
  expect(shot(0, 0.9)).toBeGreaterThan(shot(3.1, 0.9)); expect(shot(3.1, 0.9)).toBeGreaterThan(shot(3.1, 0.1));
  Object.assign(a, { x: 500, y: 500, hp: MAX_HP, shield: 0 }); Object.assign(b, { x: 508, y: 500, hp: MAX_HP, shield: 0 }); s.step();
  expect(a.hp).toBeLessThan(MAX_HP); expect(b.hp).toBeLessThan(MAX_HP);
});

test('a well timed drift is better than a sloppy one', () => {
  const out = [0.3, 0.5, 0.8].map((t) => {
    const { s, p, run } = solo(); p.input.turn = 1; p.input.drift = true; run(t);
    p.input.turn = 0; p.input.drift = false; s.step();
    const e = s.events.find((x) => x.type === 'kick'); return [e?.type === 'kick' && e.perfect, Math.hypot(p.vx, p.vy)] as const;
  });
  expect(out.map((o) => o[0])).toEqual([false, true, false]);
  expect(out[1][1]).toBeGreaterThan(out[0][1] + 40);
});

test('bullets miss a rolling plane, and a roll must recharge', () => {
  const s = new Sim(2), a = s.add('A', false), b = s.add('B', false); a.x = a.y = 1500; b.x = b.y = 500; b.shield = 0;
  b.input.roll = true; s.step(); b.input.roll = false;
  s.bullets = [{ owner: 0, x: b.x, y: b.y, px: 0, py: 0, vx: 1, vy: 0, life: 1, full: 1, sharp: false, rocket: false }]; s.step();
  expect(b.hp).toBe(MAX_HP); expect(s.events.some((e) => e.type === 'dodge')).toBe(true);
  s.bullets = []; for (let i = 0; i < 40; i++) s.step(); b.input.roll = true; s.step(); expect(b.roll).toBe(0);
});

test('holding shift, turning and shooting does not win', () => {
  let place = 0, score = 0, best = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const s = new Sim(seed), me = s.add('ME', false), crew: Bot[] = [];
    CREW.forEach((k, i) => crew.push(new Bot(s, s.add('B' + i, true), k, crew)));
    while (!s.over) { Object.assign(me.input, { drift: true, turn: 1, fire: true, thrust: 1 }); for (const b of crew) b.think(1 / 60); s.step(); s.events.length = 0; }
    const order = [...s.planes].sort((a, b) => b.score - a.score);
    place += order.indexOf(me) + 1; score += me.score; best += order[0].score;
  }
  console.log('CHEAT place', place / 8, 'score', score / 8, 'best', best / 8);
  expect(place / 8).toBeGreaterThan(6);
});

test('a person can hold on to a turning plane, and a roll shakes them off', () => {
  const { s, p } = solo(), e = s.add('E', false);
  Object.assign(e, { x: p.x, y: p.y - 120, h: 0, vx: 0, vy: -tune.cruise, shield: 0 });
  let worst = 0;
  for (let i = 0; i < 240; i++) { e.input.turn = i % 160 < 80 ? 0.4 : -0.4; s.step(); if (i > 30) worst = Math.max(worst, Math.abs(wrap(Math.atan2(e.x - p.x, p.y - e.y) - p.h))); }
  expect(p.lock).toBe(e.id); expect(worst).toBeLessThan(0.75);
  s.events.length = 0; e.input.roll = true; s.step();
  expect(p.lock).toBe(-1); expect(s.events.some((x) => x.type === 'shaken')).toBe(true);
});

test('with keys only: chases last but are no gift, and skill decides the place', () => {
  const pro = chases('pro', 10), mid = chases('mid', 10), low = chases('low', 10), lazy = chases('lazy', 6);
  writeFileSync('/tmp/chase.txt', [pro, mid, low, lazy].map((r) => JSON.stringify(r)).join('\n'));
  expect(mid.long).toBeGreaterThan(2.6); expect(mid.down).toBeGreaterThan(0.22); expect(mid.down).toBeLessThan(0.6);
  expect(mid.place).toBeGreaterThan(1.3); expect(mid.place).toBeLessThan(3.6); expect(mid.deaths).toBeLessThan(11);
  expect(pro.place).toBeLessThan(1.7); expect(mid.place).toBeGreaterThan(pro.place + 0.5); expect(low.place).toBeGreaterThan(mid.place + 1); expect(lazy.place).toBeGreaterThan(7);
}, 120000);

test('who brings the airship down gets full life and double damage for 15 seconds', () => {
  const { s, p, run } = solo();
  Object.assign(s.zep, { alive: true, x: p.x, y: p.y - 90, px: p.x, py: p.y - 90, h: Math.PI / 2, hp: 1, fireWait: 99 });
  p.hp = 20; p.input.fire = true;
  for (let i = 0; i < 60 && s.zep.alive; i++) s.step();
  p.input.fire = false;
  expect(s.zep.alive).toBe(false); expect(p.hp).toBe(MAX_HP); expect(p.power).toBeGreaterThan(14.9);
  const hurt = () => { const e = s.add('E', true); Object.assign(e, { x: p.x, y: p.y - 60, h: Math.PI / 2, vx: 0, vy: 0, shield: 0 }); s.events.length = 0; s.bullets = [{ owner: p.id, x: e.x, y: e.y, px: e.x, py: e.y, vx: 0, vy: -1, life: 0.3, full: 0.3, sharp: false, rocket: false }]; s.step(); e.alive = false; e.respawn = 99; return s.events.flatMap((x) => (x.type === 'hit' && x.id === e.id ? [x.amount] : []))[0]; };
  const strong = hurt(); run(15.2); expect(p.power).toBe(0);
  expect(strong).toBe(hurt() * 2);
});
