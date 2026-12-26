// Clouds of the HD view. Round the map lies a low, puffy sea of clouds, and out of
// it rise cumulus towers, each one melted together from balls. Sun shadows and
// soft occlusion are worked out once, so drawing stays cheap.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD } from '../../sim/config';
import { GLSL, L, SUN, uniforms } from './kit';

export const FLOOR = -70; // height of the hazy blue below the clouds

const DICE = new Float32Array(4096 + 4);
{ let s = 9173; for (let i = 0; i < DICE.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; DICE[i] = (s >>> 8) / 16777216; } }
const dice = (x: number, y: number, z: number) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return (n >>> 15) & 4095; };
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function soft(x: number, z: number) {
  const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return mix(mix(DICE[dice(i, 7, j)], DICE[dice(i + 1, 7, j)], u), mix(DICE[dice(i, 7, j + 1)], DICE[dice(i + 1, 7, j + 1)], u), v);
}
const rough = (x: number, z: number) => (soft(x, z) * 4 + soft(x * 2.1 + 5, z * 2.1 + 9) * 2 + soft(x * 4.3 + 17, z * 4.3 + 3)) / 7;
/** Round domes packed in space, like cauliflower: 0 in the creases, about 1 on top. */
function puffs(x: number, y: number, z: number) {
  const a = Math.floor(x - 0.5), b = Math.floor(y - 0.5), c = Math.floor(z - 0.5);
  let best = 0;
  for (let i = a; i < a + 2; i++) for (let j = b; j < b + 2; j++) for (let k = c; k < c + 2; k++) {
    const h = dice(i, j, k), r = 0.74 + DICE[h + 3] * 0.24;
    const dx = x - i - 0.3 - DICE[h] * 0.4, dy = y - j - 0.3 - DICE[h + 1] * 0.4, dz = z - k - 0.3 - DICE[h + 2] * 0.4;
    const q = r * r - dx * dx - dy * dy - dz * dz;
    if (q > best) best = q;
  }
  return Math.sqrt(best);
}

type Ball = [number, number, number, number];
/** Balls melted together, seen from a point inside: distance to the skin along direction d. */
function skin(balls: Ball[], d: THREE.Vector3, crisp: boolean) {
  let sum = 0;
  for (let i = 0; i < balls.length; i++) {
    const c = balls[i], x = c[0], y = c[1], z = c[2], b = d.x * x + d.y * y + d.z * z, e = b * b - x * x - y * y - z * z + c[3] * c[3];
    if (e > 0) { const t = b + Math.sqrt(e), t2 = t * t, t6 = t2 * t2 * t2; if (t > 0) sum += crisp ? t6 * t6 : t6; }
  }
  return sum ** (crisp ? 1 / 12 : 1 / 6);
}
const globe = (detail: number) => mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal'));

/** The clouds round the map, in pieces so that what is off screen costs nothing.
 *  `mist` is the thin edge that spills over the land, `sea` is everything solid. */
