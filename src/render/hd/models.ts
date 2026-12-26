// Smooth models for the HD view. The cast is the same as in low poly: planes
// with faces and robot pilots, the airship, balloons with crates, the village.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ZEP } from '../../sim/config';
import type { PickupKind } from '../../sim/sim';
import { noise } from '../px';
import { PICK_COLOR } from '../sprites';
import { type Paint, type V3, dress, lathe, lin, model, part, picture } from './kit';

const rbox = (w: number, h: number, d: number, r = 0.4) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (a: number, b: number, h: number, seg = 20) => new THREE.CylinderGeometry(a, b, h, seg);
const orb = (r: number, seg = 18) => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7));

// ---- nature ----------------------------------------------------------------
/** A crown of several puffs. Normals point away from the middle, so the light
 *  rolls over the whole tree as if it were soft. */
function crown(puffs: [number, number, number, number][], dark: string, light: string, seed: number, detail = 1) {
  const rnd = noise(seed), a = lin(dark), b = lin(light), mid = new THREE.Vector3(), low = Math.min(...puffs.map((p) => p[1] - p[3])), top = Math.max(...puffs.map((p) => p[1] + p[3]));
  for (const p of puffs) mid.add(new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(1 / puffs.length));
  return puffs.map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(1, detail), pos = g.attributes.position, nor = g.attributes.normal, v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      n.copy(v);
      v.multiplyScalar(r * (0.86 + 0.3 * rnd(v.x * 2.3 + 9 + x, v.y * 2.3 + v.z * 1.9 + 9 + y)));
      pos.setXYZ(i, v.x, v.y * 0.92, v.z);
      n.multiplyScalar(0.55).add(new THREE.Vector3(v.x + x - mid.x, v.y + y - mid.y + 2, v.z + z - mid.z).normalize()).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
    return part(g, (p) => new THREE.Color().lerpColors(a, b, Math.min(1, Math.max(0, ((p.y + y - low) / (top - low)) * 1.15 - 0.1))), [x, y, z]);
  });
}
export function nature(): Record<string, THREE.BufferGeometry> {
  const trunk = part(cyl(0.9, 1.5, 9, 7), '#6b4d38', [0, 3.5, 0]);
  const oak = (d: string, l: string, k: number) => model(trunk.clone(), ...crown([[0, 11, 0, 7], [4.6, 13, 1.5, 4.6], [-4.4, 12.4, -1, 4.8], [0.5 + k, 17, -1, 4.8], [-0.5, 12, 4.4, 4.2]], d, l, 40 + k));
  const pine = (d: string, l: string, k: number) => model(part(cyl(0.8, 1.3, 6, 6), '#5d4434', [0, 2, 0]), ...[[7, 6.6, 9], [12, 5.2, 8.6], [17, 3.8, 8], [21.6, 2.4, 6.4]].map(([y, r, h], i) =>
    part(new THREE.ConeGeometry(r, h, 11, 1, true), (p) => new THREE.Color().lerpColors(lin(d), lin(l), 0.25 + i * 0.16 + (p.y > 0 ? 0.25 : 0)), [Math.sin(i * 2 + k) * 0.5, y, Math.cos(i * 2) * 0.5], [0.04 * i, i * 0.9, 0])));
  return {
    tree0: oak('#1f4a2c', '#6fa24a', 0), tree1: oak('#2c5426', '#9dbb52', 1), tree2: oak('#1c4a3a', '#5a9a63', 2), rust: oak('#7a3a1c', '#e59a45', 3),
    pine0: pine('#173c30', '#4c8a5c', 0), pine1: pine('#1a4238', '#5b9a72', 2),
    bush: model(...crown([[0, 2, 0, 4], [3.6, 1.6, 1, 2.8], [-3, 1.6, -1.4, 2.9]], '#2a5429', '#8fb254', 50)),
    rock: model(...crown([[0, 1.4, 0, 4.4], [3.6, 0.8, 1.6, 2.5]], '#5f625e', '#c5c3b6', 51)),
    hay: model(part(cyl(3.6, 3.6, 5.6, 24), '#dcae55', [0, 3.4, 0], [0, 0.4, 1.57]), part(cyl(2.7, 2.7, 5.8, 20), '#b98638', [0, 3.4, 0], [0, 0.4, 1.57]), part(cyl(1.4, 1.4, 6, 16), '#dcae55', [0, 3.4, 0], [0, 0.4, 1.57])),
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
  { main: '#e8392a', light: '#fff0d8', dark: '#7d1626' }, { main: '#2d6fe8', light: '#f2f8ff', dark: '#132f74' }, { main: '#8a4fe0', light: '#ffdf94', dark: '#3d2180' }, { main: '#16bdd2', light: '#f4ffff', dark: '#0a4560' },
  { main: '#c3c9d3', light: '#ffffff', dark: '#37435c' }, { main: '#ffc21c', light: '#fff6cf', dark: '#2a201c' }, { main: '#2b3560', light: '#ff6a55', dark: '#12152c' }, { main: '#f0609c', light: '#fff3ee', dark: '#8c2456' },
];
const SCARF = ['#ffd23f', '#ff5a3c', '#2fd6b4', '#ff4a78', '#e8392a', '#e8392a', '#ffd23f', '#3458e0'];
/** Paint reflects only part of the light, so that white does not burn out. */
const tone = (hex: string) => { const c = lin(hex); return c.multiplyScalar(1 / (1 + 0.95 * (c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722))); };

/** What a piece is made of. The shader paints each kind, pixel by pixel. */
const K = { own: 0, metal: 1, matte: 2, main: 3, light: 4, dark: 5, top: 6, low: 7, tail: 8, fin: 9, body: 10, bot: 11, scarf: 12, nose: 13, cowl: 14, spat: 15, hull: 20, zfin: 21 };
const UP = { s: 18, c: 9.8, z: -4.6, y: 7.7, rise: 0.03 }, LOW = { s: 14.6, c: 7.8, z: -2.8, y: -1.7, rise: 0.07 }, TAIL = { s: 7.8, c: 5.8, z: 12.7, y: 2.5, rise: 0.02 };
const MASK = { z: -15, w: 37, h: 25 }; // the face of the airship
const f1 = (v: number) => v.toFixed(3);

const PAINT_HEAD = /* glsl */ `
  varying vec3 vP,vNo,vTx; varying float vK;
  uniform vec3 uMain,uLight,uDark,uBot,uScarf,uFx; uniform float uStyle; uniform sampler2D uFace;
  float under(float d,float w){ return 1.-smoothstep(-w,w,d); }
  float band(float d,float a,float b,float w){ return under(abs(d-(a+b)*.5)-(b-a)*.5,w); }
  float hair(float d,float half1,float w){ return under(abs(d)-half1,w)*min(1.,half1*2./w); }
  float tri(float x){ return abs(fract(x)-.5)*2.; }
  // s: half span, c: chord, q: place along the chord, t: distance to the tip.
  vec3 wing(vec3 p,vec3 w,float s,float c,float z,float disc,inout float slope){
    float u=abs(p.x), t=s-u, q=p.z-z, wx=w.x*.7+.004, wz=w.z*.7+.004, wd=max(wx,wz);
    vec3 col=uMain; float edge=under(q+c*.5-1.,wz);
    if(uStyle<.5){ col=mix(col,uLight,under(t-4.3,wx)); col=mix(col,uDark,band(t,4.3,4.85,wx)); col=mix(col,uLight,band(t,5.45,5.95,wx)); }
    else if(uStyle<1.5){ col=mix(col,uLight,max(band(t,-1.,1.3,wx),band(t,2.5,4.3,wx))); }
    else if(uStyle<2.5){ float d=t+q*.45; col=mix(col,uLight,max(under(d-3.6,wd),band(d,4.4,4.95,wd))); }
    else if(uStyle<3.5){ float d=t-q*.6; col=mix(col,uLight,under(d-3.9,wd)); col=mix(col,uDark,band(d,3.9,4.7,wd)); }
    else if(uStyle<4.5){ float k=(tri(p.x/3.2)-.5)*(tri(q/3.2+.25)-.5); vec3 ch=mix(uDark,uLight,smoothstep(-.03-wd*.2,.03+wd*.2,k)); col=mix(col,ch,under(t-4.8,wx)); col=mix(col,uDark,band(t,4.8,5.2,wx)); }
    else if(uStyle<5.5){ col=mix(col,uDark,max(max(band(t,-1.,1.1,wx),band(t,2.3,3.9,wx)),band(t,5.1,6.7,wx))); edge*=0.; }
    else if(uStyle<6.5){ float d=t-2.*tri(q/3.1); col=mix(col,uLight,max(under(d-2.6,wd),band(d,3.4,3.9,wd))); }
    else { float d=q+c*.5-1.-1.5*sqrt(max(0.,1.-pow(tri(p.x/4.+.5),2.))); edge=max(under(d,wd),under(t-1.8,wx)); }
    col=mix(col,uLight,edge); if(uStyle<3.5) col=mix(col,uDark,band(q+c*.5,1.,1.22,wz)*.85);
    if(disc>.5&&uStyle<4.5){ float r=length(vec2(t-7.6,q-.2)); col=mix(col,uDark,under(r-2.35,wd)); col=mix(col,uLight,under(r-2.05,wd)); col=mix(col,uMain,under(r-1.3,wd)); col=mix(col,uLight,under(r-.5,wd)); }
    // Ribs under tight cloth, ailerons, seams.
    float rib=1.-smoothstep(.12,.5,w.x), a=p.x/2.05;
    slope=cos(a*6.2832)*.075*rib*step(1.,t); col*=1.-.07*smoothstep(.86,1.,tri(a+.5))*rib;
    float ail=band(t,2.2,s*.28,wx); col*=1.-.55*max(hair(q-c*.24,.07,wz)*ail,max(hair(t-2.2,.07,wx),hair(t-s*.28,.07,wx))*step(c*.24,q));
    return col;
  }`;
const PAINT = /* glsl */ `
  vec3 c=diffuseColor.rgb, fw=fwidth(vP); float slope=0., rough1=.4, metal1=0., coat1=1., kd=floor(vK+.5); float burn=0.; bool bee=uStyle>4.5&&uStyle<5.5;
  vec4 art=texture2D(uFace, uStyle<0. ? vec2(atan(vP.x,max(vP.y,.01))*18./${f1(MASK.w)}+.5,.5-(vP.z-(${f1(MASK.z)}))/${f1(MASK.h)}) : vec2(vP.x/17.+.5,.5-(vP.z-(${f1(UP.z + 0.45)}))/8.5));
  vec3 mark=bee?uDark:uLight; // the colour of stripes on tail and body
  if(kd<.5){}
  else if(kd<1.5){ rough1=.34; metal1=.8; coat1=.2; }
  else if(kd<2.5){ rough1=.82; coat1=.06; }
  else if(kd<3.5) c=uMain; else if(kd<4.5) c=uLight; else if(kd<5.5) c=uDark;
  else if(kd<6.5){ c=wing(vP,fw,${f1(UP.s)},${f1(UP.c)},${f1(UP.z)},1.,slope); if(vNo.y>0.) c=mix(c,art.rgb*.62,art.a*step(abs(vP.x),8.5)); else c*=mix(.62,1.,smoothstep(2.,8.,abs(vP.x))); }
  else if(kd<7.5){ c=wing(vP,fw,${f1(LOW.s)},${f1(LOW.c)},${f1(LOW.z)},0.,slope); c*=mix(.5,1.,smoothstep(2.6,6.5,abs(vP.x))); }
  else if(kd<8.5){ float u=${f1(TAIL.s)}-abs(vP.x), q=vP.z-${f1(TAIL.z)}; c=mix(uMain,mark,max(under(u-2.2,fw.x),band(u,2.9,3.3,fw.x))); c*=1.-.55*hair(q-.6,.07,fw.z); c*=mix(.6,1.,smoothstep(.6,2.6,abs(vP.x))); }
  else if(kd<9.5){ float y=vP.y-(vP.z-13.)*.12; c=mix(uMain,mark,max(under(7.1-y,fw.y),band(y,6.1,6.6,fw.y))); c=mix(c,uDark,band(y,5.55,5.8,fw.y)*.8); c*=1.-.6*hair(vP.z-13.5,.08,fw.z); }
  else if(kd<10.5){
    float y=vP.y-1.1-max(0.,vP.z-3.)*.085, wy=fw.y+.004, wz=fw.z+.004, n=(vP.z+5.)/20.;
    c=mix(uMain,uDark,under(y+1.9-n*1.2,wy)); c=mix(c,mark,under(abs(y+.35-n*.7)-(1.15-n),wy));
    c=mix(c,mark,under(abs(vP.x)-(.75-n*.3),fw.x+.004)*step(0.,vNo.y)*step(2.4,y+n*2.));
    c=mix(c,mark,under(13.3-vP.z,wz)); c=mix(c,uDark,band(vP.z,12.7,13.1,wz));
    c*=1.-.45*max(hair(vP.z+1.2,.06,wz),max(hair(vP.z-8.2,.06,wz),hair(vP.z+3.9,.06,wz)));
    c*=mix(.68,1.,smoothstep(-.5,2.6,vP.z))*mix(.72,1.,smoothstep(-3.4,-.6,vP.y-1.)); }
  else if(kd<11.5){ c=uBot; rough1=.3; }
  else if(kd<12.5){ c=uScarf; rough1=.85; coat1=0.; }
  else if(kd<13.5){ c=mix(uStyle>3.5?uDark:uLight,uMain,band(vP.z,-12.5,-11.7,fw.z+.004)); }
  else if(kd<14.5){ vec2 r=vP.xy-vec2(0.,1.); float in1=step(dot(vNo.xy,r),-.05); bool plain=uStyle<.5||uStyle>3.5; vec3 a=plain?uMain:uLight, b=bee?uDark:plain?uLight:uMain;
    c=mix(a,b,under(vP.z+9.,fw.z+.004)); c=mix(c,uDark,band(vP.z,-9.,-8.6,fw.z+.004)); c*=1.-.5*max(hair(vP.z+5.3,.07,fw.z),hair(abs(vP.x)-3.2,.06,fw.x)*step(vP.z,-5.3)*step(-8.6,vP.z));
    c=mix(c,vec3(.02),in1); coat1*=1.-in1; c*=mix(.75,1.,smoothstep(-3.6,1.,vP.y)); }
  else if(kd<15.5){ c=mix(uMain,mark,under(abs(vP.y+5.-(vP.z+5.)*.16)-.42,fw.y+.004)); }
  else if(kd<20.5){
    float a=atan(vP.x,vP.y)*${f1(12 / Math.PI / 2)}+.5, wa=min(fwidth(a),.08)+.002, z=vP.z, wz=fw.z+.01; rough1=.46; coat1=.7;
    c=mix(uLight,uMain,smoothstep(-wa,wa,.5-abs(mod(a,2.)-.5))); c=mix(c,uScarf*.8,hair(fract(a+.5)-.5,.012,wa)*.7);
    c=mix(c,uDark,max(under(z+49.,wz),under(56.-z,wz)));
    float ring=min(min(abs(z+48.),abs(z-55.)),min(abs(z-31.),abs(z+35.))); c=mix(c,uDark,under(ring-1.25,wz)); c=mix(c,uScarf,under(ring-.85,wz));
    float ax=atan(vP.x,max(vP.y,.01))*18.; vec2 m=vec2(ax/19.6,(z-(${f1(MASK.z)}))/14.4); m*=m; float d=(pow(dot(m,m),.25)-1.)*15.;
    if(vNo.y>0.){ float wm=length(fw)*.6+.01; c=mix(c,uScarf,under(d,wm)); c=mix(c,uDark*1.5,under(d+.7,wm)); c=mix(c,art.rgb*.62,art.a*step(abs(ax),${f1(MASK.w / 2 - 0.3)})); }
    c*=mix(.6,1.,smoothstep(-19.,-6.,vP.y)); }
  else { float r=max(abs(vP.x),abs(vP.y)), wr=max(fw.x,fw.y)*.7+.01; c=mix(uMain,uLight,under(19.8-r,wr)); c=mix(c,uScarf,band(r,19.,19.8,wr)); c=mix(c,uLight,band(r,16.6,17.4,wr)); c*=1.-.5*hair(vP.z-52.,.14,fw.z+.01); }
  if(uFx.z>.01){ float lo=1.-uFx.z*.62; vec2 sp=vP.xz*(uStyle<0.?.12:.3)+vP.y*.2+uStyle*7.; burn=smoothstep(lo,lo+.26,fbm(sp)+.3*(vn(sp*7.)-.5)+.1*smoothstep(6.,-8.,vP.z)); float b=burn; c=mix(c,vec3(.03,.024,.022),b*.85); coat1*=1.-b*.9; rough1=mix(rough1,.9,b); }
  diffuseColor.rgb=c;`;

/** Lacquer that knows what it paints, and shows hits, the shield and burns. */
function lacquer(style: number, main: string, light: string, dark: string, bot: string, scarf: string, face: THREE.Texture) {
  const fx = new THREE.Vector3(), mat = dress(new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.16, envMapIntensity: 0.85 }), {
    key: 'paint', clouds: false, head: PAINT_HEAD, color: PAINT, normal: 'normal=normalize(normal+vTx*slope);',
    uniforms: { uMain: { value: tone(main) }, uLight: { value: tone(light) }, uDark: { value: tone(dark) }, uBot: { value: tone(bot) }, uScarf: { value: tone(scarf) }, uFx: { value: fx }, uStyle: { value: style }, uFace: { value: face } },
  });
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    base.call(mat, s, r);
    s.vertexShader = 'attribute float kind; varying vec3 vP,vNo,vTx; varying float vK;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vP=position; vNo=normal; vTx=normalMatrix*vec3(1.,0.,0.); vK=kind;');
    const after = (chunk: string, code: string) => { s.fragmentShader = s.fragmentShader.replace(`#include <${chunk}>`, `#include <${chunk}>\n${code}`); };
    after('roughnessmap_fragment', 'roughnessFactor=rough1;');
    after('metalnessmap_fragment', 'metalnessFactor=metal1;');
    after('clearcoat_normal_fragment_begin', 'clearcoatNormal=normalize(mix(clearcoatNormal,normal,.6));');
    after('lights_physical_fragment', 'material.clearcoat=coat1;');
    // Hits and the shield light up the edges, so the colours stay readable.
    after('emissivemap_fragment', `float rim1=1.-abs(dot(normal,normalize(vViewPosition))), hit1=max(uFx.x,emissive.r);
      totalEmissiveRadiance=hit1*(diffuseColor.rgb*.9+vec3(1.,.55,.28)*(.06+.8*rim1*rim1))
        +uFx.y*vec3(.12,.6,1.)*(.015+1.1*rim1*rim1*rim1+.22*smoothstep(.93,1.,sin(vP.z*.3-uTime*8.)))
        +vec3(1.6,.34,.04)*smoothstep(.62,.8,uFx.z)*smoothstep(.12,.4,burn)*smoothstep(.75,.4,burn)*(.6+.4*sin(uTime*11.+vP.x*1.3+vP.z));`);
    // A soft shoulder: strong light gives a gentle gleam instead of a white blot.
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float lum1=dot(outgoingLight,vec3(.2126,.7152,.0722)), over1=max(0.,lum1-.72);
      outgoingLight*=(min(lum1,.72)+over1/(1.+over1*1.15))/max(lum1,.0001);\n#include <opaque_fragment>`);
  };
  return { mat, fx };
}

