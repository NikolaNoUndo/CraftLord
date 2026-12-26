// Paints the placeholder map: one big pixel image plus a list of standing props.
import { WORLD as W } from '../sim/config';
import { makeRng } from '../sim/rng';
import { type RGB, hex, noise } from './px';

export interface Prop { kind: string; x: number; y: number }
type Spot = { x: number; y: number };
/** What covers the ground, one value per 4x4 pixels. */
export const LAND = { grass: 0, forest: 1, crop: 2, path: 3, water: 4 } as const;
export interface GameMap {
  canvas: HTMLCanvasElement;
  props: Prop[];
  mill: Spot; bridge: Spot;
  land: Uint8Array; crop: Uint8Array;
  height: (x: number, y: number) => number; // hills, used by the 3D view only
}

const riverX = (y: number) => W * 0.66 + Math.sin(y / 190) * 95 + Math.sin(y / 67 + 1) * 26;
const roadY = (x: number) => W * 0.47 + Math.sin(x / 230 + 2) * 70 + Math.sin(x / 70) * 12;
const VILLAGES = [[0.33, 0.44], [0.82, 0.53], [0.52, 0.84], [0.14, 0.25], [0.86, 0.84]].map(([x, y]) => ({ x: x * W, y: y * W }));
const FIELD = { x: 0.22 * W, y: 0.68 * W, r: 0.17 * W };
const CASTLE = { x: 0.5 * W, y: 0.2 * W };
const MILL = { x: 0.23 * W, y: 0.67 * W };

