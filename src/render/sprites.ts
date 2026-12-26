// Placeholder sprites, drawn in code. To use hand-drawn art instead, replace an
// entry in buildAtlas() with an image: anything that is a canvas or <img> works.
import { makeRng } from '../sim/rng';
import { PICKUPS, type PickupKind } from '../sim/sim';
import { Px } from './px';

const INK = '#0c110f';

function tree(seed: number, w: number, h: number, pal: string[], pine = false) {
  const p = new Px(w + 2, h + 2), r = makeRng(seed);
  const [dark, mid, light, spark] = pal;
  if (pine) {
    for (let y = 1; y <= h; y++) {
      const half = Math.max(0.6, ((y % 4) * 0.5 + (y / h) * w * 0.42));
      for (let x = Math.ceil(w / 2 + 1 - half); x <= w / 2 + 1 + half - 1; x++)
        p.set(x, y, x < w / 2 && y % 4 < 2 ? light : y % 4 === 3 ? dark : mid);
    }
    return p.outline(INK).canvas();
  }
  const n = 4 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const rad = h * (0.26 + r() * 0.1);
    const cx = 1 + rad + r() * (w - 2 * rad), cy = 1 + rad + (i / (n - 1)) * (h - 2 * rad);
    p.disc(cx, cy, rad, (dx, dy) => {
      const l = -dx * 0.6 - dy + (r() - 0.5) * 0.35;
      return l > 0.75 ? light : l < -0.5 ? dark : mid;
    });
  }
  for (let i = 0; i < 2; i++) {
    const x = 2 + r() * (w - 3), y = 3 + r() * (h - 4);
    if (p.has(x | 0, y | 0)) p.set(x, y, spark);
  }
  return p.outline(INK).canvas();
}

function house(w: number, roof: string[], wall: string[], gable: boolean) {
  const p = new Px(w + 2, 17), [rl, rm, rd] = roof, [wl, wd] = wall;
  if (gable) {
    const g = 7; // gable end on the left, long roof to the right
    for (let y = 0; y < 8; y++) {
      const s = Math.abs(3 - y);
      p.rect(1 + g - 3 - Math.min(y, 3), 1 + y, 1 + Math.min(y, 3) * 2, 1, wl);
      p.rect(1 + g - 2 + Math.min(y, 3), 1 + y, w - g + 2 - (y > 5 ? 0 : 1), 1, y < 1 ? rl : y > 6 ? rd : (s + y) % 3 ? rm : rl);
    }
    p.rect(1, 8, g, 7, wl);
    p.rect(1 + g, 9, w - g, 6, wd);
    p.rect(3, 11, 2, 4, INK);
    p.set(4, 7, INK);
    p.rect(w - 4, 11, 2, 1, INK);
  } else {
    p.rect(1, 1, w, 8, rm);
    p.rect(1, 1, w, 1, rl);
    p.rect(1, 8, w, 1, rd);
    for (let x = 3; x < w; x += 4) p.rect(x, 3 + (x % 3), 2, 1, rl);
    p.rect(1, 9, w, 6, wl);
    p.rect(1, 14, w, 1, wd);
    p.rect(3, 11, 2, 1, INK);
    p.rect(w - 5, 11, 2, 4, INK);
    p.rect(w - 4, 0, 2, 3, wl);
  }
  return p.outline(INK).canvas();
}

