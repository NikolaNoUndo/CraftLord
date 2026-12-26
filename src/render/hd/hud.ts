// The HUD for the HD view. Flat, solid shapes in three colours: ink, cream and
// coral. Any other colour means something: a pilot, a weapon, the gold window.
import { LOW_HP, MAX_HP, PERFECT, RESPAWN, ROLL, WEAPON_TIME, WORLD, ZEP, tune, worth } from '../../sim/config';
import { type Plane, type Sim, type Weapon, angleTo, wrap } from '../../sim/sim';
import { Hud, WEAPONS, ranking } from '../hud';
import { type GameMap, LAND } from '../map';
import { PICK_COLOR } from '../sprites';
import type { View } from '../view';
import { COATS } from './models';

const INK = '#161c20', CREAM = '#fbf4e2', CORAL = '#d9483b', GOLD = '#f2b134', DIM = '#8e8d84', DARK = '#5e1f1b', NONE = '#343c41';
const LEAN = 0.42; // how much the slanted ends lean, as a share of the height

/** A pilot's colour, light enough to read on ink. */
const pilot = (() => {
  const made: string[] = [];
  return (id: number) => (made[id % COATS.length] ??= (() => {
    const c = [1, 3, 5].map((i) => parseInt(COATS[id % COATS.length].main.slice(i, i + 2), 16)), dark = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 75;
    return `rgb(${c.map((v) => Math.round(dark ? v + (255 - v) * 0.36 : v)).join()})`;
  })());
})();
const unit = (v: number) => Math.min(1, Math.max(0, v));
/** Runs 0..1 and overshoots a little, for things that pop up. */
const spring = (t: number) => { const k = unit(t) - 1; return 1 + 2.7 * k * k * k + 1.7 * k * k; };
const out = (t: number) => 1 - (1 - unit(t)) ** 3;

// ---- icons: bold shapes in a box from -1 to 1 --------------------------------
type Icon = 'boost' | 'drift' | 'roll' | Weapon;
const line = (c: CanvasRenderingContext2D, w: number, ...p: number[]) => { c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
const solid = (c: CanvasRenderingContext2D, ...p: number[]) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fill(); };
const round = (c: CanvasRenderingContext2D, x: number, y: number, w: number, tip: number) => { // one bullet, nose up
  c.beginPath(); c.moveTo(x - w, y); c.quadraticCurveTo(x - w, y - tip * 0.75, x, y - tip); c.quadraticCurveTo(x + w, y - tip * 0.75, x + w, y); c.closePath(); c.fill();
  c.fillRect(x - w, y + 0.12, w * 2, 0.34);
};
const ICONS: Record<Icon, (c: CanvasRenderingContext2D) => void> = {
  boost: (c) => { line(c, 0.36, -0.72, 0.02, 0, -0.62, 0.72, 0.02); line(c, 0.36, -0.72, 0.68, 0, 0.04, 0.72, 0.68); },
  drift: (c) => { c.lineWidth = 0.34; c.beginPath(); c.moveTo(-0.62, 0.8); c.bezierCurveTo(-0.72, -0.2, -0.2, -0.5, 0.25, -0.42); c.stroke(); solid(c, 0.12, -0.95, 0.9, -0.36, 0.06, 0.14); },
  roll: (c) => {
    for (const s of [1, -1]) { c.save(); c.scale(s, s); c.lineWidth = 0.28; c.beginPath(); c.arc(0, 0, 0.76, 3.5, 5.6); c.stroke(); solid(c, 0.3, -0.36, 0.98, -0.1, 0.92, -0.86); c.restore(); }
    c.fillRect(-0.44, -0.11, 0.88, 0.22); c.beginPath(); c.arc(0, 0, 0.24, 0, 7); c.fill();
  },
  gun: (c) => { round(c, -0.38, 0.2, 0.27, 0.95); round(c, 0.38, 0.2, 0.27, 0.95); },
  triple: (c) => { for (const a of [-0.55, 0, 0.55]) { c.save(); c.translate(0, 0.75); c.rotate(a); round(c, 0, -0.65, 0.22, 0.85); c.restore(); } },
  rapid: (c) => { for (const [x, y] of [[-0.55, 0.3], [0, -0.05], [0.55, 0.3]]) round(c, x, y, 0.2, 0.75); line(c, 0.16, 0, 0.62, 0, 0.92); },
  rocket: (c) => { c.save(); c.rotate(0.6); c.beginPath(); c.moveTo(-0.3, 0.4); c.lineTo(-0.3, -0.35); c.quadraticCurveTo(-0.24, -0.85, 0, -1.02); c.quadraticCurveTo(0.24, -0.85, 0.3, -0.35); c.lineTo(0.3, 0.4); c.closePath(); c.fill(); solid(c, -0.36, -0.1, -0.36, 0.42, -0.74, 0.62, -0.74, 0.3); solid(c, 0.36, -0.1, 0.36, 0.42, 0.74, 0.62, 0.74, 0.3); solid(c, -0.22, 0.52, 0.22, 0.52, 0, 1.02); c.restore(); },
};

