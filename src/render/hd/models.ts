// Smooth models for the HD view. The cast is the same as in low poly: planes
// with faces and robot pilots, the airship, balloons with crates, the village.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ZEP } from '../../sim/config';
import type { PickupKind } from '../../sim/sim';
import { noise } from '../px';
import { PICK_COLOR } from '../sprites';
import { type Paint, type V3, dress, lathe, lin, model, part, picture, slab, wingShape } from './kit';

const rbox = (w: number, h: number, d: number, r = 0.4) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (a: number, b: number, h: number, seg = 20) => new THREE.CylinderGeometry(a, b, h, seg);
const orb = (r: number, seg = 18) => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7));

// ---- nature ----------------------------------------------------------------
// Plants are painted in neutral light and dark; every single one gets its own
// colour. `puff` is the true surface direction (its edges dissolve into leaves)
// and how much the plant moves in the wind.
function plant(...parts: { g: THREE.BufferGeometry; soft?: number; wind?: number }[]) {
  return mergeVertices(model(...parts.map(({ g, soft = 0, wind = 1 }) => {
    const n = g.attributes.normal.count, a = new Float32Array(n * 4), own = g.attributes.own;
    for (let i = 0; i < n; i++) a.set(soft && own ? [own.getX(i), own.getY(i), own.getZ(i), wind] : [0, 0, 0, wind], i * 4);
    g.deleteAttribute('own'); g.setAttribute('puff', new THREE.BufferAttribute(a, 4));
    return g;
  })), 1e-3);
}
const SHADE = new THREE.Color(0.17, 0.27, 0.3), LIT = new THREE.Color(1.12, 1.06, 0.86);
/** A crown of several puffs. Normals point away from the middle, so the light
 *  rolls over the whole tree as if it were soft. */
