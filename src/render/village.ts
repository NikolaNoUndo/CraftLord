// The buildings of the HD view: houses with little yards, castle, church,
// windmill and ruins. Shapes stay simple; roof tiles, stone, planks and plaster
// are painted by the material, so they are sharp and cost no triangles.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise } from './noise';
import { type Paint, type V3, dress, lathe, lin, model, part } from './kit';

/** Surfaces the material can paint. */
const PLAIN = 0, TILE = 1, STONE = 2, WOOD = 3, PLASTER = 4, STRAW = 5, LEAF = 6;
type Geo = THREE.BufferGeometry;

/** Adds a coloured part. `round` wraps the pattern around the upright axis. */
function p(g: Geo, kind: number, paint: Paint, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], round = 0) {
  const geo = g.index ? g.toNonIndexed() : g, pos = geo.attributes.position, n = pos.count, skin = new Float32Array(n * 3), own = geo.attributes.skin as THREE.BufferAttribute | undefined;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
  if (own) skin.set(own.array); else for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    m.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    const flat = Math.abs(m.y) > 0.8, side = Math.abs(m.x) > Math.abs(m.z);
    let first = 0;
    [a, b, c].forEach((v, k) => {
      let u = side ? v.z : v.x, w = -v.y;
      if (flat) { u = v.x; w = v.z; }
      else if (round) { let t = Math.atan2(v.z, v.x); if (k === 0) first = t; if (t - first > 3.2) t -= 6.2832; if (first - t > 3.2) t += 6.2832; u = t * round; }
      skin.set([u, w, kind], (i + k) * 3);
    });
  }
  const out = part(geo, paint, at, turn);
  out.setAttribute('skin', new THREE.BufferAttribute(skin, 3));
  return out;
}
const bx = (w: number, h: number, d: number, r = 0.3): Geo => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const sm = (w: number, h: number, d: number): Geo => new THREE.BoxGeometry(w, h, d);
const cyl = (a: number, b: number, h: number, seg = 10): Geo => new THREE.CylinderGeometry(a, b, h, seg);
const at = (list: Geo[], x: number, y: number, z: number, turn = 0) => list.map((g) => g.rotateY(turn).translate(x, y, z));

const WOODEN = '#74503a', TRIM = '#8f6a4a', ROCK = '#a9a092', PALE = '#cfc4b2', GRASS = '#58823a';

/** A roof along x with a soft sag, flared eaves, real thickness and pale edge boards. */
function roof(w: number, rise: number, d: number, color: string, sag = 0.5): Geo[] {
  const NX = sag > 0.2 ? 4 : 1, NT = sag > 0.2 ? 4 : 2, pos: number[] = [], skin: number[] = [], col: number[] = [], main = lin(color), edge = lin('#d9c3a0'), under = lin('#5a4334');
  const slope = Math.hypot(rise, d / 2), top = (i: number, s: number, t: number): V3 => { const u = (i / NX) * 2 - 1; return [u * (w / 2), rise * (1 - t) - Math.sin(t * Math.PI) * 0.45 * (rise / 7) - sag * (1 - u * u) * (1 - t * 0.6), s * (d / 2) * t]; };
  const low = (v: V3): V3 => [v[0], v[1] - 0.95, v[2] * 0.985];
  const face = (q: V3[], k: number, c: THREE.Color, uv?: [number, number][]) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); skin.push(...(uv ? uv[i] : [q[i][0], q[i][1]]), k); col.push(c.r, c.g, c.b); } };
  for (const s of [1, -1]) for (let i = 0; i < NX; i++) for (let j = 0; j < NT; j++) {
    const a = top(i, s, j / NT), b = top(i, s, (j + 1) / NT), c = top(i + 1, s, (j + 1) / NT), e = top(i + 1, s, j / NT), v0 = (j / NT) * slope, v1 = ((j + 1) / NT) * slope;
    if (s > 0) face([a, b, c, e], TILE, main, [[a[0], v0], [b[0], v1], [c[0], v1], [e[0], v0]]); else face([e, c, b, a], TILE, main, [[e[0], v0], [c[0], v1], [b[0], v1], [a[0], v0]]);
    const la = low(a), lb = low(b), lc = low(c), le = low(e);
    if (j === NT - 1) { face(s > 0 ? [la, le, lc, lb] : [lb, lc, le, la], PLAIN, under); face(s > 0 ? [b, lb, lc, c] : [c, lc, lb, b], PLAIN, main.clone().multiplyScalar(0.7)); }
    if (i === 0) face(s > 0 ? [a, la, lb, b] : [b, lb, la, a], PLAIN, edge);
    if (i === NX - 1) face(s > 0 ? [c, lc, le, e] : [e, le, lc, c], PLAIN, edge);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 3)); g.computeVertexNormals();
  const out = p(g, TILE, '#ffffff'); out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (sag <= 0.2) return [out];
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 5 }, (_, i) => { const v = top((i / 4) * NX, 1, 0); return new THREE.Vector3(v[0] * 1.01, v[1] + 0.1, 0); }));
  return [out, p(new THREE.TubeGeometry(curve, 5, 0.62, 6), PLAIN, () => main.clone().multiplyScalar(0.66)), ...[-1, 1].map((s) => p(sm(0.7, 1.7, 0.7), PLAIN, '#d9c3a0', [s * (w / 2 + 0.1), rise + 0.2, 0]))];
}
/** The walls under both ends of a roof. The middle stays empty: the roof sags there. */
function gable(w: number, rise: number, d: number, color: string, kind = PLASTER) {
  const s = new THREE.Shape(); s.moveTo(-d / 2, -0.3); s.lineTo(d / 2, -0.3); s.lineTo(0, rise - 0.6); // stays under the tiles
  return p(mergeGeometries([-w / 2, w / 2 - 0.8].map((x) => new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: false }).translate(0, 0, x)))!.rotateY(Math.PI / 2), kind, color);
}
/** A round pointed roof with flared eaves. */
function cone(r: number, h: number, color: string, seg = 18) {
  const g = new THREE.LatheGeometry([[r, 0], [r * 0.97, 0.35], [r * 0.7, h * 0.24], [r * 0.36, h * 0.6], [0.02, h]].map(([a, y]) => new THREE.Vector2(a, y)), seg);
  return p(g, TILE, color, [0, 0, 0], [0, 0, 0], r * 0.8);
}
const orb = (r: number, color: string, x: number, y: number, z: number, squash = 1) => p(new THREE.IcosahedronGeometry(r, 1).scale(1, squash, 1), LEAF, (v) => lin(color).multiplyScalar(0.72 + 0.4 * (v.y / r + 0.5)), [x, y, z]);

