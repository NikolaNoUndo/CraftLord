// The HUD for the HD view: same information, drawn smooth at full resolution.
import { LOW_HP, MAX_HP, PERFECT, ROLL, WEAPON_TIME, WORLD, ZEP, tune, worth } from '../../sim/config';
import { type Plane, type Sim, angleTo, wrap } from '../../sim/sim';
import { Hud, WEAPONS, ranking } from '../hud';
import { PICK_COLOR } from '../sprites';
import type { View } from '../view';
import { COATS } from './models';

const PAPER = '#fffaf0', SOFT = 'rgba(255,250,240,.72)', GLASS = 'rgba(16,24,38,.58)', GOLD = '#ffc94d', RED = '#ff5a45', BLUE = '#7fdcf5';

export class HudHd extends Hud {
  private u = 1;
  private hp = 1;
  private danger = 0;
  resize(w: number, h: number, dpr: number) {
    const c = this.canvas;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c.style.width = w + 'px'; c.style.height = h + 'px';
    this.u = dpr * Math.min(1.5, Math.max(0.62, Math.min(h / 820, w / 1150)));
  }
  private word(s: string, x: number, y: number, size: number, color = PAPER, align: CanvasTextAlign = 'left', weight = 600) {
    const c = this.ctx;
    c.font = `${weight} ${size * this.u}px "Barlow Condensed", sans-serif`;
    c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color;
    c.fillText(s, x, y);
  }
  private outlined(s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center') {
    const c = this.ctx;
    c.font = `700 ${size * this.u}px "Barlow Condensed", sans-serif`;
    c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.strokeStyle = 'rgba(16,24,38,.78)'; c.lineWidth = size * this.u * 0.2; c.strokeText(s, x, y);
    c.fillStyle = color; c.fillText(s, x, y);
  }
  private box(x: number, y: number, w: number, h: number, r: number, fill: string) { const c = this.ctx; c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2)); c.fill(); }
  private meter(x: number, y: number, w: number, h: number, v: number, color: string) {
    this.box(x, y, w, h, h, 'rgba(255,255,255,.16)');
    if (v > 0.01) this.box(x, y, Math.max(h, w * Math.min(1, v)), h, h, color);
  }

  draw(sim: Sim, me: Plane, view: View, dt: number, playing: boolean) {
    const { ctx: c, u } = this, W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    if (!playing) return;
    const at = (x: number, y: number) => { const s = view.project(x, y); return { x: s.x * W, y: s.y * H, behind: s.behind }; };
    const seen = (s: { x: number; y: number; behind: boolean }) => !s.behind && s.x > 10 && s.x < W - 10 && s.y > 10 && s.y < H - 10;
    const low = me.alive && me.hp < LOW_HP;
    this.pain -= dt; this.danger += ((low ? 0.5 + 0.2 * Math.sin(sim.left * 7) : 0) - this.danger) * Math.min(1, dt * 6);
    const hurt = Math.max(this.danger, this.pain > 0 ? this.pain * 3 : 0);
    if (hurt > 0.01) { const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.hypot(W, H) * 0.55); g.addColorStop(0, 'rgba(255,50,30,0)'); g.addColorStop(1, `rgba(255,50,30,${Math.min(0.75, hurt)})`); c.fillStyle = g; c.fillRect(0, 0, W, H); }

    // Others: health above, arrows for who is out of sight, a frame for the target.
    const m = at(me.x, me.y), lost: { d: number; s: ReturnType<typeof at>; col: string; r: number }[] = [];
    let aim: Plane | undefined, best = tune.bulletSpeed * tune.bulletLife + 40;
    for (const p of sim.planes) {
      if (p === me || !p.alive) continue;
      const s = at(p.x, p.y), col = COATS[p.id % COATS.length], d = Math.hypot(p.x - me.x, p.y - me.y);
      if (!seen(s)) { lost.push({ d, s, col: col.main, r: d < 300 ? 13 : 9 }); continue; }
      if (d < best && Math.abs(wrap(angleTo(me, p) - me.h)) < 0.42 && p.shield <= 0) { best = d; aim = p; }
      if (d < 700) {
        this.outlined(p.name, s.x, s.y - 56 * u, 14, 'rgba(255,250,240,.92)');
        this.box(s.x - 25 * u, s.y - 45 * u, 50 * u, 6 * u, 3 * u, 'rgba(16,24,38,.7)');
        this.box(s.x - 24 * u, s.y - 44 * u, Math.max(4, 48 * u * (p.hp / MAX_HP)), 4 * u, 2 * u, p.hp < LOW_HP ? RED : col.main);
      }
    }
    const z = sim.zep;
    if (z.alive) {
      const s = at(z.x, z.y);
      if (seen(s)) { this.box(s.x - 71 * u, s.y - 96 * u, 142 * u, 9 * u, 5 * u, 'rgba(16,24,38,.7)'); this.box(s.x - 69 * u, s.y - 94 * u, Math.max(5, 138 * u * (z.hp / ZEP.hp)), 5 * u, 3 * u, GOLD); }
      else lost.push({ d: 0, s, col: GOLD, r: 16 });
    }
    for (const l of lost.sort((a, b) => a.d - b.d).slice(0, 4)) {
      let dx = l.s.x - m.x, dy = l.s.y - m.y;
      if (l.s.behind) { dx = -dx; dy = -dy; }
      const a = Math.atan2(dy, dx), R = Math.min(W, H) * 0.42, r = l.r * u;
      c.save(); c.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R); c.rotate(a);
      c.beginPath(); c.moveTo(r, 0); c.lineTo(-r * 0.75, r * 0.8); c.lineTo(-r * 0.35, 0); c.lineTo(-r * 0.75, -r * 0.8); c.closePath();
      c.lineJoin = 'round'; c.lineWidth = 4 * u; c.strokeStyle = 'rgba(16,24,38,.75)'; c.stroke(); c.fillStyle = l.col; c.fill(); c.lineWidth = 1.4 * u; c.strokeStyle = 'rgba(255,255,255,.85)'; c.stroke();
      c.restore();
    }
    if (aim && me.alive) {
      const s = at(aim.x, aim.y), r = (38 + Math.abs(Math.sin(sim.left * 5)) * 3) * u, k = 11 * u;
      c.strokeStyle = this.mark > 0 ? '#ffffff' : GOLD; c.lineWidth = 2.6 * u; c.lineCap = c.lineJoin = 'round';
      for (const a of [-1, 1]) for (const b of [-1, 1]) { c.beginPath(); c.moveTo(s.x + a * r, s.y + b * (r - k)); c.quadraticCurveTo(s.x + a * r, s.y + b * r, s.x + a * (r - k), s.y + b * r); c.stroke(); }
      const lead = best / (tune.bulletSpeed + Math.hypot(me.vx, me.vy) * 0.5), q = at(aim.x + aim.vx * lead, aim.y + aim.vy * lead);
      for (const [w, col] of [[5.5, 'rgba(16,24,38,.7)'], [2.6, RED]] as [number, string][]) { c.strokeStyle = col; c.lineWidth = w * u; c.beginPath(); c.arc(q.x, q.y, 9 * u, 0, 7); c.stroke(); c.beginPath(); c.arc(q.x, q.y, 1.4 * u, 0, 7); c.stroke(); }
    }
    this.mark -= dt;
    if (me.drifting && me.alive) { // drift ring: let go while the pointer is in the gold part
      const r = 62 * u, a0 = Math.PI * 0.2, span = Math.PI * 0.6, ang = (t: number) => a0 + span * (1 - Math.min(1, t / tune.driftMax)), good = me.driftTime >= PERFECT.from && me.driftTime <= PERFECT.to;
      c.lineCap = 'round'; c.lineWidth = 9 * u; c.strokeStyle = GLASS; c.beginPath(); c.arc(m.x, m.y, r, a0, a0 + span); c.stroke();
      c.lineCap = 'butt'; c.strokeStyle = good ? '#fff6cf' : '#f0a92e'; c.beginPath(); c.arc(m.x, m.y, r, ang(PERFECT.to), ang(PERFECT.from)); c.stroke();
      const a = ang(me.driftTime); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r, 7 * u, 0, 7); c.fill();
    }

    // Own state, bottom left.
    const pad = 18 * u, bw = 262 * u, bh = 148 * u, x = pad, y = H - pad - bh, blink = Math.floor(sim.left * 6) % 2 === 0;
    this.box(x, y, bw, bh, 16 * u, GLASS);
    this.hp += ((me.alive ? me.hp / MAX_HP : 0) - this.hp) * Math.min(1, dt * 10);
    this.word(String(Math.ceil(me.alive ? me.hp : 0)), x + 16 * u, y + 27 * u, 36, low && blink ? RED : PAPER, 'left', 700);
    this.meter(x + 74 * u, y + 20 * u, bw - 90 * u, 14 * u, this.hp, low ? RED : '#8fd35c');
    const boost = me.boostLeft > 0 ? me.boostLeft / tune.boostTime : 1 - me.boostWait / Math.max(0.01, tune.boostDelay);
    const gun = me.hot ? 'Pregrejano' : 'Top';
    const rows: [string, number, string][] = [
      ['Boost', boost, me.boostLeft > 0 ? '#ffffff' : boost >= 1 ? BLUE : 'rgba(127,220,245,.5)'],
      ['Drift', me.stamina, me.tired ? RED : GOLD], ['Okret', 1 - me.rollWait / ROLL.wait, me.rollWait <= 0 ? '#c9a6ff' : 'rgba(201,166,255,.5)'],
      [gun, me.heat, me.hot ? (blink ? '#ffb09f' : RED) : me.heat > 0.65 ? RED : '#ffb347'],
    ];
    rows.forEach(([name, v, col], i) => { const q = y + (60 + i * 22) * u; this.word(name, x + 16 * u, q, 17, me.hot && i === 3 ? RED : SOFT); this.meter(x + 92 * u, q - 4 * u, bw - 108 * u, 8 * u, v, col); });
    if (me.weapon !== 'gun') { const q = y - 44 * u; this.box(x, q, bw, 34 * u, 12 * u, GLASS); this.word(WEAPONS[me.weapon], x + 16 * u, q + 18 * u, 20, PICK_COLOR[me.weapon], 'left', 700); this.meter(x + 104 * u, q + 13 * u, bw - 120 * u, 8 * u, me.weaponLeft / WEAPON_TIME, PICK_COLOR[me.weapon]); }

    // Clock and multiplier.
    const t = Math.ceil(sim.left), late = t <= 20;
    this.box(W / 2 - 58 * u, pad, 116 * u, 48 * u, 16 * u, GLASS);
    this.word(Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'), W / 2, pad + 26 * u, 36, late && t % 2 === 0 ? RED : PAPER, 'center', 700);
    if (me.run > 0) this.outlined('x' + worth(me.run).toFixed(2).replace('.', ','), W / 2, pad + 70 * u, 28, GOLD);

    // Leaderboard.
    const order = ranking(sim), n = H / u < 620 ? 4 : 8, lh = 27 * u;
    this.box(x, pad, 226 * u, n * lh + 14 * u, 16 * u, GLASS);
    let row = 0;
    order.forEach((p, i) => {
      if (n < 8 && i >= n - 1 && p !== me) return;
      if (row >= n) return;
      const q = pad + 7 * u + lh * (row++ + 0.5), mine = p === me;
      if (mine) this.box(x + 6 * u, q - lh / 2, 214 * u, lh, 9 * u, 'rgba(255,201,77,.24)');
      this.word(String(i + 1), x + 24 * u, q + u, 18, SOFT, 'center');
      c.fillStyle = COATS[p.id % COATS.length].main; c.beginPath(); c.arc(x + 44 * u, q, 6 * u, 0, 7); c.fill(); c.lineWidth = 1.5 * u; c.strokeStyle = 'rgba(255,255,255,.8)'; c.stroke();
      this.word(p.name, x + 60 * u, q + u, 20, mine ? GOLD : PAPER, 'left', mine ? 700 : 600);
      this.word(String(p.score), x + 210 * u, q + u, 20, mine ? GOLD : PAPER, 'right', 700);
    });

    for (const p of this.pops) {
      p.left -= dt; p.rise += dt * 80;
      const s = at(p.x, p.y);
      if (p.left <= 0 || s.behind) continue;
      c.globalAlpha = Math.min(1, p.left * 3);
      this.outlined(p.text, s.x, s.y - 40 * u - p.rise * u, p.text.length > 5 ? 26 : 24, p.color);
      c.globalAlpha = 1;
    }
    this.pops = this.pops.filter((p) => p.left > 0);
    this.feed.forEach((f, i) => { f.left -= dt; if (f.left <= 0) return; c.globalAlpha = Math.min(1, f.left * 2); this.outlined(f.text, W - pad, pad + (14 + i * 27) * u, 20, f.color, 'right'); c.globalAlpha = 1; });

    if (!me.alive) { this.outlined('Oboren!', W / 2, H * 0.4, 58, GOLD); this.outlined('Vraćaš se za ' + Math.max(1, Math.ceil(me.respawn)), W / 2, H * 0.4 + 48 * u, 26, PAPER); }
    else if (me.x < 0 || me.y < 0 || me.x > WORLD || me.y > WORLD) this.outlined('Vetar te vraća', W / 2, H * 0.3, 32, GOLD);
    else if (me.hot) this.outlined('Pregrejano, pusti okidač', W / 2, H * 0.72, 26, blink ? '#ffb09f' : RED);
    else if (me.tired && me.input.drift) this.outlined('Drift je prazan, pusti Shift', W / 2, H * 0.72, 26, GOLD);
    if (this.big && (this.big.left -= dt) > 0) {
      const age = 1.5 - this.big.left, pop = 1 + Math.max(0, 0.16 - age) * 4;
      c.globalAlpha = Math.min(1, this.big.left * 4);
      this.outlined(this.big.text, W / 2, H * 0.21, 66 * pop, this.big.color);
      c.globalAlpha = 1;
    }
  }
}
