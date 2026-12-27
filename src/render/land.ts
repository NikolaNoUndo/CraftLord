// The country below: soft distance maps made from the tile map, the painted
// ground, and the river.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { WORLD } from '../sim/config';
import { type GameMap, LAND } from './map';
import { noise } from './noise';
import { GLSL, L, dress, uniforms } from './kit';

const N = WORLD >> 2; // the land map has one value per 4 units
const FAR = 40; // distances are kept up to this far from an edge
export const WATER = -2.4;
const step = (v: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ---- noise pictures -----------------------------------------------------------
// Noise is painted once and then only looked up: fast, and mipmaps keep it calm
// in the distance.
const G = 512;
/** Value noise that repeats after `per` cells. */
function tiling(seed: number, per: number, octaves: number) {
  const out = new Float32Array(G * G);
  for (let o = 0, amp = 1; o < octaves; o++, amp *= 0.5, per *= 2) {
    const rnd = noise(seed + o * 17), cell = new Float32Array(per * per);
    for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) cell[j * per + i] = rnd(i, j) - 0.5;
    const at = new Int32Array(G), next = new Int32Array(G), mix = new Float32Array(G);
    for (let x = 0; x < G; x++) { const u = (x / G) * per, i = Math.floor(u), f = u - i; at[x] = i; next[x] = (i + 1) % per; mix[x] = f * f * f * (f * (f * 6 - 15) + 10); }
    for (let y = 0; y < G; y++) {
      const a = at[y] * per, b = next[y] * per, v = mix[y];
      for (let x = 0; x < G; x++) { const i = at[x], k = next[x], u = mix[x], p = cell[a + i] + (cell[a + k] - cell[a + i]) * u, q = cell[b + i] + (cell[b + k] - cell[b + i]) * u; out[y * G + x] += (p + (q - p) * v) * amp; }
    }
  }
  return even(out);
}
/** Same average and strength for every picture: 0.5, give or take 0.2. */
function even(a: Float32Array) {
  let m = 0, s = 0;
  for (const v of a) m += v / a.length;
  for (const v of a) s += (v - m) ** 2 / a.length;
  s = 0.2 / Math.sqrt(s);
  return a.map((v) => clamp((v - m) * s + 0.5, 0, 1));
}
/** Distance to the nearest of many scattered points: tufts, pebbles, foam. */
function cells(seed: number, per: number) {
  const rnd = noise(seed), out = new Float32Array(G * G);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const u = (x / G) * per, v = (y / G) * per, i = Math.floor(u), j = Math.floor(v);
    let d = 9;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) { const p = (a + per) % per, q = (b + per) % per, dx = a + 0.1 + 0.8 * rnd(p, q) - u, dy = b + 0.1 + 0.8 * rnd(p + 77, q + 31) - v; d = Math.min(d, dx * dx + dy * dy); }
    out[y * G + x] = Math.min(1, Math.sqrt(d));
  }
  return out;
}
function picture(chan: Float32Array[]) {
  const d = new Uint8Array(G * G * 4);
  chan.forEach((a, c) => { for (let i = 0; i < a.length; i++) d[i * 4 + c] = Math.round(a[i] * 255); });
  const t = new THREE.DataTexture(d, G, G);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
const slope = (a: Float32Array, k: number) => {
  const x = new Float32Array(a.length), y = new Float32Array(a.length), w = G - 1;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const q = j * G + i; x[q] = clamp(0.5 + (a[j * G + ((i + 1) & w)] - a[j * G + ((i - 1) & w)]) * k, 0, 1); y[q] = clamp(0.5 + (a[((j + 1) & w) * G + i] - a[((j - 1) & w) * G + i]) * k, 0, 1); }
  return [x, y];
};
function paintNoise() {
  const soft = tiling(3, 4, 5), mid = tiling(40, 12, 4), fine = tiling(70, 64, 3), dots = cells(9, 24);
  const rough = mid.map((v, i) => v * 0.55 + fine[i] * 0.45);
  // Ripples: many small waves that mostly run the same way.
  const rnd = noise(5), wave = new Float32Array(G * G), sin = Float32Array.from({ length: G }, (_, i) => Math.sin((i / G) * Math.PI * 2));
  for (let k = 0; k < 26; k++) {
    const fx = Math.round((rnd(k, 1) - 0.5) * 22), fy = Math.round(3 + rnd(k, 2) * 15) * (rnd(k, 3) > 0.25 ? 1 : -1), ph = Math.floor(rnd(k, 4) * G), a = 1 / Math.hypot(fx, fy) ** 1.1;
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) wave[y * G + x] += a * sin[(((fx * x + fy * y + ph) % G) + G) % G];
  }
  return { soft, grain: { value: picture([soft, mid, fine, dots]) }, relief: { value: picture([...slope(rough, 3.2), ...slope(even(wave), 5)]) } };
}