/** Solid parts and glowing windows are separate, so windows can shine. */
export interface Built { solid: Geo; glow: Geo; smoke: V3[] }
type Pane = { f: Geo[]; g: Geo };
const glowing = (g: Geo, k = 1): Geo => { const c = lin('#ffce7c').multiplyScalar(k); return part(g, () => c); };
/** A window in a wall that faces `turn` (0 = south). */
function pane(x: number, y: number, z: number, turn = 0, w = 1.9, h = 2.5, shutter = ''): Pane {
  const f = [p(sm(w + 0.9, h + 0.9, 0.5), PLAIN, WOODEN), p(sm(0.24, h, 0.9), PLAIN, WOODEN), p(sm(w + 1.5, 0.4, 1.1), PLAIN, PALE, [0, -h / 2 - 0.6, 0.2])];
  if (shutter) for (const s of [-1, 1]) f.push(p(sm(1, h + 0.5, 0.36), WOOD, shutter, [s * (w / 2 + 1), 0, 0.3]));
  return { f: at(f, x, y, z, turn), g: glowing(sm(w, h, 0.72)).rotateY(turn).translate(x, y, z) };
}
const make = (parts: Geo[], panes: Pane[], smoke: V3[] = []): Built => ({ solid: model(...parts, ...panes.flatMap((q) => q.f)), glow: model(...panes.map((q) => q.g)), smoke });

// ---- yards -----------------------------------------------------------------------
function fence(x0: number, z0: number, x1: number, z1: number): Geo[] {
  const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.8)), a = Math.atan2(-(z1 - z0), x1 - x0), out: Geo[] = [], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  for (let i = 0; i <= n; i++) out.push(p(sm(0.5, 5, 0.5), PLAIN, '#c9ae86', [x0 + ((x1 - x0) * i) / n, -0.2, z0 + ((z1 - z0) * i) / n]));
  for (const y of [0.8, 1.7]) out.push(p(sm(len, 0.34, 0.26), PLAIN, '#d8bf97', [mx, y, mz], [0, a, 0]));
  return out;
}
const well = (x: number, z: number) => at([p(cyl(1.7, 1.9, 4.6, 10), STONE, PALE, [0, 0, 0], [0, 0, 0], 1.8), p(cyl(1.25, 1.25, 0.2, 10), PLAIN, '#1d3a4a', [0, 2.3, 0]), ...[-1.5, 1.5].map((s) => p(sm(0.35, 5.4, 0.35), PLAIN, WOODEN, [s, 3, 0])), ...at(roof(4.6, 1.7, 3.8, '#a5503a', 0.1), 0, 5.1, 0)], x, 0, z);
const garden = (x: number, z: number, w: number, d: number, crop: string) => { const out: Geo[] = [p(sm(w, 1.6, d), PLAIN, '#5e4330', [x, -0.4, z])]; for (let r = 0; r < Math.floor(d / 1.5); r++) for (let i = 0; i < Math.floor(w / 1.7); i++) out.push(p(new THREE.IcosahedronGeometry(0.66, 0), LEAF, (i + r) % 4 === 3 ? '#d9643f' : crop, [x - w / 2 + 1 + i * 1.7, 0.75, z - d / 2 + 0.9 + r * 1.5])); return out; };
const barrel = (x: number, z: number) => p(cyl(0.85, 0.85, 2, 8), WOOD, '#9a6b43', [x, 1, z], [0, 0, 0], 0.9);
const wheel = (x: number, y: number, z: number) => p(cyl(1.35, 1.35, 0.3, 10), PLAIN, '#6b4630', [x, y, z], [Math.PI / 2, 0, 0]);
const cart = (x: number, z: number, turn: number) => at([p(sm(5, 0.5, 2.8), WOOD, '#a5764c', [0, 1.7, 0]), ...[-1.3, 1.3].map((s) => p(sm(5, 0.8, 0.25), WOOD, '#8d6240', [0, 2.2, s])), wheel(0, 1.2, -1.7), wheel(0, 1.2, 1.7), p(sm(4.4, 0.25, 0.25), PLAIN, '#8d6240', [-4, 1.3, 0]), p(new THREE.IcosahedronGeometry(2, 1).scale(1.05, 0.62, 0.72), STRAW, '#dcb055', [0.2, 2.5, 0])], x, 0, z, turn);
const logs = (x: number, z: number, turn: number) => at([[-0.9, 0.7], [0, 0.7], [0.9, 0.7], [-0.45, 1.45], [0.45, 1.45]].map(([a, y]) => p(cyl(0.45, 0.45, 3, 6), PLAIN, a === 0 ? '#a57b52' : '#8f6643', [a, y, 0], [Math.PI / 2, 0, 0])), x, 0, z, turn);