interface Row { y: number; score: number; pop: number; hp: number }
const start = () => ({ hp: 0, lost: 0, low: 0, boost: 1, drift: 1, roll: 1, heat: 0, ready: [9, 9, 9, 9], was: [1, 1, 1], weapon: 'gun' as Weapon, weaponAge: 9, run: 0, runAge: 9, aim: -1, aimAge: 0, ring: 0, ringAt: 0, ringHit: 0, dead: 0, big: undefined as unknown, hint: '', hintAge: 0, second: -1, tick: 9 });

export class HudHd extends Hud {
  private u = 1;
  private art = new Map<string, HTMLCanvasElement>(); // words with an outline, drawn once
  private rows: (Row | undefined)[] = [];
  private feedY = new WeakMap<object, number>();
  private now = start();
  private land?: HTMLCanvasElement;

  resize(w: number, h: number, dpr: number) {
    const c = this.canvas, d = Math.min(dpr, Math.sqrt(8e6 / Math.max(1, w * h))), css = Math.min(1.6, Math.max(0.78, Math.min(h / 820, w / 1150)));
    c.width = Math.max(1, Math.round(w * d)); c.height = Math.max(1, Math.round(h * d));
    c.style.width = w + 'px'; c.style.height = h + 'px';
    this.u = d * css; this.art.clear();
    document.documentElement.style.setProperty('--u', css.toFixed(3) + 'px'); // buttons line up with the HUD
  }
  reset() { super.reset(); this.rows = []; this.now = start(); this.mark = this.pain = 0; }
  fontReady() { super.fontReady(); this.art.clear(); }