// Building pieces: every piece carries its kind.
type P3 = readonly [number, number, number];
function bit(g: THREE.BufferGeometry, kind: number, color = '#ffffff', at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) {
  const c = tone(color), geo = part(g, () => c, at, turn, size);
  geo.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(kind), 1));
  return geo;
}
/** A round bar between two points; `flat` makes it a blade along the wind. */
function rod(a: P3, b: P3, r: number, kind: number, color = '#ffffff', seg = 8, flat = 1) {
  const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), g = cyl(r, r, d.length(), seg);
  g.scale(1, 1, flat).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return bit(g.translate(p.x + d.x / 2, p.y + d.y / 2, p.z + d.z / 2), kind, color);
}
/** Skin over a row of closed rings, smooth and always facing outward. */
function loft(rings: P3[][]) {
  const n = rings[0].length, pos = rings.flat(2) as number[], idx: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + ((j + 1) % n); idx.push(a, b, a + n, b, b + n, a + n); }
  let vol = 0;
  const v = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  for (let i = 0; i < idx.length; i += 3) vol += v(idx[i]).dot(v(idx[i + 1]).cross(v(idx[i + 2])));
  if (vol < 0) idx.reverse();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** Smooth in-between values for rows of numbers. */
function smoothRows(rows: number[][], n: number) {
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = (k / n) * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(t)), f = t - i, at = (j: number) => rows[Math.min(rows.length - 1, Math.max(0, j))];
    return rows[0].map((_, c) => { const a = at(i - 1)[c], b = at(i)[c], d = at(i + 1)[c], e = at(i + 2)[c]; return b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a))); });
  });
}
/** Wing section: rounded nose, thin tail, a little more belly on top. */
function section(le: number, te: number, thick: number, n = 9): [number, number][] {
  const c = te - le, out: [number, number][] = [], half = (x: number) => 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1 * x ** 4) + 0.012 * c * x;
  for (let k = 0; k < n * 2; k++) { const x = 0.5 + 0.5 * Math.cos((k / n) * Math.PI); out.push([le + x * c, (k < n ? 1.15 : -0.7) * half(x) + 0.64 * thick * x * (1 - x)]); }
  return out;
}
function plank(w: { s: number; c: number; z: number; y: number; rise: number }, thick: number, tip = 0.72) {
  const rings: P3[][] = [], xs = Array.from({ length: 13 }, (_, i) => Math.sin((i / 12) * Math.PI / 2)); // close together near the tips
  for (const x of [...xs.slice(1).reverse().map((v) => -v), ...xs]) {
    const u = Math.abs(x), k = Math.max(0, (u - tip) / (1 - tip)), f = Math.max(0.02, (1 - Math.min(1, k) ** 2.5) ** (1 / 2.5)), mid = w.z + w.c * 0.1 * (1 - f);
    rings.push(section(mid - (w.c / 2) * f, mid + (w.c / 2) * f, thick * Math.max(0.05, f ** 0.8)).map(([z, y]) => [x * w.s, w.y + u * w.s * w.rise + y, z] as const));
  }
  return loft(rings);
}