function crown(puffs: [number, number, number, number][], seed: number, detail = 1, dark = SHADE, light = LIT, lumpy = 0.3) {
  const rnd = noise(seed), mid = new THREE.Vector3(), low = Math.min(...puffs.map((p) => p[1] - p[3])), top = Math.max(...puffs.map((p) => p[1] + p[3]));
  for (const p of puffs) mid.add(new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(1 / puffs.length));
  return puffs.map(([x, y, z, r], self) => {
    // Planes only look down: faces below, or hidden in another puff, are left out.
    const whole = new THREE.IcosahedronGeometry(1, detail), all = whole.attributes.position.array, keep: number[] = [];
    for (let i = 0; i < all.length; i += 9) {
      const corner = [0, 3, 6].map((k) => [all[i + k] * r + x, all[i + k + 1] * r * 0.92 + y, all[i + k + 2] * r + z]);
      if (all[i + 1] + all[i + 4] + all[i + 7] < -1.7 || puffs.some((o, k) => k !== self && corner.every((c) => Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]) < o[3] * 0.78))) continue;
      for (let k = 0; k < 9; k++) keep.push(all[i + k]);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(keep, 3)), pos = g.attributes.position, nor = g.attributes.normal, v = new THREE.Vector3(), n = new THREE.Vector3(), own = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).toArray(own, i * 3);
      n.copy(v);
      v.multiplyScalar(r * (1.01 - lumpy / 2 + lumpy * rnd(v.x * 2.3 + 9 + x, v.y * 2.3 + v.z * 1.9 + 9 + y)));
      pos.setXYZ(i, v.x, v.y * 0.92, v.z);
      n.multiplyScalar(0.6).add(new THREE.Vector3(v.x + x - mid.x, v.y + y - mid.y + 2, v.z + z - mid.z).normalize()).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    // Darker low down and where puffs meet inside the crown.
    const out = part(g, (p) => { const deep = Math.min(1, Math.hypot(p.x + x - mid.x, p.y + y - mid.y, p.z + z - mid.z) / (r * 1.25)); return new THREE.Color().lerpColors(dark, light, Math.min(1, Math.max(0, (((p.y + y - low) / (top - low)) * 1.15 - 0.12) * (0.45 + 0.55 * deep)))); }, [x, y, z]);
    return out.setAttribute('own', new THREE.BufferAttribute(own, 3));
  });
}
/** One layer of a pine: a skirt with drooping points. */
function skirt(y: number, r: number, h: number, turn: number, tone: number, seg = 18) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], ring = (i: number, k: number) => {
    const a = (i / seg) * Math.PI * 2 + turn, tip = i % 2 ? 1 : 0, q = [0.02, 0.5, tip ? 1.1 : 0.84][k] * r, up = [h, h * 0.34, tip ? -h * 0.16 : h * 0.03][k], lit = [0.42, 0.62, tip ? 1.12 : 0.55][k] * tone;
    pos.push(Math.cos(a) * q, y + up, Math.sin(a) * q);
    const n = new THREE.Vector3(Math.cos(a), [1.2, 0.75, tip ? 0.95 : 0.4][k], Math.sin(a)).normalize(); nor.push(n.x, n.y, n.z);
    col.push(0.2 + 0.78 * lit, 0.27 + 0.76 * lit, 0.3 + 0.6 * lit);
  };
  for (let i = 0; i < seg; i++) for (const [p, k] of [[1, 0], [0, 1], [0, 0], [1, 1], [0, 1], [1, 0], [1, 1], [0, 2], [0, 1], [1, 2], [0, 2], [1, 1]]) ring((i + p) % seg, k);
  const g = new THREE.BufferGeometry();
  for (const [n, a] of [['position', pos], ['normal', nor], ['color', col]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  return { g };
}
/** Every kind up close and, where it pays off, a lighter one for the distance. */
export function nature(): Record<string, [THREE.BufferGeometry, THREE.BufferGeometry?]> {
  const bark = new THREE.Color(0.62, 0.3, 0.22), birch = new THREE.Color(1.9, 1.35, 1.7), stem = (a: number, b: number, h: number, c = bark) => ({ g: part(cyl(a, b, h, 6), (p) => c.clone().multiplyScalar(0.7 + (p.y / h) * 0.5), [0, h / 2 - 1.5, 0]), wind: 0 });
  const tree = (seed: number, puffs: [number, number, number, number][], far: [number, number, number, number][], trunk = stem(0.9, 1.7, 10)): [THREE.BufferGeometry, THREE.BufferGeometry] =>
    [plant(trunk, ...crown(puffs, seed).map((g) => ({ g, soft: 1 }))), plant(...crown(far.map(([x, y, z, r]) => [x, y, z, r * 1.1]), seed, 0).map((g) => ({ g, soft: 1 })))];
  const pine = (tiers: [number, number, number][], k: number): [THREE.BufferGeometry, THREE.BufferGeometry] => {
    const all = (list: typeof tiers, seg: number) => list.map(([y, r, h], i) => skirt(y, r, h, i * 1.1 + k, 0.7 + (0.5 * i) / list.length, seg));
    return [plant(stem(0.7, 1.3, 7), ...all(tiers, 16)), plant(...all(tiers.filter((_, i) => i % 2 === 0).map(([y, r, h]) => [y, r * 1.04, h * 1.45]), 8))];
  };
  const stone = (seed: number, puffs: [number, number, number, number][]) => plant(...crown(puffs, seed, 1, new THREE.Color(0.38, 0.4, 0.44), new THREE.Color(1.1, 1.08, 1), 0.5).map((g) => ({ g, wind: 0 })));
  const blade = (i: number) => { const a = i * 2.4, r = 0.5 + (i % 4) * 0.6, h = 4.4 + (i % 3) * 1.5; return { g: part(new THREE.ConeGeometry(0.34, h, 3), (p) => new THREE.Color().lerpColors(new THREE.Color(0.35, 0.42, 0.35), LIT, p.y / h + 0.5), [Math.cos(a) * r, h / 2 - 0.6, Math.sin(a) * r], [Math.sin(a) * 0.24, 0, -Math.cos(a) * 0.24]), wind: 2.4 }; };
  const tail = (i: number) => ({ g: part(new THREE.CapsuleGeometry(0.42, 1.3, 2, 5), () => new THREE.Color(1.1, 0.42, 0.3), [Math.cos(i * 2.1) * 1.1, 6.3 + i * 0.5, Math.sin(i * 2.1) * 1.1]), wind: 2.4 });
  const bale = (a: number, b: number, w: number, c: string) => ({ g: part(cyl(a, b, w, 20), c, [0, 3.2, 0], [0, 0.4, 1.57]), wind: 0 });
  return {
    tree0: tree(40, [[0, 11.4, 0, 7], [5, 12.6, 1.8, 4.6], [-4.7, 12.4, -1.4, 4.9], [0.8, 17, -1, 5], [-0.8, 11.8, 5, 4.4], [1.5, 11.6, -5, 4.4]], [[0, 11.6, 0, 8.2], [0.8, 16.8, -0.6, 5.4], [4.2, 11.6, 3.4, 5], [-4.4, 12, -2.4, 5.2]]),
    tree1: tree(41, [[-3.4, 10.4, 0.6, 6], [4.2, 11.6, -1, 6], [0.6, 14.6, 1.2, 5.4], [-6.6, 12.4, -2.6, 3.9], [2.4, 10, 5.2, 4.4], [7.6, 13.6, 1.4, 3.5]], [[-3.6, 11, 0.2, 6.8], [4.4, 12, 0.4, 6.6], [0.6, 14.4, 1.4, 5.4]]),
    tree2: tree(42, [[0, 9.4, 0, 5.8], [1.2, 14.8, 0.8, 5.2], [-0.8, 20, -0.4, 4.2], [0.4, 24, 0.2, 2.8], [-3.2, 12.4, 2, 3.7]], [[0, 10, 0, 6.2], [0.6, 16, 0.4, 5.5], [-0.3, 21.6, 0, 4]]),
    tree3: tree(43, [[0.4, 13, 0, 4.9], [-2.6, 16.6, 1.4, 3.8], [2.6, 17.4, -1.2, 3.7], [0, 20.8, 0.4, 3.5]], [[0, 14, 0, 5.2], [0.2, 19, 0.2, 4.6]], stem(0.55, 0.95, 13, birch)),
    pine0: pine([[4, 7.4, 8.4], [8.6, 6.3, 7.8], [13, 5.1, 7.2], [17.2, 3.8, 6.6], [21, 2.5, 6.4]], 0), pine1: pine([[4.4, 5.4, 9], [10, 4.7, 8.6], [15.6, 3.8, 8.2], [21, 2.7, 8.4]], 2),
    bush: [plant(...crown([[0, 1.8, 0, 3.8], [3.4, 1.4, 1, 2.7], [-2.9, 1.5, -1.4, 2.9]], 50).map((g) => ({ g, soft: 1 }))), plant(...crown([[0, 1.8, 0, 4.2], [3.4, 1.4, 1, 3], [-2.9, 1.5, -1.4, 3.2]], 50, 0).map((g) => ({ g, soft: 1 })))],
    rock: [stone(51, [[0, 1.2, 0, 4.2], [3.7, 0.5, 1.7, 2.3]])], stone: [stone(52, [[0, 0.5, 0, 2], [2.9, 0.2, 1.3, 1.2], [-1.6, 0.1, 2.4, 0.9]])],
    hay: [plant(bale(3.4, 3.4, 5.2, '#dcae55'), bale(2.6, 2.6, 5.4, '#b98638'), bale(1.4, 1.4, 5.6, '#dcae55'))],
    reed: [plant(...Array.from({ length: 11 }, (_, i) => blade(i)), ...[0, 1, 2].map(tail))],
  };
}

// ---- buildings -------------------------------------------------------------
/** Rows of overlapping tiles on both sides. */
function tiles(w: number, rise: number, d: number, y: number, color: string, at: V3 = [0, 0, 0]) {
  const out: THREE.BufferGeometry[] = [], a = Math.atan2(rise, d / 2), len = Math.hypot(rise, d / 2), n = 6, c = lin(color), tone = [0.86, 1.08, 0.95, 1.14, 0.9, 1.04];
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    out.push(part(rbox(w - i * 0.05, 0.7, len / n + 0.7, 0.25), () => c.clone().multiplyScalar(tone[i]), [at[0], y + rise * t + at[1] + 0.25, s * (d / 2) * (1 - t) + at[2]], [s * a + s * 0.09, 0, 0]));
  }
  out.push(part(rbox(w + 0.4, 1, 1.4, 0.45), () => c.clone().multiplyScalar(0.72), [at[0], y + rise + at[1] + 0.4, at[2]]));
  return out;
}
const gable = (w: number, rise: number, d: number, y: number, color: string, at: V3 = [0, 0, 0]) => {
  const s = new THREE.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, rise);
  return part(new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2), color, [at[0], y + at[1], at[2]]);
};
/** Solid parts and glowing windows are separate, so windows can shine. */
export interface Built { solid: THREE.BufferGeometry; glow: THREE.BufferGeometry }
export function buildings(): Record<string, Built> {
  const GLOW = '#ffd58a';
  const pane = (x: number, y: number, z: number, side = false, w = 2, h = 2.6) => ({ f: part(rbox(side ? 0.7 : w + 0.9, h + 0.9, side ? w + 0.9 : 0.7, 0.2), '#6d4a36', [x, y, z]), g: part(rbox(side ? 0.9 : w, h, side ? w : 0.9, 0.15), GLOW, [x, y, z]) });
  const make = (parts: THREE.BufferGeometry[], panes: ReturnType<typeof pane>[]): Built => ({ solid: model(...parts, ...panes.map((p) => p.f)), glow: model(...panes.map((p) => p.g)) });
  const house = (wall: string, top: string, h: number) => make([
    part(rbox(17, h, 12, 0.5), wall, [0, h / 2, 0]), part(rbox(17.8, 1.8, 12.8, 0.4), '#8d8578', [0, 0.7, 0]), gable(16.8, 7, 12, h - 0.2, wall), ...tiles(19.4, 7.6, 14.6, h - 0.8, top),
    part(rbox(2.6, 6.4, 2.6, 0.3), '#9a6a55', [5, h + 6.2, -2.6]), part(rbox(3.2, 0.9, 3.2, 0.3), '#6f4b3e', [5, h + 9.3, -2.6]),
    part(rbox(3.4, 5.6, 0.8, 0.3), '#59392b', [-3.4, 2.8, 6]), part(rbox(4.6, 0.7, 2.2, 0.3), '#8d8578', [-3.4, 0.5, 6.8]),
    ...[-8.2, 8.2].flatMap((x) => [-5.8, 5.8].map((z) => part(rbox(0.9, h, 0.9, 0.2), '#6d4a36', [x, h / 2, z]))),
  ], [pane(3.4, h * 0.58, 6.05), pane(-3.4, h * 0.58, -6.05), pane(3.4, h * 0.58, -6.05), pane(8.55, h * 0.58, 0, true), pane(-8.55, h * 0.58, 0, true)]);

  const STONE = '#cbbfae', DARK = '#a79a8b', ROOF = '#b2463b';
  const teeth = (x: number, z: number, y: number, r: number, n: number) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.283; return part(rbox(1.7, 2, 1.3, 0.25), STONE, [x + Math.cos(a) * r, y, z + Math.sin(a) * r], [0, -a + 1.57, 0]); });
  const tower = (x: number, z: number, h: number, r = 6) => [part(cyl(r, r * 1.12, h, 26), (p) => lin(Math.sin(p.y * 2.1) > 0.72 ? DARK : STONE), [x, h / 2, z]), part(cyl(r * 1.2, r * 1.02, 2.6, 26), DARK, [x, h + 0.6, z]), ...teeth(x, z, h + 2.7, r * 1.08, 9),
    part(new THREE.ConeGeometry(r * 1.02, 11, 26), (p) => lin(p.y > 3.5 ? '#c85a49' : ROOF), [x, h + 7, z]), part(cyl(0.14, 0.14, 5, 6), '#5a4a42', [x, h + 14.6, z]), part(rbox(3.6, 1.8, 0.24, 0.1), '#f2b23e', [x + 1.9, h + 16, z])];
  const wall = (x: number, z: number, w: number, d: number, h: number) => [part(rbox(w, h, d, 0.4), STONE, [x, h / 2, z]), part(rbox(w + 0.6, 1.2, d + 0.8, 0.3), DARK, [x, h - 0.4, z]),
    ...Array.from({ length: Math.floor(Math.max(w, d) / 3.4) }, (_, i) => part(rbox(1.7, 1.8, 1.7, 0.25), STONE, w > d ? [x - w / 2 + 1.7 + i * 3.4, h + 1, z + d * 0.3] : [x + w * 0.3, h + 1, z - d / 2 + 1.7 + i * 3.4]))];
  const castle = make([...tower(-25, 13, 25), ...tower(25, 13, 25), ...tower(-21, -21, 31, 6.6), ...tower(21, -21, 31, 6.6), ...wall(0, 13, 46, 4, 14), ...wall(0, -21, 40, 4, 16), ...wall(-23.5, -4, 4, 32, 14), ...wall(23.5, -4, 4, 32, 14),
    part(rbox(22, 26, 16, 0.6), '#d8ccba', [0, 13, -6]), gable(21.8, 9, 16, 25.8, '#d8ccba', [0, 0, -6]), ...tiles(24.6, 9.8, 18.6, 25.4, ROOF, [0, 0, -6]), part(rbox(12, 18, 5.4, 0.6), STONE, [0, 9, 13.4]), part(cyl(3.6, 3.6, 6, 24), '#4a3328', [0, 5.4, 13.6], [1.57, 0, 0]), part(rbox(7.2, 6, 6, 0.3), '#4a3328', [0, 2.6, 13.6])],
    [pane(-6, 20, 2.1, false, 2.4, 4), pane(0, 20, 2.1, false, 2.4, 4), pane(6, 20, 2.1, false, 2.4, 4), pane(-25, 16, 19.4), pane(25, 16, 19.4), pane(-21, 22, -14, false), pane(21, 22, -14, false)]);
  const church = make([part(rbox(10, 25, 10, 0.5), '#ece4d4', [-9, 12.5, 0]), part(rbox(11.2, 1.4, 11.2, 0.3), '#c9bda9', [-9, 25, 0]), part(new THREE.ConeGeometry(7.4, 18, 4), '#4d8293', [-9, 34.4, 0], [0, 0.785, 0]), part(cyl(0.25, 0.25, 5, 6), '#e6c36a', [-9, 45, 0]), part(rbox(2.6, 0.5, 0.5, 0.1), '#e6c36a', [-9, 45.6, 0]),
    part(rbox(21, 12, 12, 0.5), '#e6dcc9', [6, 6, 0]), gable(20.8, 7.6, 12, 11.8, '#e6dcc9', [6, 0, 0]), ...tiles(23, 8.2, 14.6, 11.4, '#4d8293', [6, 0, 0]), part(rbox(4, 7, 0.8, 0.4), '#59392b', [-9, 3.5, 5])],
    [pane(1, 6, 6.05, false, 1.8, 5), pane(6, 6, 6.05, false, 1.8, 5), pane(11, 6, 6.05, false, 1.8, 5), pane(-9, 19, 5.05, false, 2, 4), pane(1, 6, -6.05, false, 1.8, 5), pane(6, 6, -6.05, false, 1.8, 5), pane(11, 6, -6.05, false, 1.8, 5)]);
  const windmill = make([part(cyl(5, 8.6, 28, 28), (p) => lin(p.y < -11 ? '#a79a8b' : '#f1e9d9'), [0, 14, 0]), part(cyl(6, 6, 1.4, 28), '#8a5a44', [0, 28, 0]), part(orb(5.7, 24), '#b2463b', [0, 28.6, 0], [0, 0, 0], [1, 0.95, 1]), part(rbox(4.2, 7, 1.2, 0.5), '#59392b', [0, 3.6, 8]), part(cyl(1, 1, 6, 14), '#59392b', [0, 29, 6], [1.57, 0, 0])], [pane(0, 14, 6.75, false), pane(0, 21, 5.9, false, 1.6, 2)]);
  const ruin = (k: number) => make([part(cyl(3, 3.4, 15, 18), STONE, [-10, 7, 0]), part(cyl(2.4, 3, 8, 18), DARK, [-3.5, 4, k]), part(rbox(12, 6, 3, 0.7), STONE, [7, 3, -2]), part(cyl(2.8, 3.2, 18, 18), DARK, [13, 9, 4]), part(rbox(5, 2.4, 3, 0.7), STONE, [2, 1, 8], [0, 0.6, 0.2])], [pane(-10, 9, 3, false, 0.6, 1)]);
  return { house0: house('#f2e6d0', '#c2553c', 9), house1: house('#ecd9bd', '#d17a43', 8.4), house2: house('#e8e2d8', '#5b6a86', 9.6), house3: house('#f2e6d0', '#6b7c98', 8.4), house4: house('#ecd9bd', '#8f4d63', 9), house5: house('#e8e2d8', '#a85a74', 9.6), castle, church, windmill, ruin0: ruin(5), ruin1: ruin(-6) };
}
export function sails() {
  const out: THREE.BufferGeometry[] = [part(orb(1.8, 16), '#59392b')];
  for (let k = 0; k < 4; k++) {
    const g = [part(rbox(1.1, 23, 0.9, 0.3), '#6d4a36', [0, 12, 0]), part(rbox(5.4, 17, 0.35, 0.15), '#f8f0de', [3, 14, 0]), ...[0, 1, 2, 3, 4].map((i) => part(rbox(6.2, 0.45, 0.6, 0.15), '#8a5a44', [2.8, 6 + i * 4, 0]))];
    for (const q of g) out.push(q.rotateZ((k * Math.PI) / 2));
  }
  return model(...out);
}