export function cloudSea(land: (x: number, y: number) => number, keep: { x: number; y: number }[]) {
  const REACH = 2100, IN = -110, BAY = 360, at: number[] = [];
  for (let x = -REACH; x < WORLD + REACH;) { at.push(x); const o = Math.max(-x, x - WORLD); x += o > 300 ? 12 + (o - 300) * 0.06 : o > IN - BAY ? 12 : 19; }
  const N = at.length, P = new Float32Array(N * N * 3), O = new Float32Array(N * N), edge = (v: number) => Math.min(WORLD, Math.max(0, v));
  const beyond = (x: number, z: number) => { const a = Math.max(-x, x - WORLD), b = Math.max(-z, z - WORLD); return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b); };
  // The shore wanders: clouds roll far over the land here and stay back there, but never over a building.
  const outside = (x: number, z: number) => {
    const o = beyond(x, z);
    if (o < IN - BAY - 40 || o > 300) return o;
    let free = 1;
    for (const p of keep) { const d = Math.hypot(p.x - x, p.y - z); if (d < 260) free = Math.min(free, smooth(90, 260, d)); }
    // Big bays, round lobes like the clouds themselves, and stray patches a little further in.
    const wide = 150 * smooth(0.36, 0.76, soft(x / 340 + 3, z / 340 + 8)), lobes = 95 * puffs(x / 165 + 4, 0.5, z / 165) + 60 * puffs(x / 74, 0.5, z / 74 + 6) + 30 * soft(x / 38, z / 38 + 31);
    const stray = 210 * smooth(0.6, 0.86, soft(x / 105 + 50, z / 105 + 17)) * smooth(-480, -300, o);
    return o + ((wide + lobes - 25) * smooth(-420, -120, o) + stray) * free * smooth(300, 60, o);
  };
  // 1. The low sea: long swells with valleys between them, and puffs on top.
  const swell = (x: number, z: number) => {
    const o = outside(x, z), s = rough(x / 230 + 40, z / 230 + 11), near = 14 + 58 * s + puffs(x / 125, 0.5, z / 125) * 36, deep = -95 + 190 * s + puffs(x / 190, 0.5, z / 190) * 62;
    return Math.max(0, land(edge(x), edge(z))) * (1 - smooth(-10, 40, beyond(x, z))) + mix(7, mix(near, deep, smooth(120, 420, o)), smooth(IN, 75, o));
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n = j * N + i, x = at[i], z = at[j], o = O[n] = outside(x, z);
    P[n * 3] = x; P[n * 3 + 1] = -40; P[n * 3 + 2] = z;
    if (o < IN - 30) continue;
    const y = swell(x, z), gx = (y - swell(x + 6, z)) / 6, gz = (y - swell(x, z + 6)) / 6, g = 1 / Math.hypot(gx, 1, gz);
    const push = (puffs(x / 78, y / 78, z / 78) * 36 + puffs(x / 34 + 9, y / 34, z / 34) * 14 * (1 - smooth(350, 700, o))) * smooth(IN, 90, o) * g;
    P[n * 3] += gx * push; P[n * 3 + 1] = y + push; P[n * 3 + 2] += gz * push;
  }
  // 2. Towers in rows, the tall ones further out. Near the map they stay below the planes.
  const towers: { p: Float32Array; index: ArrayLike<number> }[] = [], fine = globe(17), rude = globe(12), d = new THREE.Vector3();
  for (const [out, gap, wide, tall, keep, ball] of [[185, 390, 118, 165, 0.7, fine], [560, 560, 215, 330, 0.72, fine], [1010, 720, 270, 430, 0.8, rude], [1560, 980, 330, 470, 0.85, rude]] as [number, number, number, number, number, THREE.BufferGeometry][]) {
    const round = WORLD * 4 + Math.PI * 2 * out, count = Math.round(round / gap);
    for (let c = 0; c < count; c++) {
      const r = (i: number) => DICE[(out * 31 + c * 57 + i * 7) & 4095];
      if (r(0) > keep) continue;
      // Walk along a square with round corners.
      const far = out + (r(1) - 0.35) * wide * 0.7, part = (WORLD + Math.PI / 2 * out), go = ((c + r(2) * 0.8) / count) * round, side = Math.floor(go / part) % 4, l = go % part, turn = Math.max(0, l - WORLD) / out;
      const u = Math.min(l, WORLD) + Math.sin(turn) * far, v = -Math.cos(turn) * far, h = WORLD / 2, ca = [1, 0, -1, 0][side], sa = [0, 1, 0, -1][side];
      const cx = h + (u - h) * ca - (v - h) * sa, cz = h + (u - h) * sa + (v - h) * ca;
      const R = wide * (0.72 + r(3) * 0.5), T = tall * (0.5 + r(4) * 0.62), balls: Ball[] = [[0, 0, 0, R * 0.55]], spin = r(5) * 6;
      for (let k = 0; k < 7; k++) { const a = spin + k * 0.9 + r(k + 6) * 0.5, q = R * (0.32 + r(k + 13) * 0.16); balls.push([Math.cos(a) * R * 0.62, -T * 0.12 + r(k + 20) * T * 0.16, Math.sin(a) * R * 0.62, q]); }
      const lx = (r(27) - 0.5) * R * 0.5, lz = (r(28) - 0.5) * R * 0.5;
      for (let k = 0; k < 4; k++) { const a = spin * 2 + k * 1.57 + r(k + 29) * 0.8; balls.push([lx + Math.cos(a) * R * 0.32, T * (0.2 + r(k + 33) * 0.2), lz + Math.sin(a) * R * 0.32, R * (0.27 + r(k + 37) * 0.14)]); }
      for (let k = 0; k < 3; k++) { const a = spin * 3 + k * 2.1; balls.push([lx * 1.5 + Math.cos(a) * R * 0.15, T * (0.46 + k * 0.1), lz * 1.5 + Math.sin(a) * R * 0.15, R * (0.3 - k * 0.035)]); }
      const src = ball.attributes.position, p = new Float32Array(src.count * 3), low = T * 0.28 - 10, big = 30 + R * 0.2;
      for (let i = 0; i < src.count; i++) {
        d.fromBufferAttribute(src, i).normalize();
        const s = skin(balls, d, true), x = cx + d.x * s, y = low + d.y * s, z = cz + d.z * s;
        const q = s * 0.93 + puffs(x / big, y / big, z / big) * big * 0.42 + puffs(x / 33 + 5, y / 33, z / 33) * (ball === fine ? 11 : 5);
        p[i * 3] = cx + d.x * q; p[i * 3 + 1] = low + d.y * q; p[i * 3 + 2] = cz + d.z * q;
      }
      const top = p.reduce((m, v, i) => (i % 3 === 1 && v > m ? v : m), 0), cap = far - R < 300 ? 222 : 1e9;
      if (top > cap) for (let i = 1; i < p.length; i += 3) if (p[i] > 0) p[i] *= cap / top;
      towers.push({ p, index: ball.index!.array });
    }
  }
  // 3. Light. A coarse map of the cloud tops tells how open a spot is and how much sun gets there.
  const CELL = 18, W = Math.ceil((WORLD + 2 * REACH) / CELL) + 1, tops = new Float32Array(W * W).fill(-60), slot = (v: number) => Math.max(0, Math.min(W - 1, Math.round((v + REACH) / CELL)));
  const raise = (p: Float32Array) => { for (let i = 0; i < p.length; i += 3) { const n = slot(p[i + 2]) * W + slot(p[i]); if (p[i + 1] > tops[n]) tops[n] = p[i + 1]; } };
  raise(P); for (const t of towers) raise(t.p);
  const height = (x: number, z: number) => {
    const u = Math.max(0, Math.min(W - 1.01, (x + REACH) / CELL)), v = Math.max(0, Math.min(W - 1.01, (z + REACH) / CELL)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, n = j * W + i;
    return (tops[n] * (1 - a) + tops[n + 1] * a) * (1 - b) + (tops[n + W] * (1 - a) + tops[n + W + 1] * a) * b;
  };
  const flat = Math.hypot(SUN.x, SUN.z), hx = SUN.x / flat, hz = SUN.z / flat, rise = SUN.y / flat, ring = Array.from({ length: 8 }, (_, q) => [Math.cos(q * 0.785), Math.sin(q * 0.785)]);
  const lightUp = (p: Float32Array, thick: (i: number) => number) => {
    const K = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2], solid = thick(i / 3);
      if (solid < 0) continue;
      let dark = 0, sun = 1;
      for (let q = 0; q < 8; q += 2) { const c = ring[q][0], s = ring[q][1], c2 = ring[q + 1][0], s2 = ring[q + 1][1]; dark += Math.min(1, Math.max(0, (height(x + c * 50, z + s * 50) - y) / 70)) + Math.min(1, Math.max(0, (height(x + c2 * 150, z + s2 * 150) - y) / 190)); }
      for (let t = 30; t < 700 && sun > 0; t *= 1.45) sun = Math.min(sun, (y + rise * t - height(x + hx * t, z + hz * t)) / (t * 0.35) + 0.6);
      K[i] = (1 - dark / 8) * (0.5 + 0.5 * Math.min(1, puffs(x / 78, y / 78, z / 78) * 0.7 + puffs(x / 34 + 9, y / 34, z / 34) * 0.45));
      K[i + 1] = Math.max(0, sun);
      K[i + 2] = solid;
    }
    return new THREE.BufferAttribute(K, 3);
  };
  const wisps: number[] = [], mist: THREE.BufferGeometry[] = [], sea: THREE.BufferGeometry[] = [];
  const piece = (pos: THREE.BufferAttribute, nor: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, k: THREE.BufferAttribute, l: number[]) => {
    const g = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3();
    g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('k', k); g.setIndex(l);
    for (const i of l) box.expandByPoint(v.fromBufferAttribute(pos, i));
    g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return g;
  };
  const wisp = (p: Float32Array, k: ArrayLike<number>, i: number, size: number) => { wisps.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], size, k[i * 3], k[i * 3 + 1], i % 97); };
  let low: ArrayLike<number>;
  const curve = (pos: THREE.BufferAttribute, l: ArrayLike<number>) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(l), 1)); g.computeVertexNormals(); return g.attributes.normal; };
  {
    const k = lightUp(P, (n) => (O[n] < IN - 15 ? -1 : smooth(IN + 8, -46, O[n] + (rough(P[n * 3] / 55, P[n * 3 + 2] / 55) - 0.5) * 70 * smooth(-10, -45, O[n])))), all: number[] = [], thin: number[][] = [], bits: number[][] = [], M = 9;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, e = a + N, o = Math.max(O[a], O[a + 1], O[e], O[e + 1]);
      if (o < IN + 5) continue;
      const y = (n: number) => P[n * 3 + 1], q = Math.abs(y(a) - y(e + 1)) < Math.abs(y(a + 1) - y(e)) ? [a, e, e + 1, a, e + 1, a + 1] : [a, e, a + 1, a + 1, e, e + 1];
      const l = ((Math.min(O[a], O[a + 1], O[e], O[e + 1]) < 95 ? thin : bits)[Math.floor(j / N * M) * M + Math.floor(i / N * M)] ??= []);
      for (const v of q) { l.push(v); all.push(v); }
    }
    const pos = new THREE.BufferAttribute(P, 3), nor = curve(pos, all);
    low = k.array;
    for (const l of thin.filter(Boolean)) mist.push(piece(pos, nor, k, l));
    for (const l of bits.filter(Boolean)) sea.push(piece(pos, nor, k, l));
  }
  for (const t of towers) {
    const pos = new THREE.BufferAttribute(t.p, 3), l: number[] = [], under = (n: number) => t.p[n * 3 + 1] < -40;
    for (let i = 0; i < t.index.length; i += 3) { const a = t.index[i], b = t.index[i + 1], c = t.index[i + 2]; if (!(under(a) && under(b) && under(c))) l.push(a, b, c); }
    const k = lightUp(t.p, () => 1), tall = t.p.reduce((m, v, i) => (i % 3 === 1 && v > m ? v : m), 0);
    sea.push(piece(pos, curve(pos, t.index), k, l));
    for (let q = 0, n = 0; q < 60 && n < 5; q++) { const i = Math.floor(DICE[(l.length + q * 11) & 4095] * t.p.length / 3); if (t.p[i * 3 + 1] > tall * 0.45) { wisp(t.p, k.array, i, 48 + tall * 0.16); n++; } }
  }
  for (let n = 0; n < WORLD / 16; n++) { const i = Math.floor(DICE[n * 3 & 4095] * N) + Math.floor(DICE[n * 3 + 1 & 4095] * N) * N; if (O[i] > 20 && O[i] < 900) wisp(P, low!, i, 46 + Math.min(1, O[i] / 500) * 40); }
  return { mist, sea, wisps };
}

