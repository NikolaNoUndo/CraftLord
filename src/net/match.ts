// A match with friends. The host's computer runs the real match. Every guest runs a copy
// of it a moment ahead: their own keys work at once, and whenever the host's state
// arrives, the copy goes back to it and flies the newest keys again.
import { type Tune, tune } from '../sim/config';
import { type GameEvent, type Plane, type Sim, idle, wrap } from '../sim/sim';
import type { Link } from './link';
import { type Told, isTold, openInput, openKeys, openSim, packInput, packKeys, packSim } from './pack';

export type Phase = 'lobby' | 'play' | 'end';
interface News { v: number; phase: Phase; match: number; names: string[]; seats: Record<string, number>; tune: Tune }
export const VERSION = 2;
const EVERY = 3; //   steps between two packets: 20 a second
const OLD = 240; //   steps until an event is given up, even if somebody has not heard of it
const SILENT = 9; //  seconds without a word until somebody counts as gone

/** A name from another computer: short, plain, never empty. */
export const cleanName = (s: unknown) => (typeof s === 'string' ? s.normalize('NFC').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().toUpperCase().slice(0, 8) : '') || 'GOST';

/** need: how many steps of keys wait before they are used. Grows on an uneven line. */
interface Guest { seat: number; queue: Map<number, number>; done: number; newest: number; heard: number; dry: boolean; need: number; calm: number; told: number }

export class Host {
  phase: Phase = 'lobby';
  private match = 0; private n = 0; private guests = new Map<string, Guest>(); private told: { at: number; e: Told }[] = []; private first = 0; private sent = 0;
  /** Who joined or left: the list changed. */
  onChange: () => void = () => {};
  constructor(readonly link: Link, private sim: Sim, private botNames: string[]) {
    link.onNews = (from, text) => this.hello(from, text);
    link.onTick = (from, b) => this.keys(from, b);
    link.onLeave = (from) => this.leave(from);
    this.tell();
  }
  get people() { return this.sim.planes.filter((p) => !p.bot); }
  start() { this.match++; this.phase = 'play'; this.tell(); }
  end() { this.phase = 'end'; this.tell(); }
  tell() {
    const seats: News['seats'] = {}; for (const [id, g] of this.guests) seats[id] = g.seat;
    this.link.news(JSON.stringify({ v: VERSION, phase: this.phase, match: this.match, names: this.sim.planes.map((p) => p.name), seats, tune } satisfies News));
  }
  private hello(from: string, text: string) {
    let m: { v?: number; name?: unknown }; try { m = JSON.parse(text); } catch { return; }
    if (m?.v !== VERSION) return;
    let g = this.guests.get(from);
    if (!g) {
      const p = this.sim.planes.find((q) => q.bot);
      if (!p || this.guests.size > 6) return;
      this.guests.set(from, (g = { seat: p.id, queue: new Map(), done: 0, newest: 0, heard: 0, dry: true, need: 3, calm: 0, told: this.first + this.told.length - 1 }));
      // A person takes over a bot's plane and starts fresh.
      Object.assign(p, { bot: false, far: true, score: 0, kills: 0, deaths: 0, dealt: 0, streak: 0, run: 0, input: idle() });
      this.sim.spawn(p);
    }
    const p = this.sim.planes[g.seat], want = cleanName(m.name); let name = want;
    for (let k = 2; this.sim.planes.some((q) => q !== p && q.name === name); k++) name = want.slice(0, 7) + k;
    p.name = name;
    this.tell(); this.onChange();
  }
  private leave(from: string) {
    const g = this.guests.get(from); if (!g) return;
    this.guests.delete(from);
    const p = this.sim.planes[g.seat]; p.bot = true; p.far = false; p.name = this.botNames[g.seat]; Object.assign(p.input, idle());
    this.tell(); this.onChange();
  }
  private keys(from: string, b: Uint8Array) {
    const g = this.guests.get(from); if (!g) return;
    let k; try { k = openKeys(b); } catch { return; }
    g.heard = 0; g.told = Math.max(g.told, Math.min(k.told, this.first + this.told.length - 1));
    if (g.done === 0 || k.last > g.newest + 600) { g.queue.clear(); g.done = Math.max(0, k.last - 2); }
    k.keys.forEach((key, i) => { const at = k.last - k.keys.length + 1 + i; if (at > g.done && at <= k.last) g.queue.set(at, key); });
    g.newest = Math.max(g.newest, k.last);
  }
  /** Before every step: the guests' keys go into their planes. */
  before(dt: number) {
    for (const [id, g] of [...this.guests]) {
      if ((g.heard += dt) > SILENT) { this.leave(id); continue; }
      const input = this.sim.planes[g.seat].input;
      // Ran dry: wait until some are here again. If that keeps happening the line is
      // uneven, so wait for more; on a calm line wait for less, which means less delay.
      if (!g.queue.size) { if (!g.dry) { g.need = Math.min(12, g.need + 2); g.calm = 0; } g.dry = true; continue; }
      if (g.dry && g.queue.size < g.need) continue;
      if ((g.calm += dt) > 6) { g.calm = 0; g.need = Math.max(2, g.need - 1); }
      g.dry = false;
      let press = 0;
      do {
        const at = Math.min(...g.queue.keys()), key = g.queue.get(at)!; g.queue.delete(at); g.done = at;
        openInput(key, input); press |= key & 160; // a short tap on boost or roll must not get lost
      } while (g.queue.size > g.need + 4);
      if (press & 32) input.boost = true;
      if (press & 128) input.roll = true;
    }
  }
  /** After every step: collects what the guests must hear about. */
  after() {
    this.n++;
    for (const e of this.sim.events) if (isTold(e)) this.told.push({ at: this.n, e });
    // Everybody has heard of it, or it is too old to matter.
    const heard = Math.min(...[...this.guests.values()].map((g) => g.told));
    while (this.told.length && (this.first <= heard || this.n - this.told[0].at > OLD)) { this.told.shift(); this.first++; }
  }
  /** Once per picture: sends the newest state, but not more often than needed. */
  send() {
    if (!this.guests.size || this.n - this.sent < EVERY) return;
    const acks: number[] = []; for (const g of this.guests.values()) acks[g.seat] = g.done;
    this.link.tick(packSim(this.sim, this.n, acks, this.first, this.told.map((t) => t.e), Math.floor(this.n / 15) !== Math.floor(this.sent / 15)));
    this.sent = this.n;
  }
  poll() { this.link.poll(); }
  close() { for (const id of [...this.guests.keys()]) this.leave(id); this.link.close(); }
}