const INK = '#1d1626';
/** The face on the upper wing. It is seen at a slant, so it is drawn tall. */
function faceArt(mean: boolean) {
  return picture(1024, 512, (c) => {
    c.lineCap = c.lineJoin = 'round';
    const oval = (x: number, y: number, a: number, b: number, fill: string) => { c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, a, b, 0, 0, 7); c.fill(); };
    for (const s of [-1, 1]) {
      c.save(); c.translate(512 + s * 196, mean ? 214 : 196); c.scale(s, 1);
      oval(0, 0, 134, 166, INK);
      c.save(); c.beginPath(); c.ellipse(0, 2, 114, 146, 0, 0, 7); c.clip();
      const g = c.createLinearGradient(0, -150, 0, 150); g.addColorStop(0, mean ? '#ffd9a0' : '#cfe0f2'); g.addColorStop(0.45, mean ? '#fff3c8' : '#ffffff'); g.addColorStop(1, '#ffffff'); c.fillStyle = g; c.fillRect(-140, -160, 280, 330);
      if (mean) { oval(-30, 22, 52, 66, '#c8321f'); oval(-30, 22, 30, 42, INK); oval(-44, 0, 13, 17, '#ffffff'); }
      else { oval(-22, 10, 76, 100, '#6a3a1c'); oval(-22, 22, 66, 82, '#a8622a'); oval(-22, 6, 50, 72, INK); oval(-22 - 22 * s, -34, 27, 36, '#ffffff'); oval(-22 + 24 * s, 46, 13, 17, 'rgba(255,255,255,.85)'); }
      c.restore();
      if (mean) { c.fillStyle = INK; c.beginPath(); c.moveTo(-160, 6); c.quadraticCurveTo(-168, -44, -140, -56); c.lineTo(128, -196); c.quadraticCurveTo(170, -200, 160, -150); c.quadraticCurveTo(30, -62, -160, 6); c.fill(); }
      else { c.strokeStyle = INK; c.lineWidth = 24; c.beginPath(); c.arc(4, -10, 168, -2.05, -1.05); c.stroke(); oval(110, 196, 62, 40, 'rgba(255,120,110,.62)'); }
      c.restore();
    }
    c.lineWidth = 20; c.strokeStyle = INK; c.beginPath();
    if (mean) { // a crooked, clenched scowl
      c.moveTo(376, 492); c.bezierCurveTo(400, 372, 624, 372, 648, 492); c.bezierCurveTo(600, 452, 424, 452, 376, 492); c.closePath(); c.fillStyle = '#fff6e2'; c.fill(); c.stroke();
      c.lineWidth = 12; for (const x of [440, 488, 536, 584]) { c.beginPath(); c.moveTo(x, 408); c.lineTo(x, 462); c.stroke(); }
    } else { // a big open smile
      const mouth = () => { c.beginPath(); c.moveTo(398, 352); c.quadraticCurveTo(512, 398, 626, 352); c.bezierCurveTo(616, 520, 408, 520, 398, 352); c.closePath(); };
      mouth(); c.fillStyle = '#7c1d2c'; c.fill();
      c.save(); c.clip(); oval(512, 486, 70, 42, '#ff7f7a'); c.fillStyle = '#fffaf0'; c.beginPath(); c.moveTo(390, 340); c.lineTo(634, 340); c.lineTo(626, 372); c.quadraticCurveTo(512, 422, 398, 372); c.fill(); c.restore();
      mouth(); c.stroke();
    }
  });
}
/** The airship: burning eyes and a mouth full of teeth. */
const zepArt = () => picture(1024, 692, (c) => {
  c.lineCap = c.lineJoin = 'round';
  for (const s of [-1, 1]) {
    c.save(); c.translate(512 + s * 220, 232); c.scale(s, 1);
    const eye = () => { c.beginPath(); c.moveTo(-164, 34); c.quadraticCurveTo(-20, -44, 176, -150); c.bezierCurveTo(236, 40, 120, 176, -10, 158); c.bezierCurveTo(-100, 146, -146, 100, -164, 34); c.closePath(); };
    eye(); c.lineWidth = 34; c.strokeStyle = '#120c18'; c.stroke();
    const g = c.createLinearGradient(0, -110, 0, 160); g.addColorStop(0, '#ff8a1e'); g.addColorStop(0.55, '#ffd84a'); g.addColorStop(1, '#fff6c0'); c.fillStyle = g; c.fill();
    c.save(); eye(); c.clip(); c.fillStyle = '#c3200f'; c.beginPath(); c.arc(-6, 52, 66, 0, 7); c.fill(); c.fillStyle = '#120c18'; c.beginPath(); c.ellipse(-6, 52, 24, 60, 0, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(-34, 20, 17, 0, 7); c.fill(); c.restore();
    c.restore();
  }
  const mouth = () => { c.beginPath(); c.moveTo(130, 648); c.bezierCurveTo(250, 420, 774, 420, 894, 648); c.bezierCurveTo(760, 560, 264, 560, 130, 648); c.closePath(); };
  mouth(); c.lineWidth = 30; c.strokeStyle = '#120c18'; c.stroke(); c.fillStyle = '#3c0c14'; c.fill();
  c.save(); mouth(); c.clip(); c.fillStyle = '#fff6e0';
  for (let i = 0; i < 11; i++) { const x = 150 + i * 72, y = 470 + ((x - 512) / 400) ** 2 * 170; c.beginPath(); c.moveTo(x - 36, y - 60); c.lineTo(x + 36, y - 60); c.lineTo(x, y + 62); c.fill(); c.beginPath(); c.moveTo(x, y + 150); c.lineTo(x + 72, y + 150); c.lineTo(x + 36, y + 52); c.fill(); }
  c.restore();
});

const propTexture = () => picture(512, 512, (c) => {
  c.translate(256, 256);
  const g = c.createRadialGradient(0, 0, 30, 0, 0, 250); g.addColorStop(0, 'rgba(40,30,30,.34)'); g.addColorStop(0.7, 'rgba(70,58,54,.10)'); g.addColorStop(1, 'rgba(255,240,210,.05)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 250, 0, 7); c.fill();
  for (let k = 0; k < 2; k++) for (let i = 0; i < 30; i++) { // blades that smear behind their turn
    c.save(); c.rotate(k * Math.PI - i * 0.035); c.globalAlpha = 0.21 * (1 - i / 30) ** 1.6;
    c.fillStyle = '#33241f'; c.beginPath(); c.moveTo(0, -12); c.bezierCurveTo(90, -30, 180, -26, 214, -17); c.lineTo(214, 17); c.bezierCurveTo(180, 26, 90, 30, 0, 12); c.fill();
    c.fillStyle = '#ffd23f'; c.beginPath(); c.moveTo(214, -17); c.quadraticCurveTo(250, -12, 250, 0); c.quadraticCurveTo(250, 12, 214, 17); c.fill(); c.restore();
  }
  c.strokeStyle = 'rgba(255,214,90,.13)'; c.lineWidth = 22; c.beginPath(); c.arc(0, 0, 233, 0, 7); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 248, 0, 7); c.stroke();
});
let disc: THREE.MeshBasicMaterial | undefined;
export const spinner = (r: number) => new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), (disc ??= new THREE.MeshBasicMaterial({ map: propTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false })));

