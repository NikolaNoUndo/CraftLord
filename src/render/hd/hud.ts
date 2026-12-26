// The HUD for the HD view: slanted plates of ink with bright bars. Colour always
// means something: a pilot, a weapon, a skill, or how well your plane is doing.
import { LOW_HP, MATCH_TIME, MAX_HP, PERFECT, RESPAWN, ROLL, WEAPON_TIME, WORLD, ZEP, tune, worth } from '../../sim/config';
import { type Plane, type Sim, type Weapon, angleTo, wrap } from '../../sim/sim';
import { Hud, WEAPONS, ranking } from '../hud';
import { type GameMap, LAND } from '../map';
import { PICK_COLOR } from '../sprites';
import type { View } from '../view';
import { COATS } from './models';

const INK = '#161c20', CREAM = '#fbf4e2', CORAL = '#d9483b', GOLD = '#f2b134', DIM = '#8e8d84', NONE = '#2b343a';
const FINE = '#35d3e8', WARN = '#ffb52e', BAD = '#ff4338', HEAL = '#86f59b';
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
interface Bit { x: number; y: number; vx: number; vy: number; r: number; left: number; col: string }
const start = () => ({ hp: 1, lost: 1, lostWait: 0, last: -1, hit: 9, heal: 9, mix: [1, 0, 0], col: [53, 211, 232], low: 0, late: 0, boost: 1, drift: 1, roll: 1, gun: 1, ready: [9, 9, 9, 9], was: [1, 1, 1, 1], weapon: 'gun' as Weapon, weaponAge: 9, run: 0, runAge: 9, aim: -1, aimAge: 0, ring: 0, ringAt: 0, ringHit: 0, dead: 0, hint: '', hintAge: 0, second: -1, tick: 9, rear: 9, rearAt: undefined as unknown });
type Mood = 'load' | 'full' | 'use' | 'off';

export class HudHd extends Hud {
  private u = 1;
  private art = new Map<string, HTMLCanvasElement>(); // words with an outline, drawn once
  private rows: (Row | undefined)[] = [];
  private feedY = new WeakMap<object, number>();
  private now = start();
  private bits: Bit[] = []; // squares that fly off the life bar
  private paints = new Map<string, CanvasGradient>();
  private land?: HTMLCanvasElement;