export class Client {
  phase: Phase = 'lobby';
  seat = -1;
  match = 0;
  private n = 0; private keys: number[] = []; private tick = -1; private told = -1; private heard = 0;
  private off: { x: number; y: number; h: number }[]; private fresh: Told[] = []; private own = { ...tune }; private quiet = 0; private sent = 0;
  onChange: () => void = () => {};
  onStart: () => void = () => {};
  onEnd: () => void = () => {};
  /** The host is gone, or plays another version. */
  onLost: (why: string) => void = () => {};
  constructor(readonly link: Link, private sim: Sim, name: string) {
    this.off = sim.planes.map(() => ({ x: 0, y: 0, h: 0 }));
    link.onNews = (_, text) => this.news(text);
    link.onTick = (_, b) => this.state(b);
    link.onLeave = () => this.onLost('Domaćin je izašao iz partije.');
    link.onLost = () => this.onLost('Veza sa domaćinom je prekinuta.');
    link.news(JSON.stringify({ v: VERSION, name }));
  }
  get me(): Plane | undefined { return this.sim.planes[this.seat]; }
  get people() { return this.sim.planes.filter((p) => !p.bot); }
  private news(text: string) {
    let m: News; try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.v !== VERSION) { this.onLost('Domaćin ima drugu verziju igre. Osvežite obe stranice.'); return; }
    this.heard = 0;
    const seat = m.seats?.[this.link.id];
    if (!Number.isInteger(seat) || !this.sim.planes[seat]) return; // not our turn yet, or full
    if (this.seat < 0) this.sim.copy = true;
    this.seat = seat;
    const seated = new Set([0, ...Object.values(m.seats)]);
    this.sim.planes.forEach((p, i) => { p.name = cleanName(m.names?.[i]); p.bot = !seated.has(i); });
    // Everybody flies with the host's numbers.
    for (const k of Object.keys(tune) as (keyof Tune)[]) if (Number.isFinite(m.tune?.[k])) tune[k] = Math.max(0.01, m.tune[k]);
    const was = this.phase, old = this.match;
    this.phase = m.phase === 'play' || m.phase === 'end' ? m.phase : 'lobby'; this.match = m.match | 0;
    if (this.phase === 'play' && (was !== 'play' || old !== this.match)) { this.sim.bullets = []; this.fresh = []; this.quiet = this.told; this.onStart(); }
    else if (this.phase === 'end' && was === 'play') this.onEnd();
    this.onChange();
  }
  private state(b: Uint8Array) {
    if (this.seat < 0) return;
    const s = this.sim, was = s.planes.map((p, i) => ({ x: p.x + this.off[i].x, y: p.y + this.off[i].y, h: p.h + this.off[i].h, alive: p.alive }));
    let r; try { r = openSim(b, s, (t) => t > this.tick); } catch { return; }
    if (!r) return;
    const jump = this.tick < 0; this.tick = r.tick; this.heard = 0;
    // Fly again what the host has not seen yet.
    const me = s.planes[this.seat], ack = r.acks[this.seat], todo = this.keys.slice(Math.max(0, this.keys.length - Math.max(0, this.n - ack)));
    todo.forEach((k, i) => {
      openInput(k, me.input);
      // Nobody knows what the others do next: the longer the guess, the straighter they fly.
      if (i > 9) for (const p of s.planes) if (p !== me) p.input.turn *= 0.9;
      s.replay();
    });
    s.planes.forEach((p, i) => {
      const o = this.off[i], w = was[i];
      Object.assign(o, { x: w.x - p.x, y: w.y - p.y, h: wrap(w.h - p.h) });
      if (jump || !w.alive || Math.hypot(o.x, o.y) > 130) o.x = o.y = o.h = 0;
    });
    r.events.forEach((e, i) => { const at = r.first + i; if (at > this.told) { this.told = at; if (!jump && at > this.quiet) this.fresh.push(e); } });
  }
  /** One step of the copy. The keys of this step are already in the plane's input. */
  step() {
    const s = this.sim, me = s.planes[this.seat];
    this.keys.push(packInput(me.input)); if (this.keys.length > 60) this.keys.shift();
    this.n++;
    openInput(this.keys[this.keys.length - 1], me.input);
    const from = s.events.length;
    s.step();
    // Shots and engine sounds come from here, hits and kills only from the host.
    const local = s.events.splice(from).filter((e: GameEvent) => !isTold(e) && e.type !== 'spawn' && e.type !== 'end');
    for (const e of this.fresh) if (e.type === 'zepShot') s.zepBullet(e.x, e.y, e.h);
    s.events.push(...local, ...this.fresh); this.fresh = [];
  }
  /** Once per picture: the newest keys go to the host. */
  send() {
    if (this.seat < 0 || this.n - this.sent < EVERY) return;
    this.sent = this.n;
    this.link.tick(packKeys(this.n, this.keys.slice(-36), this.told));
  }
  poll(dt: number) {
    this.link.poll();
    if (this.seat >= 0 && (this.heard += dt) > SILENT) this.onLost('Domaćin se ne javlja.');
    const k = Math.exp(-9 * dt); for (const o of this.off) { o.x *= k; o.y *= k; o.h *= k; }
  }
  /** Corrections are not shown as jumps: planes are drawn where they were and slide into place. */
  shown(draw: () => void) {
    const move = (k: number) => this.sim.planes.forEach((p, i) => { const o = this.off[i]; p.x += o.x * k; p.px += o.x * k; p.y += o.y * k; p.py += o.y * k; p.h += o.h * k; p.ph += o.h * k; });
    move(1); draw(); move(-1);
  }
  close() { this.link.close(); Object.assign(tune, this.own); this.sim.copy = false; }
}
