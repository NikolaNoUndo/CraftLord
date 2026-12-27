import { appendFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Link } from '../src/net/link';
import { cleanCode, newCode } from '../src/net/link';
import { Client, Host, cleanName } from '../src/net/match';
import { packSim } from '../src/net/pack';
import { Bot } from '../src/sim/bot';
import { STEP, tune } from '../src/sim/config';
import { makeRng } from '../src/sim/rng';
import { Sim, angleTo, wrap } from '../src/sim/sim';

const NAMES = ['TI', 'SOKO', 'GAVRAN', 'ORAO', 'ČAVKA', 'KOBAC', 'SVRAKA', 'VRABAC'];
/** A pretend network: packets are late, unevenly, and some never arrive. */
function net(lag: number, shake: number, loss: number) {
  const rng = makeRng(5); let now = 0; const ends = new Map<string, Link & { box: { at: number; f: () => void }[] }>(); const size = { most: 0, down: 0, up: 0 };
  const add = (id: string): Link => {
    const box: { at: number; f: () => void }[] = [];
    const put = (f: (to: Link) => void, sure: boolean) => { for (const [k, to] of ends) if (k !== id && (id === 'host' || k === 'host') && (sure || rng() > loss)) to.box.push({ at: now + lag + rng() * shake, f: () => f(to) }); };
    const link = { id, box, news: (t: string) => put((to) => to.onNews(id, t), true), tick: (b: Uint8Array) => { size.most = Math.max(size.most, b.length); if (id === 'host') size.down += b.length; else size.up += b.length; put((to) => to.onTick(id, b), false); },
      poll: () => { for (const m of box.filter((x) => x.at <= now)) { box.splice(box.indexOf(m), 1); m.f(); } }, close: () => { ends.delete(id); for (const to of ends.values()) to.onLeave(id); },
      onNews: () => {}, onTick: () => {}, onLeave: () => {}, onLost: () => {} } as Link & { box: { at: number; f: () => void }[] };
    ends.set(id, link); return link;
  };
  return { add, pass: () => { now += STEP; }, size };
}
function table(lag: number, shake: number, loss: number) {
  const n = net(lag, shake, loss), world = (seed: number) => { const s = new Sim(seed); NAMES.forEach((x, i) => s.add(x, i > 0)); return s; };
  const a = world(1), b = world(2), host = new Host(n.add('host'), a, NAMES), crew: Bot[] = [];
  for (const p of a.planes.slice(1)) crew.push(new Bot(a, p, 0.6, crew));
  const guest = new Client(n.add('g1'), b, 'Žika <b>'), pilot = { bot: undefined as Bot | undefined };
  const run = (secs: number, each?: () => void) => { for (let i = 0; i < secs * 60; i++) {
    n.pass(); host.poll(); host.before(STEP); for (const c of crew) if (a.planes[crew.indexOf(c) + 1].bot) c.think(STEP); a.step(); host.after(); host.send(); a.events.length = 0;
    guest.poll(STEP); if (guest.me) { pilot.bot ??= new Bot(b, guest.me, 0.9); pilot.bot.think(STEP); guest.step(); guest.send(); }
    each?.(); b.events.length = 0;
  } };
  return { a, b, host, guest, run, size: n.size, pilot };
}

test('a guest gets a seat, a clean name and the numbers of the host', () => {
  const own = tune.follow; const { a, guest, host, run, size } = table(0.05, 0.02, 0);
  run(1);
  expect(guest.seat).toBe(1); expect(a.planes[1]).toMatchObject({ bot: false, far: true, name: 'ŽIKA B' });
  expect(host.people.length).toBe(2);
  let started = 0; guest.onStart = () => started++;
  a.restart(); host.start(); run(1);
  expect(started).toBe(1); expect(guest.phase).toBe('play'); expect(guest.people.map((p) => p.name)).toEqual(['TI', 'ŽIKA B']);
  expect(size.most).toBeLessThan(2900); // a room carries 4 KiB of text at most
  guest.close(); run(0.3);
  expect(a.planes[1]).toMatchObject({ bot: true, name: 'SOKO' }); expect(tune.follow).toBe(own);
});