  /** A flat little map in quiet colours, so the dots stand out. */
  setMap(map: GameMap) {
    const n = Math.round(Math.sqrt(map.land.length)), s = 180, c = document.createElement('canvas');
    c.width = c.height = s;
    const x = c.getContext('2d')!, img = x.createImageData(s, s), tone: Record<number, number[]> = { [LAND.grass]: [68, 84, 72], [LAND.forest]: [48, 62, 56], [LAND.crop]: [98, 94, 66], [LAND.path]: [132, 122, 100], [LAND.water]: [98, 146, 164] };
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) img.data.set([...(tone[map.land[Math.floor(((j + 0.5) / s) * n) * n + Math.floor(((i + 0.5) / s) * n)]] ?? tone[0]), 255], (j * s + i) * 4);
    x.putImageData(img, 0, 0);
    this.land = c;
  }

  // ---- shapes and words -------------------------------------------------------
  private poly(fill: string, ...p: number[]) { const c = this.ctx; c.fillStyle = fill; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fill(); }
  /** A bar whose left and right ends can be slanted. */
  private plate(x: number, y: number, w: number, h: number, fill: string, left = false, right = true) {
    const s = h * LEAN;
    this.poly(fill, x + (left ? s : 0), y, x + w, y, x + w - (right ? s : 0), y + h, x, y + h);
  }
  private face(size: number, weight = 900) { const c = this.ctx; c.font = `${weight} ${size * this.u}px Jost, "Century Gothic", sans-serif`; c.letterSpacing = size * this.u * 0.035 + 'px'; c.textBaseline = 'alphabetic'; }
  /** Text with its capitals centred on y. */
  private word(s: string, x: number, y: number, size: number, color = CREAM, align: CanvasTextAlign = 'left', weight = 900) {
    this.face(size, weight);
    const c = this.ctx; c.textAlign = align; c.fillStyle = color; c.fillText(s, x, y + size * this.u * 0.35);
  }
  private wide(s: string, size: number, weight = 900) { this.face(size, weight); return this.ctx.measureText(s).width; }
  /** Bare letters over the picture: thick ink outline, kept as a small image. */
  private loose(s: string, x: number, y: number, size: number, color: string, scale = 1) {
    const key = color + size + s, u = this.u;
    let a = this.art.get(key);
    if (!a) {
      if (this.art.size > 160) this.art.clear();
      a = document.createElement('canvas');
      const edge = size * u * 0.26;
      a.width = Math.ceil(this.wide(s, size) + edge * 2); a.height = Math.ceil(size * u * 1.1 + edge * 2);
      const c = a.getContext('2d')!;
      c.font = this.ctx.font; c.letterSpacing = this.ctx.letterSpacing; c.lineJoin = 'round'; c.textBaseline = 'alphabetic';
      c.lineWidth = edge; c.strokeStyle = INK; c.strokeText(s, edge, a.height / 2 + size * u * 0.35);
      c.fillStyle = color; c.fillText(s, edge, a.height / 2 + size * u * 0.35);
      this.art.set(key, a);
    }
    this.ctx.drawImage(a, x - (a.width * scale) / 2, y - (a.height * scale) / 2, a.width * scale, a.height * scale);
  }
  /** Chunky blocks, filled up to v. Between v and ghost the block shows what was just lost. */
  private blocks(x: number, y: number, w: number, h: number, n: number, v: number, on: string, off: string, ghost = 0, gap = 4) {
    const g = gap * this.u, b = (w - g * (n - 1)) / n, c = this.ctx;
    for (let i = 0; i < n; i++) {
      const q = x + i * (b + g), a = unit(v * n - i), z = unit(ghost * n - i);
      c.fillStyle = off; c.fillRect(q, y, b, h);
      if (z > a) { c.fillStyle = '#f3a08f'; c.fillRect(q, y, b * z, h); }
      if (a > 0) { c.fillStyle = on; c.fillRect(q, y, b * a, h); }
    }
  }
  /** A card like a speech bubble. (x, y) is the tip of its pointer. */
  private bubble(text: string, x: number, y: number, size: number, up: boolean, scale: number, badge?: string) {
    if (scale <= 0.01) return;
    const { ctx: c, u } = this, W = this.canvas.width, h = size * 1.75 * u, tip = 15 * u, mark = badge ? size * 0.72 * u : 0;
    const w = this.wide(text, size) + size * 1.5 * u + (mark ? mark + size * 0.45 * u : 0), b = Math.max(2, size * 0.1 * u);
    const cx = Math.min(W - w / 2 - 12 * u, Math.max(w / 2 + 12 * u, x)) - x, cy = up ? tip + h / 2 : -tip - h / 2, d = up ? 1 : -1;
    c.save(); c.translate(x, y); c.scale(scale, scale);
    this.poly(INK, -11 * u, d * (tip + b), 11 * u, d * (tip + b), 0, 0);
    c.fillStyle = INK; c.fillRect(cx - w / 2 - b, cy - h / 2 - b, w + b * 2, h + b * 2);
    c.fillStyle = CREAM; c.fillRect(cx - w / 2, cy - h / 2, w, h);
    let tx = cx - w / 2 + size * 0.75 * u;
    if (badge) { this.plate(tx, cy - mark / 2, mark, mark, badge, true); tx += mark + size * 0.45 * u; }
    this.word(text, tx, cy, size, INK);
    c.restore();
  }
  /** Outline of a tile: rounded square or hexagon, r = half its width. */
  private outline(x: number, y: number, r: number, hex: boolean) {
    const c = this.ctx; c.beginPath();
    if (hex) for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; c.lineTo(x + Math.cos(a) * r * 1.13, y + Math.sin(a) * r * 1.13); }
    else c.roundRect(x - r, y - r, r * 2, r * 2, r * 0.3);
    c.closePath();
  }
  private icon(name: Icon, x: number, y: number, r: number, color: string) {
    const c = this.ctx;
    c.save(); c.translate(x, y); c.scale(r, r); c.fillStyle = c.strokeStyle = color; c.lineJoin = 'miter'; c.lineCap = 'butt'; ICONS[name](c); c.restore();
  }
  /** An ink tile that fills from the bottom; the icon flips colour at the edge of the fill. */
  private tile(name: Icon, key: string, x: number, y: number, r: number, v: number, fill: string, age: number, hex = false, base = INK, on = INK, off = CREAM) {
    const c = this.ctx, u = this.u, pop = 1 + 0.14 * Math.max(0, 1 - age / 0.22), R = r * pop, top = y + R - 2 * R * unit(v);
    this.outline(x, y, R + 3 * u, hex); c.fillStyle = INK; c.fill();
    c.save(); this.outline(x, y, R, hex); c.clip();
    c.fillStyle = base; c.fillRect(x - R * 1.2, y - R, R * 2.4, R * 2);
    this.icon(name, x, y, R * 0.64, off);
    if (v > 0.005) { c.beginPath(); c.rect(x - R * 1.2, top, R * 2.4, R * 2); c.clip(); c.fillStyle = fill; c.fillRect(x - R * 1.2, top, R * 2.4, R * 2); this.icon(name, x, y, R * 0.64, on); }
    c.restore();
    const w = Math.max(r * 1.1, this.wide(key, 12) + 14 * u);
    c.fillStyle = INK; c.fillRect(x - w / 2, y + r + 6 * u, w, 18 * u);
    this.word(key, x + 0.5 * u, y + r + 15 * u, 12, CREAM, 'center');
  }

  // ---- one frame ----------------------------------------------------------------
  draw(sim: Sim, me: Plane, view: View, dt: number, playing: boolean) {
    const { ctx: c, u, now: n } = this, W = this.canvas.width, H = this.canvas.height, pad = 20 * u;
    c.clearRect(0, 0, W, H);
    if (!playing) return;
    const near = (r: number) => 1 - Math.exp(-r * dt);
    const at = (x: number, y: number) => { const s = view.project(x, y); return { x: s.x * W, y: s.y * H, behind: s.behind }; };
    const seen = (s: { x: number; y: number; behind: boolean }) => !s.behind && s.x > 10 && s.x < W - 10 && s.y > 10 && s.y < H - 10;
    const size = (d: number) => (view.chase ? 186 / (186 + d * 0.86) : 0.74); // how big a plane looks
    const low = me.alive && me.hp < LOW_HP, blink = Math.floor(sim.left * 5) % 2 === 0, m = at(me.x, me.y);
    this.pain -= dt; this.mark -= dt;

    // Danger: solid coral corners, large on a hit, small while the plane burns.
    n.low += ((low ? 1 : 0) - n.low) * near(8);
    const wedge = (Math.max(0, this.pain) * 3.4 * 110 + n.low * (46 + 12 * Math.sin(sim.left * 9))) * u;
    if (wedge > 1) {
      for (const [x, y, a, b] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]]) this.poly(CORAL, x, y, x + a * wedge * 1.7, y, x, y + b * wedge);
      const t = wedge * 0.09; c.fillRect(0, 0, W, t); c.fillRect(0, H - t, W, t); c.fillRect(0, 0, t, H); c.fillRect(W - t, 0, t, H);
    }

    // Other pilots: a name plate above, an arrow when out of sight.
    const lost: { d: number; s: ReturnType<typeof at>; col: string; r: number; hunts: boolean }[] = [];
    let aim: Plane | undefined, best = tune.bulletSpeed * tune.bulletLife + 40;
    for (const p of sim.planes) {
      const row = (this.rows[p.id] ??= { y: -1, score: p.score, pop: 9, hp: 1 });
      row.hp += ((p.alive ? p.hp / MAX_HP : 1) - row.hp) * near(14);
      if (p === me || !p.alive) continue;
      const s = at(p.x, p.y), d = Math.hypot(p.x - me.x, p.y - me.y);
      if (!seen(s)) { lost.push({ d, s, col: pilot(p.id), r: d < 300 ? 15 : 11, hunts: d < 280 && Math.abs(wrap(angleTo(p, me) - p.h)) < 0.35 }); continue; }
      if (d < best && Math.abs(wrap(angleTo(me, p) - me.h)) < 0.42 && p.shield <= 0) { best = d; aim = p; }
      if (d > 760) continue;
      const w = 62 * u, x = s.x - w / 2, y = s.y - (26 + 62 * size(d)) * u;
      if (d < 460) { const k = this.wide(p.name, 13) + 20 * u; this.plate(s.x - k / 2, y - 20 * u, k, 19 * u, INK, true); this.word(p.name, s.x, y - 10.5 * u, 13, CREAM, 'center'); }
      c.fillStyle = INK; c.fillRect(x - 2 * u, y - 2 * u, w + 4 * u, 10 * u);
      this.blocks(x, y, w, 6 * u, 5, row.hp, p.hp < LOW_HP ? CORAL : pilot(p.id), NONE, 0, 2);
    }
    const z = sim.zep;
    if (z.alive) {
      const s = at(z.x, z.y);
      if (seen(s)) { const w = 170 * u, y = s.y - 104 * u; c.fillStyle = INK; c.fillRect(s.x - w / 2 - 3 * u, y - 3 * u, w + 6 * u, 16 * u); this.blocks(s.x - w / 2, y, w, 10 * u, 10, z.hp / ZEP.hp, GOLD, NONE, 0, 3); }
      else lost.push({ d: 0, s, col: GOLD, r: 18, hunts: false });
    }
    lost.sort((a, b) => a.d - b.d);
    for (let i = Math.min(4, lost.length) - 1; i >= 0; i--) {
      const l = lost[i], flip = l.s.behind ? -1 : 1, a = Math.atan2((l.s.y - m.y) * flip, (l.s.x - m.x) * flip), r = l.r * u;
      c.save(); c.translate(W / 2 + Math.cos(a) * Math.min(W * 0.5 - 40 * u, H * 0.56), H / 2 + Math.sin(a) * H * 0.4); c.rotate(a);
      if (l.hunts) { const k = r * (1.2 + 0.3 * Math.sin(sim.left * 14)); this.poly(CORAL, r + k, 0, r * 0.2 + k * 0.6, r * 1.25, r * 0.2 + k * 0.1, r * 1.25, r + k * 0.4, 0, r * 0.2 + k * 0.1, -r * 1.25, r * 0.2 + k * 0.6, -r * 1.25); }
      this.poly(INK, r * 1.45, 0, -r * 1.05, r * 1.35, -r * 1.05, -r * 1.35);
      this.poly(l.col, r * 0.85, 0, -r * 0.72, r * 0.86, -r * 0.72, -r * 0.86);
      c.restore();
    }

    // The target: square brackets, and the point to aim at so that bullets meet it.
    const id = aim && me.alive ? aim.id : -1;
    if (id !== n.aim) { n.aim = id; n.aimAge = 0; } else n.aimAge += dt;
    if (aim && id >= 0) {
      const s = at(aim.x, aim.y), hit = this.mark > 0, r = (Math.max(26, 66 * size(best)) + (1 - out(n.aimAge / 0.16)) * 30 + (hit ? 5 : 0)) * u, k = r * 0.42;
      const lead = best / (tune.bulletSpeed + Math.hypot(me.vx, me.vy) * 0.5), goal = { x: aim.x + aim.vx * lead, y: aim.y + aim.vy * lead }, q = at(goal.x, goal.y), sure = Math.abs(wrap(angleTo(me, goal) - me.h)) < 0.07;
      c.lineCap = 'butt'; c.lineJoin = 'miter';
      for (const [w, col, g] of [[8, INK, 2], [4, hit ? CORAL : CREAM, 0]] as [number, string, number][]) {
        c.strokeStyle = col; c.lineWidth = w * u; c.beginPath();
        for (const a of [-1, 1]) for (const b of [-1, 1]) { c.moveTo(s.x + a * r, s.y + b * (r - k - g * u)); c.lineTo(s.x + a * r, s.y + b * r); c.lineTo(s.x + a * (r - k - g * u), s.y + b * r); }
        c.stroke();
      }
      const R = (sure ? 10 : 8) * u;
      for (const [w, col] of [[R + 3 * u, INK], [R, sure ? CORAL : CREAM], [R * 0.45, sure ? CREAM : CORAL]] as [number, string][]) { c.fillStyle = col; c.beginPath(); c.arc(q.x, q.y, w, 0, 7); c.fill(); }
    }

    // Drift timing: let go while the block is in the gold part.
    const inside = me.driftTime >= PERFECT.from && me.driftTime <= PERFECT.to;
    if (me.drifting && me.alive) { n.ringAt = me.driftTime; n.ringHit = 0; } else if (n.ring > 0.9 && n.ringAt >= PERFECT.from && n.ringAt <= PERFECT.to) n.ringHit = 1;
    n.ring += ((me.drifting && me.alive ? 1 : 0) - n.ring) * near(me.drifting ? 26 : 9);
    if (n.ring > 0.03 && me.alive) {
      const r = (112 + (n.ringHit ? 20 * (1 - n.ring) : 0)) * u, a0 = Math.PI * 0.2, span = Math.PI * 0.6, ang = (t: number) => a0 + span * (1 - unit(t / tune.driftMax)), good = inside || n.ringHit > 0;
      const arc = (w: number, col: string, a: number, b: number) => { c.lineWidth = w * u; c.strokeStyle = col; c.beginPath(); c.arc(m.x, m.y, r, a, b); c.stroke(); };
      c.lineCap = 'butt'; c.globalAlpha = n.ring;
      arc(20, INK, a0 - 0.035, a0 + span + 0.035); arc(12, NONE, a0, a0 + span);
      arc(good ? 18 : 12, GOLD, ang(PERFECT.to), ang(PERFECT.from));
      const a = ang(n.ringAt); arc(30, INK, a - 0.062, a + 0.062); arc(24, good ? CREAM : CORAL, a - 0.036, a + 0.036);
      c.globalAlpha = 1;
    }

    this.status(me, dt, near, pad, H - pad, low, blink);
    this.board(sim, me, dt, near, pad);
    if (this.land) this.map(sim, me, W - pad, H - pad - 40 * u);

    // Clock, and what the next kill is worth.
    const t = Math.ceil(sim.left), late = t <= 20;
    if (t !== n.second) { n.second = t; n.tick = 0; } else n.tick += dt;
    const beat = late ? 1 + 0.12 * Math.max(0, 1 - n.tick / 0.2) : 1, cw = 132 * u * beat, ch = 48 * u * beat, cy = pad + 24 * u;
    this.plate(W / 2 - cw / 2, cy - ch / 2, cw, ch, late ? CORAL : INK, true);
    [String(Math.floor(t / 60)), ':', ...String(t % 60).padStart(2, '0')].forEach((s, i) => this.word(s, W / 2 + [-31, -13.5, 6, 29][i] * u * beat, cy, 36 * beat, CREAM, 'center'));
    if (me.run !== n.run) { n.run = me.run; n.runAge = 0; } else n.runAge += dt;
    if (me.run > 0) { const s = spring(n.runAge / 0.24), w = 92 * u * s, h = 30 * u * s, y = cy + 44 * u; this.plate(W / 2 - w / 2, y - h / 2, w, h, CORAL, true); this.word('x' + worth(me.run).toFixed(2).replace('.', ','), W / 2, y, 21 * s, CREAM, 'center'); }

    // Who shot down whom.
    this.feed.forEach((f, i) => {
      f.left -= dt;
      if (f.left <= 0) return;
      const want = pad + i * 32 * u, y = this.feedY.get(f) ?? want, q = y + (want - y) * near(16);
      this.feedY.set(f, q);
      const names = f.text.split(' > '), mine = names[0] === me.name, chip = 20 * u, sum = names.map((s) => this.wide(s, 16) + chip), w = sum.reduce((a, b) => a + b, 0) + (names.length - 1) * 30 * u + 22 * u;
      let x = W - pad - w + 22 * u + (W * 0.3) * ((1 - out((4 - f.left) / 0.22)) + (f.left < 0.25 ? 1 - f.left / 0.25 : 0));
      this.plate(x - 22 * u, q, W - x + 60 * u, 29 * u, mine ? CORAL : INK, true, false);
      names.forEach((s, k) => {
        const who = sim.planes.find((p) => p.name === s);
        if (k) { this.poly(CREAM, x + 8 * u, q + 8 * u, x + 20 * u, q + 14.5 * u, x + 8 * u, q + 21 * u); x += 30 * u; }
        c.fillStyle = mine && who === me ? CREAM : who ? pilot(who.id) : GOLD; c.fillRect(x, q + 8 * u, 13 * u, 13 * u);
        this.word(s, x + chip, q + 14.5 * u, 16); x += sum[k];
      });
    });

    // Numbers and short words that float up from a plane.
    for (const p of this.pops) {
      p.left -= dt; p.rise += dt * 80;
      const s = at(p.x, p.y);
      if (p.left <= 0 || s.behind) continue;
      const age = 0.75 - p.left, k = spring(age / 0.14) * (p.left < 0.12 ? p.left / 0.12 : 1), y = s.y - 40 * u - p.rise * u;
      if (/\p{L}/u.test(p.text)) { const w = (this.wide(p.text, 20) + 34 * u) * k, h = 32 * u * k; this.plate(s.x - w / 2 - 6 * u * k, y - h / 2 - 3 * u * k, w + 12 * u * k, h + 6 * u * k, INK, true); this.plate(s.x - w / 2, y - h / 2, w, h, p.color === '#ffc857' ? GOLD : CREAM, true); if (k > 0.05) this.word(p.text, s.x, y, 20 * k, INK, 'center'); }
      else this.loose(p.text, s.x + 44 * u, y, p.text.endsWith('!') ? 34 : 26, p.text.startsWith('-') ? '#ff6a55' : p.text.endsWith('!') ? GOLD : CREAM, k);
    }
    this.pops = this.pops.filter((p) => p.left > 0);

    // Hints point at your plane; announcements hang under the clock.
    const hint = !me.alive ? '' : me.x < 0 || me.y < 0 || me.x > WORLD || me.y > WORLD ? 'VETAR TE VRAĆA' : me.hot ? 'PREGREJANO, PUSTI OKIDAČ' : me.tired && me.input.drift ? 'DRIFT JE PRAZAN, PUSTI SHIFT' : '';
    if (hint !== n.hint) { n.hint = hint; n.hintAge = 0; } else n.hintAge += dt;
    if (hint) this.bubble(hint, m.x, Math.min(H - 80 * u, m.y + 118 * u), 19, true, spring(n.hintAge / 0.2), me.hot ? CORAL : undefined);
    n.dead = me.alive ? 0 : n.dead + dt;
    if (!me.alive) {
      const k = spring(n.dead / 0.22), y = H * 0.4, w = (this.wide('OBOREN!', 58) + 100 * u) * k, h = 84 * u * k;
      this.plate(W / 2 - w / 2, y - h / 2, w, h, CORAL, true); this.word('OBOREN!', W / 2, y, 58 * Math.max(0.05, k), CREAM, 'center');
      const back = 'VRAĆAŠ SE ZA ' + Math.max(1, Math.ceil(me.respawn)), tw = this.wide(back, 18), b = tw + 134 * u, x = W / 2 - b / 2;
      this.plate(x, y + 50 * u, b, 36 * u, INK, true); this.word(back, x + 24 * u, y + 68 * u, 18); this.blocks(x + tw + 38 * u, y + 62 * u, 72 * u, 12 * u, 4, 1 - me.respawn / RESPAWN, CREAM, NONE);
    }
    if (this.big && (this.big.left -= dt) > 0) {
      const age = 1.5 - this.big.left, col = this.big.color, s = Math.min(40, (W * 0.6) / u / this.big.text.length / 0.8);
      this.bubble(this.big.text, W / 2, H * 0.17 + 62 * u, s, false, spring(age / 0.2) * (this.big.left < 0.12 ? this.big.left / 0.12 : 1), col === '#ffc857' ? CORAL : col);
    }
  }

  /** Bottom left: health, then one tile for every skill with its key. */
  private status(me: Plane, dt: number, near: (r: number) => number, x: number, bottom: number, low: boolean, blink: boolean) {
    const { u, now: n } = this, hp = me.alive ? me.hp / MAX_HP : 0, r = 29 * u, ty = bottom - 22 * u - r, y = ty - r - 56 * u, h = 42 * u;
    n.hp += (hp - n.hp) * near(18); n.lost = Math.max(n.hp, n.lost - dt * 0.55);
    const tight = this.canvas.width / u < 1000; // narrow window: the weapon goes on top, clear of the hints
    if (low) { const w = this.wide('OŠTEĆEN AVION', 15) + 24 * u, q = y - (tight && me.weapon !== 'gun' ? 75 : 30) * u; this.plate(0, q, x + w, 27 * u, CREAM); this.word('OŠTEĆEN AVION', x, q + 13.5 * u, 15, CORAL); }
    this.plate(0, y, x + 322 * u, h, low && blink ? INK : CORAL);
    this.blocks(x, y + 10 * u, 236 * u, 22 * u, 10, n.hp, CREAM, low && blink ? NONE : DARK, n.lost);
    this.word(String(Math.ceil(me.alive ? me.hp : 0)), x + 298 * u, y + h / 2, 27, CREAM, 'right');

    const boost = me.boostLeft > 0 ? me.boostLeft / tune.boostTime : 1 - me.boostWait / Math.max(0.01, tune.boostDelay), roll = 1 - me.rollWait / ROLL.wait;
    n.boost += (boost - n.boost) * near(24); n.drift += (me.stamina - n.drift) * near(20); n.roll += (roll - n.roll) * near(24); n.heat += (me.heat - n.heat) * near(24);
    [boost >= 1 && me.boostLeft <= 0, !me.tired, me.rollWait <= 0].forEach((ok, i) => { if (ok && !n.was[i]) n.ready[i] = 0; else n.ready[i] += dt; n.was[i] = ok ? 1 : 0; });
    const step = 68 * u, cx = x + r;
    this.tile('boost', 'SPACE', cx, ty, r, n.boost, me.boostLeft > 0 ? CORAL : boost >= 1 ? CREAM : DIM, n.ready[0], false, INK, me.boostLeft > 0 ? CREAM : INK);
    this.tile('drift', 'SHIFT', cx + step, ty, r, n.drift, me.drifting ? CORAL : me.tired ? DIM : CREAM, n.ready[1], false, INK, me.drifting ? CREAM : INK);
    this.tile('roll', 'Q', cx + step * 2, ty, r, me.roll > 0 ? 1 : n.roll, me.roll > 0 ? CORAL : me.rollWait <= 0 ? CREAM : DIM, n.ready[2], false, INK, me.roll > 0 ? CREAM : INK);
    // Guns: a cream tile that fills with coral as they heat up.
    if (me.weapon !== n.weapon) { n.weapon = me.weapon; n.weaponAge = 0; } else n.weaponAge += dt;
    const gx = cx + step * 3 + 6 * u;
    if (me.weapon !== 'gun') { // a found weapon: its name and how long it lasts
      const px = tight ? 0 : gx + r * 0.8, tx = tight ? x : px + r * 0.7, py = tight ? y - 45 * u : ty - 21 * u;
      this.plate(px, py, tx - px + 126 * u, 42 * u, INK);
      this.word(WEAPONS[me.weapon], tx, py + 14 * u, 17);
      this.blocks(tx, py + 28 * u, 96 * u, 8 * u, 9, me.weaponLeft / WEAPON_TIME, PICK_COLOR[me.weapon], NONE, 0, 2);
    }
    this.tile(me.weapon, 'E', gx, ty, r, n.heat, me.hot && blink ? INK : CORAL, n.weaponAge, true, CREAM, CREAM, INK);
  }

  /** Top left: everybody in order. Rows slide when the order changes. */
  private board(sim: Sim, me: Plane, dt: number, near: (r: number) => number, x: number) {
    const { ctx: c, u } = this, all = ranking(sim), count = this.canvas.height / u < 560 ? 4 : 8, order = all.slice(0, count), h = 27 * u;
    if (!order.includes(me)) order[count - 1] = me;
    const lines = order.map((p, i) => ({ p, i, row: this.rows[p.id]! }));
    lines.sort((a, b) => (a.p === me ? 1 : 0) - (b.p === me ? 1 : 0)); // yours slides over the others
    for (const { p, i, row } of lines) {
      const want = i * 29;
      row.y = row.y < 0 ? want : row.y + (want - row.y) * near(11);
      if (p.score > row.score && row.pop > 0.6) row.pop = 0;
      row.pop += dt; row.score += (p.score - row.score) * near(9);
      if (Math.abs(p.score - row.score) < 1) row.score = p.score;
      const mine = p === me, y = x + row.y * u, mid = y + h / 2, ink = p.alive ? CREAM : mine ? '#f3b3a6' : DIM, big = 17 * (1 + 0.35 * Math.max(0, 1 - row.pop / 0.3));
      this.plate(0, y, x + (mine ? 226 : 208) * u, h, mine ? CORAL : INK);
      this.word(String(all.indexOf(p) + 1), x + 6 * u, mid, 15, mine ? CREAM : DIM, 'center');
      c.fillStyle = mine ? CREAM : pilot(p.id); c.fillRect(x + 20 * u, y + 7 * u, 13 * u, 13 * u);
      this.word(p.name, x + 42 * u, mid, 17, ink);
      this.word(String(Math.round(row.score)), x + 188 * u, mid, big, ink, 'right');
    }
  }

  /** Bottom right: the whole map, north up. */
  private map(sim: Sim, me: Plane, right: number, bottom: number) {
    const { ctx: c, u } = this, s = 150 * u, x = right - s, y = bottom - s, cut = 22 * u, px = (v: number) => (Math.min(WORLD, Math.max(0, v)) / WORLD) * s;
    this.poly(INK, x + cut - 2 * u, y - 5 * u, right + 5 * u, y - 5 * u, right + 5 * u, bottom - cut + 2 * u, right - cut + 2 * u, bottom + 5 * u, x - 5 * u, bottom + 5 * u, x - 5 * u, y + cut - 2 * u);
    c.save(); c.beginPath(); c.moveTo(x + cut, y); c.lineTo(right, y); c.lineTo(right, bottom - cut); c.lineTo(right - cut, bottom); c.lineTo(x, bottom); c.lineTo(x, y + cut); c.closePath(); c.clip();
    c.drawImage(this.land!, x, y, s, s);
    for (const k of sim.pickups) { const q = x + px(k.x), w = y + px(k.y), r = 3.6 * u; this.poly(CREAM, q - r, w - r, q + r, w - r, q + r, w + r, q - r, w + r); c.fillStyle = PICK_COLOR[k.kind]; c.fillRect(q - r + u, w - r + u, 2 * (r - u), 2 * (r - u)); }
    const dot = (a: number, b: number, r: number, col: string) => { c.fillStyle = INK; c.beginPath(); c.arc(x + px(a), y + px(b), (r + 1.6) * u, 0, 7); c.fill(); c.fillStyle = col; c.beginPath(); c.arc(x + px(a), y + px(b), r * u, 0, 7); c.fill(); };
    if (sim.zep.alive) { c.save(); c.translate(x + px(sim.zep.x), y + px(sim.zep.y)); c.rotate(sim.zep.h); for (const [a, col] of [[1.8, INK], [0, GOLD]] as [number, string][]) { c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, (3.6 + a) * u, (8 + a) * u, 0, 0, 7); c.fill(); } c.restore(); }
    for (const p of sim.planes) if (p !== me && p.alive) dot(p.x, p.y, 3.8, pilot(p.id));
    if (me.alive) { c.save(); c.translate(x + px(me.x), y + px(me.y)); c.rotate(me.h); const r = 7 * u; this.poly(INK, 0, -r * 1.75, r * 1.35, r * 1.35, 0, r * 0.8, -r * 1.35, r * 1.35); this.poly(CREAM, 0, -r * 1.1, r * 0.82, r * 0.88, 0, r * 0.44, -r * 0.82, r * 0.88); c.restore(); }
    c.restore();
  }
}