const SEAT = [-0.7, 0.8];
/** One shape for all planes; only the paint differs. */
function planeShape() {
  const STEEL = '#c9ced8', IRON = '#4a4d57', RUBBER = '#22232a', HIDE = '#5b3524', yUp = (x: number) => UP.y + Math.abs(x) * UP.rise, yLow = (x: number) => LOW.y + Math.abs(x) * LOW.rise;
  const hull = smoothRows([[-6.4, 3.7, 3.7, 1], [-3, 4.1, 4.05, 1], [1, 3.95, 4, 1.05], [5, 3.3, 3.55, 1.2], [9, 2.25, 2.7, 1.5], [13, 1.15, 1.7, 1.95], [15.7, 0.34, 0.7, 2.3], [16.2, 0.02, 0.04, 2.35]], 28);
  const body = loft(hull.map(([z, rx, ry, y]) => Array.from({ length: 36 }, (_, j) => { const a = (j / 36) * 6.28318, e = (v: number) => Math.sign(v) * Math.abs(v) ** 0.88; return [e(Math.cos(a)) * rx, y + e(Math.sin(a)) * ry, z] as const; })));
  const fin = loft(smoothRows([[1.6, 9, 15.4, 1], [3.4, 9.9, 16.2, 0.95], [5.4, 11.1, 16.9, 0.85], [7.2, 12.2, 17, 0.7], [8.4, 13.2, 16.7, 0.45], [8.95, 14.3, 15.9, 0.12], [9, 15, 15.2, 0.02]], 16).map(([y, a, b, t]) => section(a, b, Math.max(0.02, t)).map(([z, x]) => [x - 0.12 * t, y, z] as const)));
  const cowl = lathe([[3.95, 4.2], [4.4, 5], [4.62, 7], [4.5, 9.1], [4.1, 10], [3.6, 10], [3.36, 9.2], [3.3, 7]], 44).rotateX(-Math.PI / 2);
  const pot = new THREE.LatheGeometry([[0.62, -1.3], [0.62, -0.9], [0.92, -0.8], [0.66, -0.6], [0.92, -0.4], [0.66, -0.2], [0.92, 0], [0.66, 0.2], [0.88, 0.4], [0.6, 0.7], [0.45, 1.15], [0.01, 1.2]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const parts = [
    bit(body, K.body), bit(fin, K.fin), bit(plank(UP, 1.35), K.top), bit(plank(LOW, 1.15), K.low), bit(plank(TAIL, 0.75, 0.55), K.tail),
    bit(cowl, K.cowl), bit(cyl(3.5, 3.5, 0.4, 28), K.matte, '#15151b', [0, 1, -7.2], [1.57, 0, 0]),
    bit(orb(1.7, 18), K.metal, '#8d929e', [0, 1, -8.6], [0, 0, 0], [1, 1, 1.1]),
    bit(lathe([[1.55, 0], [1.5, 0.7], [1.15, 1.9], [0.5, 2.9], [0.01, 3.2]], 26).rotateX(-Math.PI / 2), K.nose, '#ffffff', [0, 1, -10.3]),
    ...Array.from({ length: 7 }, (_, k) => { const a = (k / 7) * 6.283 + 1.57; return [bit(pot.clone(), K.metal, '#8f95a2', [Math.cos(a) * 2.2, 1 + Math.sin(a) * 2.2, -8.7], [0, 0, a - 1.57]), rod([Math.cos(a + 0.16) * 1.3, 1 + Math.sin(a + 0.16) * 1.3, -9.7], [Math.cos(a + 0.12) * 3.1, 1 + Math.sin(a + 0.12) * 3.1, -9.4], 0.11, K.metal, '#e8d9a8', 5)]; }).flat(),
    // Exhaust stubs behind the cowling, guns above it.
    ...[-1, 1].flatMap((s) => [[-0.2, 0], [-1.7, 0.5]].flatMap(([y, d]) => { const a: P3 = [s * (3.8 - d * 0.6), y, -5], b: P3 = [s * (5 - d * 0.4), y - 0.5, -2.7]; return [rod(a, b, 0.52, K.metal, '#6d5a52', 12), bit(orb(0.53, 10), K.matte, '#131014', [b[0], b[1], b[2]], [0, 0, 0], [0.98, 0.98, 0.5])]; })),
    ...[-1, 1].flatMap((s) => [rod([s * 1.35, 5.1, -7.6], [s * 1.35, 5.1, 0], 0.27, K.metal, IRON, 10), rod([s * 1.35, 5.1, -8.1], [s * 1.35, 5.1, -7.2], 0.4, K.metal, '#2f3138', 10), bit(rbox(1, 1, 3, 0.25), K.metal, IRON, [s * 1.35, 5, -0.9])]),
    // Struts, rigging, fairings where wings meet the body.
    ...[-1, 1].flatMap((s) => [
      ...([[-7.6, -5.4], [-2, -0.4]] as const).flatMap(([zu, zl]) => [rod([s * 11.4, yLow(11.4) + 0.2, zl], [s * 11.8, yUp(11.8), zu], 0.27, K.light, '#fff', 10, 2.1), bit(orb(0.62, 10), K.dark, '#fff', [s * 11.8, yUp(11.8) - 0.25, zu], [0, 0, 0], [1, 0.5, 1.6]), bit(orb(0.62, 10), K.dark, '#fff', [s * 11.4, yLow(11.4) + 0.65, zl], [0, 0, 0], [1, 0.5, 1.6]), rod([s * 2.6, 4.4, zu + 1], [s * 3.1, yUp(3), zu], 0.25, K.light, '#fff', 10, 2)]),
      rod([s * 11.4, yLow(11.4) + 0.4, -0.6], [s * 11.8, yUp(11.8), -7.4], 0.17, K.light, '#fff', 8),
      ...([[-7.4, -5.2], [-2.2, -0.6]] as const).flatMap(([zu, zl]) => [rod([s * 3.4, yLow(3.4) + 0.4, zl], [s * 11.6, yUp(11.6), zu], 0.075, K.metal, STEEL, 5), rod([s * 11.3, yLow(11.3) + 0.4, zl], [s * 3.3, yUp(3.3), zu], 0.075, K.metal, STEEL, 5)]),
      bit(orb(1, 14), K.main, '#fff', [s * 3.1, -1.5, -2.7], [0, 0, s * 0.35], [1.5, 0.85, 4.1]), bit(orb(1, 12), K.body, '#fff', [s * 0.9, 2.65, 12.4], [0, 0, 0], [0.9, 0.55, 2.8]),
      rod([s * 0.5, 7.4, 13.6], [s * 5.4, TAIL.y + 0.3, 12.8], 0.07, K.metal, STEEL, 5),
      // Undercarriage.
      rod([s * 2.3, -2.3, -6.8], [s * 4.3, -5.2, -5.2], 0.28, K.light, '#fff', 8, 1.8), rod([s * 2.3, -2.4, -2.6], [s * 4.3, -5.2, -4.8], 0.28, K.light, '#fff', 8, 1.8),
      bit(new THREE.TorusGeometry(1.35, 0.62, 12, 24), K.matte, RUBBER, [s * 4.7, -5.9, -5], [0, 1.57, 0]), bit(cyl(0.95, 0.95, 0.7, 16), K.metal, STEEL, [s * 4.7, -5.9, -5], [0, 0, 1.57]),
      bit(lathe([[0.01, -3.7], [0.5, -2.4], [1.02, -0.4], [1.12, 0.9], [0.75, 2], [0.01, 2.5]], 20).rotateX(-Math.PI / 2), K.spat, '#fff', [s * 4.7, -5.1, -4.9], [0.1, 0, 0], [1, 1.35, 1]),
    ]),
    rod([-4.4, -5.8, -5], [4.4, -5.8, -5], 0.22, K.metal, IRON, 8), rod([0, 1.4, 13.6], [0, 0.3, 14.7], 0.22, K.metal, IRON, 8), bit(orb(0.62, 12), K.matte, RUBBER, [0, 0.1, 14.8], [0, 0, 0], [0.6, 1, 1]),
    // Cockpit: dark well, leather rim, windshield frame, head rest.
    bit(orb(2.4, 20), K.matte, '#120f16', [0, 4.3, 4.7], [0.06, 0, 0], [1, 0.42, 1.3]), bit(new THREE.TorusGeometry(2.45, 0.42, 10, 32), K.matte, HIDE, [0, 4.68, 4.7], [1.64, 0, 0], [1, 1.28, 1]),
    bit(orb(1, 18), K.body, '#fff', [0, 4.2, 9.6], [-0.09, 0, 0], [1.35, 1.35, 3.7]),
    bit(new THREE.TorusGeometry(2.3, 0.14, 8, 22, Math.PI), K.metal, STEEL, [0, 4.7, 0.9], [0.35, 0, 0], [1, 1.05, 1]),
    // The pilot, a little robot in a leather jacket. It sits low, so the face on the wing stays in view.
    ...[bit(orb(2.1, 18), K.matte, HIDE, [0, 4.9, 4.4], [0, 0, 0], [1.08, 0.8, 0.9]), bit(new THREE.TorusGeometry(1.35, 0.62, 10, 22), K.scarf, '#fff', [0, 6.1, 4.5], [1.5, 0, 0]),
    bit(new RoundedBoxGeometry(4.9, 4.1, 4.5, 3, 1.35), K.bot, '#fff', [0, 8.3, 4.5]), bit(new RoundedBoxGeometry(5.12, 0.85, 4.72, 2, 0.4), K.matte, '#3b2219', [0, 8.6, 4.5]), bit(rbox(1.5, 1.3, 0.4, 0.2), K.metal, '#e0b860', [0, 8.6, 6.8]),
    bit(rbox(2.3, 0.28, 0.3, 0.1), K.matte, '#2a2730', [0, 7.55, 6.72]), bit(rbox(2.3, 0.28, 0.3, 0.1), K.matte, '#2a2730', [0, 7.05, 6.62]),
    bit(rbox(4.1, 1.9, 0.7, 0.5), K.matte, '#17141c', [0, 8.5, 2.35]), ...[-1, 1].map((s) => bit(new THREE.TorusGeometry(0.86, 0.24, 8, 20), K.metal, '#e0b860', [s * 1, 8.5, 1.95])),
    ...[-1, 1].flatMap((s) => [bit(cyl(1.35, 1.35, 0.75, 22), K.metal, STEEL, [s * 2.65, 8.2, 4.5], [0, 0, 1.57]), bit(orb(1.05, 16), K.main, '#fff', [s * 3, 8.2, 4.5], [0, 0, 0], [0.5, 1, 1])]),
    bit(cyl(0.5, 0.75, 0.5, 14), K.metal, STEEL, [1.2, 10.4, 4.5], [0, 0, -0.2]), rod([1.2, 10.5, 4.5], [1.7, 12, 4.7], 0.15, K.metal, STEEL, 8)].map((g) => g.translate(0, SEAT[0], SEAT[1])),
  ];
  return model(...parts);
}
const once = <T>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };
const lit = (hex: string, k: number): Paint => () => lin(hex).multiplyScalar(k);
const shape = once(planeShape);
const bulbs = once(() => model(part(orb(0.82, 14), (p) => lin(p.y > 0.35 ? '#ff8a5a' : '#ff2a1c').multiplyScalar(p.y > 0.35 ? 3 : 2.2), [1.75, 12.3 + SEAT[0], 4.75 + SEAT[1]]), ...[-1, 1].flatMap((s) => [part(orb(0.6, 10), lit('#8ff0ff', 3), [s, 8.5 + SEAT[0], 1.95 + SEAT[1]]), part(orb(0.5, 12), lit(s < 0 ? '#ff4a3a' : '#5dff8a', 4), [s * 17.9, UP.y + 0.75, -3.8])])));
const faces = [once(() => faceArt(false)), once(() => faceArt(true))];
const screen = once(() => new THREE.CylinderGeometry(2.2, 2.9, 2.6, 24, 1, true, Math.PI * 0.52, Math.PI * 0.96).rotateX(0.62).translate(0, 5.7, 1.5));
const glassy = once(() => dress(new THREE.MeshPhysicalMaterial({ color: '#cfeaff', roughness: 0.05, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.1 }), { key: 'glass', clouds: false }));

export interface Craft {
  root: THREE.Group; tilt: THREE.Group; prop: THREE.Object3D; paint: THREE.MeshPhysicalMaterial; scarf: THREE.Mesh; lamps: THREE.MeshBasicMaterial;
  /** Shows a fresh hit (0-1), the shield (0-1) and how much health is left (0-100). */
  mood(hit: number, shield: number, hp: number): void;
}
export function craft(i: number): Craft {
  const k = i % COATS.length, l = COATS[k], root = new THREE.Group(), tilt = new THREE.Group(), cloth = SCARF[k];
  const { mat: paint, fx } = lacquer(k, l.main, l.light, l.dark, i ? '#cdd4e0' : '#ffb52e', cloth, faces[+(i > 0)]());
  const ship = new THREE.Mesh(shape(), paint);
  ship.castShadow = ship.receiveShadow = true;
  const lamps = new THREE.MeshBasicMaterial({ vertexColors: true }), glow = new THREE.Mesh(bulbs(), lamps), glass = new THREE.Mesh(screen(), glassy());
  const prop = spinner(9.6); prop.position.set(0, 1, -11.4);
  const map = picture(64, 256, (c) => { c.fillStyle = cloth; c.fillRect(0, 0, 64, 256); c.fillStyle = i ? l.light : '#e8392a'; for (const y of [206, 234]) c.fillRect(0, y, 64, 16); c.fillStyle = 'rgba(0,0,0,.07)'; for (let y = 0; y < 256; y += 6) c.fillRect(0, y, 64, 2); });
  const scarf = new THREE.Mesh(new THREE.PlaneGeometry(2, 13, 2, 14).rotateX(-Math.PI / 2).translate(0, 0, 6.5), dress(new THREE.MeshStandardMaterial({ map, color: new THREE.Color(0.6, 0.6, 0.6), roughness: 0.85, side: THREE.DoubleSide }), { key: 'scarf', clouds: false }));
  scarf.position.set(0, 5.5, 6.4); scarf.castShadow = true; scarf.frustumCulled = false;
  tilt.rotation.order = 'YXZ';
  tilt.add(ship, glow, glass, prop, scarf);
  root.add(tilt);
  return { root, tilt, prop, paint, scarf, lamps, mood: (hit, guard, hp) => { fx.set(hit, guard, Math.min(1, Math.max(0, 1 - hp / 90))); } };
}
/** The scarf is a strip of cloth in the wind. */
export function wave(scarf: THREE.Mesh, time: number, bend: number) {
  const p = scarf.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), k = z / 13, side = (i % 3) - 1;
    p.setX(i, side * (0.8 + k * 0.5) + Math.sin(time * 9 - z * 0.55) * k * 1.6 + bend * k * k * 6);
    p.setY(i, Math.sin(time * 13 - z * 0.75 + side * 0.6) * k * 1.5 + side * Math.sin(time * 7 - z * 0.4) * k * 0.6 + k * 1.5);
  }
  p.needsUpdate = true;
  scarf.geometry.computeVertexNormals();
}