// ---- shapes of the land -------------------------------------------------------
/** Rounds off the steps of the tile grid; strips keep their width. */
function round(a: Float32Array, times: number) {
  const row = new Float32Array(N + 5);
  const pass = (src: Float32Array, dst: Float32Array, one: number, line: number) => {
    for (let l = 0; l < N; l++) {
      const o = l * line;
      for (let i = 0; i < N; i++) row[i + 2] = src[o + i * one];
      row[0] = row[1] = row[2]; row[N + 2] = row[N + 3] = row[N + 1];
      for (let i = 0, s = row[0] + row[1] + row[2] + row[3]; i < N; i++) { s += row[i + 4]; dst[o + i * one] = s / 5; s -= row[i]; }
    }
  };
  let b = new Float32Array(a.length);
  for (let k = 0; k < times; k++) {
    for (let r = 0; r < 2; r++) { pass(a, b, 1, N); pass(b, a, N, 1); }
    if (k < times - 1) for (let i = 0; i < a.length; i++) a[i] = clamp((a[i] - 0.5) * 2.5 + 0.5, 0, 1);
  }
  return a;
}
/** Units to the edge of a soft shape: positive inside, negative outside. */
function distance(a: Float32Array) {
  const sx = new Float32Array(N * N).fill(1e6), sy = new Float32Array(N * N).fill(1e6), near = (i: number, x: number, y: number, px: number, py: number) => { if ((px - x) ** 2 + (py - y) ** 2 < (sx[i] - x) ** 2 + (sy[i] - y) ** 2) { sx[i] = px; sy[i] = py; } };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, v = a[i] - 0.5;
    if (x < N - 1) { const w = a[i + 1] - 0.5; if (v > 0 !== w > 0) { const t = x + v / (v - w); near(i, x, y, t, y); near(i + 1, x + 1, y, t, y); } }
    if (y < N - 1) { const w = a[i + N] - 0.5; if (v > 0 !== w > 0) { const t = y + v / (v - w); near(i, x, y, x, t); near(i + N, x, y + 1, x, t); } }
  }
  const look = (x: number, y: number, dx: number, dy: number) => { const p = x + dx, q = y + dy; if (p >= 0 && q >= 0 && p < N && q < N && sx[q * N + p] < 1e6) near(y * N + x, x, y, sx[q * N + p], sy[q * N + p]); };
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { look(x, y, -1, 0); look(x, y, 0, -1); look(x, y, -1, -1); look(x, y, 1, -1); } for (let x = N - 1; x >= 0; x--) look(x, y, 1, 0); }
  for (let y = N - 1; y >= 0; y--) { for (let x = N - 1; x >= 0; x--) { look(x, y, 1, 0); look(x, y, 0, 1); look(x, y, 1, 1); look(x, y, -1, 1); } for (let x = 0; x < N; x++) look(x, y, -1, 0); }
  return a.map((v, i) => { const x = i % N, y = (i - x) / N; return clamp(Math.hypot(sx[i] - x, sy[i] - y) * 4, 0, FAR) * (v > 0.5 ? 1 : -1); });
}
export interface Bend { x: number; y: number; half: number; tx: number; ty: number; along: number }
/** The river as one smooth line with a width, instead of steps of tiles. */
function course(map: GameMap): Bend[] {
  const mid: number[] = [], rnd = noise(12);
  for (let y = 0; y < N; y++) { let s = 0, n = 0; for (let x = 0; x < N; x++) if (map.land[y * N + x] === LAND.water) { s += x + 0.5; n++; } mid.push(n ? (s / n) * 4 : mid[y - 1] ?? map.bridge.x); }
  const out: Bend[] = [];
  for (let y = -40; y <= WORLD + 40; y += 5) {
    let s = 0, n = 0;
    for (let t = -34; t <= 34; t++) { const w = Math.exp(-((t / 12.5) ** 2)); s += mid[clamp(Math.round(y / 4) + t, 0, N - 1)] * w; n += w; }
    const free = 1 - Math.exp(-(((y - map.bridge.y) / 105) ** 4)), pool = (at: number, r: number, size: number) => size * Math.exp(-(((y - at) / r) ** 2));
    const x = map.bridge.x + (s / n + Math.sin(y / 63) * 4 - map.bridge.x) * step(free, 0, 1);
    out.push({ x, y, half: 16.5 + free * ((rnd(y / 70, 3) - 0.35) * 10 + pool(704, 62, 26) + pool(2130, 75, 24)), tx: 0, ty: 1, along: 0 });
  }
  out.forEach((p, i) => {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y);
    p.tx = (b.x - a.x) / l; p.ty = (b.y - a.y) / l;
    if (i) p.along = a.along + Math.hypot(p.x - a.x, p.y - a.y);
  });
  return out;
}

