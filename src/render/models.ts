// Smooth models. The cast is the same as in low poly: planes
// with their pilots, the airship, balloons with crates, the village.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ZEP } from '../sim/config';
import type { PickupKind } from '../sim/sim';
import { noise } from './noise';
import { PICK_COLOR } from './colors';
import { type Paint, type V3, dress, lathe, lin, model, part, picture, thin } from './kit';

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
// Houses, castle, church, windmill and ruins live in their own file.
export { type Built, buildings, sails } from './village';

// ---- clouds ----------------------------------------------------------------

// ---- aircraft --------------------------------------------------------------
export interface Coat { main: string; light: string; dark: string }
export const COATS: Coat[] = [
  { main: '#cf2e16', light: '#f6ead2', dark: '#5c1018' }, { main: '#2459c6', light: '#eef3fa', dark: '#0f2658' }, { main: '#6d3fc0', light: '#f0cf82', dark: '#2c1760' }, { main: '#1398b4', light: '#eef8f8', dark: '#083a50' },
  { main: '#bcc3ce', light: '#ffffff', dark: '#2f3a52' }, { main: '#f0b312', light: '#fff3cc', dark: '#231b18' }, { main: '#26305a', light: '#f0604a', dark: '#0f1226' }, { main: '#d8488a', light: '#fdf0ea', dark: '#6e1a44' },
];
export const NUMBER = [7, 2, 3, 4, 9, 5, 6, 8];
/** Paint reflects only part of the light, so that white does not burn out. */
const tone = (hex: string) => { const c = lin(hex); return c.multiplyScalar(1 / (1 + 0.95 * (c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722))); };

/** What a piece is made of. The shader paints each kind, pixel by pixel. */
const K = { own: 0, metal: 1, matte: 2, main: 3, light: 4, dark: 5, top: 6, low: 7, tail: 8, fin: 9, body: 10, bot: 11, scarf: 12, nose: 13, cowl: 14, spat: 15, hull: 20, zfin: 21 };
const UP = { s: 18, c: 9.8, z: -4.6, y: 7.7, rise: 0.03 }, LOW = { s: 14.6, c: 7.8, z: -2.8, y: -1.7, rise: 0.07 }, TAIL = { s: 7.8, c: 5.8, z: 12.7, y: 2.5, rise: 0.02 };
const CREST = { z: -8, side: 24.3 }; // medallions on the airship: on top and on both flanks
const f1 = (v: number) => v.toFixed(3);

const PAINT_HEAD = /* glsl */ `
  varying vec3 vP,vNo,vTx; varying float vK;
  uniform vec3 uMain,uLight,uDark,uBot,uScarf,uFx; uniform float uStyle; uniform sampler2D uFace;
  float under(float d,float w){ return 1.-smoothstep(-w,w,d); }
  float band(float d,float a,float b,float w){ return under(abs(d-(a+b)*.5)-(b-a)*.5,w); }
  float hair(float d,float half1,float w){ return under(abs(d)-half1,w)*min(1.,half1*2./w); }
  float tri(float x){ return abs(fract(x)-.5)*2.; }
  // s: half span, c: chord, q: place along the chord, t: distance to the tip.
  vec3 wing(vec3 p,vec3 w,float s,float c,float z,inout float slope){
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
    // Ribs under tight cloth, ailerons, seams.
    float rib=1.-smoothstep(.12,.5,w.x), a=p.x/2.05;
    slope=cos(a*6.2832)*.075*rib*step(1.,t); col*=1.-.07*smoothstep(.86,1.,tri(a+.5))*rib;
    float ail=band(t,2.2,s*.28,wx); col*=1.-.55*max(hair(q-c*.24,.07,wz)*ail,max(hair(t-2.2,.07,wx),hair(t-s*.28,.07,wx))*step(c*.24,q));
    // Rivets along the spars, paint worn off the leading edge.
    float near1=1.-smoothstep(.09,.32,w.x), dots=min(length(vec2((fract(p.x/.7)-.5)*.7,q+c*.27)),length(vec2((fract(p.x/.7)-.5)*.7,q-c*.17)));
    col*=1.-.4*under(dots-.1,wx)*near1;
    float chip=smoothstep(.7,.78,vn(p.xz*vec2(1.3,2.7)+uStyle*9.))*under(q+c*.5-.08-.4*vn(p.xz*2.3),wz); col=mix(col,vec3(.3,.31,.33),chip*.55);
    return col;
  }
  // The emblem (half1 0) or the number (half1 1) around l=0. gx, gy: how l changes from pixel to pixel.
  vec2 stamp(vec2 l,vec2 size,float half1,vec2 gx,vec2 gy){ vec2 e=l/size; if(abs(e.x)>.48||abs(e.y)>.48) return vec2(0.); vec2 k=vec2(.5,1.)/size;
    return textureGrad(uFace,vec2((e.x+.5+half1)*.5,e.y+.5),gx*k,gy*k).rg; }`;