export function airship() {
  const root = new THREE.Group(), hx = ZEP.half + 4, GOLD = '#e3b04f';
  const { mat: paint, fx } = lacquer(-1, '#b8242c', '#f7e6c8', '#2a1c2c', '#ffffff', GOLD, zepArt());
  const N = 96, rows = smoothRows([[-hx, 0.05], [-hx * 0.97, 4], [-hx * 0.86, 8.6], [-hx * 0.55, 14.6], [-hx * 0.1, 18.6], [hx * 0.25, 18.9], [hx * 0.62, 15.6], [hx * 0.9, 8], [hx * 0.98, 3.4], [hx, 0.05]], 44);
  // Cloth stretched over ribs: a shallow valley at each seam.
  const hull = loft(rows.map(([z, r]) => Array.from({ length: N }, (_, j) => { const a = (j / N) * 6.28318, q = Math.max(0.02, r) * (0.972 + 0.028 * Math.abs(Math.cos(a * 6)) ** 0.7); return [Math.sin(a) * q, Math.cos(a) * q, z] as const; })));
  const fin = () => loft(smoothRows([[8, 33, 60, 1.7], [12, 38, 61.5, 1.6], [17, 43.5, 62.5, 1.4], [21, 48, 62, 1.1], [23.2, 52, 60.5, 0.6], [24, 55.5, 57.5, 0.05]], 14).map(([y, a, b, t]) => section(a, b, Math.max(0.03, t)).map(([z, x]) => [x - 0.14 * t, y, z] as const)));
  const nacelle = (s: number) => [
    bit(lathe([[0.01, -7], [1.6, -5.8], [2.9, -2.5], [3.3, 1.5], [2.9, 4.8], [2.2, 6.2], [0.01, 6.5]], 28).rotateX(-Math.PI / 2), K.main, '#fff', [s * 21, -11, 12]), bit(new THREE.TorusGeometry(3.2, 0.32, 10, 30), K.metal, GOLD, [s * 21, -11, 10.6]), bit(new THREE.TorusGeometry(2.45, 0.4, 10, 28), K.metal, GOLD, [s * 21, -11, 6.2]), bit(cyl(2.2, 2.2, 0.4, 24), K.matte, '#17131a', [s * 21, -11, 5.9], [1.57, 0, 0]),
    bit(orb(1.1, 16), K.metal, GOLD, [s * 21, -11, 19], [0, 0, 0], [1, 1, 1.7]),
    rod([s * 20, -9.5, 9], [s * 14, -8.5, 8], 0.55, K.metal, GOLD, 12, 1.8), rod([s * 20, -9.5, 15], [s * 14, -8.5, 16], 0.55, K.metal, GOLD, 12, 1.8), rod([s * 20, -12.4, 12], [s * 5, -20, 6], 0.32, K.metal, GOLD, 10),
    ...[-3, 0, 3].map((z) => rod([s * 23.6, -11.6, 11 + z], [s * 25, -12.2, 12.4 + z], 0.42, K.metal, '#6d5a52', 10)),
  ];
  const cabin = loft(smoothRows([[-24, 0.3, 0.3, -20.6], [-23, 3, 2.5, -20.9], [-18, 5.2, 4, -21.4], [-4, 5.6, 4.2, -21.6], [8, 5.2, 4, -21.4], [15, 3.2, 2.6, -20.4], [18, 0.3, 0.3, -19.4]], 26).map(([z, rx, ry, y]) => Array.from({ length: 32 }, (_, j) => { const a = (j / 32) * 6.28318, e = (v: number) => Math.sign(v) * Math.abs(v) ** 0.62; return [e(Math.cos(a)) * rx, y + e(Math.sin(a)) * ry, z] as const; })));
  const solid = new THREE.Mesh(model(
    bit(hull, K.hull), ...[0, 1, 2, 3].map((k) => bit(fin(), K.zfin).rotateZ((k * Math.PI) / 2)), ...nacelle(-1), ...nacelle(1),
    bit(cabin, K.own, '#7a4128'), bit(rbox(10.9, 0.7, 31, 0.3), K.metal, GOLD, [0, -18.9, -3.5]), bit(rbox(11.7, 0.6, 29, 0.28), K.metal, GOLD, [0, -23.2, -4]),
    ...[-15, -4, 7].flatMap((z) => [-1, 1].map((s) => rod([s * 3.6, -18.4, z], [s * 4.4, -14.6, z], 0.4, K.metal, GOLD, 8))),
    ...[-1, 1].flatMap((s) => Array.from({ length: 5 }, (_, i) => bit(rbox(0.5, 3.6, 4.4, 0.24), K.metal, GOLD, [s * 5.45, -20.9, -15.4 + i * 5.4]))),
    bit(orb(1.5, 16), K.metal, GOLD, [0, 0, -hx], [0, 0, 0], [1, 1, 1.6]),
  ), paint);
  solid.castShadow = solid.receiveShadow = true;
  const warm = lit('#ffc66a', 2.6), panes = [part(rbox(6, 2.4, 0.6, 0.25), warm, [0, -20.6, -22.4], [-0.35, 0, 0]), part(orb(0.8, 12), lit('#ff3a2a', 4), [0, 24.6, 57]), part(orb(0.9, 12), lit('#ff3a2a', 4), [0, -26, -4])];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) panes.push(part(rbox(0.6, 2.7, 3.5, 0.24), warm, [s * 5.6, -20.9, -15.4 + i * 5.4]));
  root.add(solid, new THREE.Mesh(model(...panes), new THREE.MeshBasicMaterial({ vertexColors: true })));
  const props = [-21, 21].map((x) => { const p = spinner(8.4); p.position.set(x, -11, 19.3); root.add(p); return p; });
  return { root, paint, props, worn: (hp: number) => { fx.z = Math.max(0, 1 - hp / ZEP.hp) * 0.74; } };
}