// What grows: ripe wheat, young corn, lavender, sunflowers, ploughed earth, stubble, cabbage.
const CROPS: { top: string; gap: string; rows: number }[] = [
  { top: '#e2b551', gap: '#b98535', rows: 2.6 }, { top: '#7c9849', gap: '#6d5a37', rows: 4.4 }, { top: '#9a80c2', gap: '#66794a', rows: 5.2 },
  { top: '#e8c13a', gap: '#5d7a30', rows: 4.6 }, { top: '#a07a55', gap: '#74533a', rows: 3.6 }, { top: '#dcc583', gap: '#bfa05e', rows: 6 }, { top: '#93aa5e', gap: '#5f7443', rows: 4.8 },
];
export const RIPE = (id: number) => { const k = (id * 5) % 7; return k === 0 || k === 5; };

export interface Land {
  meshes: THREE.Object3D[];
  river: Bend[];
  grain: THREE.IUniform;
  /** Height of the ground. */
  height: (x: number, y: number) => number;
  /** Units to the edge of forest, road, river or field: positive inside. */
  edge: (what: 'forest' | 'path' | 'water' | 'crop', x: number, y: number) => number;
  /** 0 = grassy bank, 1 = sandy bank. */
  sandy: (x: number, y: number) => number;
  /** Soft darkness under something that stands on the ground. */
  shade: (x: number, y: number, r: number, k: number) => void;
  /** Paints the ground once into a picture, after everything has been placed. */
  paint: (gl: THREE.WebGLRenderer) => void;
  /** Show that picture (cheap) or the living ground. */
  simple: (gl: THREE.WebGLRenderer, on: boolean) => void;
}