export function buildMap(): GameMap {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = W;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, W), d = img.data;
  const land = new Uint8Array((W / 4) ** 2), crop = new Uint8Array((W / 4) ** 2);
  const big = noise(1), mid = noise(2), small = noise(3), wood = noise(4);
  const r = makeRng(99);
  const pal = (...c: string[]) => c.map(hex);
  const grass = pal('#4d6344', '#5b7049', '#66794a', '#74824e', '#878651');
  const floor = pal('#1b2a1e', '#243524', '#2f412a');
  const wheat = pal('#c9a45c', '#b68f4a', '#d8b86e', '#a5803f');
  const path = pal('#86745a', '#968265', '#75654f');
  const water = pal('#41607a', '#50738d', '#5f86a0');
  const foam = hex('#a9c3c6'), bank = hex('#39482f');

  const forest = (x: number, y: number) => {
    let f = wood(x / 210, y / 210) * 0.7 + wood(x / 60 + 50, y / 60) * 0.3;
    for (const v of VILLAGES) f -= Math.max(0, 1 - Math.hypot(x - v.x, y - v.y) / 130) * 0.6;
    f -= Math.max(0, 1 - Math.hypot(x - CASTLE.x, y - CASTLE.y) / 110) * 0.6;
    if (Math.hypot(x - FIELD.x, y - FIELD.y) < FIELD.r + 12) f = 0;
    if (Math.abs(x - riverX(y)) < 34 || Math.abs(y - roadY(x)) < 14) f = 0;
    return f;
  };
  // Fields: irregular patches, each ploughed in its own direction.
  const seeds = Array.from({ length: 60 }, () => {
    const a = r() * 6.283, q = Math.sqrt(r()) * FIELD.r;
    return { x: FIELD.x + Math.cos(a) * q, y: FIELD.y + Math.sin(a) * q, a: Math.floor(r() * 4) * 0.785, t: r() };
  });
  const hedges: Prop[] = [];
  // Slow-changing fields are worked out every 4th pixel and blended between.
  const G = W / 4 + 2, coarse = (f: (x: number, y: number) => number) => {
    const g = new Float32Array(G * G);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) g[y * G + x] = f(x * 4, y * 4);
    return (x: number, y: number) => {
      const i = (y >> 2) * G + (x >> 2), u = (x & 3) / 4, v = (y & 3) / 4;
      return (g[i] * (1 - u) + g[i + 1] * u) * (1 - v) + (g[i + G] * (1 - u) + g[i + G + 1] * u) * v;
    };
  };
  const woods = coarse(forest), tone = coarse((x, y) => big(x / 90, y / 60) * 0.55 + mid(x / 22, y / 13) * 0.45);

  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const j = r();
    let what: number = LAND.grass, field = 0;
    const n = tone(x, y) + (j - 0.5) * 0.06;
    let c: RGB = grass[Math.max(0, Math.min(4, Math.floor((n - 0.18) * 7.5)))];
    if (small(x / 5, y / 3) > 0.86) c = grass[n > 0.5 ? 1 : 0];
    const f = woods(x, y);
    if (f > 0.52 + (j - 0.5) * 0.05) { c = floor[Math.floor(mid(x / 7, y / 7) * 2.99)]; what = LAND.forest; }
    else if (f > 0.48 && j > 0.35) c = grass[0];

    const near = Math.hypot(x - FIELD.x, y - FIELD.y);
    const fd = near < FIELD.r + 31 ? near + (big(x / 40, y / 40) - 0.5) * 60 : near;
    if (fd < FIELD.r) {
      let a = 1e9, b = 1e9, s = seeds[0];
      for (const q of seeds) {
        const e = Math.abs(q.x - x) + Math.abs(q.y - y);
        if (e < a) { b = a; a = e; s = q; } else if (e < b) b = e;
      }
      what = LAND.grass;
      if (b - a < 5) {
        c = grass[j > 0.6 ? 1 : 0];
        if (b - a < 1.5 && j < 0.045) hedges.push({ kind: 'bush' + Math.floor(r() * 3), x, y });
      } else if (s.t < 0.8) {
        what = LAND.crop; field = seeds.indexOf(s);
        const k = Math.floor((x * Math.cos(s.a) + y * Math.sin(s.a)) / 2) & 3;
        c = wheat[k === 0 ? 1 : k === 2 && j > 0.3 ? 2 : j < 0.04 ? 3 : 0];
      }
    }
    for (const v of VILLAGES) {
      if (Math.abs(x - v.x) > 75 || Math.abs(y - v.y) > 60) continue;
      const q = Math.hypot((x - v.x) * 0.8, y - v.y) + (mid(x / 12, y / 12) - 0.5) * 40;
      if (q < 38) what = LAND.path;
      if (q < 38) c = path[j > 0.85 ? 1 : mid(x / 6, y / 5) > 0.6 ? 2 : 0];
    }
    const castlePath = y > CASTLE.y && y < roadY(x) ? Math.abs(x - CASTLE.x - Math.sin(y / 40) * 18) : 99;
    const lane = Math.min(Math.abs(y - roadY(x)), castlePath);
    const road = lane < 7 ? lane + (mid(x / 6, y / 6) - 0.5) * 3 : 99;
    if (road < 6) what = LAND.path;
    if (road < 5) c = path[road > 3.6 ? 2 : j > 0.9 ? 1 : 0];
    const away = Math.abs(x - riverX(y)) * 0.85;
    const rv = away > 27 ? 99 : away + (mid(x / 14, y / 14) - 0.5) * 9;
    if (rv < 22) {
      what = LAND.water;
      const onBridge = Math.abs(y - roadY(x)) < 6;
      if (onBridge) c = hex(Math.abs(y - roadY(x)) > 4.6 ? '#2b2a28' : x % 4 === 0 ? '#6d6253' : '#8c8069');
      else c = rv > 20 ? bank : rv > 18.6 ? foam : water[rv > 14 ? 0 : small(x / 5, y / 14) > 0.72 ? 2 : 1];
    }
    if (x < 2 || y < 2 || x > W - 3 || y > W - 3) c = grass[4];
    if (!((x | y) & 3)) { const q = (y >> 2) * (W >> 2) + (x >> 2); land[q] = what; crop[q] = field; }
    const i = (y * W + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }

  // Props -----------------------------------------------------------------
  const props: Prop[] = [...hedges];
  const free = (x: number, y: number, gap: number) =>
    Math.abs(x - riverX(y)) > 30 + gap && Math.abs(y - roadY(x)) > 8 + gap / 2;
  const pick = (k: string, n: number) => k + Math.floor(r() * n);
  for (let gy = 6; gy < W - 4; gy += 9) for (let gx = 6; gx < W - 6; gx += 10) {
    const x = gx + (r() - 0.5) * 8, y = gy + (r() - 0.5) * 7;
    const f = forest(x, y);
    if (f > 0.515) {
      const zone = big(x / 130 + 9, y / 130);
      props.push({ kind: zone > 0.62 && r() < 0.7 ? pick('pine', 2) : r() < 0.13 ? pick('rust', 2) : pick('tree', 6), x, y });
    } else if (r() < 0.045 && free(x, y, 4) && Math.hypot(x - FIELD.x, y - FIELD.y) > FIELD.r) {
      props.push({ kind: r() < 0.15 ? pick('rock', 2) : r() < 0.3 ? pick('tree', 6) : pick('bush', 3), x, y });
    }
  }
  VILLAGES.forEach((v, i) => {
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * 6.283 + r() * 0.3, q = 34 + r() * 26;
      const x = v.x + Math.cos(a) * q * 1.3, y = v.y + Math.sin(a) * q;
      if (free(x, y, 6)) props.push({ kind: 'house' + ((i % 3) * 2 + Math.floor(r() * 2)), x, y });
    }
  });
  props.push({ kind: 'church', x: VILLAGES[0].x + 4, y: VILLAGES[0].y - 24 });
  props.push({ kind: 'castle', ...CASTLE });
  for (let k = 0; k < 9; k++) props.push({ kind: pick('house', 6), x: CASTLE.x + (k - 4) * 21 + r() * 6, y: CASTLE.y + 38 + Math.abs(k - 4) * 5 + r() * 14 });
  props.push({ kind: 'windmill', ...MILL }, { kind: 'house0', x: MILL.x + 26, y: MILL.y + 5 });
  for (const [x, y] of [[0.86, 0.17], [0.89, 0.2], [0.1, 0.42], [0.7, 0.93]]) props.push({ kind: pick('ruin', 2), x: x * W, y: y * W });
  for (let k = 0; k < 14; k++) props.push({ kind: 'hay', x: FIELD.x + (r() - 0.5) * FIELD.r * 1.4, y: FIELD.y + (r() - 0.5) * FIELD.r * 1.4 });
  // Nothing may grow through the big buildings.
  const clear = props.filter((p) => !/tree|pine|rust|bush|hay|rock/.test(p.kind) ||
    (Math.hypot(p.x - CASTLE.x, p.y - CASTLE.y) > 42 && Math.hypot(p.x - MILL.x, p.y - MILL.y) > 20));

  // Sheep: two white pixels and a dark one.
  const dot = (x: number, y: number, c: RGB) => { const i = ((y | 0) * W + (x | 0)) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; };
  for (let k = 0; k < 80; k++) {
    const x = 40 + r() * (W - 80), y = 40 + r() * (W - 80);
    if (forest(x, y) > 0.45 || !free(x, y, 6)) continue;
    for (let q = 0; q < 4; q++) { const sx = x + r() * 22, sy = y + r() * 14; dot(sx, sy, hex('#dcdccb')); dot(sx + 1, sy, hex('#dcdccb')); dot(sx + 2, sy, hex('#39403a')); }
  }
  ctx.putImageData(img, 0, 0);
  const fade = (v: number, from: number, len: number) => Math.max(0, Math.min(1, (v - from) / len));
  const height = (x: number, y: number) => {
    let f = fade(Math.abs(x - riverX(y)), 26, 80) * fade(Math.abs(y - roadY(x)), 12, 70);
    for (const v of VILLAGES) f *= fade(Math.hypot(x - v.x, y - v.y), 70, 60);
    f *= fade(Math.hypot(x - CASTLE.x, y - CASTLE.y), 80, 70);
    f *= 0.25 + 0.75 * fade(Math.hypot(x - FIELD.x, y - FIELD.y), FIELD.r * 0.8, 80);
    return f * (Math.max(0, big(x / 150 + 3, y / 150) - 0.3) * 38 + mid(x / 40, y / 40) * 5) - (1 - fade(Math.abs(x - riverX(y)), 14, 14)) * 5;
  };
  const bridge = { x: W * 0.66, y: 0 };
  for (let i = 0; i < 30; i++) { bridge.y = roadY(bridge.x); bridge.x = riverX(bridge.y); }
  return { canvas, props: clear, mill: MILL, bridge, land, crop, height };
}

/** The dark earth seen on the side of the map. */
export function buildCliff(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 48;
  const ctx = c.getContext('2d')!, n = noise(8), r = makeRng(5);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 256; x++) {
    const v = n(((x % 256) + (y >> 3) * 5) / 11, y / 6);
    ctx.fillStyle = y < 2 + n(x / 3, 0) * 5 ? '#4d6344' : v > 0.66 ? '#4a3f3d' : v > 0.38 ? '#352c2c' : r() > 0.97 ? '#4a3f3d' : '#211b1d';
    ctx.fillRect(x, y, 1, 1);
  }
  return c;
}