const PAINT = /* glsl */ `
  vec3 c=diffuseColor.rgb, fw=fwidth(vP); float slope=0., rough1=.4, metal1=0., coat1=1., kd=floor(vK+.5); float burn=0.; bool bee=uStyle>4.5&&uStyle<5.5;
  vec2 pl=uStyle<0.?vec2(atan(vP.x,vP.y)*18.,vP.z):kd>8.5&&kd<9.5?vP.zy:vP.xz, gx=dFdx(pl), gy=dFdy(pl);
  vec3 mark=bee?uDark:uLight; // the colour of stripes on tail and body
  if(kd<.5){}
  else if(kd<1.5){ rough1=.34; metal1=.8; coat1=.2; }
  else if(kd<2.5){ rough1=.82; coat1=.06; }
  else if(kd<3.5) c=uMain; else if(kd<4.5) c=uLight; else if(kd<5.5) c=uDark;
  else if(kd<6.5){ c=wing(vP,fw,${f1(UP.s)},${f1(UP.c)},${f1(UP.z)},slope);
    if(vNo.y>0.){ float u=abs(vP.x), q=vP.z-(${f1(UP.z)}), wx=fw.x*.7+.004, wd=max(fw.x,fw.z)*.7+.004; bool pale=uStyle<.5||uStyle>6.5||(uStyle>2.5&&uStyle<3.5), steel=uStyle>3.5&&uStyle<4.5;
      vec3 em=pale||bee?uDark:uLight, no=bee||steel?uDark:uLight, rim=bee||steel?uLight:uDark;
      // The middle: a broad band, or a pair of fine lines, with the pilot's emblem.
      if(pale||steel){ c=mix(c,(steel?uDark:uLight)*(1.-.25*hair(q+${f1(UP.c * 0.27)},.05,fw.z)),under(u-3.7,wx)); c=mix(c,steel?uLight:uDark,band(u,3.95,4.25,wx)); }
      else { c=mix(c,mark,band(u,3.9,4.2,wx)); c=mix(c,mark,band(u,4.5,4.62,wx)*.9); }
      vec2 e=stamp(vec2(vP.x,-q+.25),vec2(6.6,8.2),0.,gx,gy); c=mix(c,em,smoothstep(.4,.6,e.r));
      vec2 d=stamp(vec2(u*sign(vP.x)-sign(vP.x)*8.6,-q+.25),vec2(8.2,7.),1.,gx,gy); c=mix(c,rim,smoothstep(.4,.6,d.g)); c=mix(c,no,smoothstep(.4,.6,d.r));
      float cap=length(vec2(vP.x-5.25,q+3.1)); c=mix(c,uDark*.6,under(cap-.5,wd)); float inc=under(cap-.38,wd); c=mix(c,vec3(.34),inc); metal1=inc*.8; }
    else c*=mix(.62,1.,smoothstep(2.,8.,abs(vP.x))); }
  else if(kd<7.5){ c=wing(vP,fw,${f1(LOW.s)},${f1(LOW.c)},${f1(LOW.z)},slope); c*=mix(.5,1.,smoothstep(2.6,6.5,abs(vP.x))); }
  else if(kd<8.5){ float u=${f1(TAIL.s)}-abs(vP.x), q=vP.z-${f1(TAIL.z)}; c=mix(uMain,mark,max(under(u-2.2,fw.x),band(u,2.9,3.3,fw.x))); c*=1.-.55*hair(q-.6,.07,fw.z); c*=mix(.6,1.,smoothstep(.6,2.6,abs(vP.x))); }
  else if(kd<9.5){ float y=vP.y-(vP.z-13.)*.12; c=mix(uMain,mark,max(under(7.1-y,fw.y),band(y,6.1,6.6,fw.y))); c=mix(c,uDark,band(y,5.55,5.8,fw.y)*.8); c=mix(c,bee?uDark:uLight,smoothstep(.4,.6,stamp(vec2(vP.z-12.1,vP.y-4.1),vec2(2.9,2.9),0.,gx,gy).r)); c*=1.-.6*hair(vP.z-13.5,.08,fw.z); }
  else if(kd<10.5){
    float y=vP.y-1.1-max(0.,vP.z-3.)*.085, wy=fw.y+.004, wz=fw.z+.004, n=(vP.z+5.)/20.;
    c=mix(uMain,uDark,under(y+1.9-n*1.2,wy)); c=mix(c,mark,under(abs(y+.35-n*.7)-(1.15-n),wy));
    c=mix(c,mark,under(abs(vP.x)-(.75-n*.3),fw.x+.004)*step(0.,vNo.y)*step(2.4,y+n*2.));
    c=mix(c,mark,under(13.3-vP.z,wz)); c=mix(c,uDark,band(vP.z,12.7,13.1,wz));
    c*=1.-.45*max(hair(vP.z+1.2,.06,wz),max(hair(vP.z-8.2,.06,wz),hair(vP.z+3.9,.06,wz)));
    c*=mix(.68,1.,smoothstep(-.5,2.6,vP.z))*mix(.72,1.,smoothstep(-3.4,-.6,vP.y-1.));
    c*=1.-.5*smoothstep(1.3,.2,abs(vP.y+.9+vP.z*.04))*smoothstep(-3.6,-2.,vP.z)*smoothstep(9.,-1.,vP.z)*(.55+.45*vn(vec2(vP.z*.5,vP.y*4.))); }
  else if(kd<11.5){ float seam=max(hair(abs(vP.x)-.42,.045,fw.x+.004)*step(.9,vP.y),hair(vP.y-1.25,.045,fw.y+.004)*step(.5,vP.z)); c=uBot*(.82+.36*vn(vP.xz*2.3+vP.y*1.7))*(1.-.6*seam); rough1=.5; coat1=.22; }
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
    float ax=pl.x, top1=step(abs(ax),12.), wm=length(fw)*.6+.01; vec2 l=top1>.5?vec2(ax,${f1(CREST.z)}-z):vec2(z-(${f1(CREST.z)}),${f1(CREST.side)}-abs(ax)); float d=length(l);
    c=mix(c,uScarf,under(d-10.6,wm)); c=mix(c,uDark,under(d-9.9,wm)); c=mix(c,uScarf,band(d,9.1,9.35,wm));
    c=mix(c,uScarf*1.15,smoothstep(.4,.6,stamp(l,vec2(16.6),0.,top1>.5?gx:gx.yx,top1>.5?gy:gy.yx).r));
    c*=mix(.6,1.,smoothstep(-19.,-6.,vP.y)); }
  else { float r=max(abs(vP.x),abs(vP.y)), wr=max(fw.x,fw.y)*.7+.01; c=mix(uMain,uLight,under(19.8-r,wr)); c=mix(c,uScarf,band(r,19.,19.8,wr)); c=mix(c,uLight,band(r,16.6,17.4,wr)); c*=1.-.5*hair(vP.z-52.,.14,fw.z+.01); }
  if(kd>2.5&&kd<16.&&(kd<10.5||kd>12.5)) c*=.9+.12*vn(vP.xz*.55+vP.y*.5)+.08*vn(vP.xz*2.3+vP.y*1.9); // sun and weather
  if(uFx.z>.01){ float lo=1.-uFx.z*.62; vec2 sp=vP.xz*(uStyle<0.?.1:.15)+vP.y*.2+uStyle*7.; burn=smoothstep(lo,lo+.26,fbm(sp)+.12*(vn(sp*5.)-.5)+.1*smoothstep(6.,-8.,vP.z)); float b=burn; c=mix(c,vec3(.03,.024,.022),b*.85); coat1*=1.-b*.9; rough1=mix(rough1,.9,b); }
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
    after('emissivemap_fragment', `float rim1=1.-abs(dot(normal,normalize(vViewPosition))), hit1=uStyle<0.?emissive.r:uFx.x;
      totalEmissiveRadiance=(uStyle<0.?vec3(0.):diffuseColor.rgb*emissive*2.)+hit1*(diffuseColor.rgb*.9+vec3(1.,.55,.28)*(.06+.8*rim1*rim1))
        +uFx.y*vec3(.12,.6,1.)*(.015+1.1*rim1*rim1*rim1+.22*smoothstep(.93,1.,sin(vP.z*.3-uTime*8.)))
        +vec3(.9,.2,.03)*smoothstep(.7,.9,uFx.z)*smoothstep(.12,.4,burn)*smoothstep(.75,.4,burn)*(.6+.4*sin(uTime*11.+vP.x*1.3+vP.z));`);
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

type Ctx = CanvasRenderingContext2D;
/** Emblems on a 512 square, nose up. `ink` paints the current path, `cut` takes it away again. */
const EMBLEMS: ((c: Ctx, ink: () => void, cut: () => void) => void)[] = (() => {
  const both = (c: Ctx, f: () => void) => { for (const s of [-1, 1]) { c.save(); c.translate(256, 0); c.scale(s, 1); f(); c.restore(); } };
  /** One feather from (x, y), turned by `a`; 0 points forward. */
  const plume = (c: Ctx, x: number, y: number, a: number, len: number, w: number, ink: () => void) => { c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(-w * 0.32, 0); c.bezierCurveTo(-w * 0.6, -len * 0.5, -w * 0.55, -len * 0.86, w * 0.12, -len); c.bezierCurveTo(w * 0.62, -len * 0.8, w * 0.55, -len * 0.4, w * 0.32, 0); c.closePath(); ink(); c.restore(); };
  const line = (c: Ctx, p: number[]) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); };
  const bolt = (c: Ctx) => line(c, [270, 24, 178, 286, 240, 286, 196, 490, 340, 212, 276, 212, 340, 24]);
  return [
    (c, ink) => { both(c, () => { for (let i = 0; i < 3; i++) plume(c, 74 - i * 8, 190 + i * 62, 1.2 + i * 0.12, 176 - i * 36, 62, ink); }); bolt(c); ink(); }, // winged bolt
    (c, ink) => { both(c, () => { c.beginPath(); c.moveTo(0, 42); c.bezierCurveTo(26, 52, 32, 84, 36, 116); c.bezierCurveTo(118, 118, 196, 196, 214, 396); c.bezierCurveTo(168, 306, 112, 268, 48, 276); c.lineTo(30, 356); c.lineTo(78, 458); c.lineTo(34, 442); c.lineTo(0, 474); c.closePath(); ink(); }); }, // stooping falcon
    (c, ink, cut) => { both(c, () => { plume(c, -112, 440, 0.6, 440, 104, ink); }); both(c, () => { c.lineWidth = 9; line(c, [-112, 440, 128, 96, 134, 100, -104, 446]); cut(); for (const t of [0.35, 0.52, 0.69]) { const x = -112 + 240 * t, y = 440 - 344 * t; line(c, [x, y, x + 58, y - 8, x + 56, y - 22]); cut(); } }); }, // crossed raven feathers
    (c, ink) => { both(c, () => { for (let i = 0; i < 6; i++) plume(c, 34, 176 + i * 15, 0.72 + i * 0.36, 206 - i * 13, 44, ink); for (let i = 0; i < 3; i++) plume(c, 0, 330, 3.14 - i * 0.3, 140, 40, ink); }); c.beginPath(); c.ellipse(256, 250, 46, 118, 0, 0, 7); ink(); c.beginPath(); c.moveTo(232, 160); c.bezierCurveTo(214, 84, 250, 48, 292, 62); c.lineTo(338, 92); c.lineTo(290, 100); c.bezierCurveTo(280, 120, 284, 140, 284, 162); c.closePath(); ink(); }, // heraldic eagle
    (c, ink, cut) => { c.beginPath(); c.moveTo(256, 44); c.bezierCurveTo(286, 142, 446, 200, 432, 306); c.bezierCurveTo(420, 384, 322, 392, 280, 332); c.quadraticCurveTo(284, 420, 336, 468); c.lineTo(176, 468); c.quadraticCurveTo(228, 420, 232, 332); c.bezierCurveTo(190, 392, 92, 384, 80, 306); c.bezierCurveTo(66, 200, 226, 142, 256, 44); ink(); line(c, [256, 164, 336, 268, 312, 292, 256, 218, 200, 292, 176, 268]); cut(); }, // spade
    (c, ink) => { for (const [x, k] of [[132, 0.86], [256, 1], [380, 0.86]]) { c.beginPath(); c.moveTo(x + 44, 256 - 210 * k); c.bezierCurveTo(x + 46, 200, x + 10, 330, x - 52, 256 + 212 * k); c.bezierCurveTo(x - 44, 300, x - 26, 160, x + 44, 256 - 210 * k); ink(); } }, // hawk's claw marks
    (c, ink, cut) => { line(c, [256, 34, 420, 256, 256, 478, 92, 256]); ink(); line(c, [256, 78, 388, 256, 256, 434, 124, 256]); cut(); line(c, [256, 112, 284, 222, 362, 256, 284, 290, 256, 400, 228, 290, 150, 256, 228, 222]); ink(); }, // four-point star in a lozenge
    (c, ink) => { both(c, () => { c.beginPath(); c.moveTo(0, 62); c.bezierCurveTo(22, 70, 30, 96, 34, 124); c.bezierCurveTo(110, 116, 180, 156, 222, 250); c.bezierCurveTo(160, 206, 104, 200, 44, 226); c.bezierCurveTo(40, 280, 56, 340, 108, 468); c.bezierCurveTo(56, 420, 22, 372, 0, 322); c.closePath(); ink(); }); }, // swallow
    (c, ink, cut) => { both(c, () => { for (let i = 0; i < 6; i++) plume(c, 46 + i * 3, 214 + i * 34, 1.12 + i * 0.17, 190 - i * 22, 40, ink); }); line(c, [256, 30, 292, 214, 372, 256, 292, 298, 256, 482, 220, 298, 140, 256, 220, 214]); ink(); c.beginPath(); c.arc(256, 256, 30, 0, 7); cut(); c.beginPath(); c.arc(256, 256, 16, 0, 7); ink(); }, // the airship's winged star
  ];
})();
/** Squadron digits as strokes with cut corners, on a field 1 wide and 2 high. */
const DIGIT: Record<number, number[][]> = {
  2: [[0, 0.5, 0, 0.25, 0.25, 0, 0.75, 0, 1, 0.25, 1, 0.75, 0, 1.75, 0, 2, 1.05, 2]], 3: [[0, 0.4, 0, 0.25, 0.25, 0, 0.75, 0, 1, 0.25, 1, 0.75, 0.78, 0.98, 1, 1.2, 1, 1.75, 0.75, 2, 0.25, 2, 0, 1.75, 0, 1.6], [0.78, 0.98, 0.35, 0.98]], 4: [[0.75, 2.12, 0.75, 0, 0, 1.2, 0, 1.5, 1.15, 1.5]],
  5: [[1, 0, 0, 0, 0, 0.85, 0.75, 0.85, 1, 1.1, 1, 1.75, 0.75, 2, 0.25, 2, 0, 1.75, 0, 1.6]], 6: [[1, 0.4, 1, 0.25, 0.75, 0, 0.25, 0, 0, 0.25, 0, 1.75, 0.25, 2, 0.75, 2, 1, 1.75, 1, 1.15, 0.75, 0.9, 0, 0.9]], 7: [[0, 0.3, 0, 0, 1, 0, 1, 0.3, 0.4, 1.2, 0.4, 2.12]],
  8: [[0.25, 0, 0.75, 0, 1, 0.25, 1, 0.72, 0.75, 0.96, 1, 1.2, 1, 1.75, 0.75, 2, 0.25, 2, 0, 1.75, 0, 1.2, 0.25, 0.96, 0, 0.72, 0, 0.25, 0.25, 0, 0.5, 0], [0.25, 0.96, 0.75, 0.96]], 9: [[0, 1.6, 0, 1.75, 0.25, 2, 0.75, 2, 1, 1.75, 1, 0.25, 0.75, 0, 0.25, 0, 0, 0.25, 0, 0.85, 0.25, 1.1, 1, 1.1]],
};
/** Left half: the pilot's emblem. Right half: the number. Red is the shape, green also has its outline. */
function markings(k: number, digit?: number) {
  const t = picture(1024, 512, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 512); c.lineJoin = 'round';
    c.save(); c.translate(26, 26); c.scale(0.9, 0.9);
    EMBLEMS[k](c, () => { c.strokeStyle = '#0f0'; c.lineWidth = 18; c.stroke(); }, () => {});
    EMBLEMS[k](c, () => { c.fillStyle = '#ff0'; c.fill(); }, () => { c.fillStyle = '#000'; c.fill(); });
    c.restore();
    if (digit === undefined) return;
    c.lineJoin = 'miter'; c.miterLimit = 3;
    for (const [w, ink] of [[104, '#0f0'], [72, '#ff0']] as const) for (const p of DIGIT[digit]) { c.lineWidth = w; c.strokeStyle = ink; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(768 - 98 + p[i] * 196, 256 - 158 + p[i + 1] * 158); c.stroke(); }
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

const propTexture = () => picture(512, 512, (c) => {
  c.translate(256, 256);
  const g = c.createRadialGradient(0, 0, 30, 0, 0, 250); g.addColorStop(0, 'rgba(40,30,30,.34)'); g.addColorStop(0.7, 'rgba(70,58,54,.10)'); g.addColorStop(1, 'rgba(255,240,210,.05)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 250, 0, 7); c.fill();
  for (let k = 0; k < 2; k++) for (let i = 0; i < 30; i++) { // blades that smear behind their turn
    c.save(); c.rotate(k * Math.PI - i * 0.035); c.globalAlpha = 0.21 * (1 - i / 30) ** 1.6;
    c.fillStyle = '#33241f'; c.beginPath(); c.moveTo(0, -12); c.bezierCurveTo(90, -30, 180, -26, 214, -17); c.lineTo(214, 17); c.bezierCurveTo(180, 26, 90, 30, 0, 12); c.fill();
    c.fillStyle = i < 7 ? '#e8c04a' : '#3a2c26'; c.beginPath(); c.moveTo(214, -17); c.quadraticCurveTo(250, -12, 250, 0); c.quadraticCurveTo(250, 12, 214, 17); c.fill(); c.restore();
  }
  c.strokeStyle = 'rgba(255,214,90,.045)'; c.lineWidth = 22; c.beginPath(); c.arc(0, 0, 233, 0, 7); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 248, 0, 7); c.stroke();
});
let disc: THREE.MeshBasicMaterial | undefined;
export const spinner = (r: number) => new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), (disc ??= new THREE.MeshBasicMaterial({ map: propTexture(), transparent: true, side: THREE.DoubleSide, depthWrite: false })));

const NECK: V3 = [0, 5.75, 5]; // the head turns here
/** The pilot's head: a leather flying helmet, goggles, a bit of face. */
function headShape() {
  const SKIN = '#d6a07c', STRAP = '#241a16', BRASS = '#b99a5c';
  const skull = loft(smoothRows([[0.1, 1, 1.05, 0.18], [0.6, 1.2, 1.4, 0.14], [1.2, 1.5, 1.72, 0.05], [1.9, 1.64, 1.9, 0], [2.6, 1.48, 1.72, 0.05], [3.12, 1.02, 1.2, 0.1], [3.4, 0.46, 0.55, 0.1], [3.46, 0.02, 0.02, 0.1]], 15).map(([y, rx, rz, z]) => Array.from({ length: 24 }, (_, j) => { const a = (j / 24) * 6.28318; return [Math.cos(a) * rx, y, z + Math.sin(a) * rz] as const; })));
  return model(
    bit(skull, K.bot), bit(cyl(0.82, 0.95, 1.4, 16), K.matte, SKIN, [0, 0, 0.1]),
    bit(orb(1, 18), K.matte, SKIN, [0, 1.25, -0.98], [0, 0, 0], [1.08, 1.2, 1]), bit(orb(1, 12), K.matte, SKIN, [0, 0.5, -1.2], [0, 0, 0], [0.62, 0.42, 0.62]), bit(orb(1, 10), K.matte, SKIN, [0, 1.15, -2], [0.25, 0, 0], [0.19, 0.36, 0.28]),
    bit(new THREE.TorusGeometry(1.12, 0.15, 8, 26), K.matte, STRAP, [0, 1.28, -1.42], [0, 0, 0], [1, 1.12, 1]),
    ...[-1, 1].flatMap((s) => [bit(new THREE.TorusGeometry(0.5, 0.14, 8, 18), K.metal, BRASS, [s * 0.6, 1.72, -1.92], [0, s * -0.3, 0]), bit(orb(0.5, 12), K.own, '#101c22', [s * 0.6, 1.72, -1.9], [0, s * -0.3, 0], [1, 1, 0.3]),
      bit(orb(1, 14), K.matte, STRAP, [s * 1.46, 1.15, 0.05], [0, 0, s * 0.08], [0.3, 0.82, 0.72]), bit(orb(1, 10), K.metal, BRASS, [s * 1.74, 1.2, 0.05], [0, 0, 0], [0.1, 0.24, 0.24]), rod([s * 1.38, 0.55, -0.15], [s * 0.42, 0.06, -1.4], 0.1, K.matte, STRAP, 6)]),
    bit(new THREE.TorusGeometry(1.64, 0.13, 6, 28), K.matte, STRAP, [0, 1.95, 0], [1.5, 0, 0], [1, 1.16, 1.9]), bit(rbox(0.4, 0.3, 0.14, 0.06), K.metal, '#6f6252', [0, 2.08, 1.98], [-0.1, 0, 0]));
}
/** A fluffy collar: a ring with an uneven surface. */
function collar() {
  const g = new THREE.TorusGeometry(1.32, 0.56, 8, 24), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.045 * Math.sin(x * 9 + z * 7) * Math.sin(y * 9 - z * 5); p.setXYZ(i, x * k, y * k, z * (1 + (k - 1) * 3)); }
  g.computeVertexNormals();
  return g;
}
/** One shape for all planes; only the paint differs. */
function planeShape() {
  const STEEL = '#c9ced8', IRON = '#4a4d57', RUBBER = '#22232a', HIDE = '#4a2c1e', JACKET = '#4d3020', yUp = (x: number) => UP.y + Math.abs(x) * UP.rise, yLow = (x: number) => LOW.y + Math.abs(x) * LOW.rise;
  const hull = smoothRows([[-6.4, 3.7, 3.7, 1], [-3, 4.1, 4.05, 1], [1, 3.95, 4, 1.05], [5, 3.3, 3.55, 1.2], [9, 2.25, 2.7, 1.5], [13, 1.15, 1.7, 1.95], [15.7, 0.34, 0.7, 2.3], [16.2, 0.02, 0.04, 2.35]], 20);
  const body = loft(hull.map(([z, rx, ry, y]) => Array.from({ length: 32 }, (_, j) => { const a = (j / 32) * 6.28318, e = (v: number) => Math.sign(v) * Math.abs(v) ** 0.88; return [e(Math.cos(a)) * rx, y + e(Math.sin(a)) * ry, z] as const; })));
  const fin = loft(smoothRows([[1.6, 9, 15.4, 1], [3.4, 9.9, 16.2, 0.95], [5.4, 11.1, 16.9, 0.85], [7.2, 12.2, 17, 0.7], [8.4, 13.2, 16.7, 0.45], [8.95, 14.3, 15.9, 0.12], [9, 15, 15.2, 0.02]], 16).map(([y, a, b, t]) => section(a, b, Math.max(0.02, t)).map(([z, x]) => [x - 0.12 * t, y, z] as const)));
  const cowl = lathe([[3.95, 4.2], [4.4, 5], [4.62, 7], [4.5, 9.1], [4.1, 10], [3.6, 10], [3.36, 9.2], [3.3, 7]], 44).rotateX(-Math.PI / 2);
  const pot = new THREE.LatheGeometry([[0.62, -1.3], [0.62, -0.9], [0.92, -0.8], [0.66, -0.6], [0.92, -0.4], [0.66, -0.2], [0.92, 0], [0.66, 0.2], [0.88, 0.4], [0.6, 0.7], [0.45, 1.15], [0.01, 1.2]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const parts = [
    bit(body, K.body), bit(fin, K.fin), bit(plank(UP, 1.35), K.top), bit(plank(LOW, 1.15), K.low), bit(plank(TAIL, 0.75, 0.55), K.tail),
    bit(cowl, K.cowl), bit(cyl(3.5, 3.5, 0.4, 28), K.matte, '#15151b', [0, 1, -7.2], [1.57, 0, 0]),
    bit(orb(1.7, 12), K.metal, '#8d929e', [0, 1, -8.6], [0, 0, 0], [1, 1, 1.1]),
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
      bit(new THREE.TorusGeometry(1.35, 0.62, 10, 20), K.matte, RUBBER, [s * 4.7, -5.9, -5], [0, 1.57, 0]), bit(cyl(0.95, 0.95, 0.7, 16), K.metal, STEEL, [s * 4.7, -5.9, -5], [0, 0, 1.57]),
      bit(lathe([[0.01, -3.7], [0.5, -2.4], [1.02, -0.4], [1.12, 0.9], [0.75, 2], [0.01, 2.5]], 20).rotateX(-Math.PI / 2), K.spat, '#fff', [s * 4.7, -5.1, -4.9], [0.1, 0, 0], [1, 1.35, 1]),
    ]),
    rod([-4.4, -5.8, -5], [4.4, -5.8, -5], 0.22, K.metal, IRON, 8), rod([0, 1.4, 13.6], [0, 0.3, 14.7], 0.22, K.metal, IRON, 8), bit(orb(0.62, 12), K.matte, RUBBER, [0, 0.1, 14.8], [0, 0, 0], [0.6, 1, 1]),
    // Cockpit: dark well, leather rim, windshield frame, head rest.
    bit(orb(2.4, 12), K.matte, '#120f16', [0, 4.3, 4.7], [0.06, 0, 0], [1, 0.42, 1.3]), bit(new THREE.TorusGeometry(2.45, 0.42, 8, 26), K.matte, HIDE, [0, 4.68, 4.7], [1.64, 0, 0], [1, 1.28, 1]),
    bit(orb(1, 14), K.body, '#fff', [0, 4.2, 9.6], [-0.09, 0, 0], [1.35, 1.35, 3.7]),
    bit(new THREE.TorusGeometry(2.3, 0.14, 8, 22, Math.PI), K.metal, STEEL, [0, 4.7, 0.9], [0.35, 0, 0], [1, 1.05, 1]),
    // The pilot's shoulders in a leather jacket with a fur collar, arms on the stick.
    bit(orb(1, 14), K.matte, JACKET, [0, 4.6, 5.1], [0, 0, 0], [2.3, 1.45, 1.35]), bit(collar(), K.matte, '#3f2f24', [0, 5.6, 5.1], [1.45, 0, 0], [1, 1, 0.9]), bit(new THREE.TorusGeometry(1, 0.26, 8, 20), K.scarf, '#fff', [0, 6, 5.1], [1.5, 0, 0]),
    ...[-1, 1].flatMap((s) => [bit(orb(1, 12), K.matte, JACKET, [s * 1.75, 4.75, 5], [0, 0, 0], [0.9, 0.95, 1]), rod([s * 2, 4.6, 4.8], [s * 1.5, 4.2, 2.6], 0.55, K.matte, JACKET, 10)]),
  ];
  return model(...parts);
}
const once = <T>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };
const lit = (hex: string, k: number): Paint => () => lin(hex).multiplyScalar(k);
const shape = once(planeShape), shapeLight = once(() => thin(shape(), 0.7));
const bulbs = once(() => model(part(orb(0.3, 10), lit('#fff1d0', 3), [0, 2.35, 16.2]), ...[-1, 1].map((s) => part(orb(0.42, 12), lit(s < 0 ? '#ff4a3a' : '#5dff8a', 3.2), [s * 17.9, UP.y + 0.7, -3.8]))));
const headOnce = once(headShape), headLight = once(() => thin(headOnce(), 0.5));
const screen = once(() => new THREE.CylinderGeometry(2.2, 2.9, 2.6, 24, 1, true, Math.PI * 0.52, Math.PI * 0.96).rotateX(0.62).translate(0, 5.7, 1.5));
const glassy = once(() => dress(new THREE.MeshPhysicalMaterial({ color: '#cfeaff', roughness: 0.05, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.1 }), { key: 'glass', clouds: false }));

export interface Craft {
  root: THREE.Group; tilt: THREE.Group; prop: THREE.Object3D; head: THREE.Object3D; paint: THREE.MeshPhysicalMaterial; scarf: THREE.Mesh; lamps: THREE.MeshBasicMaterial;
  /** Call every frame before `paint.emissive` takes the light of explosions. Shows a fresh hit (0-1), the shield (0-1) and how much health is left (0-100). */
  mood(hit: number, shield: number, hp: number): void;
  /** Simpler shapes for slow computers. */
  light(on: boolean): void;
}
export function craft(i: number): Craft {
  const k = i % COATS.length, l = COATS[k], root = new THREE.Group(), tilt = new THREE.Group(), cloth = l.light;
  const { mat: paint, fx } = lacquer(k, l.main, l.light, l.dark, i ? '#4a3024' : '#a8683a', cloth, markings(k, NUMBER[k]));
  const ship = new THREE.Mesh(shape(), paint);
  ship.castShadow = ship.receiveShadow = true;
  const head = new THREE.Mesh(headOnce(), paint); head.position.set(...NECK); head.castShadow = head.receiveShadow = true;
  const lamps = new THREE.MeshBasicMaterial({ vertexColors: true }), glow = new THREE.Mesh(bulbs(), lamps), glass = new THREE.Mesh(screen(), glassy());
  const prop = spinner(9.6); prop.position.set(0, 1, -11.4);
  const map = picture(64, 256, (c) => { c.fillStyle = cloth; c.fillRect(0, 0, 64, 256); c.fillStyle = l.main; for (const y of [206, 234]) c.fillRect(0, y, 64, 16); c.fillStyle = 'rgba(0,0,0,.07)'; for (let y = 0; y < 256; y += 6) c.fillRect(0, y, 64, 2); });
  const scarf = new THREE.Mesh(new THREE.PlaneGeometry(2, 10, 2, 14).rotateX(-Math.PI / 2).translate(0, 0, 5), dress(new THREE.MeshStandardMaterial({ map, color: new THREE.Color(0.6, 0.6, 0.6), roughness: 0.85, side: THREE.DoubleSide }), { key: 'scarf', clouds: false }));
  scarf.position.set(0, 5.85, 6.1); scarf.castShadow = true; scarf.frustumCulled = false;
  tilt.rotation.order = 'YXZ';
  tilt.add(ship, head, glow, glass, prop, scarf);
  root.add(tilt);
  return { root, tilt, prop, head, paint, scarf, lamps, light: (on) => { ship.geometry = on ? shapeLight() : shape(); head.geometry = on ? headLight() : headOnce(); }, mood: (hit, guard, hp) => { paint.emissive.setScalar(0); fx.set(hit, guard, Math.min(1, Math.max(0, 1 - hp / 90))); } };
}
/** The scarf is a strip of cloth in the wind. */
export function wave(scarf: THREE.Mesh, time: number, bend: number) {
  const p = scarf.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), k = z / 10, side = (i % 3) - 1;
    p.setX(i, side * (0.3 + k * 0.14) + Math.sin(time * 9 - z * 0.55) * k * 1.2 + bend * k * k * 6);
    p.setY(i, Math.sin(time * 13 - z * 0.75 + side * 0.6) * k * 1.5 + side * Math.sin(time * 7 - z * 0.4) * k * 0.35 + k * 0.9);
  }
  p.needsUpdate = true;
  scarf.geometry.computeVertexNormals();
}

export function airship() {
  const root = new THREE.Group(), hx = ZEP.half + 4, GOLD = '#e3b04f';
  const { mat: paint, fx } = lacquer(-1, '#b8242c', '#f7e6c8', '#2a1c2c', '#ffffff', GOLD, markings(8));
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
  const whole = solid.geometry; let lighter: THREE.BufferGeometry | undefined;
  return { root, paint, props, light: (on: boolean) => { solid.geometry = on ? (lighter ??= thin(whole, 1.1)) : whole; }, worn: (hp: number) => { fx.z = Math.max(0, 1 - hp / ZEP.hp) * 0.74; } };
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
