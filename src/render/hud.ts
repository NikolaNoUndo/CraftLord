// The HUD is drawn on its own low-res canvas, so its pixels match the world.
import { LOW_HP, MAX_HP, PERFECT, ROLL, WEAPON_TIME, WORLD, ZEP, tune, worth } from '../sim/config';
import { type Plane, type Sim, angleTo, wrap } from '../sim/sim';
import { LIVERIES, PICK_COLOR } from './sprites';
import type { View } from './view';

const INK = '#0c110f', PAPER = '#ece6cf', DIM = '#b9c0ac';
export const WEAPONS = { gun: 'TOP', triple: 'TROJKA', rapid: 'RAFAL', rocket: 'RAKETE', heal: 'POPRAVKA' };

export class Hud {
  protected ctx: CanvasRenderingContext2D;
  private cache = new Map<string, HTMLCanvasElement>();
  protected feed: { text: string; color: string; left: number }[] = [];
  protected mark = 0;
  protected pain = 0;
  protected big?: { text: string; color: string; left: number };

  constructor(protected canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

  say(text: string, color: string) { this.feed.unshift({ text, color, left: 4 }); this.feed.length = Math.min(4, this.feed.length); }
  hitMark() { this.mark = 0.15; }
  fontReady() { this.cache.clear(); }

  private glyphs(s: string, color: string) {
    const key = color + s;
    let c = this.cache.get(key);
    if (c) return c;
    if (this.cache.size > 300) this.cache.clear();
    c = document.createElement('canvas');
    c.width = s.length * 8 + 2; c.height = 12;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.font = '8px "Press Start 2P", monospace';
    x.textBaseline = 'alphabetic';
    x.fillStyle = color;
    x.fillText(s, 1, 10);
    const d = x.getImageData(0, 0, c.width, 12), out = x.createImageData(c.width, 12);
    const on = (i: number, j: number) => i >= 0 && j >= 0 && i < c!.width && j < 12 && d.data[(j * c!.width + i) * 4 + 3] > 110;
    for (let j = 0; j < 12; j++) for (let i = 0; i < c.width; i++) {
      const o = (j * c.width + i) * 4;
      if (on(i, j)) { out.data.set(d.data.subarray(o, o + 3), o); out.data[o + 3] = 255; }
      else if (on(i - 1, j) || on(i, j - 1) || on(i - 1, j - 1)) { out.data.set([12, 17, 15, 255], o); }
    }
    x.putImageData(out, 0, 0);
    this.cache.set(key, c);
    return c;
  }
  private text(s: string, x: number, y: number, color = PAPER, align = 0) {
    this.ctx.drawImage(this.glyphs(s, color), Math.round(x - align * s.length * 8), Math.round(y));
  }
  /** A bar made of blocks, like a text-mode progress bar. */
  private bar(x: number, y: number, n: number, v: number, color: string) {
    const c = this.ctx;
    c.fillStyle = INK; c.fillRect(x - 1, y - 1, n * 6 + 1, 8);
    for (let i = 0; i < n; i++) {
      const f = v * n - i;
      c.fillStyle = f >= 1 ? color : '#2b3533';
      c.fillRect(x + i * 6, y, 5, 6);
      if (f > 0 && f < 1) { c.fillStyle = color; for (let a = 0; a < 5; a++) for (let b = 0; b < 6; b++) if ((a + b) % 2 === 0) c.fillRect(x + i * 6 + a, y + b, 1, 1); }
    }
  }

  /** Big words in the middle of the screen: DUPLO!, CEPELIN!... */
  shout(text: string, color: string) { this.big = { text, color, left: 1.5 }; }
  hurt() { this.pain = 0.3; }
  protected pops: { x: number; y: number; text: string; color: string; left: number; rise: number }[] = [];
  /** A number that floats up from a place on the map. */
  pop(x: number, y: number, text: string, color: string) { this.pops.push({ x: x + (Math.random() - 0.5) * 18, y, text, color, left: 0.75, rise: 0 }); }
  reset() { this.feed = []; this.pops = []; this.big = undefined; }
  resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr), px = Math.max(1, Math.round(Math.min(h / 250, w / 330))), c = this.canvas;
    c.width = Math.ceil(w / px); c.height = Math.ceil(h / px);
    c.style.width = (c.width * px) / dpr + 'px'; c.style.height = (c.height * px) / dpr + 'px';
  }

  draw(sim: Sim, me: Plane, view: View, dt: number, playing: boolean) {
    const { canvas, ctx } = this, W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    if (!playing) return;
    const at = (x: number, y: number) => { const s = view.project(x, y); return { x: s.x * W, y: s.y * H, behind: s.behind }; };
    const seen = (s: { x: number; y: number; behind: boolean }) => !s.behind && s.x > 6 && s.x < W - 6 && s.y > 6 && s.y < H - 6;

    if ((this.pain -= dt) > 0) { // red dither round the edge when you are hit
      ctx.fillStyle = '#e2553d';
      for (let r = 0; r < 7; r++) for (let i = r % 2; i < Math.max(W, H); i += 2 + (r >> 1)) { ctx.fillRect(i, r, 1, 1); ctx.fillRect(i, H - 1 - r, 1, 1); ctx.fillRect(r, i, 1, 1); ctx.fillRect(W - 1 - r, i, 1, 1); }
    }

    // Health bars on screen, arrows for whoever is just outside of it.
    const m = at(me.x, me.y), lost: { d: number; s: ReturnType<typeof at>; col: string; r: number }[] = [];
    let aim: Plane | undefined, best = tune.bulletSpeed * tune.bulletLife + 40;
    for (const p of sim.planes) {
      if (p === me || !p.alive) continue;
      const s = at(p.x, p.y), col = LIVERIES[p.id % LIVERIES.length].light, d = Math.hypot(p.x - me.x, p.y - me.y);
      if (!seen(s)) { lost.push({ d, s, col, r: d < 300 ? 6 : 4 }); continue; }
      if (d < best && Math.abs(wrap(angleTo(me, p) - me.h)) < 0.42 && p.shield <= 0) { best = d; aim = p; }
      if (p.hp < MAX_HP) this.gauge(s.x, s.y - 27, 18, p.hp / MAX_HP, col);
    }
    const z = sim.zep;
    if (z.alive) {
      const s = at(z.x, z.y);
      if (seen(s)) this.gauge(s.x, s.y - 44, 50, z.hp / ZEP.hp, '#ffc857'); else lost.push({ d: 0, s, col: '#ffc857', r: 8 });
    }
    for (const l of lost.sort((a, b) => a.d - b.d).slice(0, 4)) {
      let dx = l.s.x - m.x, dy = l.s.y - m.y;
      if (l.s.behind) { dx = -dx; dy = -dy; }
      this.arrow(W / 2, H / 2, Math.atan2(dy, dx), Math.min(W, H) * 0.42, l.r, l.col);
    }
    if (aim && me.alive) { // corners round the plane your bullets will bend to
      const s = at(aim.x, aim.y), x = Math.round(s.x), y = Math.round(s.y), r = 19 - Math.round(Math.abs(Math.sin(sim.left * 6)) * 2);
      ctx.fillStyle = this.mark > 0 ? '#ffffff' : '#ffc857';
      for (const a of [-1, 1]) for (const b of [-1, 1]) { ctx.fillRect(x + a * r - (a > 0 ? 4 : 0), y + b * r, 5, 1); ctx.fillRect(x + a * r, y + b * r - (b > 0 ? 4 : 0), 1, 5); }
    }
    if (aim && me.alive) { // where to shoot so that bullet and plane meet
      const lead = best / (tune.bulletSpeed + Math.hypot(me.vx, me.vy) * 0.5), s = at(aim.x + aim.vx * lead, aim.y + aim.vy * lead), x = Math.round(s.x), y = Math.round(s.y);
      ctx.fillStyle = INK; ctx.fillRect(x - 3, y - 1, 7, 3); ctx.fillRect(x - 1, y - 3, 3, 7);
      ctx.fillStyle = '#ff6a4d'; ctx.fillRect(x - 2, y, 5, 1); ctx.fillRect(x, y - 2, 1, 5);
    }
    if (me.drifting && me.alive) { // drift timer: let go in the gold part
      const w = 38, x = Math.round(m.x - w / 2), y = Math.round(m.y + 24), px = (t: number) => Math.round((Math.min(t, tune.driftMax) / tune.driftMax) * w);
      const good = me.driftTime >= PERFECT.from && me.driftTime <= PERFECT.to;
      ctx.fillStyle = INK; ctx.fillRect(x - 1, y - 1, w + 2, 6);
      ctx.fillStyle = good ? '#fff3c4' : '#c98b2c'; ctx.fillRect(x + px(PERFECT.from), y, px(PERFECT.to) - px(PERFECT.from), 4);
      ctx.fillStyle = '#ece6cf'; ctx.fillRect(x + px(me.driftTime) - 1, y - 2, 2, 8);
    }
    this.mark -= dt;

    // Own state.
    const y = H - 16, low = me.hp < LOW_HP, blink = Math.floor(sim.left * 6) % 2 === 0;
    ctx.fillStyle = '#0c110f99'; ctx.fillRect(4, y - 58, 143, 74);
    this.text('OKRET', 8, y - 42, DIM); this.bar(56, y - 40, 10, 1 - me.rollWait / ROLL.wait, me.rollWait <= 0 ? '#83d3e0' : '#47707c');
    this.text('AVION', 8, y - 56, DIM); this.bar(56, y - 54, 10, me.alive ? me.hp / MAX_HP : 0, low ? '#e2553d' : '#9dbb62');
    this.text(String(Math.ceil(me.alive ? me.hp : 0)), 120, y - 56, low && blink ? '#e2553d' : PAPER);
    const boost = me.boostLeft > 0 ? me.boostLeft / tune.boostTime : 1 - me.boostWait / Math.max(0.01, tune.boostDelay);
    this.text('BOOST', 8, y - 28, DIM); this.bar(56, y - 26, 10, boost, me.boostLeft > 0 ? '#eafcff' : boost >= 1 ? '#6fc0cf' : '#47707c');
    this.text('DRIFT', 8, y - 14, me.tired ? '#e2553d' : DIM); this.bar(56, y - 12, 10, me.stamina, me.tired ? '#a5503f' : me.drifting ? '#ffe9a8' : '#d9a441');
    this.text('TOP', 8, y, me.hot ? '#e2553d' : DIM); this.bar(56, y + 2, 10, me.heat, me.hot ? (blink ? '#ff8a5c' : '#e2553d') : me.heat > 0.65 ? '#e2553d' : '#e8b84f');
    if (me.weapon !== 'gun') { this.text(WEAPONS[me.weapon], 152, y, PICK_COLOR[me.weapon]); this.bar(156 + WEAPONS[me.weapon].length * 8, y + 2, 5, me.weaponLeft / WEAPON_TIME, PICK_COLOR[me.weapon]); }
    if (me.alive && me.hot) this.text('PREGREJANO, PUSTI OKIDAČ', W / 2, H * 0.68, blink ? '#ff8a5c' : '#e2553d', 0.5);
    else if (me.alive && me.tired && me.input.drift) this.text('DRIFT PRAZAN, PUSTI SHIFT', W / 2, H * 0.68, '#d9a441', 0.5);

    // Clock and leaderboard.
    const t = Math.ceil(sim.left), late = t <= 20 && t % 2 === 0;
    this.text(Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'), W / 2, 6, late ? '#e2553d' : PAPER, 0.5);
    if (me.run > 0) this.text('x' + worth(me.run).toFixed(2), W / 2, 18, '#ffc857', 0.5);
    const order = ranking(sim), rows = H < 230 ? 4 : 8;
    let row = 0;
    ctx.fillStyle = '#0c110f99'; ctx.fillRect(4, 4, 131, rows * 11 + 4);
    order.forEach((p, i) => { // everybody, or on small screens the best and you
      if (i >= rows - 1 && p !== me && rows < 8) return;
      const l = LIVERIES[p.id % LIVERIES.length], q = 9 + row++ * 11;
      ctx.fillStyle = INK; ctx.fillRect(8, q, 7, 7);
      ctx.fillStyle = l.main; ctx.fillRect(9, q + 1, 5, 5);
      this.text((i + 1) + ' ' + p.name.padEnd(8) + String(p.score).padStart(4), 19, q - 3, p === me ? '#ffc857' : DIM);
    });
    for (const n of this.pops) { // damage numbers float up from the plane that was hit
      n.left -= dt; n.rise += dt * 34;
      const s = at(n.x, n.y);
      if (n.left > 0 && !s.behind) this.text(n.text, s.x, s.y - 24 - n.rise, n.color, 0.5);
    }
    this.pops = this.pops.filter((n) => n.left > 0);
    this.feed.forEach((f, i) => { f.left -= dt; if (f.left > 0) this.text(f.text, W - 8, 6 + i * 11, f.color, 1); });

    if (!me.alive) this.text('OBOREN! ' + Math.max(1, Math.ceil(me.respawn)), W / 2, H * 0.4, '#ffc857', 0.5);
    else if (me.x < 0 || me.y < 0 || me.x > WORLD || me.y > WORLD) this.text('VETAR TE VRAĆA', W / 2, H * 0.3, '#ffc857', 0.5);
    if (this.big && (this.big.left -= dt) > 0) {
      const g = this.glyphs(this.big.text, this.big.color), pop = this.big.left > 1.4 ? 3 : 2;
      ctx.drawImage(g, Math.round(W / 2 - (g.width * pop) / 2), Math.round(H * 0.2 - 6 * pop), g.width * pop, g.height * pop);
    }
  }

  private gauge(x: number, y: number, w: number, v: number, col: string) {
    const c = this.ctx; x = Math.round(x - w / 2); y = Math.round(y);
    c.fillStyle = INK; c.fillRect(x - 1, y - 1, w + 2, 4);
    c.fillStyle = col; c.fillRect(x, y, Math.max(1, Math.round(w * v)), 2);
  }
  private arrow(cx: number, cy: number, a: number, R: number, size: number, col: string) {
    const ax = cx + Math.cos(a) * R, ay = cy + Math.sin(a) * R;
    for (const [r, c] of [[size + 2, INK], [size, col]] as [number, string][]) {
      this.ctx.fillStyle = c;
      for (let u = -r; u <= r; u++) for (let v = -r; v <= r; v++) {
        const f = u * Math.cos(a) + v * Math.sin(a), q = Math.abs(-u * Math.sin(a) + v * Math.cos(a));
        if (f > -r * 0.6 && q < (r - f) * 0.55) this.ctx.fillRect(Math.round(ax + u), Math.round(ay + v), 1, 1);
      }
    }
  }
}

export const ranking = (sim: Sim) => [...sim.planes].sort((a, b) => b.score - a.score || a.deaths - b.deaths);
