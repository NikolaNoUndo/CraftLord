// The HUD: slanted plates of ink with bright bars. Colour always
// means something: a pilot, a weapon, a skill, or how well your plane is doing.
import { LOW_HP, MATCH_TIME, MAX_HP, PERFECT, PRIZE, ROLL, WEAPON_TIME, WORLD, ZEP, tune, worth } from '../sim/config';
import { type Plane, type Sim, type Weapon, angleTo, wrap } from '../sim/sim';
import { type GameMap, LAND } from './map';
import { PICK_COLOR, WEAPONS } from './colors';
import type { HdView } from './hd';
import { COATS, NUMBER } from './models';

const INK = '#161c20', CREAM = '#fbf4e2', CORAL = '#d9483b', GOLD = '#f2b134', DIM = '#8e8d84', NONE = '#2b343a';
const FINE = '#35d3e8', BAD = '#ff4338';
const PANEL = 90, TILT = 0.34, SCALE = 0.72; // your panel: height, and how much it leans
const SHELL = '#0a0a0b', SLOT = '#3c3d40', GREY = '#77787c', READY = '#f4f4f1';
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
type Icon = 'boost' | 'drift' | 'roll' | 'power' | Weapon;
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
  power: (c) => { solid(c, 0.2, -1, -0.62, 0.16, -0.06, 0.16, -0.2, 1, 0.62, -0.22, 0.06, -0.22); },
  gun: (c) => { round(c, -0.38, 0.2, 0.27, 0.95); round(c, 0.38, 0.2, 0.27, 0.95); },
  triple: (c) => { for (const a of [-0.55, 0, 0.55]) { c.save(); c.translate(0, 0.75); c.rotate(a); round(c, 0, -0.65, 0.22, 0.85); c.restore(); } },
  rapid: (c) => { for (const [x, y] of [[-0.55, 0.3], [0, -0.05], [0.55, 0.3]]) round(c, x, y, 0.2, 0.75); line(c, 0.16, 0, 0.62, 0, 0.92); },
  rocket: (c) => { c.save(); c.rotate(0.6); c.beginPath(); c.moveTo(-0.3, 0.4); c.lineTo(-0.3, -0.35); c.quadraticCurveTo(-0.24, -0.85, 0, -1.02); c.quadraticCurveTo(0.24, -0.85, 0.3, -0.35); c.lineTo(0.3, 0.4); c.closePath(); c.fill(); solid(c, -0.36, -0.1, -0.36, 0.42, -0.74, 0.62, -0.74, 0.3); solid(c, 0.36, -0.1, 0.36, 0.42, 0.74, 0.62, 0.74, 0.3); solid(c, -0.22, 0.52, 0.22, 0.52, 0, 1.02); c.restore(); },
};

interface Row { y: number; score: number; pop: number; hp: number }
const start = () => ({ hp: 1, lost: 1, lostWait: 0, last: -1, hit: 9, heal: 9, mix: [1, 0, 0], low: 0, late: 0, boost: 1, drift: 1, roll: 1, gun: 1, ready: [9, 9, 9, 9], was: [1, 1, 1, 1], weapon: 'gun' as Weapon, weaponAge: 9, powerAge: 9, run: 0, runAge: 9, aim: -1, aimAge: 0, ring: 0, ringAt: 0, ringHit: 0, dead: 0, hint: '', hintAge: 0, second: -1, tick: 9, rear: 9, rearAt: undefined as unknown });

export const ranking = (sim: Sim) => [...sim.planes].sort((a, b) => b.score - a.score || a.deaths - b.deaths);

export class Hud {
  private ctx: CanvasRenderingContext2D;
  private feed: { text: string; left: number }[] = [];
  private mark = 0;
  private pain = 0;
  private big?: { text: string; color: string; left: number };
  private pops: { x: number; y: number; text: string; color: string; left: number; rise: number }[] = [];
  private u = 1;
  private art = new Map<string, HTMLCanvasElement>(); // words with an outline, drawn once
  private rows: (Row | undefined)[] = [];
  private feedY = new WeakMap<object, number>();
  private now = start();
  private paints = new Map<string, CanvasGradient>();
  private land?: HTMLCanvasElement;