// ---- crates ----------------------------------------------------------------
const icons: Record<PickupKind, (c: CanvasRenderingContext2D) => void> = {
  triple: (c) => { for (const [x, d] of [[72, 14], [128, 0], [184, 14]]) { c.beginPath(); c.moveTo(x - 17, 176 + d); c.lineTo(x - 17, 104 + d); c.bezierCurveTo(x - 17, 78 + d, x - 6, 62 + d, x, 54 + d); c.bezierCurveTo(x + 6, 62 + d, x + 17, 78 + d, x + 17, 104 + d); c.lineTo(x + 17, 176 + d); c.closePath(); c.fill(); } },
  rapid: (c) => { c.lineWidth = 26; c.lineCap = c.lineJoin = 'round'; for (const y of [74, 122, 170]) { c.beginPath(); c.moveTo(74, y + 30); c.lineTo(128, y - 14); c.lineTo(182, y + 30); c.stroke(); } },
  rocket: (c) => { c.beginPath(); c.moveTo(128, 36); c.bezierCurveTo(174, 78, 168, 130, 160, 170); c.lineTo(96, 170); c.bezierCurveTo(88, 130, 82, 78, 128, 36); c.fill(); c.beginPath(); c.moveTo(88, 122); c.lineTo(54, 186); c.lineTo(98, 172); c.moveTo(168, 122); c.lineTo(202, 186); c.lineTo(158, 172); c.fill(); c.beginPath(); c.moveTo(106, 180); c.lineTo(150, 180); c.lineTo(128, 224); c.fill(); },
  heal: (c) => { c.beginPath(); c.roundRect(101, 48, 54, 160, 16); c.roundRect(48, 101, 160, 54, 16); c.fill(); },
};
/** One side of a crate: a painted panel in a bright frame with bolted corners. `raise` draws the height instead. */
const crateSide = (kind: PickupKind, raise: boolean) => picture(512, 512, (c) => {
  const box = (a: number, r: number, fill: string | CanvasGradient) => { c.fillStyle = fill; c.beginPath(); c.roundRect(a, a, 256 - 2 * a, 256 - 2 * a, r); c.fill(); };
  c.scale(2, 2);
  c.fillStyle = raise ? '#b0b0b0' : '#f6e6c6'; c.fillRect(0, 0, 256, 256);
  if (raise) { box(21, 24, '#8a8a8a'); box(24, 22, '#505050'); }
  else {
    box(20, 26, '#5b3a2a'); const g = c.createLinearGradient(0, 24, 0, 232), a = new THREE.Color(PICK_COLOR[kind]);
    g.addColorStop(0, '#' + a.clone().lerp(new THREE.Color('#ffffff'), 0.2).getHexString()); g.addColorStop(0.5, PICK_COLOR[kind]); g.addColorStop(1, '#' + a.clone().multiplyScalar(0.74).getHexString()); box(25, 22, g);
  }
  for (const x of [22, 234]) for (const y of [22, 234]) { // brass corners
    c.fillStyle = raise ? '#f0f0f0' : '#d99a35'; c.beginPath(); c.roundRect(x < 99 ? -20 : 216, y < 99 ? -20 : 216, 60, 60, 14); c.fill();
    c.fillStyle = raise ? '#ffffff' : '#8a5a1c'; c.beginPath(); c.arc(x, y, 7, 0, 7); c.fill(); if (!raise) { c.fillStyle = '#ffe2a0'; c.beginPath(); c.arc(x - 1, y - 1, 4.6, 0, 7); c.fill(); }
  }
  c.translate(128, 128); c.scale(0.86, 0.86); c.translate(-128, -128);
  if (!raise) { c.shadowColor = 'rgba(40,16,30,.6)'; c.shadowBlur = 14; c.shadowOffsetY = 8; }
  c.fillStyle = c.strokeStyle = raise ? '#c8c8c8' : '#fffaf0'; icons[kind](c);
});
export function crateMaterial(kind: PickupKind) {
  const map = crateSide(kind, false), bumpMap = crateSide(kind, true);
  bumpMap.colorSpace = THREE.NoColorSpace;
  return dress(new THREE.MeshPhysicalMaterial({ map, bumpMap, bumpScale: 2.2, color: new THREE.Color(0.56, 0.56, 0.56), roughness: 0.42, clearcoat: 0.9, clearcoatRoughness: 0.2, envMapIntensity: 0.8, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.13 }), { key: 'crate', clouds: false });
}
export const crateBox = () => new RoundedBoxGeometry(13, 13, 13, 4, 1.7);
const balloons = new Map<string, THREE.BufferGeometry>();
/** The balloon wears the colour of what it carries. Each kind is built once. */
export function balloon(kind?: PickupKind) {
  const key = kind ?? '', old = balloons.get(key);
  if (old) return old;
  const a = tone(kind ? PICK_COLOR[kind] : '#ff6a48'), b = tone('#fff1da'), gold = tone('#e3b04f'), N = 72;
  const skin = part(loft(smoothRows([[14.6, 1.5], [16, 2.6], [19, 5], [24.6, 8.8], [30, 9.7], [34.4, 8], [37.4, 4.6], [38.6, 1.6], [38.8, 0.05]], 28).map(([y, r]) => Array.from({ length: N }, (_, j) => { const t = (j / N) * 6.28318, q = Math.max(0.03, r) * (0.94 + 0.06 * Math.abs(Math.sin(t * 6)) ** 0.7); return [Math.cos(t) * q, y, Math.sin(t) * q] as const; }))), '#ffffff');
  const p = skin.attributes.position, col = skin.attributes.color, sum = (i: number, c: number) => p.array[i * 3 + c] + p.array[i * 3 + 3 + c] + p.array[i * 3 + 6 + c];
  for (let i = 0; i < p.count; i += 3) { // whole triangles get one colour, so stripes have clean edges
    const y = sum(i, 1) / 3, c = y < 16 || y > 38.3 ? gold : Math.floor((Math.atan2(sum(i, 2), sum(i, 0)) / 6.28318 + 1) * 12) % 2 ? a : b;
    for (let k = 0; k < 3; k++) col.setXYZ(i + k, c.r, c.g, c.b);
  }
  const rope = (x: number, z: number) => { const g = rod([x * 4.9, 6.2, z * 4.9], [x * 1.2, 14.6, z * 1.2], 0.17, 0, '#8a6a4a', 6); g.deleteAttribute('kind'); return g; };
  const geo = model(
    skin, part(new THREE.TorusGeometry(1.9, 0.34, 8, 24), () => gold, [0, 14.6, 0], [1.57, 0, 0]), part(orb(0.7, 10), () => gold, [0, 38.9, 0]),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([x, z]) => [rope(x, z), part(new THREE.TorusGeometry(0.6, 0.2, 6, 12), () => gold, [x * 4.9, 6.7, z * 4.9])]));
  balloons.set(key, geo);
  return geo;
}
