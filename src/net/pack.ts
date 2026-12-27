// Turns the state of a match into a few hundred bytes and back.
import { MAX_HP } from '../sim/config';
import { type GameEvent, type Input, PICKUPS, type Plane, type Sim, type Weapon } from '../sim/sim';

class Writer {
  private v = new DataView(new ArrayBuffer(4096)); private n = 0;
  u8(x: number) { this.v.setUint8(this.n++, Math.max(0, Math.min(255, Math.round(x)))); }
  i8(x: number) { this.v.setInt8(this.n++, Math.max(-128, Math.min(127, Math.round(x)))); }
  u16(x: number) { this.v.setUint16(this.n, Math.max(0, Math.min(65535, Math.round(x)))); this.n += 2; }
  i16(x: number) { this.v.setInt16(this.n, Math.max(-32768, Math.min(32767, Math.round(x)))); this.n += 2; }
  u32(x: number) { this.v.setUint32(this.n, x >>> 0); this.n += 4; }
  done() { return new Uint8Array(this.v.buffer, 0, this.n).slice(); }
}
class Reader {
  private v: DataView; private n = 0;
  constructor(b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { return this.v.getUint8(this.n++); }
  i8() { return this.v.getInt8(this.n++); }
  u16() { this.n += 2; return this.v.getUint16(this.n - 2); }
  i16() { this.n += 2; return this.v.getInt16(this.n - 2); }
  u32() { this.n += 4; return this.v.getUint32(this.n - 4); }
  more() { return this.n < this.v.byteLength; }
}

// ---- keys: one byte for every step of the game -------------------------------
export const packInput = (i: Input) => (Math.sign(i.turn) + 1) | ((Math.sign(i.thrust) + 1) << 2) | (i.drift ? 16 : 0) | (i.boost ? 32 : 0) | (i.fire ? 64 : 0) | (i.roll ? 128 : 0);
export function openInput(b: number, i: Input) {
  i.turn = Math.min(2, b & 3) - 1; i.thrust = Math.min(2, (b >> 2) & 3) - 1;
  i.drift = (b & 16) > 0; i.boost = (b & 32) > 0; i.fire = (b & 64) > 0; i.roll = (b & 128) > 0;
}
/** The last keys again and again, so that a lost packet does no harm. */
export function packKeys(last: number, keys: number[], told: number) {
  const w = new Writer(); w.u32(last); w.u32(told + 1);
  // People hold keys for a while: the same key many times in a row is two bytes.
  for (let i = 0; i < keys.length;) { let n = 1; while (keys[i + n] === keys[i]) n++; w.u8(keys[i]); w.u8(n); i += n; }
  return w.done();
}
/** `told`: the newest event that this guest has heard of. */
export function openKeys(b: Uint8Array) {
  const r = new Reader(b), last = r.u32(), told = r.u32() - 1, keys: number[] = [];
  while (r.more()) { const k = r.u8(), n = r.u8(); if (keys.length + n > 120) throw new Error('bad keys'); for (let i = 0; i < n; i++) keys.push(k); }
  return { last, keys, told };
}

// ---- the match -----------------------------------------------------------------
const WEAPON: Weapon[] = ['gun', 'triple', 'rapid', 'rocket'];
/** What only the host can know. Shots, boosts and drifts a guest works out by itself. */
export const TOLD = ['hit', 'ram', 'kill', 'dodge', 'pickup', 'blast', 'zepIn', 'zepHit', 'zepDown', 'zepShot', 'shaken'] as const;
export type Told = Extract<GameEvent, { type: (typeof TOLD)[number] }>;
export const isTold = (e: GameEvent): e is Told => (TOLD as readonly string[]).includes(e.type);
// Short timers: [field, steps per second, its usual value]. 255 steps at most. Most of
// them rest most of the time, and then they cost only one bit.
const TIMERS = [['shield', 100, 0], ['boostLeft', 100, 0], ['boostWait', 40, 0], ['fireWait', 100, 0], ['driftTime', 60, 0], ['stamina', 255, 255], ['hold', 255, 0], ['lockWait', 200, 0], ['heat', 255, 0], ['kick', 255, 0], ['weaponLeft', 25, 0], ['power', 16, 0], ['roll', 255, 0], ['rollWait', 80, 0], ['respawn', 25, 0]] as const;
const EVENTS = 60; // at most this many in one packet

export interface Shot { tick: number; acks: number[]; first: number; events: Told[] }

/** `whole`: also the slow things (scores, crates), which not every packet needs. */
export function packSim(s: Sim, tick: number, acks: number[], first: number, events: Told[], whole = true) {
  const w = new Writer(), z = s.zep, some = events.slice(0, EVENTS);
  w.u32(tick); w.u16(s.left * 200); w.u8((s.over ? 1 : 0) | (whole ? 2 : 0) | (z.alive ? 4 : 0)); w.u8(s.planes.length);
  for (const p of s.planes) {
    const i = p.input;
    w.u8((p.alive ? 1 : 0) | (p.drifting ? 2 : 0) | (p.tired ? 4 : 0) | (p.hot ? 8 : 0) | (p.gun > 0 ? 16 : 0) | (p.rollDir > 0 ? 32 : 0) | (WEAPON.indexOf(p.weapon) << 6));
    w.u8((i.drift ? 1 : 0) | (i.boost ? 2 : 0) | (i.fire ? 4 : 0) | (i.roll ? 8 : 0) | (p.bot ? 16 : 0));
    if (!p.bot) w.u32(acks[p.id] ?? 0);
    const v = TIMERS.map(([k, q]) => Math.max(0, Math.min(255, Math.round(p[k] * q))));
    w.u16(v.reduce((m, x, n) => m | (x === TIMERS[n][2] ? 0 : 1 << n), 0));
    v.forEach((x, n) => { if (x !== TIMERS[n][2]) w.u8(x); });
    w.i16(p.x * 10); w.i16(p.y * 10);
    if (!p.alive) continue;
    w.i16(p.vx * 40); w.i16(p.vy * 40); w.i16(p.h * 10000); w.i16(p.spin * 2000);
    w.u8((p.hp / MAX_HP) * 250); w.i8(p.lock); w.i8(i.turn * 100); w.i8(i.thrust * 100);
  }
  if (z.alive) { w.i16(z.x * 10); w.i16(z.y * 10); w.i16(z.h * 10000); w.u16(z.hp * 10); }
  if (whole) {
    for (const p of s.planes) { w.u16(p.score); w.u8(p.kills); w.u8(p.deaths); w.u8(p.run); w.u8(p.streak); w.u16(p.dealt); }
    w.u8(s.pickups.length);
    for (const c of s.pickups) { w.u16(c.id & 65535); w.u8(PICKUPS.indexOf(c.kind)); w.i16(c.x * 10); w.i16(c.y * 10); w.u8(c.life * 15); }
  }
  w.u8(some.length); if (some.length) w.u32(first);
  for (const e of some) {
    const a = e as Partial<{ id: number; by: number; x: number; y: number; h: number; amount: number; tail: boolean; kind: (typeof PICKUPS)[number] }>;
    w.u8(TOLD.indexOf(e.type)); w.i8(a.id ?? -1); w.i8(a.by ?? -1); w.i16((a.x ?? 0) * 10); w.i16((a.y ?? 0) * 10);
    w.i16(a.h !== undefined ? a.h * 5000 : a.kind ? PICKUPS.indexOf(a.kind) : (a.amount ?? 0) * (a.tail ? -1 : 1));
  }
  return w.done();
}

/** Puts a received state into the guest's copy. Throws if the bytes make no sense. */
export function openSim(b: Uint8Array, s: Sim, newer: (tick: number) => boolean): Shot | undefined {
  const r = new Reader(b), tick = r.u32(), acks: number[] = [], z = s.zep, was = z.alive;
  if (!newer(tick)) return;
  s.left = r.u16() / 200;
  const flags = r.u8(); s.over = (flags & 1) > 0; z.alive = (flags & 4) > 0;
  if (r.u8() !== s.planes.length) throw new Error('another version of the game');
  for (const p of s.planes) {
    const f = r.u8(), k = r.u8(), i = p.input;
    p.alive = (f & 1) > 0; p.drifting = (f & 2) > 0; p.tired = (f & 4) > 0; p.hot = (f & 8) > 0; p.gun = f & 16 ? 1 : -1; p.rollDir = f & 32 ? 1 : -1; p.weapon = WEAPON[f >> 6];
    i.drift = (k & 1) > 0; i.boost = (k & 2) > 0; i.fire = (k & 4) > 0; i.roll = (k & 8) > 0; p.bot = (k & 16) > 0;
    acks.push(p.bot ? 0 : r.u32());
    const set = r.u16();
    TIMERS.forEach(([t, q, usual], n) => { p[t] = (set & (1 << n) ? r.u8() : usual) / q; });
    p.x = r.i16() / 10; p.y = r.i16() / 10;
    if (p.alive) {
      p.vx = r.i16() / 40; p.vy = r.i16() / 40; p.h = r.i16() / 10000; p.spin = r.i16() / 2000;
      p.hp = Math.round((r.u8() / 250) * MAX_HP); p.lock = Math.min(s.planes.length - 1, r.i8()); i.turn = r.i8() / 100; i.thrust = r.i8() / 100;
    } else { p.hp = 0; p.lock = -1; }
    p.px = p.x; p.py = p.y; p.ph = p.h;
  }
  if (z.alive) { z.x = r.i16() / 10; z.y = r.i16() / 10; z.h = r.i16() / 10000; z.hp = r.u16() / 10; if (!was) { z.px = z.x; z.py = z.y; } }
  if (flags & 2) {
    for (const p of s.planes) { p.score = r.u16(); p.kills = r.u8(); p.deaths = r.u8(); p.run = r.u8(); p.streak = r.u8(); p.dealt = r.u16(); }
    s.pickups = Array.from({ length: r.u8() }, () => ({ id: r.u16(), kind: PICKUPS[r.u8() & 3], x: r.i16() / 10, y: r.i16() / 10, life: r.u8() / 15 }));
  }
  const n = s.planes.length, events: Told[] = [], count = r.u8(), first = count ? r.u32() : 0;
  for (let c = count; c > 0; c--) {
    const type = TOLD[r.u8()], id = r.i8(), by = r.i8(), x = r.i16() / 10, y = r.i16() / 10, v = r.i16();
    if (!type || id >= n || by >= n) throw new Error('bad event');
    events.push({ type, id, by, x, y, h: v / 5000, amount: Math.abs(v), tail: v < 0, kind: PICKUPS[v & 3] } as unknown as Told);
  }
  return { tick, acks, first, events };
}
export type { Plane };
