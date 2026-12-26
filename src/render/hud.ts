// The HUD is drawn on its own low-res canvas, so its pixels match the world.
import { MAX_HP, WORLD, tune } from '../sim/config';
import type { Plane, Sim } from '../sim/sim';
import type { GameScene } from './scene';
import { LIVERIES } from './sprites';

const INK = '#0c110f', PAPER = '#ece6cf', DIM = '#b9c0ac';

export class Hud {
  private ctx: CanvasRenderingContext2D;
  private cache = new Map<string, HTMLCanvasElement>();
  private feed: { text: string; color: string; left: number }[] = [];
  private mark = 0;

  constructor(private canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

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

  draw(sim: Sim, me: Plane, view: GameScene, dt: number, playing: boolean) {
    const { canvas, ctx } = this, W = view.width, H = view.height;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W; canvas.height = H;
      canvas.style.width = view.canvas.style.width; canvas.style.height = view.canvas.style.height;
    }
    ctx.clearRect(0, 0, W, H);
    if (!playing) return;

    // Names and arrows for the others.
    for (const p of sim.planes) {
      if (p === me || !p.alive) continue;
      const s = view.project(p.x, p.y), col = LIVERIES[p.id % LIVERIES.length].light;
      if (!s.behind && s.x > 6 && s.x < W - 6 && s.y > 6 && s.y < H - 6) {
        if (p.hp < MAX_HP) {
          const x = Math.round(s.x - 9), y = Math.round(s.y - 26);
          ctx.fillStyle = INK; ctx.fillRect(x - 1, y - 1, 20, 4);
          ctx.fillStyle = col; ctx.fillRect(x, y, Math.round((18 * p.hp) / MAX_HP), 2);
        }
        continue;
      }
      const m = view.project(me.x, me.y);
      let dx = s.x - m.x, dy = s.y - m.y;
      if (s.behind) { dx = -dx; dy = -dy; }
      const cx = W / 2, cy = H / 2, a = Math.atan2(dy, dx), R = Math.min(cx, cy) * 0.8;
      const ax = cx + Math.cos(a) * R, ay = cy + Math.sin(a) * R, near = Math.hypot(p.x - me.x, p.y - me.y) < 420;
      const tri = (r: number, c: string) => {
        ctx.fillStyle = c;
        for (let u = -r; u <= r; u++) for (let v = -r; v <= r; v++) {
          const f = u * Math.cos(a) + v * Math.sin(a), q = Math.abs(-u * Math.sin(a) + v * Math.cos(a));
          if (f > -r * 0.6 && q < (r - f) * 0.55) ctx.fillRect(Math.round(ax + u), Math.round(ay + v), 1, 1);
        }
      };
      tri(near ? 8 : 6, INK); tri(near ? 6 : 4, col);
    }

    // Own state.
    const y = H - 14;
    this.text('AVION', 8, y - 28, DIM); this.bar(56, y - 26, MAX_HP, me.alive ? me.hp / MAX_HP : 0, me.hp <= 2 ? '#e2553d' : '#9dbb62');
    const boost = me.boostLeft > 0 ? me.boostLeft / tune.boostTime : 1 - me.boostWait / tune.boostDelay;
    this.text('BOOST', 8, y - 14, DIM); this.bar(56, y - 12, 10, boost, me.boostLeft > 0 ? '#eafcff' : boost >= 1 ? '#6fc0cf' : '#47707c');
    this.text('TOP', 8, y, DIM); this.bar(56, y + 2, 4, 1 - me.fireWait / tune.fireDelay, '#e8b84f');
    if (me.drifting && me.alive) this.text('DRIFT', W / 2, H - 22, Math.abs(me.slip) > 80 ? '#ffc857' : DIM, 0.5);

    // Score table.
    [...sim.planes].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).forEach((p, i) => {
      const l = LIVERIES[p.id % LIVERIES.length];
      ctx.fillStyle = INK; ctx.fillRect(8, 9 + i * 11, 7, 7);
      ctx.fillStyle = l.main; ctx.fillRect(9, 10 + i * 11, 5, 5);
      this.text(p.name.padEnd(7) + String(p.kills).padStart(2), 19, 6 + i * 11, p === me ? PAPER : DIM);
    });
    this.feed.forEach((f, i) => { f.left -= dt; if (f.left > 0) this.text(f.text, W - 8, 6 + i * 11, f.color, 1); });

    if (!me.alive) this.text('OBOREN! ' + Math.ceil(me.respawn), W / 2, H * 0.4, '#ffc857', 0.5);
    else if (me.x < 0 || me.y < 0 || me.x > WORLD || me.y > WORLD) this.text('VETAR TE VRAĆA', W / 2, H * 0.22, '#ffc857', 0.5);

    if ((this.mark -= dt) > 0) {
      const m = view.project(me.x + Math.sin(me.h) * 60, me.y - Math.cos(me.h) * 60);
      ctx.fillStyle = PAPER;
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let i = 3; i < 6; i++) ctx.fillRect(Math.round(m.x + a * i), Math.round(m.y + b * i), 1, 1);
    }
  }
}