function castle() {
  const p = new Px(66, 60);
  const L = '#a3a49c', M = '#7b7d7a', D = '#4e5152', R = '#6e3a3c', RD = '#4b262c', RL = '#8f5450', G = '#e6cf72';
  const wall = (x: number, y: number, w: number, h: number) => {
    p.rect(x, y, w, h, M);
    p.rect(x, y, w, 1, L);
    p.rect(x + Math.floor(w * 0.66), y + 1, Math.ceil(w * 0.34), h - 1, D);
    for (let i = 0; i < w; i += 3) p.rect(x + i, y - 1, 2, 1, L);
    for (let i = 0; i < (w * h) / 40; i++) p.rect(x + 1 + ((i * 7) % Math.max(1, w - 3)), y + 3 + ((i * 11) % Math.max(1, h - 4)), 2, 1, D);
  };
  const roof = (cx: number, y: number, half: number, h: number) => {
    for (let j = 0; j < h; j++) {
      const s = Math.round((half * (j + 1)) / h);
      p.rect(cx - s, y + j, s, 1, RL); p.rect(cx, y + j, s, 1, j % 3 ? R : RD);
    }
  };
  const lit = (x: number, y: number) => p.rect(x, y, 1, 2, G);
  const cut = () => p.outline(INK);
  wall(24, 14, 18, 30); roof(33, 2, 11, 11); lit(28, 19); lit(33, 19); lit(37, 19); cut();
  wall(8, 22, 10, 26); roof(13, 12, 6, 9); lit(12, 27); cut();
  wall(48, 20, 10, 28); roof(53, 10, 6, 9); lit(52, 25); cut();
  wall(16, 32, 34, 18); cut();
  wall(3, 42, 60, 14); cut();
  wall(27, 38, 12, 18); roof(33, 31, 7, 6); p.rect(30, 48, 6, 8, INK); p.rect(31, 47, 4, 1, INK); cut();
  wall(2, 38, 9, 18); wall(55, 38, 9, 18); lit(6, 43); lit(59, 43);
  return p.outline(INK).canvas();
}

function church() {
  const p = new Px(28, 40);
  for (let j = 0; j < 13; j++) p.rect(7 - Math.floor(j / 3), 3 + j, 1 + Math.floor(j / 3) * 2, 1, j % 2 ? '#34403f' : '#48585a');
  p.rect(7, 0, 1, 3, '#a9a79a');
  p.rect(3, 16, 9, 22, '#8f9189'); p.rect(9, 16, 3, 22, '#5f6361'); p.rect(6, 20, 2, 4, INK); p.outline(INK);
  p.rect(12, 20, 14, 8, '#3f4b4b'); p.rect(12, 20, 14, 1, '#5d6d6c');
  p.rect(12, 28, 14, 10, '#7d807a'); for (const x of [14, 18, 22]) p.rect(x, 30, 2, 5, '#e0c66a');
  p.rect(6, 32, 3, 6, INK);
  return p.outline(INK).canvas();
}

function windmill() {
  const p = new Px(20, 34);
  for (let y = 9; y < 32; y++) {
    const s = 4 + Math.floor((y - 9) / 7);
    p.rect(10 - s, y, s * 2, 1, '#c9c8bd'); p.rect(11, y, s - 1, 1, '#8f918c');
  }
  p.disc(10, 8, 5.5, (dx, dy) => (dx + dy < -0.4 ? '#7a6250' : '#54443b'));
  p.rect(8, 26, 3, 6, INK); p.rect(9, 17, 2, 2, INK);
  return p.outline(INK).canvas();
}

/** The sails look the same every quarter turn, so a few frames are enough. */
export const BLADE_FRAMES = 8;
function blades(frame: number) {
  const S = 37, p = new Px(S, S), c = 18, t = (frame / BLADE_FRAMES) * (Math.PI / 2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let u = (x - c) * Math.cos(t) + (y - c) * Math.sin(t), v = -(x - c) * Math.sin(t) + (y - c) * Math.cos(t);
    for (let k = 0; k < 4; k++) {
      if (u > 0 && u < 16 && Math.abs(v) < 0.75) p.set(x, y, '#6b5646');
      else if (u > 4 && u < 16 && v > 0 && v < 4) p.set(x, y, v > 3 || Math.floor(u) % 4 === 0 ? '#6b5646' : '#d5cdb4');
      [u, v] = [v, -u];
    }
  }
  p.rect(c - 1, c - 1, 3, 3, '#3b302b');
  return p.outline(INK).canvas();
}