// ---- houses ------------------------------------------------------------------------
interface Plan { wall: string; roof: string; shut: string; w: number; d: number; h: number; rise: number; timber?: boolean; dormers?: number[]; wing?: 'shed' | 'ell'; yard: Geo[]; stack?: V3 }
function house(o: Plan): Built {
  const { w, d, h, rise } = o, x = w / 2, z = d / 2, panes: Pane[] = [], parts: Geo[] = [];
  parts.push(p(sm(w + 0.9, 5, d + 0.9), STONE, ROCK, [0, -0.9, 0]), p(sm(w, h, d), PLASTER, o.wall, [0, h / 2, 0]), gable(w, rise * 0.96, d, o.wall).translate(0, h - 0.1, 0), ...at(roof(w + 3, rise + 0.7, d + 4, o.roof, 0.55), 0, h - 0.95, 0));
  if (o.timber) {
    const beam = (bw: number, bh: number, px: number, py: number, pz: number, lean = 0, side = false) => parts.push(p(sm(side ? 0.5 : bw, bh, side ? bw : 0.5), PLAIN, WOODEN, [px, py, pz], side ? [lean, 0, 0] : [0, 0, lean]));
    for (const s of [-1, 1]) {
      for (const k of [-1, -0.36, 0.36, 1]) beam(0.75, h, k * (x - 0.3), h / 2, s * z);
      beam(w, 0.75, 0, h * 0.94, s * z); beam(w, 0.6, 0, h * 0.42, s * z); beam(0.5, h * 0.66, -x * 0.68, h * 0.68, s * z, 0.75); beam(0.5, h * 0.66, x * 0.68, h * 0.68, s * z, -0.75);
      for (const k of [-1, 1]) beam(0.75, h, s * x, h / 2, k * (z - 0.3), 0, true);
      beam(d, 0.75, s * x, h, 0, 0, true); beam(0.6, rise * 0.8, s * x, h + rise * 0.4, 0, 0, true);
    }
  } else for (const a of [-1, 1]) for (const b of [-1, 1]) for (let k = 0; k < 4; k++) parts.push(p(sm(k % 2 ? 1.5 : 2.2, 1, k % 2 ? 2.2 : 1.5), PLAIN, PALE, [a * (x - 0.5), 2 + k * 2, b * (z - 0.5)]));
  // Door with a step and a little canopy.
  parts.push(p(sm(3.4, 5.6, 0.6), PLAIN, PALE, [-w * 0.2, 2.9, z]), p(sm(2.5, 4.9, 0.9), WOOD, o.shut, [-w * 0.2, 2.6, z]), p(sm(4.4, 1.6, 2.6), STONE, PALE, [-w * 0.2, 0.2, z + 1.2]), p(sm(4.4, 0.4, 2.2), WOOD, TRIM, [-w * 0.2, 6.1, z + 0.8], [0.35, 0, 0]));
  panes.push(pane(w * 0.22, h * 0.56, z + 0.1, 0, 2.2, 2.6, o.shut), pane(-w * 0.22, h * 0.56, -z - 0.1, Math.PI, 2, 2.5, o.shut), pane(w * 0.22, h * 0.56, -z - 0.1, Math.PI, 2, 2.5, o.shut), pane(x + 0.1, h * 0.56, 0, Math.PI / 2, 2, 2.5, o.shut), pane(-x - 0.1, h * 0.56, 0, -Math.PI / 2, 2, 2.5, o.shut), pane(x + 0.1, h + rise * 0.36, 0, Math.PI / 2, 1.4, 1.7), pane(-x - 0.1, h + rise * 0.36, 0, -Math.PI / 2, 1.4, 1.7));
  parts.push(p(sm(3.4, 0.7, 0.9), WOOD, TRIM, [w * 0.22, h * 0.56 - 2.1, z + 0.7]), ...[-1, 0, 1].map((k) => p(new THREE.IcosahedronGeometry(0.62, 0), LEAF, k ? '#e2574c' : '#f3c64f', [w * 0.22 + k, h * 0.56 - 1.5, z + 0.8])));
  for (const dx of o.dormers ?? []) {
    const zz = z * 0.62, y = h + rise * 0.34;
    parts.push(...at([p(sm(3.6, 3.6, 4.4), PLASTER, o.wall, [0, 0, -1.2]), gable(4.4, 1.7, 3.6, o.wall).rotateY(Math.PI / 2).translate(0, 1.8, -1.2), ...roof(6.4, 2.2, 5, o.roof, 0.1).map((g) => g.rotateY(Math.PI / 2).translate(0, 1.3, -1.6))], dx, y, zz));
    panes.push(pane(dx, y + 0.1, zz + 1.05, 0, 1.6, 1.9));
  }
  if (o.wing === 'shed') parts.push(p(sm(6, 6, d * 0.72), WOOD, '#a87c55', [x + 2.6, 2.4, -0.6]), p(sm(7.4, 0.8, d * 0.72 + 1.8), STRAW, '#c69a55', [x + 2.9, 6.1, -0.6], [0, 0, -0.3]), p(sm(2.6, 3.8, 0.4), WOOD, WOODEN, [x + 2.8, 1.9, d * 0.36 - 0.5]));
  if (o.wing === 'ell') {
    const ez = z + 3.4;
    parts.push(...at([p(sm(9, h - 1.6, 8), PLASTER, o.wall, [0, (h - 1.6) / 2, 0]), p(sm(9.8, 4.6, 8.8), STONE, ROCK, [0, -0.9, 0]), gable(9, rise * 0.72, 7.9, o.wall).translate(0, h - 1.7, 0), ...at(roof(11.6, rise * 0.72 + 0.7, 11, o.roof, 0.3), 0, h - 2.5, 0)], x - 4.4, 0, ez - 0.6, Math.PI / 2));
    panes.push(pane(x - 4.4, h * 0.5, ez + 4, 0, 2.2, 2.5, o.shut), pane(x - 0.3, h * 0.5, ez + 0.6, Math.PI / 2, 1.8, 2.3));
  }
  const s = o.stack ?? [w * 0.28, 0, -d * 0.2], cy = h + rise * 0.55;
  parts.push(p(sm(2.5, rise + 2.6, 2.5), STONE, '#b08a74', [s[0], cy + 1.4, s[2]]), p(bx(3.2, 0.8, 3.2, 0.25), PLAIN, '#857769', [s[0], cy + rise / 2 + 2.6, s[2]]), ...[-0.6, 0.6].map((k) => p(cyl(0.42, 0.52, 1.3, 7), PLAIN, '#b3583c', [s[0] + k, cy + rise / 2 + 3.5, s[2]])));
  return make([...parts, ...o.yard], panes, [[s[0], cy + rise / 2 + 4.2, s[2]]]);
}