export function makeLand(map: GameMap): Land {
  const { soft, grain, relief } = paintNoise(); const river = course(map);
  const only = (k: number) => Float32Array.from(map.land, (v) => (v === k ? 1 : 0));
  const road = only(LAND.path);
  for (let y = 0; y < 7; y++) for (let x = -11; x <= 11; x++) road[((map.bridge.y >> 2) + y - 3) * N + (map.bridge.x >> 2) + x] = 1; // the road goes on under the bridge
  const chan = [distance(round(only(LAND.forest), 3)), distance(round(road, 6)), new Float32Array(N * N).fill(-FAR), distance(round(only(LAND.crop), 1))];
  for (const p of river) for (let y = Math.max(0, (p.y >> 2) - 22); y <= Math.min(N - 1, (p.y >> 2) + 22); y++) for (let x = Math.max(0, Math.floor(p.x / 4) - 22); x <= Math.min(N - 1, (p.x / 4) + 22); x++) {
    const i = y * N + x, d = p.half - Math.hypot(x * 4 + 2 - p.x, y * 4 + 2 - p.y); if (d > chan[2][i]) chan[2][i] = d;
  }
  const bil = (a: Float32Array, n: number, u: number, v: number) => { u = clamp(u, 0, n - 1.001); v = clamp(v, 0, n - 1.001); const i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, k = j * n + i; return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + n] * (1 - p) + a[k + n + 1] * p) * q; };
  const edge: Land['edge'] = (what, x, y) => bil(chan[{ forest: 0, path: 1, water: 2, crop: 3 }[what]], N, x / 4 - 0.5, y / 4 - 0.5);
  const sandy = (x: number, y: number) => { const u = (((x / 540) % 1) * G) | 0, v = (((y / 540) % 1) * G) | 0; return step(soft[v * G + u], 0.36, 0.72); };

  // Hills, rounded, then cut by the river bed.
  const M = WORLD / 8, C = M + 1, S = WORLD / M;
  let h: Float32Array = new Float32Array(C * C);
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) h[j * C + i] = Math.max(0, map.height(i * S, j * S)) * 1.4;
  const blur = (a: Float32Array, r: number) => { for (const one of [1, C]) { const b = new Float32Array(a.length); for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { let s = 0; const c = one === 1 ? i : j, o = j * C + i - c * one; for (let t = -r; t <= r; t++) s += a[o + clamp(c + t, 0, C - 1) * one]; b[j * C + i] = s / (2 * r + 1); } a = b; } return a; };
  h = blur(blur(h, 2), 1);
  const wide = blur(h, 10), dip = h.map((v, i) => clamp(0.5 + (wide[i] - v) / 14, 0, 1));
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { const d = edge('water', i * S, j * S), k = j * C + i, t = step(d, -15, 1); h[k] = h[k] * (1 - step(d, -36, -2)) - 3.6 * t - 4.6 * step(d, -1, 14); }
  const height = (x: number, y: number) => bil(h, C, x / S, y / S);

  // Distances for the shaders, and what is sown in every field.
  const half = new Uint16Array(N * N * 4);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 4; c++) half[i * 4 + c] = THREE.DataUtils.toHalfFloat(chan[c][i]);
  const mask = new THREE.DataTexture(half, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  mask.magFilter = mask.minFilter = THREE.LinearFilter; mask.needsUpdate = true;
  const crop = map.crop.slice(), box = new Map<number, number[]>();
  for (let i = 0; i < N * N; i++) if (crop[i]) { const x = i % N, y = (i - x) / N, b = box.get(crop[i]) ?? [N, 0, N, 0]; box.set(crop[i], [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], y), Math.max(b[3], y)]); }
  for (let r = 0; r < 4; r++) { const b = crop.slice(); for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = y * N + x; if (!b[i]) crop[i] = b[i - 1] || b[i + 1] || b[i - N] || b[i + N]; } }
  const sown = new Uint8Array(N * N * 4), gaps = new Uint8Array(N * N * 4), rnd = noise(77), kinds = CROPS.map((c) => ({ a: new THREE.Color(c.top), b: new THREE.Color(c.gap), rows: c.rows }));
  for (let i = 0; i < N * N; i++) if (crop[i]) {
    // Rows follow the long side, a few degrees off the grid.
    const id = crop[i], k = kinds[(id * 5) % 7], b = box.get(id)!, turn = (b[1] - b[0] > b[3] - b[2] ? 0.5 : 0) + (rnd(id * 1.7, 4) - 0.5) * 0.09 + 0.1;
    sown.set([k.a.r * 255, k.a.g * 255, k.a.b * 255, turn * 255], i * 4); gaps.set([k.b.r * 255, k.b.g * 255, k.b.b * 255, k.rows * 30], i * 4);
  }
  const plain = (d: Uint8Array<ArrayBuffer>) => { const t = new THREE.DataTexture(d, N, N); t.needsUpdate = true; return { value: t }; };

  const Q = N, dark = new Uint8Array(Q * Q * 2);
  for (let y = 0; y < Q; y++) for (let x = 0; x < Q; x++) dark[(y * Q + x) * 2 + 1] = bil(dip, C, (x * 4 + 2) / S, (y * 4 + 2) / S) * 255;
  const contact = new THREE.DataTexture(dark, Q, Q, THREE.RGFormat); contact.magFilter = contact.minFilter = THREE.LinearFilter; contact.unpackAlignment = 1; contact.needsUpdate = true;
  const shade: Land['shade'] = (x, y, r, k) => {
    for (let j = Math.max(0, Math.floor((y - r) / 4)); j <= Math.min(Q - 1, (y + r) / 4); j++) for (let i = Math.max(0, Math.floor((x - r) / 4)); i <= Math.min(Q - 1, (x + r) / 4); i++) {
      const d = 1 - ((i * 4 + 2 - x) ** 2 + (j * 4 + 2 - y) ** 2) / (r * r), q = (j * Q + i) * 2; if (d > 0) dark[q] = 255 - (255 - dark[q]) * (1 - k * d * d);
    }
  };

  // The ground is cut into squares, so what is off screen costs nothing.
  const T = 45, E = T + 1, idx: number[] = [], ground: THREE.Mesh[] = [], up = new THREE.Vector3();
  for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const a = j * E + i, d = a + E; idx.push(a, d, a + 1, a + 1, d, d + 1); }
  const looks = { mask: { value: mask }, sown: plain(sown), gaps: plain(gaps), contact: { value: contact }, grain, relief };
  const index = new THREE.Uint16BufferAttribute(idx, 1), mat = groundMaterial(looks), tall = (i: number, j: number) => h[clamp(j, 0, M) * C + clamp(i, 0, M)];
  for (let b = 0; b < M / T; b++) for (let a = 0; a < M / T; a++) {
    const pos = new Float32Array(E * E * 3), nor = new Float32Array(E * E * 3), g = new THREE.BufferGeometry();
    for (let v = 0; v < E; v++) for (let u = 0; u < E; u++) { const i = a * T + u, j = b * T + v, k = (v * E + u) * 3; pos.set([i * S, tall(i, j), j * S], k); up.set(tall(i - 1, j) - tall(i + 1, j), 2 * S, tall(i, j - 1) - tall(i, j + 1)).normalize().toArray(nor, k); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(index);
    const tile = new THREE.Mesh(g, mat); tile.receiveShadow = true; ground.push(tile);
  }
  let painted: THREE.Material | undefined;
  const simple: Land['simple'] = (gl, on) => { if (on) painted ??= paintGround(gl, looks); for (const g of ground) g.material = on ? painted! : mat; };
  const paint: Land['paint'] = (gl) => { painted ??= paintGround(gl, looks); };
  return { simple, paint, meshes: [...ground, water(river, { mask: { value: mask }, grain, relief })], river, grain, height, edge, sandy, shade };
}

