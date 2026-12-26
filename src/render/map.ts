// Lays out the map with tiles from src/art/tileset.png, plus the standing props.
import tilesetUrl from '../art/tileset.png';
import { TILE, WORLD as W } from '../sim/config';
import { makeRng } from '../sim/rng';
import { noise } from './px';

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

export async function loadTileset(): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = tilesetUrl;
  await img.decode();
  return img;
}

// The plan of the world, measured in tiles.
const N = W / TILE, C = N + 1; // C corners per side
const VILLAGES: [number, number][] = [[15, 30], [74, 40], [40, 76], [12, 10], [78, 76], [76, 12], [44, 34], [14, 72]];
const CASTLE: [number, number] = [42, 14], BRIDGE: [number, number] = [60, 42], MILL: [number, number] = [19, 54];
const RIVER: [number, number][] = [[56, 0], [60, 7], [56, 13], [63, 19], [61, 27], [56, 33], [60, 38], [60, 46], [55, 52], [58, 58], [51, 64], [54, 71], [60, 77], [55, 84], [58, 90]];
const ROADS: [number, number][][] = [
  [[0, 33], [15, 30], [30, 36], [44, 34], [55, 42], [65, 42], [74, 40], [90, 45]],
  [[42, 17], [39, 25], [44, 34], [38, 45], [43, 56], [37, 66], [40, 76]], [[12, 10], [9, 20], [15, 30]], [[76, 12], [79, 22], [74, 31], [74, 40], [79, 50], [76, 62], [78, 76]], [[15, 30], [19, 51]], [[14, 72], [26, 75], [34, 72], [40, 76]],
];
const PLOTS = [
  { x0: 5, y0: 44, x1: 34, y1: 64 }, { x0: 66, y0: 20, x1: 71, y1: 34 }, { x0: 82, y0: 50, x1: 87, y1: 68 },
  { x0: 23, y0: 16, x1: 34, y1: 27 }, { x0: 64, y0: 58, x1: 74, y1: 69 }, { x0: 20, y0: 80, x1: 34, y1: 88 },
];