function ruin(seed: number) {
  const p = new Px(26, 18), r = makeRng(seed);
  for (let x = 1; x < 25; x++) {
    if (x > 9 && x < 14) continue;
    const h = 4 + Math.floor(8 * Math.abs(Math.sin(x * 0.5 + seed)) + r() * 2);
    for (let y = 17 - h; y < 17; y++) p.set(x, y, y === 17 - h ? '#b9b9b0' : (x + y * 2) % 5 ? '#80837f' : '#5b5f5e');
  }
  return p.outline(INK).canvas();
}

function rock(seed: number) {
  const p = new Px(13, 10), r = makeRng(seed);
  for (let i = 0; i < 3; i++) p.disc(4 + r() * 5, 5 + r() * 2, 2.5 + r(), (dx, dy) => (dx + dy < -0.3 ? '#9a9c94' : dy > 0.4 ? '#4f5453' : '#72766f'));
  return p.outline(INK).canvas();
}

function hay() {
  const p = new Px(10, 9);
  p.disc(5, 5, 3.6, (dx, dy) => (dx + dy < -0.3 ? '#e2c47c' : dy > 0.4 ? '#8a6a38' : '#bf9a52'));
  return p.outline(INK).canvas();
}

// Text-mode tiles: 8x8 characters used for clouds, smoke and explosions.
export const GLYPHS = ['full', 'dark', 'mid', 'light', 'plus', 'star', 'dot', 'slash'] as const;
export type Glyph = (typeof GLYPHS)[number];
const glyphArt: Record<Glyph, (x: number, y: number) => boolean> = {
  full: () => true,
  dark: (x, y) => !(x % 2 === 1 && y % 2 === 1),
  mid: (x, y) => (x + y) % 2 === 0,
  light: (x, y) => x % 2 === 0 && y % 2 === 0 && (x / 2 + y / 2) % 2 === 0,
  plus: (x, y) => ((x === 3 || x === 4) && y > 0 && y < 7) || ((y === 3 || y === 4) && x > 0 && x < 7),
  star: (x, y) => x === y || x === 7 - y || y === 3 || y === 4,
  dot: (x, y) => x > 2 && x < 5 && y > 2 && y < 5,
  slash: (x, y) => Math.abs(x - (7 - y)) < 2,
};
function glyph(g: Glyph) {
  const p = new Px(8, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (glyphArt[g](x, y)) p.set(x, y, '#ffffff');
  return p.canvas();
}

/** A cloud typed out of 8x8 shade characters. */
function cloud(k: number) {
  const w = 13 + k * 2, h = 5 + (k % 2) * 2, p = new Px(w * 8, h * 8), r = makeRng(70 + k);
  const puffs = Array.from({ length: 5 }, (_, i) => ({ x: ((i + 1) / 6) * w, y: h * (0.4 + r() * 0.25), r: h * (0.28 + r() * 0.2) * (i === 0 || i === 4 ? 0.7 : 1) }));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let q = 9;
    for (const f of puffs) q = Math.min(q, Math.hypot((i + 0.5 - f.x) * 0.8, j + 0.5 - f.y) / f.r);
    if (q > 1.25) continue;
    const g = glyphArt[q < 0.55 ? 'dark' : q < 0.95 ? 'mid' : 'light'];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (g(x, y)) p.set(i * 8 + x, j * 8 + y, j < h * 0.45 ? '#d3dcd6' : '#a9b8b8');
  }
  return p.canvas();
}

/** Thick clouds that close off the edge of the map. */
function puff(k: number) {
  const w = 66 + (k % 3) * 9, h = 44 + (k % 2) * 5, p = new Px(w, h), r = makeRng(500 + k);
  const lumps = Array.from({ length: 7 }, (_, i) => {
    const t = i / 6, q = (0.2 + 0.13 * Math.sin(t * 3.14) + r() * 0.05) * h * 1.15;
    return { x: q + t * (w - 2 * q), y: h - q - Math.sin(t * 3.14) * h * (0.22 + r() * 0.14), q };
  }).sort((a, b) => a.y - b.y);
  for (const l of lumps) p.disc(l.x, l.y, l.q, (dx, dy) => {
    const s = -dy * 0.8 - dx * 0.45 + (r() - 0.5) * 0.12;
    return s > 0.5 ? '#f3f2e6' : s > 0.02 ? '#dfe4de' : s > -0.5 ? '#c3cfd0' : '#a9b9bf';
  });
  return p.canvas();
}