// ---- the ground ----------------------------------------------------------------
const SIZE = WORLD.toFixed(1);
const GROUND_HEAD = `uniform sampler2D mask,sown,gaps,contact,grain,relief;
    float band(float d,float w,float px){ return (1.-smoothstep(w,w+px,abs(d)))*min(1.,w*2./px); }`;
const GROUND = `
    vec2 w=wp.xz; vec2 fp=fwidth(w); float px=length(fp), far=smoothstep(300.,1000.,length(wv));
    vec4 n1=texture2D(grain,w/820.), n2=texture2D(grain,w/230.+.37), n3=texture2D(grain,w/61.+.11), n4=texture2D(grain,w.yx/17.);
    float fine=(n3.b-.5)*.55+(n4.b-.5)*.45, tuft=n3.a;
    vec4 m=texture2D(mask,(w+(n2.br-.5)*5.+(n3.gr-.5)*3.5)/${SIZE}); vec4 m0=texture2D(mask,w/${SIZE}); float river=m0.b+(n3.g-.5)*2.4; m.a=m0.a+(n2.g-.5)*2.5+(n3.g-.5)*2.;
    vec2 spot=texture2D(contact,w/${SIZE}).rg; float hollow=smoothstep(.5,.85,spot.g), ridge=smoothstep(.5,.15,spot.g);

    // Meadow: broad drifts of colour, clumps, dark hollows, drier hilltops.
    float t1=n1.r+(n2.g-.5)*.45;
    vec3 c=mix(${L('#4d7434')},${L('#7f9b48')},smoothstep(.3,.72,t1));
    c=mix(c,${L('#a8ab5c')},smoothstep(.56,.84,n1.g*.6+n2.r*.4+ridge*.14)*.62);
    c=mix(c,${L('#416534')},smoothstep(.56,.8,n2.g*.7+n1.b*.3+hollow*.2)*.5);
    c=mix(c,${L('#375a36')},hollow*.55);
    c*=1.+(n3.g-.5)*.3-(1.-smoothstep(.1,.5,tuft))*.1*(1.-far)+fine*.62;
    // Gusts run over the grass as pale silky bands.
    vec2 gw=mat2(.82,.57,-.57,.82)*w; float gust=0.; if(uPlain<.5) gust=texture2D(grain,vec2(gw.x/520.-uTime*.045,gw.y/1100.)).g*.65+texture2D(grain,vec2(gw.x/210.-uTime*.1,gw.y/520.+.4)).g*.35;
    float gale=smoothstep(.5,.74,gust), calm=smoothstep(-1.,-9.,m.r);
    c=mix(c,c*vec3(1.2,1.2,1.12)+vec3(.012,.018,.006),gale*calm*.75);
    // Flowers grow in drifts; from high up only their tint is left.
    float drift=smoothstep(.54,.86,n2.g)*calm*smoothstep(-2.,-8.,max(m.g,m.a)); vec2 fc=w/2.1, fi=floor(fc); float fh=h21(fi+3.);
    vec3 petal=mix(${L('#fff6dc')},${L('#f0c93e')},step(.62,n1.b)); petal=mix(petal,${L('#d8587a')},step(.6,texture2D(grain,w/410.+.7).g)); petal=mix(petal,${L('#8f86dc')},step(.66,texture2D(grain,w/390.+.2).g));
    float dot1=smoothstep(.27+px*.25,.12,length(fract(fc)-.5-(vec2(h21(fi+9.),h21(fi+17.))-.5)*.5))*step(1.-.6*drift,fh);
    c=mix(c,petal,mix(dot1*.85,drift*.07,smoothstep(.6,1.8,px)));

    // Forest floor, darker toward the inside, with a soft skirt.
    c=mix(c,c*vec3(.62,.72,.6),smoothstep(-14.,1.,m.r)*.7);
    c=mix(c,mix(${L('#2f4c26')},${L('#586a35')},n3.r)*(1.+fine),smoothstep(-3.,8.,m.r)*.93);

    // Fields: rows, wheel tracks, a turning strip and a wild grass border.
    vec4 s1=texture2D(sown,w/${SIZE}), s2=texture2D(gaps,w/${SIZE}); float ang=(s1.a-.1)*3.14159, crop=smoothstep(-1.2,1.2,m.a);
    vec2 dir=vec2(cos(ang+1.5708),sin(ang+1.5708)), lay=vec2(dir.y,-dir.x); float across=dot(w,dir)+(n1.g-.5)*7., along=dot(w,lay), ap=dot(abs(dir),fp), gapw=max(s2.a*8.5,1.);
    float rowf=1.-smoothstep(.22,.55,ap/gapw), row=.5+.5*sin(across/gapw*6.28318)*rowf;
    vec3 top=pow(s1.rgb,vec3(2.2)), low=pow(s2.rgb,vec3(2.2)), f=mix(low,top,.42+.58*row*(.78+.5*n4.b));
    float streak=texture2D(grain,vec2(across/90.,along/700.)).g; f*=.8+.4*streak; f*=.84+.32*n2.r+fine*.4;
    f=mix(f,f*vec3(.82,.98,.72),smoothstep(.55,.8,n1.g)*.6);
    float lane=mod(across,27.)-13.5; f=mix(f,low*.82,max(band(lane-2.1,.5,ap),band(lane+2.1,.5,ap))*.62*smoothstep(4.,9.,m.a));
    f=mix(f,f*.84+low*.06,(1.-smoothstep(4.,7.5,m.a))*.8); f*=1.+gale*.16*step(.2,top.r);
    float verge=smoothstep(-9.,-4.,m.a);
    c=mix(c,mix(${L('#5f8434')},${L('#a3a653')},n3.r)*(1.+fine*.9),verge*.75); c=mix(c,${L('#3d5a26')},band(m.a+.6,1.3,px+1.)*.55); c=mix(c,f,crop);

    // Roads: two worn wheel tracks, grass between them, ragged dusty shoulders.
    float rd=m.g+(n4.g-.5)*2.6; vec3 dust=mix(${L('#a98a5c')},${L('#d3b88a')},n2.g*.4+n3.r*.6)*(1.+fine*.5);
    float worn=smoothstep(2.2,4.5,rd)*(1.-smoothstep(7.6,9.8,rd)), crown=smoothstep(8.6,11.,rd)*(1.-smoothstep(16.,20.,rd))*smoothstep(.3,.55,n3.g);
    dust=mix(dust,${L('#dcc59c')},worn*.55); dust*=1.-.2*smoothstep(.3,.05,n4.a)*(1.-far); dust=mix(dust,${L('#8d9450')}*(1.+fine),crown*.62);
    c=mix(c,mix(${L('#8f9148')},${L('#b9a566')},n3.r)*(1.+fine*.7),smoothstep(-8.,0.,rd)*.72); c=mix(c,dust,smoothstep(-.8,2.2,rd));

    // River banks: sand here, long grass there, wet earth at the water.
    float sandy=smoothstep(.36,.72,texture2D(grain,w/540.).r), beach=mix(1.8,11.5,sandy)+(n2.g-.5)*5.*sandy;
    c=mix(c,mix(${L('#4f7a30')},${L('#8aa045')},n3.r)*(1.+fine),smoothstep(-20.,-9.,river)*(1.-sandy)*.7);
    vec3 sand=mix(${L('#d9c08c')},${L('#c2a570')},n3.r)*(1.+fine*.4); sand*=1.-.22*smoothstep(.28,.08,n4.a)*(1.-far);
    c=mix(c,mix(c,sand,.55),smoothstep(-beach-6.,-beach+1.,river+fine*5.)); c=mix(c,sand,smoothstep(-beach-1.,-beach+3.,river+fine*4.)); c=mix(c,${L('#8f7a50')},smoothstep(-2.6,-.2,river)*.75); c=mix(c,${L('#46604a')},smoothstep(1.,12.,river));

    c*=1.-.55*spot.r*(1.-smoothstep(-2.,2.,river));
    diffuseColor.rgb=c;`;