/** One small cumulus: a few balls melted together, flat below, puffy on top. */
export function cloud(seed: number) {
  const r = (i: number) => DICE[(seed * 97 + i * 13) & 4095];
  const balls: Ball[] = [[0, 3, 0, 16], [21, 0, 3 + r(1) * 5, 12], [-21, 0, -2 - r(2) * 6, 13], [9, 1, 14, 11], [-8, 1, -13, 12], [5 + r(3) * 6, 12, -4, 11.5], [-9, 9, 5 * r(4), 11], [33 * (r(5) > 0.5 ? 1 : -1), -2, 4, 7.5]];
  const g = globe(13), pos = g.attributes.position, d = new THREE.Vector3(), K = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const s = skin(balls, d, false), x = d.x * s, y = d.y * s, z = d.z * s, a = puffs(x / 17 + seed * 5, y / 17, z / 17), p = s * 0.9 + a * 4.5;
    pos.setXYZ(i, d.x * p, d.y * p * (d.y < 0 ? 0.55 : 1), d.z * p);
    K.set([(0.6 + 0.4 * Math.min(1, a)) * (0.72 + 0.28 * smooth(-10, 14, y)), smooth(-16, 8, y + (x * SUN.x + z * SUN.z) * 0.5), 1], i * 3);
  }
  g.setAttribute('k', new THREE.BufferAttribute(K, 3));
  g.computeVertexNormals();
  return g;
}