  constructor(private canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

  say(text: string) { this.feed.unshift({ text, left: 4 }); this.feed.length = Math.min(4, this.feed.length); }
  hitMark() { this.mark = 0.15; }
  hurt() { this.pain = 0.3; }
  /** Big words in the middle of the screen: DUPLO!, CEPELIN!... */
  shout(text: string, color: string) { this.big = { text, color, left: 1.5 }; }
  /** A number that floats up from a place on the map. */
  pop(x: number, y: number, text: string, color: string) { this.pops.push({ x: x + (Math.random() - 0.5) * 18, y, text, color, left: 0.75, rise: 0 }); }

  resize(w: number, h: number, dpr: number) {
    const c = this.canvas, d = Math.min(dpr, Math.sqrt(8e6 / Math.max(1, w * h))), css = Math.min(1.6, Math.max(0.78, Math.min(h / 820, w / 1150)));
    c.width = Math.max(1, Math.round(w * d)); c.height = Math.max(1, Math.round(h * d));
    c.style.width = w + 'px'; c.style.height = h + 'px';
    this.u = d * css; this.art.clear(); this.paints.clear();
    document.documentElement.style.setProperty('--u', css.toFixed(3) + 'px'); // buttons line up with the HUD
  }
  reset() { this.feed = []; this.pops = []; this.big = undefined; this.rows = []; this.now = start(); this.mark = this.pain = 0; }
  fontReady() { this.art.clear(); }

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
  draw(sim: Sim, me: Plane, view: HdView, dt: number, playing: boolean) {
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
      if (p.id === me.lock) { best = d; aim = p; }
      else if (me.lock < 0 && d < best && Math.abs(wrap(angleTo(me, p) - me.h)) < 0.42 && p.shield <= 0) { best = d; aim = p; }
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
      const tone = hit ? BAD : sure ? GOLD : me.hold > 0.5 ? FINE : CREAM, // blue: you are holding on to it
         bend = r * 0.34, gap = r * (sure ? 0.2 : 0.42);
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

    this.face3d = view.portrait;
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
    if (hint) this.bubble(hint, m.x, Math.min(H - 96 * u, m.y + 118 * u), 18, spring(n.hintAge / 0.2), m.y > H * 0.45 ? pad + 330 * u : 8 * u, W - pad - 176 * u, me.hot ? CORAL : GOLD);
    n.dead = me.alive ? 0 : n.dead + dt;
    if (!me.alive) {
      const k = spring(n.dead / 0.22), y = H * 0.4, w = (this.wide('OBOREN!', 58) + 100 * u) * k, h = 84 * u * k;
      this.plate(W / 2 - w / 2, y - h / 2, w, h, CORAL, true); this.word('OBOREN!', W / 2, y, 58 * Math.max(0.05, k), CREAM, 'center');
      const back = 'VRAĆAŠ SE ZA ' + Math.max(1, Math.ceil(me.respawn)), tw = this.wide(back, 18), b = tw + 134 * u, x = W / 2 - b / 2;
      this.plate(x, y + 50 * u, b, 36 * u, INK, true); this.word(back, x + 24 * u, y + 68 * u, 18); this.blocks(x + tw + 38 * u, y + 62 * u, 72 * u, 12 * u, 4, 1 - me.respawn / tune.respawn, CREAM, NONE);
    }
    if (this.big && (this.big.left -= dt) > 0) {
      const age = 1.5 - this.big.left, col = this.big.color === '#ffc857' ? GOLD : this.big.color, s = Math.min(42, (W * 0.5) / u / this.big.text.length / 0.8);
      this.event(this.big.text, W / 2 + (1 - out(age / 0.2)) * -120 * u, Math.max(H * 0.2, 140 * u), s, col, spring(age / 0.22) * (this.big.left < 0.12 ? this.big.left / 0.12 : 1));
    }
  }

  /** A path with rounded corners: x, y and radius of every corner. */
  private bent(...p: [number, number, number][]) {
    const c = this.ctx, n = p.length, a = p[n - 1], b = p[0];
    c.beginPath(); c.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    p.forEach(([x, y, r], i) => { const q = p[(i + 1) % n]; c.arcTo(x, y, q[0], q[1], r); });
    c.closePath();
  }
  /** A slanted block with rounded corners from y0 to y1. Everything on the panel leans the same way: x is measured on its lower edge. */
  private block(x: number, y0: number, w: number, y1: number, r: number) {
    const a = (PANEL - y0) * TILT, b = (PANEL - y1) * TILT;
    this.bent([x + a, y0, r], [x + w + a, y0, r], [x + w + b, y1, r], [x + b, y1, r]);
  }
  /** Fills the clipped bar between two shares of its length, with leaning ends. */
  private span(x: number, w: number, a: number, b: number, fill: string | CanvasGradient) {
    if (b - a < 0.002) return;
    const c = this.ctx, s = PANEL * TILT, p = a <= 0 ? x - 9 : x + w * a, q = b >= 1 ? x + w + 9 : x + w * b;
    c.fillStyle = fill; c.beginPath(); c.moveTo(p + s, 0); c.lineTo(q + s, 0); c.lineTo(q, PANEL); c.lineTo(p, PANEL); c.closePath(); c.fill();
  }

  /** Bottom left: pause, your pilot, life with the drift bar under it, and three skills. */
  private status(me: Plane, dt: number, near: (r: number) => number, x: number, bottom: number, time: number) {
    const { ctx: c, now: n } = this, u = this.u * SCALE, hp = me.alive ? me.hp / MAX_HP : 0;
    // What just happened to the plane.
    if (n.last < 0) n.last = n.hp = n.lost = hp;
    if (hp < n.last - 0.001) { n.hit = 0; n.lostWait = 0.45; } else if (hp > n.last + 0.05 && me.alive && n.last > 0) n.heal = 0;
    n.last = hp; n.hit += dt; n.heal += dt;
    n.hp = hp < n.hp ? hp : n.hp + (hp - n.hp) * near(7);
    if ((n.lostWait -= dt) <= 0) n.lost = Math.max(n.hp, n.lost - dt * 0.55);
    const bad = hp * MAX_HP < LOW_HP, warn = !bad && hp <= 0.6, healing = n.heal < 0.7, want = bad ? 2 : warn ? 1 : 0;
    n.mix.forEach((v, i) => { n.mix[i] = v + ((i === want ? 1 : 0) - v) * near(12); });
    const flash = Math.max(0, 1 - n.hit / 0.22), pulse = bad && me.alive ? 0.5 + 0.5 * Math.sin(time * 9) : 0;

    const L = 146, bar = 262, R = L + bar, M = L + 112; // the bar gets thin at M
    c.save(); c.translate(x + flash * Math.sin(n.hit * 80) * 3 * u, bottom - PANEL * u); c.scale(u, u);
    const at = (px: number, y: number) => px + (PANEL - y) * TILT;

    // One black body with a step on the right, and a second one for the skills.
    this.bent([at(-7, 0), 0, 13], [at(R + 9, 0), 0, 13], [at(R + 9, 54), 54, 11], [at(M + 24, 54), 54, 16], [at(M + 8, PANEL), PANEL, 13], [at(-7, PANEL), PANEL, 13]);
    c.fillStyle = SHELL; c.fill();

    // Pause: also a button, see pauseHit().
    this.block(0, 7, 29, PANEL - 7, 6); c.fillStyle = GREY; c.fill();
    c.fillStyle = SHELL; for (const q of [7.5, 17]) { const a = 25, b = PANEL - 25; c.beginPath(); c.moveTo(at(q, a), a); c.lineTo(at(q + 5.5, a), a); c.lineTo(at(q + 5.5, b), b); c.lineTo(at(q, b), b); c.closePath(); c.fill(); }
    this.pauseBox = [x, bottom - PANEL * u, (29 + PANEL * TILT) * u, PANEL * u];

    // Your pilot.
    c.save(); this.block(36, 7, 100, PANEL - 7, 9); c.fillStyle = SLOT; c.fill(); c.clip();
    const pic = this.face3d!(me.id, bad), jump = flash * 3;
    c.imageSmoothingQuality = 'high'; c.drawImage(pic, 36, 6 + jump, 126, 80);
    if (flash > 0) { c.globalAlpha = flash * 0.55; c.fillStyle = '#ff3b2e'; c.fillRect(30, 0, 150, PANEL); }
    if (pulse > 0) { c.globalAlpha = pulse * 0.22; c.fillStyle = '#ff2a1f'; c.fillRect(30, 0, 150, PANEL); }
    if (!me.alive) { c.globalAlpha = 0.62; c.fillStyle = SHELL; c.fillRect(30, 0, 150, PANEL); }
    c.restore();

    // The number painted on the wings, so you know your own plane from afar.
    const num = String(NUMBER[me.id % NUMBER.length]);
    this.block(33, PANEL - 41, 36, PANEL - 5, 7); c.fillStyle = SHELL; c.fill();
    this.plain(num, at(51, PANEL - 23), PANEL - 22.5, 33, READY, 'center');

    // Life: thick at the start, thin where the drift bar begins.
    c.save();
    this.bent([at(L, 7), 7, 6], [at(R, 7), 7, 4], [at(R, 25), 25, 4], [at(M + 13, 25), 25, 12], [at(M - 5, 48), 48, 12], [at(L, 48), 48, 6]);
    c.fillStyle = SLOT; c.fill(); c.clip();
    this.span(L, bar, n.hp, n.lost, flash > 0.45 ? '#ffffff' : bad ? '#ffe3c2' : '#dd1f08');
    const left = L + 20, fills = [this.paint('life', bar, '#7fce22', '#86d321', '#b4e712', '#e2fb00'), this.paint('worn', bar * 0.62, '#ff9a16', '#ffb31c', '#ffe436'), this.paint('low', bar * 0.34, '#ff2d1c', '#ff5a24', '#ff8f2e')];
    // The gradients start at 0, so the picture is moved instead.
    const draw = (fill: string | CanvasGradient) => { c.save(); c.translate(left, 0); this.span(L - left, bar, 0, n.hp, fill); c.restore(); }, first = n.mix.indexOf(Math.max(...n.mix));
    if (n.hp > 0) { draw(fills[first]); n.mix.forEach((v, i) => { if (i !== first && v > 0.02) { c.globalAlpha = v; draw(fills[i]); c.globalAlpha = 1; } }); }
    if (healing) { c.globalAlpha = 1 - n.heal / 0.7; this.span(L, bar, 0, Math.max(hp, n.hp), '#ffffff'); c.globalAlpha = 1; }
    c.restore();

    // The number, on its own dark ground so it never fights with a colour.
    this.plain(String(Math.ceil(me.alive ? me.hp : 0)) + ' / ' + MAX_HP, at(L + 3, 68), 68.5, 23, bad ? (pulse > 0.5 ? '#ff6a55' : '#ff9a8a') : '#ffffff');

    // Drift, with a mark at half: an empty bar works again from there.
    n.drift += (me.stamina - n.drift) * near(20);
    const D = M + 19, dw = R - D;
    c.save(); this.block(D, 30, dw, 48, 4); c.fillStyle = SLOT; c.fill(); c.clip();
    c.save(); c.translate(D, 0); this.span(0, dw, 0, n.drift, me.tired ? '#7d3a4c' : this.paint('drift', dw + 20, '#8f76d6', '#a87bd8', '#ee6fb4')); c.restore();
    if (me.drifting) { c.globalAlpha = 0.35; this.span(D, dw, 0, n.drift, '#ffffff'); c.globalAlpha = 1; }
    c.restore();
    const mx = at(D + dw / 2, 39), wide = 4.4, on = !me.tired || Math.sin(time * 14) > 0;
    c.beginPath(); c.moveTo(mx - wide, 28.5); c.lineTo(mx + wide, 28.5); c.lineTo(mx - wide, 49.5); c.lineTo(mx + wide, 49.5); c.closePath(); c.fillStyle = on ? '#e8230c' : '#ffffff'; c.strokeStyle = SHELL; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke(); c.fill();

    // Skills: white means ready, grey fills up while it loads.
    const boost = me.boostLeft > 0 ? me.boostLeft / tune.boostTime : 1 - me.boostWait / Math.max(0.01, tune.boostDelay), roll = me.roll > 0 ? me.roll / ROLL.time : 1 - me.rollWait / ROLL.wait;
    n.boost += (boost - n.boost) * near(24); n.roll += (roll - n.roll) * near(24); n.gun += (1 - me.heat - n.gun) * near(24);
    const cells: [Icon, number, boolean, boolean, string][] = [
      ['boost', n.boost, me.boostLeft > 0, me.boostLeft <= 0 && boost < 1, '#3fd0ff'], ['roll', n.roll, me.roll > 0, me.roll <= 0 && me.rollWait > 0, '#3fd0ff'], [me.weapon, n.gun, false, me.hot, me.heat > 0.65 ? '#ff8a2e' : READY]];
    const X = M + 25, room = R + 2 - X, one = (room - 10) / 3;
    this.block(X - 6, 59, room + 13, PANEL, 9); c.fillStyle = SHELL; c.fill();
    let cx = X;
    cells.forEach(([icon, v, use, wait, tone], i) => {
      const w = one, y0 = 64, y1 = PANEL - 5, my = (y0 + y1) / 2, gun = i === 2, hot = gun && me.hot;
      if (!wait && !n.was[i]) n.ready[i] = 0; else n.ready[i] += dt;
      n.was[i] = wait ? 0 : 1;
      const pop = Math.max(0, 1 - n.ready[i] / 0.3), ix = at(cx + w / 2, my);
      const marks = (col: string) => this.icon(icon, ix, my, 8, col);
      c.save(); this.block(cx, y0, w, y1, 4); c.fillStyle = hot && Math.sin(time * 14) > 0 ? '#7a1a10' : SLOT; c.fill(); c.clip();
      marks('#c9cacd');
      const s = PANEL * TILT, q = cx + w * unit(v) + (v >= 0.995 ? 9 : 0);
      c.beginPath(); c.moveTo(cx - 9 + s, 0); c.lineTo(q + s, 0); c.lineTo(q, PANEL); c.lineTo(cx - 9, PANEL); c.closePath(); c.clip();
      c.fillStyle = hot ? '#e8230c' : use ? tone : wait ? '#7f8187' : gun ? tone : READY; c.fillRect(cx - 9, 0, w + 60, PANEL);
      if (pop > 0 && !gun) { c.globalAlpha = pop; c.fillStyle = '#3fd0ff'; c.fillRect(cx - 9, 0, w + 60, PANEL); c.globalAlpha = 1; }
      marks(hot ? '#ffffff' : SHELL);
      c.restore();
      cx += w + 5;
    });

    // A found weapon and the airship's prize: tags above, with the seconds left.
    if (me.weapon !== n.weapon) { n.weapon = me.weapon; n.weaponAge = 0; } else n.weaponAge += dt;
    n.powerAge = me.power > 0 ? n.powerAge + dt : 0;
    const h = 44, W = 214, tag = (icon: Icon, text: string, tint: string, left: number, all: number, age: number) => {
      const k = out(age / 0.2), ending = left < 2.5 && Math.sin(time * 16) > 0, up = (h + 7) * TILT;
      c.translate(0, -h - 7); c.save(); c.translate(PANEL * TILT - (1 - k) * 320, 0); // carries on along the slant of the panel
      const go = (y: number) => (h - y) * TILT, slab = (a: number, y0: number, w: number, y1: number, r: number) => this.bent([a + go(y0), y0, r], [a + w + go(y0), y0, r], [a + w + go(y1), y1, r], [a + go(y1), y1, r]);
      slab(-4, 0, W + 8, h, 11); c.fillStyle = SHELL; c.fill();
      slab(2, 6, 40, h - 6, 5); c.fillStyle = tint; c.fill(); this.icon(icon, 22 + go(h / 2), h / 2, 11, '#ffffff');
      this.plain(text, 51 + go(15), 15, 16, '#ffffff'); this.plain(String(Math.ceil(left)), W - 8 + go(20), 20, 24, ending ? '#ff6a55' : '#ffffff', 'right');
      c.save(); slab(49, 28, 118, h - 7, 3); c.fillStyle = SLOT; c.fill(); c.clip(); c.fillStyle = ending ? '#e8230c' : tint; c.fillRect(49, 0, (118 + go(28)) * unit(left / all), h); c.restore();
      c.restore(); c.translate(up, 0);
    };
    if (me.power > 0) tag('power', 'DUPLA ŠTETA', '#e59a0c', me.power, PRIZE.time, n.powerAge);
    if (me.weapon !== 'gun') tag(me.weapon, WEAPONS[me.weapon], PICK_COLOR[me.weapon], me.weaponLeft, WEAPON_TIME, n.weaponAge);
    c.restore();
  }
  /** Upright text in panel units (the panel is already scaled). */
  private plain(s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left') {
    const c = this.ctx; c.font = `700 ${size}px Jost, "Century Gothic", sans-serif`; c.letterSpacing = size * 0.02 + 'px'; c.textBaseline = 'alphabetic';
    c.textAlign = align; c.fillStyle = color; c.fillText(s, x, y + size * 0.35);
  }
  private face3d?: HdView['portrait'];
  private pauseBox = [0, 0, 0, 0];
  /** Is this spot (in screen pixels) on the pause button? */
  pauseHit(x: number, y: number) { const k = this.canvas.width / Math.max(1, this.canvas.clientWidth), [a, b, w, h] = this.pauseBox; return x * k > a && x * k < a + w && y * k > b && y * k < b + h; }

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