/** Doubles a sprite while keeping its edges clean (Scale2x), three times over.
 *  Rotating the big copy keeps the small pixels tidy on screen. */
export function smoothUp(c: HTMLCanvasElement): HTMLCanvasElement {
  let w = c.width, h = c.height;
  let s = new Uint32Array(c.getContext('2d')!.getImageData(0, 0, w, h).data.buffer);
  for (let n = 0; n < 3; n++) {
    const d = new Uint32Array(w * h * 4), at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : s[y * w + x]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = at(x, y), a = at(x, y - 1), b = at(x + 1, y), l = at(x - 1, y), e = at(x, y + 1), o = y * 4 * w + x * 2;
      d[o] = l === a && l !== e && a !== b ? a : p;
      d[o + 1] = a === b && a !== l && b !== e ? b : p;
      d[o + 2 * w] = e === l && e !== b && l !== a ? l : p;
      d[o + 2 * w + 1] = b === e && b !== a && e !== l ? e : p;
    }
    s = d; w *= 2; h *= 2;
  }
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(s.buffer as ArrayBuffer), w, h), 0, 0);
  return out;
}

// Crates: a little balloon carrying a box with an icon.
const ICONS: Record<PickupKind, string[]> = {
  triple: ['#..#..#', '#..#..#', '#..#..#', '.......', '#..#..#', '#..#..#', '.......'],
  rapid: ['...#...', '..###..', '.##.##.', '...#...', '..###..', '.##.##.', '##...##'],
  rocket: ['...#...', '..###..', '..###..', '..###..', '.#####.', '.#.#.#.', '...#...'],
  heal: ['..###..', '..###..', '#######', '#######', '#######', '..###..', '..###..'],
};
export const PICK_COLOR: Record<PickupKind, string> = { triple: '#f2b23e', rapid: '#e8564a', rocket: '#8a63c9', heal: '#58b368' };
export function crateFace(kind: PickupKind): HTMLCanvasElement {
  const p = new Px(11, 11);
  p.rect(0, 0, 11, 11, '#f4e7c8'); p.rect(1, 1, 9, 9, PICK_COLOR[kind]);
  ICONS[kind].forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') p.set(x + 2, y + 2, '#fff8e4'); }));
  return p.canvas();
}
function crate(kind: PickupKind) {
  const p = new Px(17, 30);
  p.disc(8.5, 7.5, 6.5, (dx, dy) => (dx + dy < -0.7 ? '#fff8e4' : dx + dy > 0.6 ? '#a8443f' : '#e8705a'));
  p.set(5, 14, '#d8c9a4'); p.set(11, 14, '#d8c9a4'); p.set(6, 15, '#d8c9a4'); p.set(10, 15, '#d8c9a4');
  p.rect(3, 17, 11, 11, '#f4e7c8'); p.rect(4, 18, 9, 9, PICK_COLOR[kind]);
  ICONS[kind].forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') p.set(x + 5, y + 19, '#fff8e4'); }));
  return p.outline(INK).canvas();
}

/** A pixel face. Players smile, bots scowl. */
export function face(mean: boolean): HTMLCanvasElement {
  const o = mean
    ? ['##......##', '.##....##.', '.###..###.', '.#w#..#w#.', '..........', '..######..', '.##....##.']
    : ['..........', '.##....##.', '#ww#..#ww#', '####..####', '.##....##.', '..#....#..', '...####...'];
  return Px.art(o, { '#': '#2a2230', w: '#fff8e4' }).canvas();
}