export function wispQuads(w: number[]) {
  const g = new THREE.InstancedBufferGeometry(), data = new THREE.InstancedInterleavedBuffer(new Float32Array(w), 7);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('spot', new THREE.InterleavedBufferAttribute(data, 4, 0)); g.setAttribute('tone', new THREE.InterleavedBufferAttribute(data, 3, 4));
  g.instanceCount = w.length / 7;
  return g;
}

/** Fine puffs for the shader: slope in red and green, height in blue. Repeats. */
function puffMap() {
  const S = 128, h = new Float32Array(S * S), d = new Uint8Array(S * S * 4);
  for (const [n, amp] of [[4, 0.62], [9, 0.38]]) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * n, v = y / S * n, a = Math.floor(u), b = Math.floor(v);
    let best = 0;
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) { const k = dice((i + n) % n, n, (j + n) % n), r = 0.62 + DICE[k + 2] * 0.36, dx = u - i - DICE[k], dy = v - j - DICE[k + 1], q = 1 - (dx * dx + dy * dy) / (r * r); if (q > best) best = q; }
    h[y * S + x] += Math.sqrt(best) * amp;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, sx = h[y * S + ((x + 1) & 127)] - h[y * S + ((x + 127) & 127)], sy = h[((y + 1) & 127) * S + x] - h[((y + 127) & 127) * S + x];
    d.set([128 + Math.max(-1, Math.min(1, sx * 5)) * 127, 128 + Math.max(-1, Math.min(1, sy * 5)) * 127, h[i] * 255, 255], i * 4);
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return { value: t };
}