for (const [what, lag, shake, loss] of [['a good line', 0.03, 0.015, 0], ['a bad line', 0.09, 0.05, 0.05], ['a terrible line', 0.15, 0.1, 0.12]] as const)
  test(`over ${what} the guest's plane obeys at once and both see the same fight`, () => {
    const { a, b, host, guest, run, size } = table(lag, shake, loss);
    run(1); a.restart(); host.start(); run(2); size.down = size.up = 0;
    const swing: number[] = [], seen: { x: number; y: number }[] = [];
    const jumps: number[] = [], told = { hit: 0, kill: 0 }, real = { hit: 0, kill: 0 }; let old = { x: 0, y: 0 }, alive = false;
    const count = host.after.bind(host); host.after = () => { for (const e of a.events) if (e.type === 'hit' || e.type === 'kill') real[e.type]++; count(); };
    run(60, () => {
      for (const e of b.events) if (e.type === 'hit' || e.type === 'kill') told[e.type]++;
      const me = guest.me!; guest.shown(() => {
        // What the player sees of the own plane: it never leaps.
        if (alive && me.alive) jumps.push(Math.hypot(me.x - old.x, me.y - old.y) - Math.hypot(me.vx, me.vy) * STEP);
        old = { x: me.x, y: me.y }; alive = me.alive;
        for (const p of b.planes) { const o = seen[p.id]; if (o && p !== me && p.alive) swing.push(Math.abs(Math.hypot(p.x - o.x, p.y - o.y) - Math.hypot(p.vx, p.vy) * STEP)); seen[p.id] = { x: p.x, y: p.y }; }
      });
    });
    jumps.sort((x, y) => x - y); swing.sort((x, y) => x - y);
    appendFileSync('/tmp/net.txt', `${what}: down ${Math.round(size.down / 60)} B/s, up ${Math.round(size.up / 60)} B/s, own ${jumps[Math.floor(jumps.length * 0.99)].toFixed(2)}, others ${[0.5, 0.9, 0.99].map((q) => swing[Math.floor(swing.length * q)].toFixed(2))}, hits ${told.hit}/${real.hit}, kills ${a.planes[1].kills}\n`);
    expect(jumps[Math.floor(jumps.length * 0.99)]).toBeLessThan(2.5);
    expect(real.kill).toBeGreaterThan(5);
    expect(Math.abs(told.kill - real.kill)).toBeLessThanOrEqual(1); expect(Math.abs(told.hit - real.hit)).toBeLessThan(6);
    // The guest hits people too, though aiming at a guess of where they are.
    expect(a.planes[1].kills).toBeGreaterThan(1);
    expect(b.planes.map((p) => p.score)).toEqual(a.planes.map((p) => p.score));
    expect(a.planes.some((p) => Math.abs(wrap(angleTo(p, a.planes[1]))) < 4)).toBe(true);
  }, 60000);

test('nonsense from the network is thrown away', () => {
  const { a, host, run, guest } = table(0.03, 0, 0); run(1);
  host.link.onNews('x', '{'); host.link.onNews('x', 'null'); host.link.onNews('x', '{"v":99}'); host.link.onTick('x', new Uint8Array(3)); host.link.onTick('g1', new Uint8Array(2));
  guest.link.onTick('host', new Uint8Array(5)); guest.link.onNews('host', '{"v":1}'); guest.link.onNews('host', '[]');
  run(1); expect(a.planes.filter((p) => !p.bot).length).toBe(2);
  expect(cleanName('  <img src=x> ')).toBe('IMG SRCX'); expect(cleanName(5)).toBe('GOST'); expect(cleanName('')).toBe('GOST');
  expect(cleanCode(' k7-qf ')).toBe('K7QF'); expect(newCode()).toMatch(/^[A-Z0-9]{4}$/);
  const s = new Sim(1); for (let i = 0; i < 8; i++) s.add('AVION', i > 0);
  expect(packSim(s, 1, [], 0, []).length).toBeLessThan(600);
});