/** The airship as a stack of ovals, wide in the middle. */
export const ZEP_W = 48, ZEP_H = 134;
export function airshipLayers(): { canvas: HTMLCanvasElement; y: number[] }[] {
  const out: { canvas: HTMLCanvasElement; y: number[] }[] = [];
  const N = 8;
  for (let k = 0; k <= N; k++) {
    const t = (k / N) * 2 - 1, f = Math.sqrt(Math.max(0.06, 1 - t * t)), p = new Px(ZEP_W, ZEP_H);
    const hx = 18 * f, hy = 62 * (0.55 + 0.45 * f);
    for (let y = 0; y < ZEP_H; y++) for (let x = 0; x < ZEP_W; x++) {
      const dx = (x + 0.5 - ZEP_W / 2) / hx, dy = (y + 0.5 - ZEP_H / 2) / hy;
      if (dx * dx + Math.abs(dy) ** 2.6 > 1) continue;
      const stripe = Math.floor((y + 4) / 14) % 2;
      p.set(x, y, t > 0.3 ? (stripe ? '#e6d5a8' : '#c65345') : t > -0.3 ? (stripe ? '#c9b484' : '#a13f3b') : stripe ? '#8d7a5c' : '#6b2f33');
    }
    if (k === 4) { p.rect(3, 108, 42, 16, '#7d3438'); p.rect(4, 109, 40, 3, '#c65345'); }
    if (k === N) {
      p.rect(22, 104, 4, 22, '#c65345');
      const o = ['##......##', '.###..###.', '.#w#..#w#.', '..........', '.########.', '.#w#ww#w#.'];
      o.forEach((r, y) => [...r].forEach((c, x) => { if (c !== '.') p.rect(14 + x * 2, 24 + y * 2, 2, 2, c === '#' ? '#2a2230' : '#fff8e4'); }));
    }
    if (k === N / 2) p.outline(INK);
    out.push({ canvas: p.canvas(), y: [t * 17, t * 17 + 2] });
  }
  return out;
}

export interface Region { u: number; v: number; du: number; dv: number; w: number; h: number }
export interface Atlas { canvas: HTMLCanvasElement; at: Record<string, Region> }

export function buildAtlas(): Atlas {
  const art: Record<string, HTMLCanvasElement> = {};
  const green = [['#15241c', '#22382a', '#35523a', '#8b9668'], ['#1a2b1c', '#2c4429', '#476036', '#a3a46e'], ['#182b2a', '#29453f', '#3f6257', '#9aae90']];
  const rust = ['#2c2220', '#4a3834', '#66504a', '#a18a74'];
  for (let i = 0; i < 6; i++) art['tree' + i] = tree(10 + i, 15 + (i % 3) * 2, 16 + (i % 4), green[i % 3]);
  for (let i = 0; i < 2; i++) art['rust' + i] = tree(40 + i, 14 + i * 2, 14, rust);
  for (let i = 0; i < 2; i++) art['pine' + i] = tree(50 + i, 11, 19 + i * 3, green[2 * i], true);
  for (let i = 0; i < 3; i++) art['bush' + i] = tree(60 + i, 9 + i * 2, 7 + i, green[i]);
  const red = ['#9c5638', '#7b3f2c', '#552a22'], slate = ['#4c5251', '#363b3b', '#242828'], plum = ['#7a5358', '#5a3a42', '#3c2730'];
  const white = ['#c8c7bb', '#8b8d88'];
  [red, slate, plum].forEach((r, i) => {
    art['house' + i * 2] = house(17 + i, r, white, false);
    art['house' + (i * 2 + 1)] = house(18, r, white, true);
  });
  Object.assign(art, { castle: castle(), church: church(), windmill: windmill(), ruin0: ruin(1), ruin1: ruin(4), rock0: rock(1), rock1: rock(5), hay: hay() });
  for (let i = 0; i < BLADE_FRAMES; i++) art['blades' + i] = blades(i);
  for (const k of PICKUPS) art['crate_' + k] = crate(k);
  for (let i = 0; i < 6; i++) art['puff' + i] = puff(i);
  for (let i = 0; i < 4; i++) art['cloud' + i] = cloud(i);
  for (const g of GLYPHS) art['g_' + g] = glyph(g);

  const S = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!, at: Atlas['at'] = {};
  let x = 1, y = 1, row = 0;
  for (const [k, c] of Object.entries(art).sort((a, b) => b[1].height - a[1].height)) {
    if (x + c.width + 1 > S) { x = 1; y += row + 1; row = 0; }
    ctx.drawImage(c, x, y);
    at[k] = { u: x / S, v: 1 - (y + c.height) / S, du: c.width / S, dv: c.height / S, w: c.width, h: c.height };
    x += c.width + 1; row = Math.max(row, c.height);
  }
  if (y + row > S) throw new Error('atlas too small');
  return { canvas, at };
}