  resize(w: number, h: number, dpr: number) {
    const c = this.canvas, d = Math.min(dpr, Math.sqrt(8e6 / Math.max(1, w * h))), css = Math.min(1.6, Math.max(0.78, Math.min(h / 820, w / 1150)));
    c.width = Math.max(1, Math.round(w * d)); c.height = Math.max(1, Math.round(h * d));
    c.style.width = w + 'px'; c.style.height = h + 'px';
    this.u = d * css; this.art.clear(); this.paints.clear();
    document.documentElement.style.setProperty('--u', css.toFixed(3) + 'px'); // buttons line up with the HUD
  }
  reset() { super.reset(); this.rows = []; this.bits = []; this.now = start(); this.mark = this.pain = 0; }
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
  /** Leaning capitals, for names and events. */
  private fast(s: string, x: number, y: number, size: number, color = CREAM, align: CanvasTextAlign = 'left') {
    const c = this.ctx;
    c.save(); c.transform(1, 0, -0.2, 1, 0.2 * y, 0); this.word(s, x, y, size, color, align); c.restore();
  }
  /** A left-to-right gradient that starts at 0, made once per size. */
  private paint(key: string, w: number, ...stops: string[]) {
    let g = this.paints.get(key);
    if (!g) { g = this.ctx.createLinearGradient(0, 0, w, 0); stops.forEach((s, i) => g!.addColorStop(i / (stops.length - 1), s)); this.paints.set(key, g); }
    return g;
  }
  private slash(x: number, y: number, w: number, h: number) { const c = this.ctx, s = h * LEAN; c.beginPath(); c.moveTo(x + s, y); c.lineTo(x + w, y); c.lineTo(x + w - s, y + h); c.lineTo(x, y + h); c.closePath(); }
  /** Strokes the current path with a crisp glow: wider see-through lines under the bright one. */
  private neon(col: string, w: number, glow: number) {
    const c = this.ctx, u = this.u;
    c.lineJoin = 'miter'; c.strokeStyle = col;
    if (glow > 0.02) { const a = c.globalAlpha; c.globalAlpha = a * 0.16 * glow; c.lineWidth = (w + 11) * u; c.stroke(); c.globalAlpha = a * 0.34 * glow; c.lineWidth = (w + 5) * u; c.stroke(); c.globalAlpha = a; }
    c.lineWidth = w * u; c.stroke();
  }
  /** A word on a slanted plate with a coloured tail that fades out behind it. (x, y) is its middle. */
  private event(text: string, x: number, y: number, size: number, col: string, k: number) {
    if (k <= 0.03) return;
    const { ctx: c, u } = this, w = this.wide(text, size) + size * 1.5 * u, h = size * 1.6 * u, tail = size * 3.4 * u;
    c.save(); c.translate(x, y); c.scale(k, k);
    c.save(); c.translate(-w / 2 - tail * 0.62, 0); c.fillStyle = this.paint('tail' + col + size, tail, col + '00', col);
    for (const [a, b, q] of [[-0.5, 0.34, 0.25], [-0.1, 0.3, 0], [0.26, 0.24, 0.45]]) c.fillRect(tail * q, a * h, tail * (1 - q) - (a + b) * h * LEAN, b * h);
    c.restore();
    this.slash(-w / 2, -h / 2, w, h); c.fillStyle = INK; c.fill(); this.neon(col, Math.max(2, size * 0.09), 1);
    this.fast(text, 0, 0, size, CREAM, 'center');
    c.restore();
  }
  /** A small card with a pointer, for a hint of one or two lines under your plane. Stays between lo and hi. */
  private bubble(text: string, x: number, y: number, size: number, k: number, lo: number, hi: number, strip: string) {
    if (k <= 0.03) return;
    const { ctx: c, u } = this, lines = text.split('|'), tip = 14 * u, b = 3 * u, w = Math.max(...lines.map((s) => this.wide(s, size))) + 40 * u, h = (lines.length * size * 1.25 + 15) * u;
    const cx = Math.max(lo + w / 2, Math.min(hi - w / 2, x)) - x, cy = tip + h / 2;
    c.save(); c.translate(x, y); c.scale(k, k);
    const px = Math.max(cx - w / 2 + 14 * u, Math.min(cx + w / 2 - 14 * u, 0));
    this.poly(INK, px - 11 * u, tip + b, px + 11 * u, tip + b, px, 0);
    c.fillStyle = INK; c.fillRect(cx - w / 2 - b, cy - h / 2 - b, w + b * 2, h + b * 2);
    c.fillStyle = CREAM; c.fillRect(cx - w / 2, cy - h / 2, w, h); c.fillStyle = strip; c.fillRect(cx - w / 2, cy - h / 2, 8 * u, h);
    lines.forEach((s, i) => this.word(s, cx - w / 2 + 22 * u, cy + (i - (lines.length - 1) / 2) * size * 1.25 * u, size, INK));
    c.restore();
  }
  private icon(name: Icon, x: number, y: number, r: number, color: string) {
    const c = this.ctx;
    c.save(); c.translate(x, y); c.scale(r, r); c.fillStyle = c.strokeStyle = color; c.lineJoin = 'miter'; c.lineCap = 'butt'; ICONS[name](c); c.restore();
  }
  /** A skill: slanted key badge, then a power bar. Full always means ready. */
  private power(name: string, key: string, x: number, y: number, w: number, h: number, v: number, mood: Mood, col: string, cuts: number, age: number, beat: number) {
    const { ctx: c, u } = this, badge = 68 * u, bx = x + badge, bw = w - badge, s = h * LEAN, pop = Math.max(0, 1 - age / 0.3), lit = mood === 'full' || mood === 'use';
    const tone = mood === 'off' ? BAD : col;
    this.slash(x - 3 * u, y - 3 * u, w + 6 * u, h + 6 * u); c.fillStyle = INK; c.fill();
    this.slash(x, y, badge - 1 * u, h); c.fillStyle = mood === 'use' ? col : mood === 'off' ? BAD : mood === 'full' ? CREAM : DIM; c.fill();
    this.word(key, x + badge / 2 + 1 * u, y + h / 2, 12, INK, 'center');
    c.save(); c.translate(bx - s + 5 * u, y); this.slash(0, 0, bw + s - 5 * u, h);
    c.fillStyle = mood === 'off' ? '#45181a' : NONE; c.fill();
    c.save(); c.clip();
    const W = bw + s - 5 * u, X = s + (W - s) * unit(v);
    this.fast(name, s + 9 * u, h / 2, 13, mood === 'off' ? '#ff9a90' : CREAM);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(X, 0); c.lineTo(X - s, h); c.lineTo(0, h); c.closePath(); c.clip();
    c.fillStyle = mood === 'use' ? CREAM : this.paint('p' + tone + (lit ? 1 : 0), W, tone, mood === 'off' ? '#a3241f' : tone); c.globalAlpha = lit || mood === 'off' ? 1 : 0.62; c.fillRect(0, 0, W, h); c.globalAlpha = 1;
    c.fillStyle = 'rgba(255,255,255,.28)'; c.fillRect(0, 0, W, h * 0.3);
    if (pop > 0) { c.globalAlpha = pop; c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, h); c.globalAlpha = 1; }
    this.fast(name, s + 9 * u, h / 2, 13, mood === 'off' ? CREAM : INK);
    c.restore();
    c.lineWidth = 3 * u; c.strokeStyle = INK;
    const free = s * 2 + 12 * u + this.wide(name, 13); // cuts keep clear of the word
    for (let i = 1; i < cuts; i++) { const q = s + ((W - s) * i) / cuts; if (q < free) continue; c.beginPath(); c.moveTo(q, 0); c.lineTo(q - s, h); c.stroke(); }
    this.slash(0, 0, W, h);
    if (lit) this.neon(mood === 'use' ? CREAM : col, 2, mood === 'use' ? 1.4 : 0.8 + pop); else if (mood === 'off') this.neon(BAD, 2, beat); 
    c.restore();
  }
  /** A frame with one thick side, cuts, dashes and small marks. The inside stays open. */
  private frame(x: number, y: number, w: number, h: number, main: string, accent: string) {
    const { ctx: c, u } = this, t = 4 * u, thick = 11 * u, r = 15 * u;
    const ring = () => { c.beginPath(); c.roundRect(x - thick, y - t, w + thick + t, h + t * 2, r); c.roundRect(x, y, w, h, r * 0.6); };
    ring(); c.fillStyle = main; c.fill('evenodd');
    c.save(); ring(); c.clip('evenodd');
    c.fillStyle = accent; c.fillRect(x - thick, y + h * 0.62, w * 0.5 + thick, h); // lower left part
    c.fillStyle = INK;
    c.fillRect(x - thick, y + h * 0.6, thick, 5 * u); c.fillRect(x + w * 0.5, y + h, 6 * u, t * 2); c.fillRect(x + w * 0.62, y - t * 2, 6 * u, t * 2 + u);
    for (let i = 0; i < 5; i++) c.fillRect(x + w - t, y + h * 0.3 + i * 11 * u, t * 3, 5 * u);
    for (const [q, l] of [[0.16, 4], [0.22, 8], [0.72, 8], [0.8, 4]]) c.fillRect(x - thick + 3.5 * u, y + h * q, 4 * u, l * u);
    c.restore();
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
    const low = me.alive && me.hp < LOW_HP, m = at(me.x, me.y);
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
      const s = at(aim.x, aim.y), hit = this.mark > 0, r = (Math.max(26, 66 * size(best)) + (1 - out(n.aimAge / 0.16)) * 30 + (hit ? 5 : 0)) * u;
      const lead = best / (tune.bulletSpeed + Math.hypot(me.vx, me.vy) * 0.5), goal = { x: aim.x + aim.vx * lead, y: aim.y + aim.vy * lead }, q = at(goal.x, goal.y), sure = Math.abs(wrap(angleTo(me, goal) - me.h)) < 0.07;
      c.lineCap = 'butt'; c.lineJoin = 'round';
      const tone = hit ? BAD : sure ? GOLD : CREAM, bend = r * 0.34, gap = r * (sure ? 0.2 : 0.42);
      for (const [w, col] of [[8, INK], [4, tone]] as [number, string][]) { // rounded corners, the lower side thick, marks where the cuts are
        c.strokeStyle = col; c.lineWidth = w * u; c.beginPath();
        for (const a of [-1, 1]) for (const b of [-1, 1]) { c.moveTo(s.x + a * r, s.y + b * gap); c.lineTo(s.x + a * r, s.y + b * (r - bend)); c.quadraticCurveTo(s.x + a * r, s.y + b * r, s.x + a * (r - bend), s.y + b * r); c.lineTo(s.x + a * gap, s.y + b * r); }
        c.stroke();
        const e = w - 4; c.fillStyle = col; c.fillRect(s.x - r * 0.62 - e * u / 2, s.y + r + (3 - e / 2) * u, r * 0.34 + e * u, (4 + e) * u); c.fillRect(s.x + r * 0.28 - e * u / 2, s.y + r + (3 - e / 2) * u, r * 0.34 + e * u, (4 + e) * u);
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

    this.status(me, dt, near, pad, H - pad, sim.left);
    this.board(sim, me, dt, near, pad);
    if (this.land) this.map(sim, me, W - pad, H - pad - 40 * u);

    // Clock: a cut trapezoid hanging from the top edge, with lines running out to the sides.
    const t = Math.ceil(sim.left), late = t <= 20;
    n.late += ((late ? 1 : 0) - n.late) * near(6);
    if (t !== n.second) { n.second = t; n.tick = 0; } else n.tick += dt;
    const thump = late ? Math.max(0, 1 - n.tick / 0.45) : 0, tw = 96 * u, bw = 58 * u, th = 58 * u, mid = W / 2, edge = late ? BAD : CREAM;
    c.beginPath(); c.moveTo(mid - tw - 5 * u, -9 * u); c.lineTo(mid + tw + 5 * u, -9 * u); c.lineTo(mid + bw + 4 * u, th + 4 * u); c.lineTo(mid - bw - 4 * u, th + 4 * u); c.closePath(); c.fillStyle = INK; c.fill();
    if (n.late > 0.02) { c.globalAlpha = n.late * (0.35 + 0.5 * thump); c.fillStyle = '#a3241f'; c.fill(); c.globalAlpha = 1; }
    for (const [w, col, a] of late ? [[9, BAD, 0.3], [2.5, BAD, 1]] as [number, string, number][] : [[7, INK, 1], [2.5, CREAM, 1]] as [number, string, number][]) {
      c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = w * u; c.lineJoin = 'miter'; c.beginPath();
      for (const q of [-1, 1]) { c.moveTo(mid + q * (tw + 78 * u), 9 * u); c.lineTo(mid + q * (tw - 5 * u), 9 * u); c.lineTo(mid + q * bw, th); c.lineTo(mid + q * bw * 0.45, th); }
      c.stroke();
    }
    c.globalAlpha = 1;
    // The dashes along the lower edge run out with the match.
    for (let i = 0; i < 5; i++) { const on = sim.left / MATCH_TIME > i / 5; c.fillStyle = on ? edge : NONE; c.fillRect(mid + (i - 2.5) * 10 * u + 1.5 * u, th - 2 * u, 7 * u, 4 * u); }
    [String(Math.floor(t / 60)), ':', ...String(t % 60).padStart(2, '0')].forEach((s, i) => this.word(s, mid + [-31, -13.5, 6, 29][i] * u * (1 + thump * 0.08), 30 * u, 36 * (1 + thump * 0.08), CREAM, 'center'));
    if (me.run !== n.run) { n.run = me.run; n.runAge = 0; } else n.runAge += dt;
    if (me.run > 0) { // kills in this life, and what the next one is worth
      const k = spring(n.runAge / 0.24), y = th + 25 * u, w = 184 * u, h = 30 * u;
      c.save(); c.translate(mid, y); c.scale(k, k);
      this.slash(-w / 2, -h / 2, w, h); c.fillStyle = INK; c.fill(); this.neon(GOLD, 2, 0.5 + Math.max(0, 1 - n.runAge) * 1.2);
      this.slash(-w / 2, -h / 2, 44 * u, h); c.fillStyle = GOLD; c.fill();
      this.fast(String(me.run), -w / 2 + 22 * u, 0, 25, INK, 'center'); this.fast('U NIZU', -w / 2 + 50 * u, 0.5 * u, 12, CREAM); this.fast('x' + worth(me.run).toFixed(2).replace('.', ','), w / 2 - 12 * u, 0, 18, GOLD, 'right');
      c.restore();
    }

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
    n.rear += dt;
    for (const p of this.pops) {
      p.left -= dt; p.rise += dt * 80;
      const s = at(p.x, p.y);
      if (p.left <= 0 || s.behind) continue;
      const age = 0.75 - p.left, k = spring(age / 0.14) * (p.left < 0.12 ? p.left / 0.12 : 1), y = s.y - 40 * u - p.rise * u;
      if (/\p{L}/u.test(p.text)) this.event(p.text, s.x, y - 24 * u, 19, p.color === '#ffc857' ? GOLD : FINE, k);
      else {
        const tail = p.text.endsWith('!');
        this.loose(p.text, s.x + 44 * u, y, tail ? 34 : 26, p.text.startsWith('-') ? '#ff6a55' : tail ? GOLD : CREAM, k);
        if (tail && age <= dt && n.rear > 0.9) { n.rear = 0; n.rearAt = p; }
        if (n.rearAt === p) this.event('U REP', s.x + 112 * u, y + 2 * u, 14, GOLD, k);
      }
    }
    this.pops = this.pops.filter((p) => p.left > 0);

    // Hints point at your plane; announcements hang under the clock.
    const hint = !me.alive ? '' : me.x < 0 || me.y < 0 || me.x > WORLD || me.y > WORLD ? 'VETAR TE VRAĆA' : me.hot ? 'PREGREJANO,|PUSTI OKIDAČ' : me.tired && me.input.drift ? 'DRIFT JE PRAZAN,|PUSTI SHIFT' : '';
    if (hint !== n.hint) { n.hint = hint; n.hintAge = 0; } else n.hintAge += dt;
    if (hint) this.bubble(hint, m.x, Math.min(H - 96 * u, m.y + 118 * u), 18, spring(n.hintAge / 0.2), m.y > H * 0.45 ? pad + (W / u < 1000 ? 384 : 440) * u : 8 * u, W - pad - 176 * u, me.hot ? CORAL : GOLD);
    n.dead = me.alive ? 0 : n.dead + dt;
    if (!me.alive) {
      const k = spring(n.dead / 0.22), y = H * 0.4, w = (this.wide('OBOREN!', 58) + 100 * u) * k, h = 84 * u * k;
      this.plate(W / 2 - w / 2, y - h / 2, w, h, CORAL, true); this.word('OBOREN!', W / 2, y, 58 * Math.max(0.05, k), CREAM, 'center');
      const back = 'VRAĆAŠ SE ZA ' + Math.max(1, Math.ceil(me.respawn)), tw = this.wide(back, 18), b = tw + 134 * u, x = W / 2 - b / 2;
      this.plate(x, y + 50 * u, b, 36 * u, INK, true); this.word(back, x + 24 * u, y + 68 * u, 18); this.blocks(x + tw + 38 * u, y + 62 * u, 72 * u, 12 * u, 4, 1 - me.respawn / RESPAWN, CREAM, NONE);
    }
    if (this.big && (this.big.left -= dt) > 0) {
      const age = 1.5 - this.big.left, col = this.big.color === '#ffc857' ? GOLD : this.big.color, s = Math.min(42, (W * 0.5) / u / this.big.text.length / 0.8);
      this.event(this.big.text, W / 2 + (1 - out(age / 0.2)) * -120 * u, Math.max(H * 0.2, 140 * u), s, col, spring(age / 0.22) * (this.big.left < 0.12 ? this.big.left / 0.12 : 1));
    }
  }

  /** Bottom left: the life bar, and under it a power bar for every skill. */
  private status(me: Plane, dt: number, near: (r: number) => number, x: number, bottom: number, time: number) {
    const { ctx: c, u, now: n } = this, hp = me.alive ? me.hp / MAX_HP : 0, rh = 25 * u, rowB = bottom - rh, rowA = rowB - rh - 9 * u, top = rowA - 82 * u;
    // What just happened to the plane.
    if (n.last < 0) { n.last = n.hp = n.lost = hp; }
    const tight = this.canvas.width / u < 1000, w = (tight ? 262 : 318) * u, h = 36 * u, s = h * LEAN, spot = (v: number) => s + (w - s) * unit(v);
    if (hp < n.last - 0.001) {
      n.hit = 0; n.lostWait = 0.35;
      for (let i = 0, k = Math.min(16, 6 + (n.last - hp) * 40); i < k; i++) this.bits.push({ x: spot(hp + (n.last - hp) * Math.random()) - s / 2, y: h * Math.random(), vx: (40 + Math.random() * 190) * u, vy: (-150 + Math.random() * 130) * u, r: (2 + Math.random() * 5) * u, left: 0.35 + Math.random() * 0.4, col: i % 3 ? '' : '#fff6d8' });
      if (this.bits.length > 60) this.bits.splice(0, this.bits.length - 60);
    } else if (hp > n.last + 0.001 && me.alive && n.last > 0) n.heal = 0;
    n.last = hp; n.hit += dt; n.heal += dt;
    n.hp = hp < n.hp ? hp : n.hp + (hp - n.hp) * near(7);
    if ((n.lostWait -= dt) <= 0) n.lost = Math.max(n.hp, n.lost - dt * 0.7);
    const bad = hp * MAX_HP < LOW_HP, warn = !bad && hp <= 0.6, healing = n.heal < 0.9, want = bad ? 2 : warn ? 1 : 0;
    n.mix.forEach((v, i) => { n.mix[i] = v + ((i === want ? 1 : 0) - v) * near(16); });
    const goal = healing ? HEAL : [FINE, WARN, BAD][want];
    n.col.forEach((v, i) => { n.col[i] = v + (parseInt(goal.slice(1 + i * 2, 3 + i * 2), 16) - v) * near(20); });
    const col = `rgb(${n.col.map(Math.round).join()})`, pulse = bad ? 0.5 + 0.5 * Math.sin(time * 9) : 0, flash = Math.max(0, 1 - n.hit / 0.26);

    const x0 = x + 92 * u, shake = flash * Math.sin(n.hit * 90) * 4 * u, y = top + 8 * u;
    c.save(); c.translate(shake, 0);
    this.plate(-20 * u, top, x0 + w + 38 * u, 72 * u, INK);
    if (n.mix[2] > 0.02) { c.globalAlpha = n.mix[2] * (0.35 + 0.4 * pulse); this.plate(-20 * u, top, x0 + w + 38 * u, 72 * u, '#8f1d1a'); c.globalAlpha = 1; }
    // Number, then a thick slanted mark in the colour of the state.
    this.fast(String(Math.ceil(me.alive ? me.hp : 0)), x + 72 * u, top + 31 * u, 42 * (1 + flash * 0.12), flash > 0.5 ? CREAM : col, 'right');
    this.word('HP', x + 63 * u, top + 60 * u, 11.5, CREAM, 'right'); c.fillStyle = col; for (let i = 0; i < 3; i++) c.fillRect(x + 4 * u + i * 11 * u, top + 58 * u, (i < 2 ? 8 : 14) * u, 4 * u);
    this.slash(x0 - 13 * u, y - 1 * u, 21 * u, h + 2 * u); c.fillStyle = col; c.fill();

    // The bar itself, with the pilot's name cut into its lower edge.
    c.translate(x0, y);
    const tag = this.wide(me.name, 13.5) + 26 * u, nl = 40 * u, nh = 15 * u, ns = nh * LEAN;
    const shape = () => { c.beginPath(); c.moveTo(s, 0); c.lineTo(w, 0); c.lineTo(w - s, h); c.lineTo(nl + tag, h); c.lineTo(nl + tag + ns, h - nh); c.lineTo(nl + ns, h - nh); c.lineTo(nl, h); c.lineTo(0, h); c.closePath(); };
    const part = (a: number, b: number, fill: string | CanvasGradient) => { const p = a <= 0 ? 0 : spot(a), q = spot(b); c.fillStyle = fill; c.beginPath(); c.moveTo(p, 0); c.lineTo(q, 0); c.lineTo(q - s, h); c.lineTo(a <= 0 ? 0 : p - s, h); c.closePath(); c.fill(); };
    c.save(); shape(); c.fillStyle = '#0d1114'; c.fill(); c.clip();
    if (n.lost > n.hp + 0.002) part(n.hp, n.lost, flash > 0 ? '#fff1cf' : '#ff7a5c');
    if (healing && hp > n.hp + 0.004) part(n.hp, hp, HEAL);
    if (n.hp > 0.002) {
      const fills = [this.paint('fine', w, '#1f8dff', '#1fc3e6', '#3ee29a', '#b4f24d'), this.paint('warn', w, '#ffd23f', '#ff9d1f', '#ff7a1a'), this.paint('bad', w * 0.4, '#ff2a2a', '#ff6a3d')], first = n.mix.indexOf(Math.max(...n.mix));
      part(0, n.hp, fills[first]);
      n.mix.forEach((v, i) => { if (i !== first && v > 0.02) { c.globalAlpha = v; part(0, n.hp, fills[i]); c.globalAlpha = 1; } });
      c.save(); c.beginPath(); c.moveTo(0, 0); c.lineTo(spot(n.hp), 0); c.lineTo(spot(n.hp) - s, h); c.lineTo(0, h); c.closePath(); c.clip();
      c.fillStyle = 'rgba(255,255,255,.26)'; c.fillRect(0, 0, w, h * 0.24); c.fillStyle = 'rgba(8,14,20,.2)'; c.fillRect(0, h * 0.6, w, h);
      // Light steps drift along the bar; quicker while healing.
      const go = (time * (healing ? 1.6 : 0.16)) % 1;
      for (let i = 0; i < 4; i++) { const q = (((i / 4 + go) % 1) * 1.3 - 0.15) * w, z = (i % 2 ? 26 : 44) * u; c.fillStyle = `rgba(255,255,255,${healing ? 0.38 : 0.13})`; this.slash(q, i % 2 ? h * 0.3 : 0, z, h * (i % 2 ? 0.7 : 0.5)); c.fill(); }
      c.restore();
    }
    c.strokeStyle = 'rgba(13,17,20,.55)'; c.lineWidth = 2 * u;
    for (let i = 1; i < 10; i++) { const q = spot(i / 10), a = i === 3 ? 1 : 0.42; c.beginPath(); c.moveTo(q, 0); c.lineTo(q - s * a, h * a); c.stroke(); } // the long mark is where it gets critical
    c.restore();
    shape(); this.neon(col, 2.5, bad ? 0.7 + pulse : healing ? 1.6 : 0.8 + flash);
    this.fast(me.name, nl + tag / 2 + ns * 0.5, h - nh / 2 + 1.5 * u, 13.5, CREAM, 'center');
    // Thin line with the state of the plane, ending in dashes.
    const say = !me.alive ? 'OBOREN' : healing ? 'POPRAVKA' : bad ? 'KRITIČNO' : warn ? 'OŠTEĆEN' : 'SPREMAN', ly = h + 15 * u, sw = this.wide(say, 12.5), sx = w - s - 74 * u - sw;
    c.fillStyle = col; c.fillRect(16 * u, ly - u, sx - 26 * u, 2 * u); this.word(say, sx, ly, 12.5, bad || healing ? col : CREAM);
    c.fillStyle = col; for (const [q, l] of [[10, 9], [23, 9], [36, 22]]) c.fillRect(sx + sw + q * u, ly - u, l * u, 2 * u);

    // The hit: a slanted flash where the bar now ends, and squares flying off.
    const hx = spot(hp) - s / 2;
    if (flash > 0) for (const [len, wide, lean, col2] of [[66, 15, 1, '#ffffff'], [48, 8, 1.9, '#ffe08a'], [36, 7, 0.1, col]] as [number, number, number, string][]) {
      const L = len * u * (0.6 + 0.4 * out(n.hit / 0.08)), k = lean * LEAN; c.globalAlpha = flash;
      this.poly(col2, hx + L * k, h / 2 - L, hx + wide * u * flash, h / 2, hx - L * k, h / 2 + L, hx - wide * u * flash, h / 2);
    }
    for (const b of this.bits) {
      b.left -= dt; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 420 * u * dt; b.vx *= 1 - Math.min(1, 1.6 * dt);
      if (b.left <= 0) continue;
      c.globalAlpha = Math.min(1, b.left * 5); c.fillStyle = b.col || col; c.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
    }
    if (this.bits.length) this.bits = this.bits.filter((b) => b.left > 0);
    if (healing) for (let i = 0; i < 4; i++) { // small plus signs rise while it mends
      const q = unit(n.heal / 0.9 * 1.4 - i * 0.12), a = 5 * u, px = spot(hp) - s / 2 - i * 26 * u, py = -6 * u - q * 22 * u; if (q <= 0 || q >= 1) continue;
      c.globalAlpha = 1 - q; c.fillStyle = HEAL; c.fillRect(px - a, py - a * 0.36, a * 2, a * 0.72); c.fillRect(px - a * 0.36, py - a, a * 0.72, a * 2);
    }
    c.globalAlpha = 1; c.restore();

    // Skills. Full = ready, so the guns show how cool they are.
    const boost = me.boostLeft > 0 ? me.boostLeft / tune.boostTime : 1 - me.boostWait / Math.max(0.01, tune.boostDelay), roll = me.roll > 0 ? me.roll / ROLL.time : 1 - me.rollWait / ROLL.wait, gun = 1 - me.heat;
    n.boost += (boost - n.boost) * near(24); n.drift += (me.stamina - n.drift) * near(20); n.roll += (roll - n.roll) * near(24); n.gun += (gun - n.gun) * near(24);
    const mood = (use: boolean, off: boolean, full: boolean): Mood => (use ? 'use' : off ? 'off' : full ? 'full' : 'load');
    const moods = [mood(me.boostLeft > 0, false, boost >= 1), mood(me.drifting, me.tired, me.stamina >= 0.99), mood(me.roll > 0, false, me.rollWait <= 0), mood(false, me.hot, me.heat < 0.02)];
    moods.forEach((m, i) => { const ok = m === 'full' ? 1 : 0; if (ok && !n.was[i]) n.ready[i] = 0; else n.ready[i] += dt; n.was[i] = ok; });
    const cw = (tight ? 178 : 203) * u, step = (rh + 9 * u) * LEAN, beat = 0.6 + 0.6 * Math.sin(time * 14), gx = x + cw + 6 * u;
    this.power('BOOST', 'SPACE', x + step, rowA, cw, rh, n.boost, moods[0], '#36c5ff', 3, n.ready[0], beat);
    this.power(me.tired ? 'PRAZAN' : 'DRIFT', 'SHIFT', x, rowB, cw, rh, n.drift, moods[1], GOLD, 2, n.ready[1], beat);
    this.power('OKRET', 'Q', gx + step, rowA, cw, rh, n.roll, moods[2], '#b79bff', 1, n.ready[2], beat);
    this.power(me.hot ? 'PREGREJAN' : 'TOP', 'E', gx, rowB, cw, rh, n.gun, moods[3], me.heat > 0.65 ? '#ff7a3d' : '#ffe9c0', 5, n.ready[3], beat);

    // A found weapon: its own tag in its colour, with the seconds left.
    if (me.weapon !== n.weapon) { n.weapon = me.weapon; n.weaponAge = 0; } else n.weaponAge += dt;
    if (me.weapon === 'gun') return;
    const k = out(n.weaponAge / 0.2), tint = PICK_COLOR[me.weapon], ending = me.weaponLeft < 2.5 && Math.sin(time * 16) > 0, ty = top - 44 * u, tw = 258 * u, tx = x - (1 - k) * 300 * u;
    this.slash(tx - 3 * u, ty - 3 * u, tw + 6 * u, 40 * u); c.fillStyle = INK; c.fill();
    this.slash(tx, ty, 54 * u, 34 * u); c.fillStyle = tint; c.fill(); this.icon(me.weapon, tx + 27 * u, ty + 17 * u, 12 * u, CREAM);
    this.fast(WEAPONS[me.weapon], tx + 64 * u, ty + 11.5 * u, 16); this.fast(String(Math.ceil(me.weaponLeft)), tx + tw - 18 * u, ty + 17 * u, 24, ending ? BAD : CREAM, 'right');
    this.blocks(tx + 60 * u, ty + 23 * u, 140 * u, 6 * u, 9, me.weaponLeft / WEAPON_TIME, ending ? BAD : tint, NONE, 0, 2);
    this.slash(tx, ty, tw, 34 * u); this.neon(ending ? BAD : tint, 2, 0.8);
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
      if (!mine) this.plate(x + 202 * u, y, 6 * u + h * LEAN, h, i ? NONE : GOLD, true);
      this.word(String(all.indexOf(p) + 1), x + 6 * u, mid, 15, mine ? CREAM : DIM, 'center');
      c.fillStyle = mine ? CREAM : pilot(p.id); c.fillRect(x + 20 * u, y + 7 * u, 13 * u, 13 * u);
      this.word(p.name, x + 42 * u, mid, 17, ink);
      this.word(String(Math.round(row.score)), x + 188 * u, mid, big, ink, 'right');
    }
  }

  /** Bottom right: the whole map, north up. */
  private map(sim: Sim, me: Plane, right: number, bottom: number) {
    const { ctx: c, u } = this, s = 150 * u, x = right - s, y = bottom - s, px = (v: number) => (Math.min(WORLD, Math.max(0, v)) / WORLD) * s;
    c.fillStyle = INK; c.beginPath(); c.roundRect(x - 14 * u, y - 7 * u, s + 21 * u, s + 14 * u, 18 * u); c.fill();
    c.save(); c.beginPath(); c.roundRect(x, y, s, s, 9 * u); c.clip();
    c.drawImage(this.land!, x, y, s, s);
    for (const k of sim.pickups) { const q = x + px(k.x), w = y + px(k.y), r = 3.6 * u; this.poly(CREAM, q - r, w - r, q + r, w - r, q + r, w + r, q - r, w + r); c.fillStyle = PICK_COLOR[k.kind]; c.fillRect(q - r + u, w - r + u, 2 * (r - u), 2 * (r - u)); }
    const dot = (a: number, b: number, r: number, col: string) => { c.fillStyle = INK; c.beginPath(); c.arc(x + px(a), y + px(b), (r + 1.6) * u, 0, 7); c.fill(); c.fillStyle = col; c.beginPath(); c.arc(x + px(a), y + px(b), r * u, 0, 7); c.fill(); };
    if (sim.zep.alive) { c.save(); c.translate(x + px(sim.zep.x), y + px(sim.zep.y)); c.rotate(sim.zep.h); for (const [a, col] of [[1.8, INK], [0, GOLD]] as [number, string][]) { c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, (3.6 + a) * u, (8 + a) * u, 0, 0, 7); c.fill(); } c.restore(); }
    for (const p of sim.planes) if (p !== me && p.alive) dot(p.x, p.y, 3.8, pilot(p.id));
    if (me.alive) { c.save(); c.translate(x + px(me.x), y + px(me.y)); c.rotate(me.h); const r = 7 * u; this.poly(INK, 0, -r * 1.75, r * 1.35, r * 1.35, 0, r * 0.8, -r * 1.35, r * 1.35); this.poly(CREAM, 0, -r * 1.1, r * 0.82, r * 0.88, 0, r * 0.44, -r * 0.82, r * 0.88); c.restore(); }
    c.restore();
    this.frame(x, y, s, s, CREAM, me.alive && me.hp < LOW_HP ? BAD : pilot(me.id));
  }
}