// ---- big buildings --------------------------------------------------------------------
const flag = (x: number, y: number, z: number, color: string) => [p(cyl(0.16, 0.2, 6, 5), PLAIN, '#5a4a42', [x, y + 3, z]), ...[0, Math.PI].map((t) => p(new THREE.PlaneGeometry(4.6, 2.2, 6, 1).rotateY(t).translate(2.4, 0, 0).rotateX(-0.5), PLAIN, (v) => lin(color).multiplyScalar(0.8 + 0.35 * Math.sin(v.x * 2.2)), [x, y + 4.8, z]))];
const ring = (r: number, y: number, n: number, color = PALE) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.283; return p(sm(1.9, 2.2, 1.3), PLAIN, color, [Math.cos(a) * r, y, Math.sin(a) * r], [0, -a + Math.PI / 2, 0]); });

function castle(): Built {
  const RED = '#b8472f', panes: Pane[] = [], out: Geo[] = [];
  const tower = (x: number, z: number, h: number, r: number) => {
    out.push(...at([p(cyl(r, r * 1.16, h + 4, 20), STONE, PALE, [0, h / 2 - 2, 0], [0, 0, 0], r), p(cyl(r * 1.24, r * 0.98, 2.6, 20), STONE, ROCK, [0, h + 0.4, 0], [0, 0, 0], r), p(cyl(r * 1.24, r * 1.24, 0.5, 20), PLAIN, '#e2d8c6', [0, h + 1.8, 0]), ...ring(r * 1.13, h + 2.9, 10),
      p(cyl(r * 0.84, r * 0.84, 3.6, 16), PLASTER, '#e6d8c0', [0, h + 3.4, 0], [0, 0, 0], r), cone(r * 1.14, r * 2.3, RED).translate(0, h + 4.8, 0), ...flag(0, h + 4 + r * 2.3, 0, '#f2b23e')], x, 0, z));
    panes.push(pane(x, h * 0.72, z + r * 1.08, 0, 1.1, 2.6), pane(x, h * 0.36, z + r * 1.13, 0, 0.9, 2.2));
  };
  tower(-26, 14, 23, 5.6); tower(26, 14, 23, 5.6); tower(-22, -22, 30, 6.4); tower(22, -22, 30, 6.4); tower(-7.6, 16, 18, 3.9); tower(7.6, 16, 18, 3.9);
  const wall = (x: number, z: number, len: number, h: number, turn: number) => out.push(...at([p(sm(len, h + 5, 4.4), STONE, PALE, [0, h / 2 - 2.5, 0]), p(sm(len, 0.7, 5.6), PLAIN, '#d9cdb9', [0, h, 0]), ...Array.from({ length: Math.floor(len / 3.2) }, (_, i) => p(sm(1.9, 2, 1), PLAIN, PALE, [-len / 2 + 1.8 + i * 3.2, h + 1.2, 2.3])), ...Array.from({ length: Math.max(1, Math.floor(len / 13)) }, (_, i) => p(sm(2.4, h * 0.8 + 4, 2), STONE, ROCK, [-len / 2 + 6 + i * 12, h * 0.4 - 2, 2.9], [-0.1, 0, 0]))], x, 0, z, turn));
  wall(-16.5, 14, 14, 13, 0); wall(16.5, 14, 14, 13, 0); wall(0, -22, 34, 15, Math.PI); wall(-24.6, -4, 28, 14, -Math.PI / 2); wall(24.6, -4, 28, 14, Math.PI / 2);
  // Gate between two small towers.
  out.push(p(sm(12, 16, 5), STONE, PALE, [0, 6, 15]), p(sm(12, 0.7, 6), PLAIN, '#d9cdb9', [0, 14, 15]), ...[-4, 0, 4].map((x) => p(sm(1.9, 2, 1), PLAIN, PALE, [x, 15.2, 17.4])), p(cyl(3.1, 3.1, 0.7, 16), PLAIN, '#3a2a22', [0, 5, 17.4], [Math.PI / 2, 0, 0]), p(sm(6.2, 6, 0.7), WOOD, '#5a3d2c', [0, 2, 17.5]), p(sm(3.4, 6, 0.3), PLAIN, '#c23d34', [0, 11, 17.7]), p(sm(1.2, 2.4, 0.4), PLAIN, '#f2b23e', [0, 11.4, 17.8]));
  // Yard with the great hall, its round keep and two stables.
  out.push(p(sm(47, 1.6, 34), STONE, '#b9a98e', [0, 0, -4]), ...well(-9, 6.4), ...cart(10, 7, 0.5), barrel(14.5, 9), barrel(16.6, 8.4));
  out.push(...at([p(sm(24, 22, 14), STONE, '#ddd0ba', [0, 11, 0]), gable(24, 9, 14, '#ddd0ba', STONE).translate(0, 22, 0), ...at(roof(27, 9.8, 18, RED, 0.4), 0, 21.2, 0), ...[-8, 0, 8].flatMap((x) => at([p(sm(3.4, 3.2, 4), PLASTER, '#e6d8c0', [0, 0, -1]), ...roof(5.8, 2.2, 4.8, RED, 0.05).map((g) => g.rotateY(Math.PI / 2).translate(0, 1.2, -1.2))], x, 25, 5.4)), p(sm(2.8, 12, 2.8), STONE, '#b08a74', [8, 29, -3.6]), p(bx(3.4, 0.9, 3.4, 0.2), PLAIN, '#857769', [8, 35.2, -3.6])], 0, 0, -9));
  panes.push(...[-8, 0, 8].flatMap((x) => [pane(x, 15, -1.9, 0, 2.3, 4.4), pane(x, 25, -1.6, 0, 1.6, 1.8)]), ...[-6, 0, 6].map((x) => pane(x, 15, -16.1, Math.PI, 2, 4)));
  out.push(...at([p(cyl(4.4, 4.7, 34, 18), STONE, '#ddd0ba', [0, 16, 0], [0, 0, 0], 4.4), p(cyl(5.3, 4.4, 2, 18), STONE, ROCK, [0, 32.6, 0], [0, 0, 0], 4.4), cone(5.8, 14, '#3f6f86').translate(0, 33.6, 0), ...flag(0, 47, 0, '#c23d34')], -13, 0, -10));
  panes.push(pane(-13, 27, -5.4, 0, 1.4, 3), pane(-13, 19, -5.3, 0, 1.2, 2.4));
  for (const s of [-1, 1]) out.push(...at([p(sm(16, 7, 6), PLASTER, '#ead9bd', [0, 3.5, 0]), gable(16, 3.4, 6, '#ead9bd').translate(0, 6.9, 0), ...at(roof(17.4, 4, 9, s > 0 ? '#8a6a48' : '#6d7f93', 0.4), 0, 6.3, 0)], s * 18.4, 0, -4, Math.PI / 2));
  panes.push(pane(-15.3, 3.8, -6, Math.PI / 2, 1.6, 2), pane(15.3, 3.8, -6, -Math.PI / 2, 1.6, 2), pane(-15.3, 3.8, 0, Math.PI / 2, 1.6, 2));
  return make(out, panes, [[8, 36, -12.6]]);
}