// ---- clouds ----------------------------------------------------------------
export function cloud(seed: number) {
  const rnd = noise(300 + seed), r = (i: number) => rnd(i * 3.7, seed * 5.1);
  const lumps: [number, number, number, number][] = [[0, 4, 0, 17], [19, 1, 3, 12.5], [-19, 1, -2, 13], [8, 2, 13, 11.5], [-7, 2, -13, 11.5], [6 + r(1) * 5, 14, -3, 10.5], [-9, 11, 5 * r(2), 10]];
  return model(...lumps.map(([x, y, z, q], k) => {
    const g = new THREE.IcosahedronGeometry(1, 3), pos = g.attributes.position, nor = g.attributes.normal, v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); n.copy(v);
      const b = rnd(v.x * 1.9 + k * 7 + 20, v.y * 1.9 + v.z * 1.3 + 20) * 0.34 + rnd(v.x * 4.6 + 40, v.z * 4.6 + v.y * 3.1 + k + 40) * 0.14;
      v.multiplyScalar(q * (0.8 + b)); if (v.y < 0) v.y *= 0.62;
      pos.setXYZ(i, v.x, v.y, v.z);
      n.multiplyScalar(0.8).add(new THREE.Vector3(v.x + x, v.y + y, v.z + z).normalize().multiplyScalar(0.5)).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    return part(g, '#ffffff', [x, y, z]);
  }));
}