// ---- Planes: a stack of flat layers, bottom to top. ----------------------
export interface Livery { main: string; light: string; dark: string; nose: string }
export const LIVERIES: Livery[] = [
  { main: '#c9473a', light: '#ea7355', dark: '#852c30', nose: '#f0e2bd' },
  { main: '#4f7ea8', light: '#83b0cc', dark: '#33526f', nose: '#e8d9a0' },
  { main: '#7d5a94', light: '#ab86b8', dark: '#523a66', nose: '#e6b45c' },
  { main: '#3f8f7d', light: '#74bda2', dark: '#285c56', nose: '#e9dcc0' },
  { main: '#8c8f86', light: '#bcbdaf', dark: '#5b5f5c', nose: '#c9473a' },
  { main: '#c08a35', light: '#e6bb5c', dark: '#7d5626', nose: '#46596b' },
  { main: '#4a4f63', light: '#7b84a0', dark: '#2f3245', nose: '#e2553d' },
  { main: '#b5668a', light: '#e19ab2', dark: '#74405a', nose: '#f0e2bd' },
];
export const PLANE_W = 27, PLANE_H = 25;

export function planeLayers(l: Livery): HTMLCanvasElement[] {
  const cx = 13;
  const layer = (draw: (p: Px) => void) => {
    const p = new Px(PLANE_W, PLANE_H);
    draw(p);
    return p.outline(INK).canvas();
  };
  const body = (p: Px, c: string, w: number, top = 3) => {
    p.rect(cx - w, top, w * 2 + 1, 11, c);
    p.rect(cx - 1, top + 11, 3, 8, c);
  };
  const wing = (p: Px, x: number, y: number, w: number, h: number, a: string, b: string, c: string) => {
    p.rect(x + 1, y, w - 2, h, b);
    p.rect(x, y + 1, w, h - 2, b);
    p.rect(x + 1, y, w - 2, 1, a);
    p.rect(x + 1, y + h - 1, w - 2, 1, c);
  };
  return [
    layer((p) => { wing(p, 4, 9, 19, 5, l.main, l.dark, l.dark); body(p, l.dark, 1); }),
    layer((p) => { body(p, l.dark, 2); }),
    layer((p) => { wing(p, 8, 19, 11, 4, l.light, l.main, l.dark); body(p, l.main, 2); p.rect(cx - 2, 2, 5, 3, l.nose); }),
    layer((p) => { body(p, l.main, 1, 4); p.rect(cx, 4, 1, 17, l.light); p.rect(cx - 1, 12, 3, 3, '#20262b'); p.rect(cx, 13, 1, 1, '#e9c9a0'); }),
    layer((p) => { p.rect(5, 6, 1, 4, '#3a3230'); p.rect(21, 6, 1, 4, '#3a3230'); p.rect(cx, 19, 1, 4, l.dark); }),
    layer((p) => {
      wing(p, 1, 5, 25, 6, l.light, l.main, l.dark);
      for (let x = 4; x < 24; x += 3) p.rect(x, 7, 1, 3, l.dark);
      for (const x of [4, 20]) { p.rect(x, 6, 3, 3, l.nose); p.set(x + 1, 7, l.dark); }
      p.rect(cx, 20, 1, 3, l.light);
    }),
  ];
}