const groundMaterial = (tex: Record<string, THREE.IUniform>) => dress(new THREE.MeshLambertMaterial(), { // no gloss on grass, and this is most of the picture: keep it cheap
  key: 'land', uniforms: tex, head: GROUND_HEAD,
  color: GROUND,
  normal: `
    vec2 bump=(texture2D(relief,w/150.).rg-.5)*.55*(1.-crop)+(texture2D(relief,w/34.+.3).rg-.5)*(.95-.45*far)*(1.-.6*smoothstep(-1.,2.,rd));
    bump+=dir*cos(across/gapw*6.28318)*rowf*-.34*crop; bump*=1.-.8*smoothstep(-3.,1.,river);
    normal=normalize(normal-(viewMatrix*vec4(bump.x,0.,bump.y,0.)).xyz);`,
});

/** The same land painted once into a big picture. Slow computers show that picture
 *  instead of working out every blade of grass sixty times a second. */
function paintGround(gl: THREE.WebGLRenderer, tex: Record<string, THREE.IUniform>) {
  const S = Math.min(4096, gl.capabilities.maxTextureSize), CUT = 4, was = { target: gl.getRenderTarget(), plain: uniforms.uPlain.value, clear: gl.autoClear };
  const t = new THREE.WebGLRenderTarget(S, S, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...tex }, depthTest: false, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `${GLSL} ${GROUND_HEAD} varying vec2 u; void main(){ vec3 wp=vec3(u.x*${SIZE},0.,u.y*${SIZE}), wv=vec3(0.,300.,0.); vec4 diffuseColor=vec4(1.); ${GROUND} gl_FragColor=vec4(sqrt(clamp(diffuseColor.rgb,0.,1.)),1.); }`,
  }));
  uniforms.uPlain.value = 1; gl.autoClear = false; t.scissorTest = true;
  // Piece by piece, so that a slow graphics card is never busy for long.
  for (let j = 0; j < CUT; j++) for (let i = 0; i < CUT; i++) {
    t.scissor.set((i * S) / CUT, (j * S) / CUT, S / CUT, S / CUT);
    t.texture.generateMipmaps = i + j === CUT * 2 - 2;
    gl.setRenderTarget(t); quad.render(gl); gl.getContext().flush();
  }
  gl.setRenderTarget(was.target); gl.autoClear = was.clear; uniforms.uPlain.value = was.plain;
  quad.material.dispose(); quad.dispose();
  return dress(new THREE.MeshLambertMaterial(), {
    key: 'land-plain', uniforms: { painted: { value: t.texture }, grain: tex.grain, relief: tex.relief }, head: 'uniform sampler2D painted,grain,relief;',
    color: `vec2 w=wp.xz; vec3 c=texture2D(painted,w/${SIZE}).rgb; float near=1.-smoothstep(350.,900.,length(wv)); c*=c*(1.+(texture2D(grain,w.yx/17.).b-.5)*.34*near); diffuseColor.rgb=c;`,
    normal: 'vec2 bump=(texture2D(relief,w/150.).rg-.5)*.5+(uEasy>.5?vec2(0.):texture2D(relief,w/34.+.3).rg-.5)*.6*near; normal=normalize(normal-(viewMatrix*vec4(bump.x,0.,bump.y,0.)).xyz);',
  });
}