// ---- aircraft --------------------------------------------------------------
export interface Coat { main: string; light: string; dark: string }
export const COATS: Coat[] = [
  { main: '#e8432e', light: '#fff0d8', dark: '#8e1f2c' }, { main: '#2f7fd6', light: '#e4f4ff', dark: '#173f86' }, { main: '#7d4fd0', light: '#f3dcff', dark: '#40257e' }, { main: '#14977f', light: '#e3ffd6', dark: '#0b5352' },
  { main: '#c3c9d3', light: '#ffffff', dark: '#59627a' }, { main: '#f2a21f', light: '#fff6cf', dark: '#9a4d16' }, { main: '#2d3350', light: '#ff6a55', dark: '#171a30' }, { main: '#e8659a', light: '#fff0ea', dark: '#8c2f62' },
];
/** Eyes and mouth, drawn as smooth shapes. */
function faceArt(mean: boolean) {
  return picture(512, 320, (c) => {
    for (const s of [-1, 1]) {
      c.save(); c.translate(256 + s * 118, 128); c.scale(s, 1);
      c.fillStyle = '#20182b'; c.beginPath(); c.ellipse(0, 8, 76, 72, 0, 0, 7); c.fill();
      c.fillStyle = '#fffaf0'; c.beginPath(); c.ellipse(0, 10, 63, 58, 0, 0, 7); c.fill();
      c.fillStyle = '#20182b'; c.beginPath(); c.arc(-14, 2, 31, 0, 7); c.fill();
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(-24, -10, 11, 0, 7); c.fill();
      if (mean) { c.fillStyle = '#20182b'; c.beginPath(); c.moveTo(-92, 4); c.lineTo(-84, -34); c.lineTo(88, -92); c.lineTo(90, -48); c.closePath(); c.fill(); }
      c.restore();
    }
    c.strokeStyle = '#20182b'; c.lineWidth = 20; c.lineCap = 'round'; c.beginPath();
    if (mean) c.arc(256, 334, 78, -2.5, -0.64); else c.arc(256, 206, 76, 0.45, 2.69);
    c.stroke();
  });
}
const faces: THREE.Texture[] = [];
const decal = (mean: boolean, w: number, h: number) => {
  const map = (faces[+mean] ??= faceArt(mean));
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), dress(new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }), { key: 'decal', clouds: false }));
};
const propTexture = () => picture(256, 256, (c) => {
  for (let k = 0; k < 2; k++) for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(255,248,230,${0.045 * (1 - i / 26)})`;
    c.beginPath(); c.moveTo(128, 128); c.arc(128, 128, 122, k * Math.PI - i * 0.045, k * Math.PI + i * 0.045); c.fill();
  }
  c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 3; c.beginPath(); c.arc(128, 128, 121, 0, 7); c.stroke();
});
let disc: THREE.MeshBasicMaterial | undefined;
export const spinner = (r: number) => new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), (disc ??= new THREE.MeshBasicMaterial({ map: propTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false })));

export interface Craft { root: THREE.Group; tilt: THREE.Group; prop: THREE.Object3D; paint: THREE.MeshPhysicalMaterial; scarf: THREE.Mesh; lamps: THREE.MeshBasicMaterial }
export function craft(i: number): Craft {
  const l = COATS[i % COATS.length], root = new THREE.Group(), tilt = new THREE.Group(), main = lin(l.main), light = lin(l.light), dark = lin(l.dark);
  const wing = (span: number, chord: number): Paint => (p) => (Math.abs(p.x) > span / 2 - 5.6 ? light : Math.abs(p.x) > span / 2 - 6.5 ? dark : p.z < -chord * 0.36 ? light : main);
  const paint = dress(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }), { key: 'paint', clouds: false });
  // The body is turned on a lathe with the nose up, then laid forward (-z).
  const body = part(lathe([[0.2, -14], [0.9, -13.4], [1.7, -9], [2.9, -3], [3.9, 3], [4.25, 7.4], [4.1, 9.6]], 40).rotateX(-Math.PI / 2), (p) => (p.z < -7 ? light : Math.abs(p.y - 0.4) < 0.75 && p.z < 10 ? light : p.y < -0.9 - p.z * 0.02 ? dark : main), [0, 1, 1]);
  const fin = new THREE.Shape(); fin.moveTo(-3.2, 0); fin.bezierCurveTo(-2.4, 4.4, -0.4, 7.4, 1.6, 7.2); fin.bezierCurveTo(3.4, 7, 3.4, 3, 3, 0);
  const strut = (x: number, z: number, lean: number) => part(cyl(0.42, 0.42, 8.6, 12), l.light, [x, 2.9, z], [lean, 0, 0]);
  const wire = (x: number, s: number) => part(cyl(0.09, 0.09, 12, 5), '#d9dde4', [x, 2.9, -3.5], [0, 0, s * 0.82]);
  const ship = new THREE.Mesh(model(
    body, part(new THREE.TorusGeometry(4.05, 0.75, 14, 40), l.dark, [0, 1, -9]), part(cyl(3.7, 3.7, 1.4, 32), '#23262e', [0, 1, -8.9], [1.57, 0, 0]),
    ...Array.from({ length: 9 }, (_, k) => { const a = (k / 9) * 6.283; return part(cyl(0.72, 0.72, 2.3, 12), '#aeb4bf', [Math.cos(a) * 2.5, 1 + Math.sin(a) * 2.5, -9.7], [0, 0, a + 1.57]); }),
    part(orb(1.5, 22), l.light, [0, 1, -10.6], [0, 0, 0], [1, 1, 1.7]),
    part(slab(wingShape(36, 9), 0.7), wing(36, 9), [0, 7.4, -4]), part(slab(wingShape(28, 7.4), 0.6), wing(28, 7.4), [0, -1.5, -3]),
    strut(-11, -1.6, 0.06), strut(11, -1.6, 0.06), strut(-11, -6, 0.06), strut(11, -6, 0.06), strut(-2.6, -5.4, 0), strut(2.6, -5.4, 0), wire(-7, 1), wire(-7, -1), wire(7, 1), wire(7, -1),
    part(slab(wingShape(14.5, 5.4, 0.5), 0.4, 0.28), wing(14.5, 5.4), [0, 1.8, 11.6]),
    part(new THREE.ExtrudeGeometry(fin, { depth: 0.4, bevelEnabled: true, bevelSize: 0.28, bevelThickness: 0.28, bevelSegments: 3, curveSegments: 12 }).translate(0, 0, -0.2).rotateY(-Math.PI / 2), (p) => (p.y > 4.6 ? light : main), [0, 1.8, 11.4]),
    ...[-1, 1].flatMap((s) => [part(cyl(0.34, 0.34, 6, 10), l.light, [s * 3.2, -3, -5.6], [0, 0, s * 0.42]), part(new THREE.TorusGeometry(1.7, 0.72, 14, 26), '#23262e', [s * 4.7, -5.4, -5.6], [0, 1.57, 0]), part(orb(1.5, 18), l.main, [s * 4.7, -5.2, -5.6], [0, 0, 0], [0.62, 1, 1])]),
    part(cyl(0.3, 0.3, 9.4, 10), '#5a5f6c', [0, -5.4, -5.6], [0, 0, 1.57]),
    part(new THREE.TorusGeometry(2.6, 0.45, 12, 30), '#4b2f25', [0, 4.35, 4.2], [1.45, 0, 0], [1, 1.25, 1]), part(orb(2.5, 22), '#17141c', [0, 3.6, 4.2], [0, 0, 0], [1, 0.5, 1.2]),
    // The pilot, a little robot.
    part(rbox(4.2, 3.7, 3.8, 1.2), i ? '#dfe3ec' : '#ffb03f', [0, 6.6, 4.4]), part(rbox(4.5, 1.1, 4.1, 0.5), '#4b2f25', [0, 7.3, 4.4]), part(rbox(3.5, 1.7, 0.8, 0.4), '#17141c', [0, 6.6, 2.5]), part(cyl(0.16, 0.16, 2, 8), '#8e94a1', [0, 9.2, 4.4]), ...[-1, 1].map((s) => part(cyl(0.9, 0.9, 0.7, 16), '#8e94a1', [s * 2.3, 6.4, 4.4], [0, 0, 1.57])),
  ), paint);
  ship.castShadow = ship.receiveShadow = true;
  const lamps = new THREE.MeshBasicMaterial({ vertexColors: true });
  const lit = (hex: string, k: number): Paint => () => lin(hex).multiplyScalar(k);
  const glow = new THREE.Mesh(model(part(orb(0.75, 14), lit('#ff3a2a', 5), [0, 10.5, 4.4]), ...[-1, 1].flatMap((s) => [part(orb(0.42, 10), lit('#8ff0ff', 5), [s * 0.85, 6.7, 2.1]), part(orb(0.55, 12), lit(s < 0 ? '#ff4a3a' : '#5dff8a', 5), [s * 18.3, 7.4, -3.6])])), lamps);
  const glass = new THREE.Mesh(new THREE.SphereGeometry(3, 26, 12, Math.PI * 1.08, Math.PI * 0.84, 0.35, 1.05), dress(new THREE.MeshPhysicalMaterial({ color: '#dff3ff', roughness: 0.04, transparent: true, opacity: 0.32, side: THREE.DoubleSide, envMapIntensity: 1.6 }), { key: 'glass', clouds: false }));
  glass.position.set(0, 3.7, 3);
  const eyes = decal(i > 0, 14, 8.75);
  eyes.position.set(0, 8.17, -4);
  const prop = spinner(9.4); prop.position.set(0, 1, -11.6);
  const scarf = new THREE.Mesh(new THREE.PlaneGeometry(2, 13, 2, 14).rotateX(-Math.PI / 2).translate(0, 0, 6.5), dress(new THREE.MeshStandardMaterial({ color: lin(i ? l.light : '#ffd23f'), roughness: 0.8, side: THREE.DoubleSide }), { key: 'scarf', clouds: false }));
  scarf.position.set(0, 5.4, 6); scarf.castShadow = true;
  tilt.rotation.order = 'YXZ';
  tilt.add(ship, glow, glass, eyes, prop, scarf);
  root.add(tilt);
  return { root, tilt, prop, paint, scarf, lamps };
}
/** The scarf is a strip of cloth in the wind. */
export function wave(scarf: THREE.Mesh, time: number, bend: number) {
  const p = scarf.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), k = z / 13, side = (i % 3) - 1;
    p.setX(i, side * (1 - k * 0.25) + Math.sin(time * 9 - z * 0.55) * k * 1.5 + bend * k * k * 6);
    p.setY(i, Math.sin(time * 13 - z * 0.75 + side * 0.5) * k * 1.5 + k * 1.2);
  }
  p.needsUpdate = true;
  scarf.geometry.computeVertexNormals();
}

export function airship() {
  const root = new THREE.Group(), hx = ZEP.half + 4, red = lin('#c93b32'), cream = lin('#f7ead2'), gold = lin('#e3b04f');
  const paint = dress(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.8, side: THREE.DoubleSide }), { key: 'zep', clouds: false });
  const hullGeo = lathe([[0.4, -hx], [7, -hx * 0.86], [13.5, -hx * 0.55], [18.4, -hx * 0.1], [19, hx * 0.25], [16.4, hx * 0.62], [9.6, hx * 0.9], [0.4, hx]], 96).rotateX(-Math.PI / 2);
  const hull = part(hullGeo, (p) => { const g = Math.floor((Math.atan2(p.y, p.x) / 6.2832 + 0.5) * 16 + 0.5) % 2; return Math.abs(p.z) > hx * 0.88 ? gold : Math.abs(Math.abs(p.z) - 22) < 1.2 ? gold : g ? red : cream; });
  const fin = new THREE.Shape(); fin.moveTo(-9, 0); fin.bezierCurveTo(-6, 11, 0, 15, 5, 15); fin.bezierCurveTo(9, 15, 9, 6, 8, 0);
  const finGeo = () => new THREE.ExtrudeGeometry(fin, { depth: 0.9, bevelEnabled: true, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, -0.45).rotateY(-Math.PI / 2);
  const fins = [0, 1, 2, 3].map((k) => part(finGeo(), (p) => (p.y > 9 ? cream : red), [0, 0, 0]).translate(0, 8, 50).rotateZ((k * Math.PI) / 2));
  const nacelle = (s: number) => [part(lathe([[0.3, -6], [2.4, -4], [3, 1], [2.6, 4.6], [0.6, 6]], 24).rotateX(-Math.PI / 2), '#8f2a2c', [s * 21, -10, 12]), part(cyl(0.5, 0.5, 9, 10), '#caa24d', [s * 17.5, -9, 12], [0, 0, s * 1.1])];
  const solid = new THREE.Mesh(model(hull, ...fins, ...nacelle(-1), ...nacelle(1), part(rbox(10.5, 7, 34, 3), '#5b3428', [0, -21, -4]), part(rbox(11, 1, 35, 0.4), '#e3b04f', [0, -18.6, -4]), ...[-14, 6].map((z) => part(cyl(0.4, 0.4, 6, 8), '#e3b04f', [0, -17, z]))), paint);
  solid.castShadow = true;
  const panes: THREE.BufferGeometry[] = [], warm: Paint = () => lin('#ffd07a').multiplyScalar(3.2);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) panes.push(part(rbox(0.5, 2.6, 3.2, 0.2), warm, [s * 5.2, -20.6, -17 + i * 5.2]));
  root.add(solid, new THREE.Mesh(model(...panes), new THREE.MeshBasicMaterial({ vertexColors: true })));
  const f = decal(true, 30, 18.75); f.position.set(0, 19.6, -12); root.add(f);
  const props = [-21, 21].map((x) => { const p = spinner(8); p.position.set(x, -10, 18.6); root.add(p); return p; });
  return { root, paint, props };
}

// ---- crates ----------------------------------------------------------------
const icons: Record<PickupKind, (c: CanvasRenderingContext2D) => void> = {
  triple: (c) => { for (const x of [70, 128, 186]) { c.beginPath(); c.roundRect(x - 13, 84, 26, 104, 13); c.fill(); c.beginPath(); c.moveTo(x - 13, 92); c.quadraticCurveTo(x, 46, x + 13, 92); c.fill(); } },
  rapid: (c) => { c.lineWidth = 24; c.lineCap = c.lineJoin = 'round'; for (const y of [70, 118, 166]) { c.beginPath(); c.moveTo(74, y + 40); c.lineTo(128, y - 6); c.lineTo(182, y + 40); c.stroke(); } },
  rocket: (c) => { c.beginPath(); c.moveTo(128, 40); c.bezierCurveTo(172, 80, 166, 130, 160, 170); c.lineTo(96, 170); c.bezierCurveTo(90, 130, 84, 80, 128, 40); c.fill(); c.beginPath(); c.moveTo(92, 130); c.lineTo(60, 184); c.lineTo(98, 172); c.moveTo(164, 130); c.lineTo(196, 184); c.lineTo(158, 172); c.fill(); c.beginPath(); c.moveTo(110, 180); c.lineTo(146, 180); c.lineTo(128, 220); c.fill(); },
  heal: (c) => { c.beginPath(); c.roundRect(104, 54, 48, 148, 12); c.roundRect(54, 104, 148, 48, 12); c.fill(); },
};
export function crateMaterial(kind: PickupKind) {
  const map = picture(256, 256, (c) => {
    c.fillStyle = '#f7ead0'; c.fillRect(0, 0, 256, 256);
    c.fillStyle = PICK_COLOR[kind]; c.beginPath(); c.roundRect(20, 20, 216, 216, 30); c.fill();
    c.fillStyle = 'rgba(255,255,255,.16)'; c.beginPath(); c.roundRect(20, 20, 216, 90, 30); c.fill();
    c.fillStyle = c.strokeStyle = '#fffaf0'; icons[kind](c);
  });
  return dress(new THREE.MeshPhysicalMaterial({ map, roughness: 0.4, clearcoat: 0.7, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.35 }), { key: 'crate', clouds: false });
}
export const crateBox = () => rbox(13, 13, 13, 1.8);
export function balloon() {
  const a = lin('#ff6a48'), b = lin('#fff1da');
  return model(
    part(lathe([[1.4, -11], [4, -8], [8.6, -1], [9.6, 4], [7.4, 9.4], [3, 11.8], [0.2, 12.2]], 60), (p) => (Math.floor((Math.atan2(p.z, p.x) / 6.2832 + 0.5) * 12) % 2 ? a : b), [0, 26, 0]),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => part(cyl(0.14, 0.14, 10, 6), '#8a6a4a', [x * 3.4, 11.4, z * 3.4], [z * -0.3, 0, x * 0.3])));
}