function church(): Built {
  const SLATE = '#4c7f92', W = '#efe6d4', out: Geo[] = [], panes: Pane[] = [];
  out.push(...at([p(sm(10, 30, 10), PLASTER, W, [0, 11, 0]), p(sm(11.2, 5, 11.2), STONE, ROCK, [0, -0.6, 0]), p(sm(10.9, 0.8, 10.9), PLAIN, PALE, [0, 14.4, 0]), p(sm(11.6, 1, 11.6), PLAIN, PALE, [0, 25.8, 0]), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => p(sm(1.6, 26, 1.6), PLAIN, PALE, [a * 4.8, 13, b * 4.8]))),
    p(new THREE.CylinderGeometry(0.15, 7.2, 21, 8, 1).rotateY(Math.PI / 8), TILE, SLATE, [0, 36.6, 0], [0, 0, 0], 5), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => p(new THREE.ConeGeometry(1.2, 4, 6), PLAIN, '#3e6b7c', [a * 5, 28, b * 5]))),
    p(cyl(0.22, 0.22, 5, 6), PLAIN, '#e6b94c', [0, 48.6, 0]), p(sm(2.6, 0.5, 0.5), PLAIN, '#e6b94c', [0, 49.4, 0]), p(new THREE.SphereGeometry(0.8, 8, 6), PLAIN, '#e6b94c', [0, 46.8, 0]), p(cyl(2.1, 2.1, 0.5, 18), PLAIN, '#fffaf0', [0, 17.4, 5.2], [Math.PI / 2, 0, 0]), p(sm(0.3, 1.6, 0.3), PLAIN, '#2a2430', [0, 18, 5.6]), p(sm(1.2, 0.3, 0.3), PLAIN, '#2a2430', [0.5, 17.4, 5.6]),
    p(sm(4.4, 7.4, 0.7), PLAIN, PALE, [0, 3.7, 5]), p(cyl(2.2, 2.2, 0.8, 14), PLAIN, PALE, [0, 7.2, 5], [Math.PI / 2, 0, 0]), p(sm(3, 6.6, 1), WOOD, '#7a3d2c', [0, 3.3, 5]), p(sm(6, 1.4, 3), STONE, PALE, [0, 0.2, 6.4])], -10, 0, 0));
  out.push(...at([p(sm(23, 12, 12), PLASTER, W, [0, 6, 0]), p(sm(24, 5, 13), STONE, ROCK, [0, -0.8, 0]), gable(23, 8, 12, W).translate(0, 11.9, 0), ...at(roof(25, 8.8, 16, SLATE, 0.3), 0, 11, 0), ...[-9, -3, 3, 9].flatMap((x) => [-1, 1].map((s) => p(sm(1.5, 11, 2.4), STONE, PALE, [x, 4, s * 6.6], [s * -0.12, 0, 0]))),
    p(new THREE.CylinderGeometry(5, 5, 11, 14, 1, false, 0, Math.PI), PLASTER, W, [11.4, 5, 0], [0, 0, 0], 5), p(new THREE.ConeGeometry(6, 5, 14, 1), TILE, SLATE, [11.6, 12.6, 0], [0, 0, 0], 5)], 6.6, 0, 0));
  for (const x of [0.6, 6.6, 12.6]) panes.push(pane(x, 6.4, 6.1, 0, 1.7, 4.6), pane(x, 6.4, -6.1, Math.PI, 1.7, 4.6));
  panes.push(pane(-10, 21, 5.1, 0, 1.8, 3.6), pane(-15.1, 21, 0, -Math.PI / 2, 1.8, 3.6), pane(-10, 21, -5.1, Math.PI, 1.8, 3.6), pane(-4.9, 21, 0, Math.PI / 2, 1.8, 3.6));
  for (let i = 0; i < 9; i++) out.push(p(sm(1.3, 3.4, 0.5), PLAIN, i % 3 ? '#b9b5aa' : '#9d9a90', [1 + (i % 5) * 3.4, 0.5, 12 + Math.floor(i / 5) * 3.6], [0, 0, (i % 3) * 0.06]));
  out.push(...fence(-3, 18.6, 19, 18.6), ...fence(19, 18.6, 19, 9), orb(2.2, GRASS, 20, 1.2, 8, 0.8), orb(1.8, '#6b9444', -17, 1, 6, 0.8));
  return make(out, panes);
}

