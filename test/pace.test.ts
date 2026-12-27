import { expect, test } from 'vitest';
import { LEVELS, Pace, type Store } from '../src/render/pace';

const memory = (): Store => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
/** Runs a pretend computer: `cost` gives the frame time for a level. Returns every level change. */
function run(p: Pace, seconds: number, cost: (scale: number) => number) {
  const seen: number[] = [];
  for (let t = 0; t < seconds;) { const dt = cost(LEVELS[p.level].scale); t += dt; if (p.tick(dt)) seen.push(p.level); }
  return seen;
}
const gpu = (full: number, screen = 1 / 60) => (s: number) => Math.max(screen, full * s * s);

test('a fast computer keeps the best picture', () => { expect(run(new Pace(memory()), 300, gpu(0.008))).toEqual([]); });
test('a slow one steps down until it is smooth and stays there', () => {
  const p = new Pace(memory()), moves = run(p, 1200, gpu(0.034));
  expect(gpu(0.034)(LEVELS[p.level].scale)).toBeLessThan(1 / 48);
  expect(moves.length).toBeLessThan(9);
  expect(run(p, 600, gpu(0.034)).length).toBeLessThan(3);
});
test('hitches, pauses and the first seconds do not count', () => {
  const p = new Pace(memory());
  for (let i = 0; i < 25; i++) p.tick(0.1);
  for (let k = 0; k < 40; k++) { p.tick(1.5); p.tick(0.09); for (let i = 0; i < 90; i++) p.tick(1 / 60); }
  expect(p.level).toBe(0);
});
test('a 30 Hz screen keeps the good picture', () => {
  const p = new Pace(memory());
  run(p, 60, () => 1 / 30);
  expect(p.level).toBe(0);
  expect(run(p, 600, () => 1 / 30)).toEqual([]);
});
test('climbs back when the computer is free again', () => {
  const p = new Pace(memory());
  run(p, 20, gpu(0.04));
  expect(p.level).toBeGreaterThan(0);
  run(p, 400, gpu(0.005));
  expect(p.level).toBe(0);
});
test('the level is remembered, and broken storage is harmless', () => {
  const s = memory(), p = new Pace(s);
  run(p, 60, gpu(0.05));
  expect(new Pace(s).level).toBe(p.level);
  s.setItem('craftlord-quality-3', '{oops'); expect(new Pace(s).level).toBe(0);
});
test('an extremely slow computer lands on the cheapest level', () => {
  const p = new Pace(memory());
  run(p, 60, (s) => 0.9 * s * s + 0.1);
  expect(p.level).toBe(LEVELS.length - 1);
});
test('the choice of the player beats the measuring', () => {
  const p = new Pace(memory()); p.fixed = 1;
  expect(run(p, 60, gpu(0.09))).toEqual([1]);
});