const ABYSS = L('#5592d6');
// Blue-lavender below and in the folds, sky blue where it is open, a breath of rose, then warm white in the sun.
const TINT = `vec3 tint(float lit,float open,float ao){ vec3 c=mix(${L('#5a70c4')},${L('#9cc3f3')},open)*mix(.5,.86,ao);
  c=mix(c,${L('#dccbe2')}*.8,smoothstep(.04,.42,lit)*.8); return mix(c,${L('#fffaf3')}*mix(.6,.82,ao),smoothstep(.34,1.,lit)); }`;
/** Looks: `sea` is solid with dissolving edges, `mist` is its thin rim over the land,
 *  `lone` is a see-through single cloud, `floor` is what shines up from below. */
export function cloudMaterials() {
  const all = { ...uniforms, puffs: puffMap() };
  const paint = (kind: 'sea' | 'mist' | 'lone') => new THREE.ShaderMaterial({
    uniforms: all, transparent: kind !== 'sea', depthWrite: kind !== 'lone', alphaToCoverage: kind === 'sea',
    vertexShader: `attribute vec3 k; varying vec3 n,wp,kk,at; uniform float uTime; void main(){ kk=k; vec4 p=modelMatrix*vec4(position,1.); n=mat3(modelMatrix)*normal; at=mat3(modelMatrix)*(position*vec3(1.,2.4,1.6));
      p.xyz+=normalize(n)*k.z*${kind === 'lone' ? '.5' : '1.'}*(sin(uTime*.42+dot(p.xyz,vec3(.031,.04,.023)))*2.+sin(uTime*.27-dot(p.xyz,vec3(.013,.02,-.017)))*3.);
      wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${GLSL} uniform sampler2D puffs; varying vec3 n,wp,kk,at; ${TINT}
      vec4 tri(vec3 p,vec3 w,out vec3 s){ vec4 a=texture2D(puffs,p.zy),b=texture2D(puffs,p.xz),c=texture2D(puffs,p.xy); vec2 x=a.xy*2.-1.,y=b.xy*2.-1.,z=c.xy*2.-1.;
        s=vec3(0.,x.y,x.x)*w.x+vec3(y.x,0.,y.y)*w.y+vec3(z.x,z.y,0.)*w.z; return a*w.x+b*w.y+c*w.z; }
      void main(){ vec3 wv=wp-cameraPosition; float len=length(wv); vec3 v=wv/len, g=normalize(n), s1,s2;
        vec3 w=abs(g)*abs(g)*abs(g); w/=w.x+w.y+w.z;
        float h1=tri(wp/${kind === 'lone' ? '95.' : '210.'}+uTime*vec3(.0035,-.002,.0025),w,s1).b, h2=tri(wp/${kind === 'lone' ? '41.' : '77.'}-uTime*vec3(.004,.005,-.003),w,s2).b, h=h1*.62+h2*.38;
        vec3 N=normalize(g-s1*.42-s2*.14);
        float face=max(dot(-v,g),0.), rim=1.-face, up=N.y*.5+.5, ao=kk.x*mix(.78,1.1,smoothstep(.2,.8,h)), high=smoothstep(-20.,330.,wp.y);
        float lit=smoothstep(-.3,1.02,dot(N,uSun))*smoothstep(0.,1.,kk.y); lit*=mix(.5,1.,smoothstep(.2,.9,ao))*mix(.82,1.06,smoothstep(.2,.8,h));
        vec3 c=tint(lit,clamp(up*.55+high*.4,0.,1.),smoothstep(.15,.95,ao));
        c=mix(c,tint(.38+.25*kk.y,.8,.8),smoothstep(.5,1.,rim)*.45); // edges melt
        // Silver lining: light shines through the thin edge towards the sun.
        float to=max(dot(normalize(v.xz),normalize(uSun.xz)),0.); c+=${L('#ffe2b4')}*to*to*rim*rim*rim*(.15+.6*kk.y);
        ${kind === 'lone' ? '' : `vec2 q=abs(wp.xz-${(WORLD / 2).toFixed(1)})-${(WORLD / 2).toFixed(1)}; c=mix(c,${ABYSS},smoothstep(52.,-34.,wp.y+h*18.)*smoothstep(60.,300.,max(q.x,q.y))*.85);`}
        float fd=len*uHaze; c=mix(c,sky(v),(1.-exp(-fd*fd*fd*1.6))*.85);
        ${{
    sea: `float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); gl_FragColor=vec4(c,smoothstep(.0,.22,face+(h-.5)*.2)+(ign-.5)*.2);`,
    mist: `gl_FragColor=vec4(c,smoothstep(.03,.8,kk.z+(h-.5)*.8*(1.-kk.z)));`,
    lone: `gl_FragColor=vec4(c*1.06,smoothstep(.05,.95,dot(-v,normalize(at))+(fbm(wp.xz/21.+wp.y/27.)-.5)*1.7)*mix(.6,1.,smoothstep(0.,.4,face))*.66);`,
  }[kind]} }`,
  });
  const floor = new THREE.ShaderMaterial({
    uniforms: all,
    vertexShader: `varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${GLSL} uniform sampler2D puffs; varying vec3 wp; void main(){ vec3 wv=wp-cameraPosition; float len=length(wv), t=fbm(wp.xz/260.+uTime*.006), h=texture2D(puffs,wp.xz/420.+uTime*.0012).b;
      vec3 c=mix(${ABYSS},${L('#cfe2f6')},smoothstep(.42,.85,t+(h-.5)*.4)*.75); float fd=len*uHaze; gl_FragColor=vec4(mix(c,sky(wv/len),(1.-exp(-fd*fd*fd*1.6))*.9),1.); }`,
  });
  // Soft wisps in front of the solid clouds: they break up hard outlines.
  const wisp = new THREE.ShaderMaterial({
    uniforms: all, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 spot; attribute vec3 tone; varying vec2 q; varying vec3 t,wp; uniform float uTime; void main(){ q=position.xy; t=tone; vec3 c=spot.xyz+vec3(sin(uTime*.05+tone.z)*14.,sin(uTime*.11+tone.z*2.)*4.,cos(uTime*.04+tone.z)*14.);
      vec4 v=viewMatrix*vec4(c,1.); v.xyz+=normalize(-v.xyz)*spot.w*1.1; v.xy+=position.xy*spot.w*vec2(1.5,.95); wp=c; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `${GLSL} varying vec2 q; varying vec3 t,wp; ${TINT} void main(){ float r=length(q); if(r>1.)discard;
      vec3 wv=wp-cameraPosition; float len=length(wv), f=fbm(q*2.1+t.z*3.7+uTime*.02), a=smoothstep(.95,.1,r+(f-.5)*1.5)*smoothstep(1.,.75,r)*smoothstep(230.,420.,len)*.62;
      vec3 c=tint(t.y*(.62+.3*q.y+(f-.5)*.4),.75,t.x); float fd=len*uHaze; c=mix(c,sky(wv/len),(1.-exp(-fd*fd*fd*1.6))*.85); gl_FragColor=vec4(c,a); }`,
  });
  return { wisp, sea: paint('sea'), mist: paint('mist'), lone: paint('lone'), floor };
}