function windmill(): Built {
  const body = lathe([[8.8, -4], [8.4, 0], [7.2, 10], [6.1, 20], [5.5, 28]], 24), out: Geo[] = [p(body, PLASTER, (v) => lin(v.y < 3.4 ? '#a79a8b' : '#f3eadb'), [0, 0, 0], [0, 0, 0], 7), p(cyl(8.9, 9.2, 6, 24), STONE, ROCK, [0, 0, 0], [0, 0, 0], 8.6)];
  out.push(p(cyl(6.4, 6, 1.4, 24), WOOD, '#8a5a44', [0, 28, 0], [0, 0, 0], 6), p(lathe([[6.7, 0], [6.5, 1.2], [5, 5], [2.6, 7.6], [0.15, 8.8]], 24), TILE, '#b8472f', [0, 28.6, 0], [0, 0, 0], 5.4), p(new THREE.SphereGeometry(0.8, 8, 6), PLAIN, '#e6b94c', [0, 37.8, 0]), p(cyl(0.9, 0.9, 7, 12), PLAIN, '#59392b', [0, 29, 6], [Math.PI / 2, 0, 0]));
  out.push(p(cyl(10.6, 10.2, 0.7, 24), WOOD, '#a5764c', [0, 9.6, 0], [0, 0, 0], 9)); // gallery with a rail
  for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; out.push(p(sm(0.4, 2.4, 0.4), PLAIN, '#d8bf97', [Math.cos(a) * 10.1, 11, Math.sin(a) * 10.1]), p(sm(4.1, 0.34, 0.3), PLAIN, '#d8bf97', [Math.cos(a + 0.196) * 9.9, 12, Math.sin(a + 0.196) * 9.9], [0, -a - 0.196 + Math.PI / 2, 0])); if (i % 2) out.push(p(sm(0.5, 5.4, 0.5), PLAIN, WOODEN, [Math.cos(a) * 8.8, 7.4, Math.sin(a) * 8.8], [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5])); }
  out.push(p(sm(4, 6.8, 1), PLAIN, PALE, [0, 3.4, 8.3]), p(sm(3, 6, 1.4), WOOD, '#8a3b2c', [0, 3, 8.3]), p(sm(5, 1.4, 3), STONE, PALE, [0, 0.2, 9.8]), p(sm(0.6, 0.6, 15), PLAIN, WOODEN, [0, 20.5, -9.6], [-0.95, 0, 0]));
  out.push(...cart(-13, 8, 0.7), barrel(5.4, 9.4), ...[[7.4, 9], [8.8, 8], [7.9, 7.4]].map(([x, z], i) => p(new THREE.IcosahedronGeometry(1, 1).scale(0.9, 1.2, 0.7), PLAIN, i ? '#d9c8a2' : '#c9b58c', [x, 1, z])), ...logs(-9.6, -6, 0.5), ...garden(13, -7, 8, 6, '#7fae4a'), ...fence(8, -11.4, 18.4, -11.4), ...fence(18.4, -11.4, 18.4, -2));
  return make(out, [pane(0, 15.6, 6.75, 0, 1.8, 2.4), pane(0, 22, 6.05, 0, 1.4, 2), pane(6.9, 14, 0, Math.PI / 2, 1.6, 2.2), pane(-6.9, 14, 0, -Math.PI / 2, 1.6, 2.2)]);
}

function ruin(k: number): Built {
  const rnd = noise(80 + k), OLD = '#b5ab99', out: Geo[] = [];
  // A broken round wall: outer and inner side with the same ragged top.
  const shell = (r: number, h: number, x: number, z: number, low: number) => {
    const N = 26, pos: number[] = [], top = (i: number) => { const a = (i % N) / N; return Math.max(1.2, h * (low + (1 - low) * (0.5 + 0.5 * Math.sin(a * 6.283 + k))) + (rnd(a * 9, r) - 0.5) * 3.4); };
    const q = (...v: V3[]) => { for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...v[i]); };
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 6.2832, b = ((i + 1) / N) * 6.2832, A = top(i), B = top(i + 1), o = (t: number, y: number, s: number): V3 => [Math.cos(t) * r * s, y, Math.sin(t) * r * s];
      q(o(b, -4, 1.06), o(a, -4, 1.06), o(a, A, 1), o(b, B, 1)); q(o(a, -4, 0.78), o(b, -4, 0.78), o(b, B, 0.8), o(a, A, 0.8)); q(o(b, B, 1), o(a, A, 1), o(a, A, 0.8), o(b, B, 0.8));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    out.push(p(g, STONE, OLD, [x, 0, z], [0, 0, 0], r), p(cyl(r * 0.8, r * 0.8, 1.2, 18), LEAF, '#6a8a45', [x, 0.2, z]));
  };
  shell(6.4, 17, -8, -3, 0.34); shell(3.6, 9, 12, 5 * Math.sign(k), 0.5);
  // Two arches, one of them broken off, and fallen columns.
  for (const [x, n] of [[3, 9], [12, k > 0 ? 6 : 9]] as const) { out.push(p(sm(2, 12, 2.4), STONE, OLD, [x - 4, 3, -7])); if (n === 9) out.push(p(sm(2, 12, 2.4), STONE, OLD, [x + 4, 3, -7])); for (let i = 0; i < n; i++) { const a = Math.PI - ((i + 0.5) / 9) * Math.PI; out.push(p(sm(1.7, 1.9, 2.4), PLAIN, i % 2 ? OLD : '#a39a89', [x + Math.cos(a) * 4, 9 + Math.sin(a) * 4, -7], [0, 0, a + Math.PI / 2])); } }
  for (let i = 0; i < 3; i++) { const x = -2 + i * 4.6, h = [7, 4, 2.4][i]; out.push(p(cyl(1, 1.15, h + 3, 10), STONE, '#c9bfae', [x, h / 2 - 1.5, 8], [0, 0, 0], 1), p(sm(3, 1.2, 3), STONE, '#c9bfae', [x, 0.2, 8])); if (i === 0) out.push(p(sm(2.8, 1, 2.8), PLAIN, '#d6ccbb', [x, h + 0.3, 8])); }
  out.push(p(cyl(1, 1, 8, 10), STONE, '#c9bfae', [4, 1, 12], [0, 0.5, 1.57], 1));
  for (let i = 0; i < 12; i++) { const s = 0.8 + rnd(i, 3) * 1.6; out.push(p(bx(s * 1.4, s, s, 0.25), STONE, i % 2 ? OLD : '#9c9384', [(rnd(i * 2.1, 1) - 0.5) * 30, 0.5, (rnd(i * 1.7, 2) - 0.45) * 24], [rnd(i, 5), rnd(i, 6) * 3, rnd(i, 7)])); }
  for (const [x, y, z, r] of [[-13, 2, 1, 2.6], [-3, 5.5, -7.6, 2], [-8, 10, 2.9, 1.7], [14.6, 3, 4, 2], [7, 11.8, -6.4, 1.5], [-12.6, 8, -5, 1.8]]) out.push(orb(r, '#5f8a3c', x, y, z, 0.9));
  // Somebody camps here.
  out.push(...[0, 1, 2].map((i) => p(cyl(0.3, 0.3, 2.6, 6), PLAIN, '#5b3f2c', [3.4, 0.9, 1.6], [1.2, i * 2.09, 0])), p(new THREE.ConeGeometry(2.6, 4, 4, 1).rotateY(0.785), PLAIN, '#c9784a', [8, 2, 2]));
  return make(out, [{ f: [], g: glowing(new THREE.ConeGeometry(0.8, 2.4, 7).toNonIndexed(), 1.5).translate(3.4, 1.7, 1.6) }], [[3.4, 3, 1.6]]);
}