export function buildMap(tiles: HTMLImageElement): GameMap {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = W;
  const ctx = canvas.getContext('2d')!;
  const r = makeRng(99), wood = noise(4), big = noise(1), mid = noise(2);

  // Every kind of ground is a set of corners; a tile looks at its four corners.
  const layer = () => new Uint8Array(C * C), at = (i: number, j: number) => j * C + i;
  const meadow = layer(), forest = layer(), path = layer(), crops = [layer(), layer(), layer()], water = layer(), plot = layer();
  /** A winding walk between two corners, one step at a time. */
  const walk = (list: [number, number][], mark: (i: number, j: number) => void) => {
    for (let k = 1; k < list.length; k++) {
      let [x, y] = list[k - 1], side = r() < 0.5;
      const [tx, ty] = list[k];
      while (x !== tx || y !== ty) {
        mark(x, y);
        const dx = Math.abs(tx - x), dy = Math.abs(ty - y);
        if (r() < 0.45) side = r() < dx / (dx + dy);
        if (dx === 0) side = false; else if (dy === 0) side = true;
        if (side) x += Math.sign(tx - x); else y += Math.sign(ty - y);
      }
      mark(tx, ty);
    }
  };
  walk(RIVER, (i, j) => { water[at(i, j)] = 1; });
  for (const road of ROADS) walk(road, (i, j) => { if (!water[at(i, j)] || (i === BRIDGE[0] && j === BRIDGE[1])) path[at(i, j)] = 1; });
  for (const [vx, vy] of VILLAGES) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [-1, 0], [1, 1], [0, -1]]) path[at(vx + i, vy + j)] = 1;
  for (const [i, j] of [[-1, 1], [0, 1], [1, 1], [0, 2]]) path[at(CASTLE[0] + i, CASTLE[1] + j)] = 1;

  // Farmland is cut into rectangles with a strip of grass between them.
  const hedge: Spot[] = [];
  let id = 1;
  for (const f of PLOTS) for (let y = f.y0; y < f.y1; y += 4) for (let x = f.x0; x < f.x1; ) {
    const w = 3 + Math.floor(r() * 3), kind = Math.floor(r() * 3.4);
    for (let j = y; j < Math.min(y + 3, f.y1); j++) for (let i = x; i < Math.min(x + w, f.x1); i++)
      if (kind < 3 && !path[at(i, j)] && Math.abs(i - MILL[0]) + Math.abs(j - MILL[1]) > 1) { crops[kind][at(i, j)] = 1; plot[at(i, j)] = id; }
    for (let k = 0; k < w * 2; k++) if (r() < 0.6) hedge.push({ x: (x - 0.5 + k / 2) * TILE + r() * 9, y: (y + 2.95) * TILE + r() * 6 });
    x += w + 1; id++;
  }
  const farm = (i: number, j: number) => PLOTS.some((f) => i >= f.x0 - 1 && i <= f.x1 && j >= f.y0 - 1 && j <= f.y1);
  const near = (i: number, j: number, [x, y]: [number, number], d: number) => Math.hypot(i - x, j - y) < d;
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
    const q = at(i, j), busy = path[q] || water[q] || farm(i, j) || near(i, j, CASTLE, 3.4) || VILLAGES.some((v) => near(i, j, v, 3.6));
    if (!busy && wood(i / 6.5, j / 6.5) * 0.72 + wood(i / 2.2 + 50, j / 2.2) * 0.28 > 0.51) forest[q] = 1;
    else if (big(i / 4 + 7, j / 4) > 0.6) meadow[q] = 1;
  }

  // Paint the tiles, and remember what each spot is made of.
  const probe = document.createElement('canvas');
  probe.width = tiles.width; probe.height = tiles.height;
  const px = probe.getContext('2d', { willReadFrequently: true })!;
  px.drawImage(tiles, 0, 0);
  const ink = px.getImageData(0, 0, tiles.width, tiles.height).data;
  const land = new Uint8Array((W / 4) ** 2), crop = new Uint8Array((W / 4) ** 2);
  const lay = (row: number, set: Uint8Array, what: number) => {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const m = set[at(i, j)] | (set[at(i + 1, j)] << 1) | (set[at(i, j + 1)] << 2) | (set[at(i + 1, j + 1)] << 3);
      if (!m) continue;
      ctx.drawImage(tiles, m * TILE, row * TILE, TILE, TILE, i * TILE, j * TILE, TILE, TILE);
      for (let b = 0; b < 8; b++) for (let a = 0; a < 8; a++) {
        if (ink[((row * TILE + b * 4 + 2) * tiles.width + m * TILE + a * 4 + 2) * 4 + 3] === 0) continue;
        const q = (j * 8 + b) * (W >> 2) + i * 8 + a;
        land[q] = what;
        if (what === LAND.crop) crop[q] = Math.max(plot[at(i, j)], plot[at(i + 1, j)], plot[at(i, j + 1)], plot[at(i + 1, j + 1)]);
      }
    }
  };
  const PLAIN = [0, 1, 2, 3, 4, 6, 7, 8, 10, 12, 15], RARE = [5, 9, 13, 11, 14];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = r() < 0.12 ? RARE[Math.floor(r() * 5)] : PLAIN[Math.floor(r() * PLAIN.length)];
    ctx.drawImage(tiles, k * TILE, 0, TILE, TILE, i * TILE, j * TILE, TILE, TILE);
  }
  lay(1, meadow, LAND.grass);
  lay(2, forest, LAND.forest);
  crops.forEach((c, k) => lay(4 + k, c, LAND.crop));
  lay(3, path, LAND.path);
  lay(7, water, LAND.water);
  const spot = ([x, y]: [number, number]): Spot => ({ x: x * TILE, y: y * TILE });
  const bridge = spot(BRIDGE), castle = spot(CASTLE), mill = spot(MILL);
  ctx.drawImage(tiles, 0, 8 * TILE, 3 * TILE, TILE, bridge.x - 1.5 * TILE, bridge.y - TILE / 2, 3 * TILE, TILE);

  // Props -----------------------------------------------------------------
  const props: Prop[] = [];
  const blend = (g: ArrayLike<number>, x: number, y: number) => {
    const u = Math.min(N - 0.001, Math.max(0, x / TILE)), v = Math.min(N - 0.001, Math.max(0, y / TILE)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    return (g[at(i, j)] * (1 - a) + g[at(i + 1, j)] * a) * (1 - b) + (g[at(i, j + 1)] * (1 - a) + g[at(i + 1, j + 1)] * a) * b;
  };
  const ground = (x: number, y: number) => land[Math.min(W / 4 - 1, y >> 2) * (W >> 2) + Math.min(W / 4 - 1, x >> 2)];
  const pick = (k: string, n: number) => k + Math.floor(r() * n);
  for (const h of hedge) if (ground(h.x, h.y) === LAND.grass) props.push({ kind: pick('bush', 3), ...h });
  for (let gy = 8; gy < W - 4; gy += 9) for (let gx = 6; gx < W - 6; gx += 10) {
    const x = gx + (r() - 0.5) * 8, y = gy + (r() - 0.5) * 7;
    if (blend(forest, x, y) > 0.5 && ground(x, y) === LAND.forest) {
      const zone = big(x / 130 + 9, y / 130);
      props.push({ kind: zone > 0.62 && r() < 0.7 ? pick('pine', 2) : r() < 0.13 ? pick('rust', 2) : pick('tree', 6), x, y });
    } else if (r() < 0.035 && ground(x, y) === LAND.grass && !farm(x / TILE, y / TILE)) {
      props.push({ kind: r() < 0.15 ? pick('rock', 2) : r() < 0.35 ? pick('tree', 6) : pick('bush', 3), x, y });
    }
  }
  VILLAGES.forEach((v, i) => {
    const { x: vx, y: vy } = spot(v);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283 + r() * 0.3, q = 46 + r() * 26, x = vx + Math.cos(a) * q * 1.25, y = vy + Math.sin(a) * q;
      if (ground(x, y) === LAND.grass) props.push({ kind: 'house' + ((i % 3) * 2 + Math.floor(r() * 2)), x, y });
    }
  });
  for (const k of [0, 2, 4, 6]) { const v = spot(VILLAGES[k]); props.push({ kind: 'church', x: v.x - 36, y: v.y - 22 }); }
  props.push({ kind: 'castle', ...castle }, { kind: 'windmill', ...mill }, { kind: 'house0', x: mill.x + 26, y: mill.y + 5 });
  for (let k = 0; k < 8; k++) if (Math.abs(k - 3.5) > 1) props.push({ kind: pick('house', 6), x: castle.x + (k - 3.5) * 24, y: castle.y + 34 + Math.abs(k - 3.5) * 6 + r() * 10 });
  for (const [i, j] of [[28, 6], [66, 7], [6, 20], [52, 48], [50, 26], [30, 70], [84, 24], [70, 84], [6, 84], [47, 62]]) props.push({ kind: pick('ruin', 2), x: i * TILE, y: j * TILE });
  for (const f of PLOTS) for (let k = 0; k < 7; k++) { const x = (f.x0 + r() * (f.x1 - f.x0)) * TILE, y = (f.y0 + r() * (f.y1 - f.y0)) * TILE; if (ground(x, y) === LAND.crop) props.push({ kind: 'hay', x, y }); }
  // Nothing may grow through buildings.
  const solid = props.filter((p) => /castle|church|windmill|ruin|house/.test(p.kind));
  const clear = props.filter((p) => !/tree|pine|rust|bush|hay|rock/.test(p.kind) || !solid.some((b) => {
    const wide = b.kind === 'castle' ? 40 : 15;
    return Math.abs(p.x - b.x) < wide && p.y > b.y - 14 && p.y < b.y + (b.kind === 'castle' ? 24 : 16);
  }));

  // Hills for the 3D view: flat near water, roads, farms and buildings.
  const flat = new Float32Array(C * C).fill(9), queue: number[] = [];
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++)
    if (water[at(i, j)] || path[at(i, j)] || farm(i, j) || near(i, j, CASTLE, 3) || VILLAGES.some((v) => near(i, j, v, 3))) { flat[at(i, j)] = 0; queue.push(i, j); }
  for (let k = 0; k < queue.length; k += 2) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const i = queue[k] + a, j = queue[k + 1] + b, d = flat[at(queue[k], queue[k + 1])] + 1;
    if (i >= 0 && j >= 0 && i < C && j < C && flat[at(i, j)] > d) { flat[at(i, j)] = d; queue.push(i, j); }
  }
  const height = (x: number, y: number) =>
    Math.min(1, Math.max(0, blend(flat, x, y) - 0.4) / 3) * (Math.max(0, big(x / 150 + 3, y / 150) - 0.25) * 36 + mid(x / 40, y / 40) * 5) - Math.max(0, blend(water, x, y) - 0.2) * 7;
  return { canvas, props: clear, mill, bridge, land, crop, height };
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