// ---- the river --------------------------------------------------------------------
/** A ribbon that follows the river, so ripples and foam travel round the bends. */
function water(river: Bend[], tex: Record<string, THREE.IUniform>) {
  const K = 8, pos: number[] = [], run: number[] = [], way: number[] = [], idx: number[] = [];
  river.forEach((p, i) => {
    for (let k = 0; k <= K; k++) { const o = (k / K - 0.5) * 2 * (p.half + 5); pos.push(p.x + p.ty * o, 0, p.y - p.tx * o); run.push(o, p.along); way.push(p.tx, p.ty); }
    if (i) for (let k = 0; k < K; k++) { const a = (i - 1) * (K + 1) + k, b = a + K + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('run', new THREE.Float32BufferAttribute(run, 2)); g.setAttribute('way', new THREE.Float32BufferAttribute(way, 2)); g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    // Blended, but in line with solid things: clouds are drawn over it.
    uniforms: { ...uniforms, ...tex }, blending: THREE.CustomBlending, side: THREE.DoubleSide,
    vertexShader: `attribute vec2 run,way; varying vec2 q,t; varying vec3 wp; void main(){ q=run; t=way; vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${GLSL} uniform sampler2D mask,grain,relief; varying vec2 q,t; varying vec3 wp;
      void main(){ vec2 p=wp.xz; if(min(p.x,p.y)<0.||max(p.x,p.y)>${SIZE})discard;
        float d=texture2D(mask,p/${SIZE}).b+(texture2D(grain,p/61.+.11).g-.5)*2.4; if(d<-.8)discard;
        vec3 wv=wp-cameraPosition, v=normalize(wv); float dist=length(wv), s=shade(p), T=uTime;
        // Two layers of ripples drift downstream at different speeds.
        vec2 a=texture2D(relief,vec2(q.x+T*1.2,q.y-T*7.)/88.).ba-.5, b=texture2D(relief,vec2(q.x-T*1.6,q.y-T*11.)/37.+.3).ba-.5, r=a*.5+b*.42;
        vec2 T1=normalize(t), N1=vec2(T1.y,-T1.x), slope=(N1*r.x+T1*r.y)*mix(.35,1.,smoothstep(0.,8.,d))*mix(1.,.35,smoothstep(350.,1100.,dist));
        vec3 n=normalize(vec3(-slope.x*.5,1.,-slope.y*.5));
        float current=texture2D(grain,vec2(q.x/75.,(q.y-T*9.)/420.)).g, deep=smoothstep(3.,19.,d+(current-.5)*7.);
        vec3 c=mix(${L('#6fc4b4')},${L('#3b949c')},smoothstep(0.,7.,d)); c=mix(c,${L('#1b5a78')},deep*.9); c*=(.9+.24*current)*(.5+.5*s);
        // Light plays on the shallow bed.
        float net=texture2D(grain,(p+r*9.)/70.+T*.006).a; c+=${L('#d9f5dc')}*smoothstep(.5,.85,net)*(1.-smoothstep(2.,9.,d))*.16*s;
        float f=.03+.97*pow(1.-max(dot(-v,n),0.),5.); c=mix(c,sky(reflect(v,n))*.95,clamp(f*1.25+.07,0.,.85));
        vec3 hv=normalize(uSun-v); float nh=max(dot(normalize(vec3(n.x*1.35,n.y,n.z*1.35)),hv),0.);
        c+=${L('#ffe9c4')}*(pow(nh,70.)*.32+pow(nh,700.)*5.)*s;
        // Foam: a lace edge that breathes, and one faint line further in.
        float lace=smoothstep(.2,.62,texture2D(grain,(p+vec2(0.,T*.8))/36.).a+(texture2D(grain,p/23.-T*.01).g-.5)*.7), lap=1.+.55*sin(T*.9+texture2D(grain,p/130.).g*22.);
        float foam=(1.-smoothstep(.2,1.5,abs(d-lap)))*(.35+.65*lace), ring=(1.-smoothstep(.1,.9,abs(d-lap-3.1)))*lace*.3;
        c=mix(c,vec3(.93,.97,.95)*(.45+.55*s),clamp(foam*.8+ring,0.,1.));
        float fd=dist*uHaze; c=mix(c,sky(v),(1.-exp(-fd*fd*fd*1.6))*.9);
        gl_FragColor=vec4(c,smoothstep(-.7,.6,d)*mix(.62,.97,smoothstep(0.,6.5,d))); }`,
  }));
  mesh.position.y = WATER; mesh.renderOrder = -4.5;
  return mesh;
}