/** Steps and a stone block for a statue, with flowers and four lamps around it. */
export function plinth(h: number): Built {
  const block = (r0: number, r1: number, tall: number, y: number, color = PALE, kind = STONE) => p(new THREE.CylinderGeometry(r0, r1, tall, 8, 1).rotateY(Math.PI / 8), kind, color, [0, y, 0], [0, 0, 0], r1);
  const out: Geo[] = [block(15.5, 16, 5, -1.7, ROCK), block(12.4, 12.8, 1.2, 1.3, PALE), block(10, 10.3, 1.2, 2.4, '#ddd3c1'),
    block(7, 7.9, h - 4.2, 3 + (h - 4.2) / 2, '#d5cab7'), block(8.4, 7.2, 0.7, h - 1.35, '#e4dbc9', PLAIN), block(8.2, 8.4, 0.7, h - 0.65, '#d9cfbc', PLAIN)];
  const panes: Pane[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 13.8, z = Math.sin(a) * 13.8;
    out.push(p(cyl(0.28, 0.4, 6, 8), PLAIN, '#2f3a38', [x, 3.6, z]), p(cyl(0.7, 0.8, 0.5, 8), PLAIN, '#2f3a38', [x, 6.6, z]), p(new THREE.ConeGeometry(1, 0.9, 8), PLAIN, '#2f3a38', [x, 8.7, z]));
    panes.push({ f: [], g: glowing(cyl(0.62, 0.5, 1.5, 8)).translate(x, 7.55, z) });
    const b = i * Math.PI / 2;
    for (let k = -2; k <= 2; k++) { const u = k * 1.5, bx0 = Math.cos(b) * 11.1 - Math.sin(b) * u, bz = Math.sin(b) * 11.1 + Math.cos(b) * u; out.push(orb(0.95, '#4f7f36', bx0, 2.2, bz, 0.8), p(new THREE.IcosahedronGeometry(0.55, 0), LEAF, ['#e2574c', '#f3c64f', '#f2ede2'][(k + 6 + i) % 3], [bx0, 3, bz])); }
  }
  return make(out, panes);
}

export function buildings(): Record<string, Built> {
  const cream = '#f4e8d2', sand = '#efd8b4', white = '#f0ebe2', rose = '#eccfb8';
  return {
    house0: house({ wall: cream, roof: '#c4553a', shut: '#3f7f86', w: 17, d: 12, h: 8.6, rise: 7, timber: true, dormers: [-4], yard: [...fence(-11, 13.4, 11, 13.4), ...fence(11, 13.4, 11, 7.6), ...fence(-11, 13.4, -11, 7.6), ...garden(6, 10.4, 7.6, 3.6, '#7db04c'), barrel(-10, 4)] }),
    house1: house({ wall: sand, roof: '#d47c42', shut: '#7a4a34', w: 15, d: 11.6, h: 8.2, rise: 6.6, wing: 'ell', yard: [...well(-5, 11.4), orb(1.9, GRASS, -9.4, 1, 6.6, 0.85), orb(1.4, '#86ad4a', -10, 0.8, 9, 0.85), ...logs(-9, -3, 0)] }),
    house2: house({ wall: white, roof: '#566a8c', shut: '#b5473a', w: 17, d: 12, h: 9.2, rise: 7.4, dormers: [-4.6, 3], yard: [...garden(-6.6, 10.6, 6, 4.6, '#6fa04a'), ...garden(6, 10.6, 6, 4.6, '#96b552'), ...fence(-11, 14, 11, 14), orb(1.7, GRASS, 10.8, 1, 5, 0.9)] }),
    house3: house({ wall: cream, roof: '#6d7f9c', shut: '#5b7a48', w: 15.4, d: 12, h: 8.2, rise: 6.8, timber: true, wing: 'shed', yard: [...cart(-2, 11.4, 0.3), ...logs(5.6, 9, 1.57), barrel(-9.4, 5.4)] }),
    house4: house({ wall: rose, roof: '#94485c', shut: '#4a6a7c', w: 17, d: 12, h: 8.8, rise: 7, timber: true, dormers: [3.6], stack: [-5, 0, -2.6], yard: [...well(8, 10.8), ...fence(-11, 12.6, 3, 12.6), ...fence(-11, 12.6, -11, 3), orb(2, '#6b9444', -8.4, 1, 9.8, 0.85), orb(1.5, '#d98a8f', -5.8, 0.8, 10.4, 0.85)] }),
    house5: house({ wall: white, roof: '#b0593f', shut: '#6a5690', w: 15, d: 11.6, h: 9.2, rise: 6.8, wing: 'ell', stack: [-4, 0, -2.2], yard: [...garden(-6, 10.4, 6, 5.6, '#7db04c'), ...fence(-10, 14.2, -2, 14.2), ...fence(-10, 14.2, -10, 7)] }),
    castle: castle(), church: church(), windmill: windmill(), ruin0: ruin(5), ruin1: ruin(-6),
  };
}
/** Four sails: a lattice with cloth on the wide side. */
export function sails() {
  const out: Geo[] = [part(new THREE.SphereGeometry(1.7, 12, 8).scale(1, 1, 0.8), '#59392b'), part(new THREE.ConeGeometry(0.8, 1.8, 10).rotateX(Math.PI / 2), '#e6b94c', [0, 0, 1.6])];
  for (let k = 0; k < 4; k++) {
    const cloth = new THREE.PlaneGeometry(5.2, 17, 4, 6), v = cloth.attributes.position;
    for (let i = 0; i < v.count; i++) v.setZ(i, Math.sin(((v.getX(i) + 2.6) / 5.2) * Math.PI) * 0.9);
    cloth.computeVertexNormals();
    const back = new THREE.PlaneGeometry(5.2, 17, 1, 6).rotateY(Math.PI), red: Paint = (q) => lin(Math.abs(q.y) > 6.2 ? '#c8503a' : '#faf2e0');
    const g = [part(sm(0.9, 24, 0.8), '#6d4a36', [0, 12.4, 0]), part(cloth, red, [3.1, 14.6, 0.2]), part(back, red, [3.1, 14.6, 0]), part(sm(0.4, 18, 0.4), '#8a5a44', [5.8, 14.6, 0]), ...[0, 1, 2, 3, 4, 5].map((i) => part(sm(6.8, 0.34, 0.4), '#8a5a44', [2.6, 6.2 + i * 3.4, 0]))];
    for (const q of g) out.push(q.rotateZ((k * Math.PI) / 2));
  }
  return model(...out);
}

// ---- materials --------------------------------------------------------------------------
/** Paints tiles, stone, planks and plaster. Fine lines fade out with distance. */
export function wallMaterial() {
  const mat = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, envMapIntensity: 0.5 }), {
    key: 'village', head: 'varying vec3 sk;',
    color: `
      float kind=floor(sk.z+.5), hh=0., fine=1.-smoothstep(.45,1.15,max(length(vec2(dFdx(sk.x),dFdy(sk.x))),length(vec2(dFdx(sk.y),dFdy(sk.y))))); vec3 sc=vec3(1.); float big=vn(wp.xz*.33+wp.y*.4);
      if(kind==1.){ float row=floor(sk.y/1.5), v=fract(sk.y/1.5), u=sk.x/1.25+.5*mod(row,2.); vec2 cell=vec2(floor(u),row); float x=fract(u)-.5, tone=h21(cell+17.);
        sc=vec3(.80+.42*tone)*mix(vec3(1.),vec3(1.1,.98,.86),h21(cell+5.)*.8); sc*=mix(.5,1.,smoothstep(0.,.34,v))*mix(1.,1.18,smoothstep(.72,.95,v))*(1.-.34*smoothstep(.34,.5,abs(x)));
        hh=(.5-x*x*2.2)*.34+v*.22; sc=mix(vec3(.97),sc,fine); sc*=.86+.28*big; diffuseColor.rgb=mix(diffuseColor.rgb*sc,vec3(.10,.15,.05),smoothstep(.66,.9,vn(wp.xz*.55+3.))*.34); }
      else if(kind==2.){ float row=floor(sk.y/1.35), v=fract(sk.y/1.35), u=sk.x/2.5+h21(vec2(row,3.)); vec2 cell=vec2(floor(u),row); float x=fract(u), line=min(min(v,1.-v)*1.35,min(x,1.-x)*2.5);
        float s=smoothstep(.02,.17,line); sc=mix(vec3(.62),vec3(.82+.36*h21(cell))*mix(vec3(1.06,1.,.92),vec3(.94,1.,1.06),h21(cell+9.)),s); hh=s*.16; sc=mix(vec3(.96),sc,fine); diffuseColor.rgb*=sc*(.84+.32*big); }
      else if(kind==3.){ float u=sk.x/.85, g=abs(fract(u)-.5); sc=vec3(.86+.26*h21(vec2(floor(u),2.)))*(1.-.4*smoothstep(.38,.5,g)); diffuseColor.rgb*=mix(vec3(.97),sc,fine)*(.92+.16*vn(vec2(sk.x*3.,sk.y*.5))); }
      else if(kind==4.){ diffuseColor.rgb*=.90+.14*big+.05*vn(sk.xy*1.7); }
      else if(kind==5.){ diffuseColor.rgb*=.72+.5*vn(vec2(sk.x*3.2,sk.y*.9)+wp.y); }
      else if(kind==6.){ diffuseColor.rgb*=.7+.6*vn(wp.xz*1.6+wp.y*1.2); }`,
    normal: `if(kind==1.||kind==2.){ vec3 px=dFdx(-vViewPosition), py=dFdy(-vViewPosition), r1=cross(py,normal), r2=cross(normal,px); float dt=dot(px,r1); hh*=fine; vec3 gr=sign(dt)*(dFdx(hh)*r1+dFdy(hh)*r2), bn=abs(dt)*normal-gr; if(dot(bn,bn)>1e-12) normal=normalize(mix(normal,normalize(bn),.8)); }`,
  });
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => { base.call(mat, s, r); s.vertexShader = 'attribute vec3 skin; varying vec3 sk;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsk=skin;'); };
  return mat;
}
