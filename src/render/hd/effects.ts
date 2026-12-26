// Fire, smoke, sparks, tracers and debris for the HD view.
// A particle is written to the graphics card once; from then on the shader works
// out where it is and how it looks from its age alone. One draw call for
// everything soft, one for solid debris.
import * as THREE from 'three';
import { LOW_HP, MAX_HP } from '../../sim/config';
import type { Bullet, Plane } from '../../sim/sim';
import type { Pose } from '../view';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { dress, lathe, lin, model, part, uniforms } from './kit';

type RGB = readonly [number, number, number];
/** Shapes the shader can draw. */
const PUFF = 0, GLOW = 1, STREAK = 2, FLAME = 3, RING = 4, STAR = 5;
interface Bit {
  x: number; y: number; z: number; //     map place and height
  vx?: number; vy?: number; vz?: number;
  wait?: number; //                       seconds until it appears (may be negative)
  life: number;
  size: number; grow?: number; //         size at birth and at the end
  drag?: number; fall?: number; //        fall: upward pull, negative = down
  long?: number; //                       length of streaks and flames
  a?: number; c: RGB; hot?: number; //    strength, colour, how much it burns at birth
}
const STRIDE = 20, POOL = 1600, LIVE = 460, CHUNKS = 170, CSTRIDE = 16;
const GOLD: RGB = [6, 3.5, 0.9], AMBER: RGB = [6.5, 2.7, 0.55], RED: RGB = [7, 0.85, 0.2];
const DEBRIS = { drag: 0.9, fall: 120 };
const rnd = () => Math.random() - 0.5;
/** A random direction, a little flattened, as the fight is seen from above. */
const dir = (flat = 0.7) => { const a = Math.random() * 6.283, u = rnd() * 2 * flat, k = Math.sqrt(1 - u * u); return [Math.cos(a) * k, Math.sin(a) * k, u] as const; };

/** Tiling noise: billows, their slope in x and y, and a second, finer layer. */
function billows() {
  const N = 128, h = new Float32Array(N * N), f = new Float32Array(N * N), out = new Uint8Array(N * N * 4);
  const layer = (cells: number, seed: number) => {
    const g = Array.from({ length: cells * cells }, (_, i) => { const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); });
    return (x: number, y: number) => {
      const u = (x / N) * cells, v = (y / N) * cells, i = Math.floor(u), j = Math.floor(v), s = (t: number) => t * t * (3 - 2 * t), a = s(u - i), b = s(v - j);
      const q = (p: number, r: number) => g[(r % cells) * cells + (p % cells)];
      return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
    };
  };
  const o = [4, 8, 16, 32].map((c, i) => layer(c, i + 1)), w = [0.5, 0.27, 0.15, 0.08];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0, t = 0;
    // Folded noise gives round, cauliflower-like lumps.
    o.forEach((l, k) => { const n = l(x, y); s += (1 - Math.abs(n * 2 - 1)) * w[k]; t += n * w[k]; });
    h[y * N + x] = s; f[y * N + x] = t;
  }
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    out.set([byte((h[i] - 0.25) * 1.6), byte(0.5 - dx * 3), byte(0.5 - dy * 3), byte((f[i] - 0.2) * 1.67)], i * 4);
  }
  const t = new THREE.DataTexture(out, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
const soft = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;
let noiseMap: THREE.DataTexture | undefined;
const sunSide = `mix(vec3(.40,.46,.58),vec3(1.42,1.27,1.08),lit)`;

export class Effects {
  readonly group = new THREE.Group();
  private now = 0;
  private clock = { value: 0 };
  private data = new Float32Array((POOL + LIVE) * STRIDE);
  private buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
  private geo = quad();
  private next = 0; //    slot for the next particle
  private fresh = 0; //   new ones since the last picture
  private live = 0; //    things redrawn every picture: tracers and flames
  private chunkData = new Float32Array(CHUNKS * CSTRIDE).fill(-9);
  private chunkBuffer = new THREE.InstancedInterleavedBuffer(this.chunkData, CSTRIDE);
  private chunkNext = 0;
  private chunkDirty = false;
  private rockets: THREE.InstancedMesh;
  private blasts: { x: number; y: number; at: number; power: number }[] = [];
  private tails: { x: number; y: number; due: number[] }[] = [];

  constructor() {
    this.buffer.setUsage(THREE.DynamicDrawUsage); this.chunkBuffer.setUsage(THREE.DynamicDrawUsage);
    ['a0', 'a1', 'a2', 'a3', 'a4'].forEach((n, i) => this.geo.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    for (let i = 0; i < POOL; i++) this.data[i * STRIDE + 3] = -99;
    const puffs = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      ...soft, uniforms: { uNow: this.clock, uSun: uniforms.uSun, uNoise: { value: (noiseMap ??= billows()) } },
      vertexShader: `attribute vec4 a0,a1,a2,a3,a4; uniform float uNow; uniform vec3 uSun; varying vec2 q; varying vec4 col; varying vec4 k; varying vec3 sv; varying float near;
        void main(){
          float age=uNow-a0.w, t=age/a1.w, kind=a3.x; q=position.xy; col=vec4(a4.rgb,a3.w); k=vec4(kind,t,a3.y,a4.w); sv=mat3(viewMatrix)*uSun; near=1.;
          if(t<0.||t>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float e=exp(-a2.z*age); vec3 p=a0.xyz+a1.xyz*(a2.z>.01?(1.-e)/a2.z:age), vel=a1.xyz*e+vec3(0.,a2.w*age,0.); p.y+=.5*a2.w*age*age;
          float size=mix(a2.x,a2.y,1.-pow(1.-t,2.6)), away=distance(p,cameraPosition);
          if(kind>1.5&&kind<3.5){
            float sp=length(vel), len=a3.z>0.?a3.z:clamp(sp*.045,1.6,11.); vec3 d=vel/max(sp,.001), s=cross(d,normalize(p-cameraPosition)); s/=max(length(s),.05);
            p+=d*position.y*len*.5+s*position.x*max(size,away*.0021); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          } else if(kind>3.5&&kind<4.5){ p.xz+=position.xy*size; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }
          else { vec4 v=viewMatrix*vec4(p,1.); v.xy+=position.xy*size; near=smoothstep(55.,150.,-v.z); gl_Position=projectionMatrix*v; }
        }`,
      fragmentShader: `uniform float uNow; uniform sampler2D uNoise; varying vec2 q; varying vec4 col; varying vec4 k; varying vec3 sv; varying float near;
        // From dull red through orange to white-hot.
        vec3 burn(float h){ return vec3(1.7,.16,.02)*smoothstep(.0,.3,h)+vec3(2.5,.88,.09)*smoothstep(.22,.66,h)+vec3(1.3,1.25,.7)*smoothstep(.68,1.1,h); }
        void main(){
          float t=k.y, r=length(q); vec4 o;
          if(k.x<.5){
            if(r>1.) discard;
            vec2 u=q*.23+vec2(k.z,k.z*1.73), out1=normalize(q+.001)*t*.07; vec4 a=texture2D(uNoise,u-out1), b=texture2D(uNoise,u*2.3+.31-out1*1.6);
            float n=a.r*.66+b.r*.34, d=1.-r+(n-.5)*.95, thin=t*t*.55, al=smoothstep(thin,thin+.42,d)*smoothstep(1.,.82,r)*smoothstep(0.,.05,t)*(1.-smoothstep(.45,1.,t));
            if(al<.004) discard;
            vec3 N=normalize(vec3(q*.95+((a.gb-.5)*.66+(b.gb-.5)*.34)*2.4,sqrt(max(0.,1.-r*r))+.25)); float lit=clamp(dot(N,sv)*.62+.42,0.,1.);
            vec3 c=col.rgb*${sunSide}*(.72+.4*n);
            float h=k.w*(1.12-t*1.75)+(n-.52)*.95*min(1.,k.w*1.4)-r*.24*k.w, f=smoothstep(.02,.3,h)*step(.01,k.w);
            c=mix(c,burn(h),f); al*=mix(col.a,min(1.,col.a*1.5),f)*near; o=vec4(c*al,al*(1.-f*.35));
          } else if(k.x<1.5){ float g=max(0.,exp(-r*r*4.6)-.0101); o=vec4(col.rgb*g*col.a*(1.-t)*(1.-t)*near,0.); }
          else if(k.x<2.5){ // sparks and tracers: a bright head and a tail of light
            float y=q.y*.5+.5, x=q.x/mix(.35,1.,y), body=y*y*smoothstep(1.,.93,y+x*x*.05), core=exp(-x*x*22.), halo=exp(-x*x*4.2)-.015;
            o=vec4((col.rgb*(max(halo,0.)*.38+core*.7)+(col.rgb*.55+vec3(1.7,1.5,1.2))*core*core*smoothstep(.45,.95,y))*body*col.a*(1.-t*t),0.);
          } else if(k.x<3.5){ // a flame: q.y=1 at the nozzle, -1 at the tip
            float y=.5-q.y*.5, n=texture2D(uNoise,vec2(q.x*.12+k.z,k.z-y*.22+uNow*2.1)).r, n2=texture2D(uNoise,vec2(q.x*.2-k.z,-y*.4+uNow*3.4)).a;
            float w=mix(.42,.72,smoothstep(0.,.22,y))*pow(max(0.,1.-y),.65), x=abs(q.x+(n2-.5)*y*.7)/max(w,.02), s=smoothstep(1.15,.15,x+(n-.5)*y*1.3)*smoothstep(0.,.04,y);
            float hot=s*(1.-y*.95); vec3 c=col.rgb*s*(1.-y*.55)+vec3(5.5,4.6,3.2)*pow(hot,3.)*1.2+vec3(.35,.9,2.6)*k.w*s*exp(-y*7.); o=vec4(c*col.a,s*col.a*.22);
          } else if(k.x<4.5){ if(r>1.) discard; float n=texture2D(uNoise,q*.3+k.z).a, w=mix(.035,.09,t), e=(r-.86)/w, g=exp(-e*e)*smoothstep(1.,.95,r)+.16*smoothstep(.2,.86,r)*smoothstep(.9,.86,r);
            float f=(1.-t)*(1.-t)*(.62+.6*n); o=vec4(col.rgb*g*f*col.a,g*f*col.a*.12); }
          else { float c=cos(k.z),s=sin(k.z); vec2 p=mat2(c,s,-s,c)*q; float cr=max(0.,1.-abs(p.x)*1.06)*exp(-abs(p.y)*17.)+max(0.,1.-abs(p.y)*1.06)*exp(-abs(p.x)*17.), g=exp(-r*r*16.);
            float f=k.w>0.?sin(3.14159*sqrt(t)):1.-t*t; o=vec4((col.rgb*(cr*.8+g*.8)+vec3(4.)*g*g)*col.a*f*near,0.); }
          gl_FragColor=o;
        }`,
    }));
    puffs.frustumCulled = false; puffs.renderOrder = 6;

    const cg = new THREE.InstancedBufferGeometry(), box = new RoundedBoxGeometry(1, 1, 1, 1, 0.16);
    cg.setAttribute('position', box.attributes.position); cg.setAttribute('normal', box.attributes.normal); if (box.index) cg.setIndex(box.index);
    cg.instanceCount = CHUNKS;
    ['d0', 'd1', 'd2', 'd3'].forEach((n, i) => cg.setAttribute(n, new THREE.InterleavedBufferAttribute(this.chunkBuffer, 4, i * 4)));
    const chunks = new THREE.Mesh(cg, new THREE.ShaderMaterial({
      uniforms: { uNow: this.clock, uSun: uniforms.uSun },
      vertexShader: `attribute vec4 d0,d1,d2,d3; uniform float uNow; uniform vec3 uSun; varying vec3 c;
        void main(){ float age=uNow-d0.w, t=age/d1.w; if(t<0.||t>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec3 ax=normalize(vec3(sin(d2.w*7.),cos(d2.w*5.)*.6,sin(d2.w*3.)+.2)); float an=d2.w*9.+age*(6.+fract(d2.w*3.7)*9.), s=sin(an), q=1.-cos(an);
          mat3 m=mat3(q*ax.x*ax.x+cos(an),q*ax.x*ax.y+ax.z*s,q*ax.z*ax.x-ax.y*s, q*ax.x*ax.y-ax.z*s,q*ax.y*ax.y+cos(an),q*ax.y*ax.z+ax.x*s, q*ax.z*ax.x+ax.y*s,q*ax.y*ax.z-ax.x*s,q*ax.z*ax.z+cos(an));
          vec3 mid=d0.xyz+d1.xyz*(1.-exp(-${DEBRIS.drag.toFixed(1)}*age))/${DEBRIS.drag.toFixed(1)}; mid.y-=${(DEBRIS.fall / 2).toFixed(1)}*age*age;
          vec3 p=mid+m*(position*d2.xyz)*smoothstep(1.,.72,t)*smoothstep(35.,110.,distance(mid,cameraPosition));
          vec3 n=m*normalize(normal/d2.xyz); float l=max(dot(n,uSun),0.), h=n.y*.5+.5; vec3 v=normalize(cameraPosition-p);
          c=d3.rgb*(vec3(1.35,1.2,.98)*l+mix(vec3(.24,.25,.22),vec3(.42,.5,.62),h))+vec3(.4)*pow(max(dot(reflect(-uSun,n),v),0.),18.);
          c+=vec3(3.2,1.1,.15)*d3.w*exp(-age*5.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `varying vec3 c; void main(){ gl_FragColor=vec4(c,1.); }`,
    }));
    chunks.frustumCulled = false;

    const shell = model(
      part(lathe([[0.1, -6.4], [0.75, -5.2], [1.25, -3], [1.3, 2.6], [0.95, 4.2]], 14).rotateX(-Math.PI / 2), (p) => lin(p.z < -2.9 || Math.abs(p.z - 1.6) < 0.7 ? '#dc4030' : '#ece8de')),
      ...[0, 1, 2, 3].map((k) => part(new THREE.BoxGeometry(0.28, 2.1, 2.6).translate(0, 1.7, 3.1), '#c8372c').rotateZ((k * Math.PI) / 2 + 0.785)));
    this.rockets = new THREE.InstancedMesh(shell, dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), { key: 'rocket', clouds: false }), 48);
    this.rockets.frustumCulled = false; this.rockets.count = 0;
    this.group.add(chunks, this.rockets, puffs);
  }

  // ---- writing particles ------------------------------------------------------
  private write(i: number, kind: number, b: Bit) {
    const d = this.data, o = i * STRIDE;
    d[o] = b.x; d[o + 1] = b.z; d[o + 2] = b.y; d[o + 3] = this.now + (b.wait ?? 0);
    d[o + 4] = b.vx ?? 0; d[o + 5] = b.vz ?? 0; d[o + 6] = b.vy ?? 0; d[o + 7] = b.life;
    d[o + 8] = b.size; d[o + 9] = b.grow ?? b.size; d[o + 10] = b.drag ?? 0; d[o + 11] = b.fall ?? 0;
    d[o + 12] = kind; d[o + 13] = Math.random() * 6.283; d[o + 14] = b.long ?? 0; d[o + 15] = b.a ?? 1;
    d[o + 16] = b.c[0]; d[o + 17] = b.c[1]; d[o + 18] = b.c[2]; d[o + 19] = b.hot ?? 0;
  }
  private add(kind: number, b: Bit) { this.write(this.next, kind, b); this.next = (this.next + 1) % POOL; this.fresh++; }
  /** Only for this picture; `seed` keeps its flicker steady. */
  private show(kind: number, b: Bit, seed = 0) { if (this.live < LIVE) { const i = POOL + this.live++; this.write(i, kind, b); this.data[i * STRIDE + 13] = seed; } }
  private chunk(b: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; size: RGB; c: RGB; hot?: number; wait?: number }) {
    this.chunkData.set([b.x, b.z, b.y, this.now + (b.wait ?? 0), b.vx, b.vz, b.vy, b.life, ...b.size, Math.random() * 6.283, ...b.c, b.hot ?? 0], this.chunkNext * CSTRIDE);
    this.chunkNext = (this.chunkNext + 1) % CHUNKS; this.chunkDirty = true;
  }

  // ---- events -----------------------------------------------------------------
  /** power 1 = a plane blows up. `drift` is the speed the wreck keeps. */
  explode(x: number, y: number, z: number, power: number, coat: readonly RGB[], drift: readonly [number, number] = [0, 0], wait = 0, extra = 1) {
    const s = 0.45 + power * 0.55, n = (k: number) => Math.round(k * s), big = power > 0.8, [ox, oy] = drift;
    this.blasts.push({ x, y, at: this.now + wait, power: s });
    // The fireball: burns first, then the same clouds are dark smoke, then grey.
    for (let i = 0; i < n(15); i++) {
      const [dx, dy, dz] = dir(0.8), v = (20 + Math.random() * 64) * s, dark = 0.05 + Math.random() * 0.09;
      this.add(PUFF, { x: x + dx * 3, y: y + dy * 3, z: z + dz * 3, vx: dx * v + ox, vy: dy * v + oy, vz: dz * v + 8, wait: wait + Math.random() * 0.05, life: 0.45 + Math.random() * 0.4, size: 4.5 * s, grow: (9 + Math.random() * 7.5) * s, drag: 4, fall: 16, a: 0.8, c: [dark, dark * 0.95, dark * 0.95], hot: 0.95 + Math.random() * 0.22 });
    }
    for (let i = 0; i < n(7); i++) { // light smoke that stays a moment longer
      const [dx, dy, dz] = dir(0.6), v = (12 + Math.random() * 34) * s, g = 0.2 + Math.random() * 0.14;
      this.add(PUFF, { x: x + dx * 5, y: y + dy * 5, z: z + dz * 4, vx: dx * v + ox * 0.6, vy: dy * v + oy * 0.6, vz: 8, wait: wait + 0.12 + Math.random() * 0.2, life: 0.65 + Math.random() * 0.35, size: 5.5 * s, grow: 14 * s, drag: 2.6, fall: 10, a: 0.36, c: [g, g * 0.98, g] });
    }
    for (let i = 0; i < n(30); i++) {
      const [dx, dy, dz] = dir(0.85), v = (90 + Math.random() * 230) * s;
      this.add(STREAK, { x, y, z, vx: dx * v + ox, vy: dy * v + oy, vz: dz * v + 24, wait, life: 0.28 + Math.random() * 0.6, size: 0.75, grow: 0.35, drag: 2.4, fall: -110, c: Math.random() < 0.6 ? AMBER : GOLD });
    }
    if (power > 0.5) this.add(RING, { x, y, z, wait, life: 0.42, size: 8, grow: 92 * s, a: big ? 0.45 : 0.35, c: [2.2, 1.75, 1.25] });
    if (big) for (let i = 0; i < Math.round(11 * extra); i++) {
      const [dx, dy, dz] = dir(0.7), v = 45 + Math.random() * 95, panel = i % 3 === 0, w = panel ? 5 + Math.random() * 5 : 1 + Math.random() * 2.4;
      const b = { x: x + dx * 4, y: y + dy * 4, z, vx: dx * v + ox, vy: dy * v + oy, vz: dz * 60 + 38, life: 1 + Math.random() * 0.6 };
      this.chunk({ ...b, wait, size: panel ? [w * 1.2, 0.36, 3.2] : i % 3 === 1 ? [w, w * 0.8, w * 1.3] : [0.7, 0.7, 4 + Math.random() * 3], c: i % 5 === 4 ? [0.04, 0.04, 0.05] : coat[i % coat.length], hot: 0.7 });
      if (i % 3 === 0) for (let k = 0; k < 11; k++) { // burning pieces draw a line of smoke
        const q = 0.05 + k * 0.055, e = (1 - Math.exp(-DEBRIS.drag * q)) / DEBRIS.drag, g = 0.07 + k * 0.012;
        this.add(PUFF, { x: b.x + b.vx * e, y: b.y + b.vy * e, z: b.z + b.vz * e - (DEBRIS.fall / 2) * q * q, wait: wait + q, life: 0.42, size: 2.3 - k * 0.09, grow: 4.2, a: 0.62 - k * 0.035, c: [g, g, g], hot: 1 - k * 0.075, fall: 8 });
      }
    }
    this.add(GLOW, { x, y, z, wait, life: 0.32, size: 74 * s, c: [1.7, 0.72, 0.22], a: 0.4 });
    this.add(GLOW, { x, y, z, wait, life: 0.12, size: 20 * s, grow: 30 * s, c: [9, 7.2, 4.8] });
    if (big) this.add(STAR, { x, y, z, wait, life: 0.11, size: 36 * s, grow: 52 * s, c: [3.4, 2.6, 1.7], a: 0.6 });
  }
  /** A bullet strikes: sparks and chips of paint. */
  strike(x: number, y: number, z: number, coat: readonly RGB[], v: readonly [number, number], hard = 1) {
    x += rnd() * 9; y += rnd() * 9;
    for (let i = 0; i < Math.round(9 * hard); i++) { const [dx, dy, dz] = dir(0.9), s = 70 + Math.random() * 130; this.add(STREAK, { x, y, z, vx: dx * s + v[0], vy: dy * s + v[1], vz: dz * s + 20, life: 0.16 + Math.random() * 0.26, size: 0.6, grow: 0.3, drag: 3, fall: -120, c: i % 3 ? GOLD : AMBER }); }
    for (let i = 0; i < Math.round(5 * hard); i++) { const [dx, dy, dz] = dir(), s = 25 + Math.random() * 55, w = 0.8 + Math.random() * 1.1; this.chunk({ x, y, z, vx: dx * s + v[0] * 0.8, vy: dy * s + v[1] * 0.8, vz: dz * 40 + 30, life: 0.55 + Math.random() * 0.3, size: [w, 0.25, w * 1.3], c: coat[i % coat.length] }); }
    this.add(PUFF, { x, y, z, vx: v[0] * 0.7, vy: v[1] * 0.7, vz: 10, life: 0.34, size: 2.4 * hard, grow: 6 * hard, drag: 1, a: 0.4, c: [0.34, 0.33, 0.32], hot: 0.55 });
    this.add(GLOW, { x, y, z, vx: v[0], vy: v[1], life: 0.1, size: 11 * hard, c: [6, 4.2, 2.2], a: 0.8 });
  }
  muzzle(x: number, y: number, z: number, v: readonly [number, number], rocket: boolean) {
    const k = rocket ? 1.6 : 1;
    this.add(STAR, { x, y, z, vx: v[0], vy: v[1], life: 0.06, size: 6 * k, grow: 8 * k, c: AMBER, a: 0.8 });
    this.add(GLOW, { x, y, z, vx: v[0], vy: v[1], life: 0.07, size: 7.5 * k, c: [5.5, 3.4, 1.3], a: 0.65 });
    if (rocket) for (let i = 0; i < 5; i++) this.add(PUFF, { x, y, z, vx: v[0] * 0.5 + rnd() * 34, vy: v[1] * 0.5 + rnd() * 34, vz: rnd() * 14, life: 0.45, size: 2.5, grow: 7, drag: 3, a: 0.35, c: [0.5, 0.49, 0.48] });
  }
  /** Something good happened: a golden ring and twinkling stars. */
  sparkle(x: number, y: number, z: number, v: readonly [number, number]) {
    const ox = v[0] * 0.75, oy = v[1] * 0.75;
    this.add(RING, { x, y, z, vx: ox, vy: oy, life: 0.45, size: 6, grow: 40, c: [3.4, 2.3, 0.8], a: 0.6 });
    this.add(GLOW, { x, y, z, vx: ox, vy: oy, life: 0.3, size: 34, c: [2.4, 1.6, 0.6], a: 0.6 });
    for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + Math.random() * 0.4, s = 40 + Math.random() * 85;
      this.add(STAR, { x, y, z, vx: Math.cos(a) * s + ox, vy: Math.sin(a) * s + oy, vz: 10 + Math.random() * 50, wait: Math.random() * 0.12, life: 0.4 + Math.random() * 0.4, size: 1.8 + Math.random() * 1.5, drag: 3.2, c: i % 4 ? [4.4, 2.9, 0.8] : [4, 4, 3.6], hot: 1 });
    }
  }

  // ---- things that last -------------------------------------------------------
  /** Exhaust, vapour and damage of one plane. */
  trail(p: Plane, v: Pose, alt: number, dt: number) {
    const t = (this.tails[p.id] ??= { x: v.x, y: v.y, due: [0, 0, 0, 0, 0] }), sn = Math.sin(v.h), cs = Math.cos(v.h), z = alt + v.bob + 1;
    const ox = t.x, oy = t.y; t.x = v.x; t.y = v.y;
    if (!p.alive || dt <= 0 || Math.hypot(v.x - ox, v.y - oy) > 90) { t.due.fill(0); return; }
    // Spread evenly along the way flown since the last picture. (side, back) is a spot on the plane.
    const each = (k: number, rate: number, make: (at: (side: number, back: number) => { x: number; y: number; wait: number }) => void) => {
      t.due[k] = Math.min(24, t.due[k] + rate * dt);
      const n = Math.floor(t.due[k]); t.due[k] -= n;
      for (let i = 0; i < n; i++) { const u = (i + Math.random()) / n, x = ox + (v.x - ox) * u, y = oy + (v.y - oy) * u; make((side, back) => ({ x: x + cs * side - sn * back, y: y + sn * side + cs * back, wait: (u - 1) * dt })); }
    };
    const boost = p.boostLeft > 0, push = p.kick > 0.1;
    if (boost || push) {
      const k = boost ? Math.min(1, p.boostLeft * 7) : Math.min(0.7, p.kick * 2.4), len = (boost ? 27 : 17) * (0.6 + 0.4 * k), x = v.x - sn * (12 + len / 2), y = v.y + cs * (12 + len / 2);
      this.show(FLAME, { x, y, z, vx: sn, vy: -cs, life: 1, size: boost ? 5.2 : 3.8, long: len, c: boost ? [4.6, 1.5, 0.28] : [0.9, 2.2, 3.6], a: 0.45 + 0.55 * k, hot: 1 }, p.id * 0.37);
      this.show(GLOW, { x: v.x - sn * 14, y: v.y + cs * 14, z, life: 1, size: boost ? 17 : 11, c: boost ? [2.6, 1.2, 0.4] : [0.6, 1.4, 2.2], a: 0.5 * k });
      each(0, boost ? 85 : 45, (at) => this.add(PUFF, { ...at(rnd() * 1.5, 26), z: z + rnd() * 1.5, vx: p.vx * 0.16 + rnd() * 16, vy: p.vy * 0.16 + rnd() * 16, vz: rnd() * 8, life: 0.2 + Math.random() * 0.14, size: 1.5, grow: 5.6, drag: 2, a: 0.26, c: [0.6, 0.77, 0.9], hot: boost ? 0.34 : 0 }));
    }
    if (p.drifting && Math.abs(p.slip) > 40) { const f = Math.min(1, Math.abs(p.slip) / 130); each(1, 54, (at) => { const s = (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 11); this.add(PUFF, { ...at(s, 5 + Math.random() * 6), z: z + 3 - s * Math.sin(v.bank), vx: p.vx * 0.22 + rnd() * 10, vy: p.vy * 0.22 + rnd() * 10, vz: 4, life: 0.5 + Math.random() * 0.2, size: 2.2, grow: 8.5, drag: 1.6, a: 0.15 * f, c: [0.86, 0.92, 0.98] }); }); }
    if (p.weapon !== 'gun') each(2, 5, (at) => this.add(STAR, { ...at(rnd() * 32, rnd() * 20), z: z + 6 + rnd() * 6, vx: p.vx * 0.7, vy: p.vy * 0.7, vz: 6, life: 0.34, size: 2.1 + Math.random() * 1.2, c: [4.4, 2.9, 0.8], a: 0.9, hot: 1 }));
    if (p.hp <= MAX_HP / 2) {
      const bad = p.hp < LOW_HP, g = bad ? 0.055 : 0.2;
      each(3, bad ? 38 : 20, (at) => this.add(PUFF, { ...at(rnd() * 3, 4), z: z + 4, vx: p.vx * 0.2 + rnd() * 10, vy: p.vy * 0.2 + rnd() * 10, vz: 8, life: (bad ? 0.75 : 0.6) + Math.random() * 0.25, size: 1.9, grow: bad ? 8 : 6.5, drag: 1.4, fall: 14, a: bad ? 0.55 : 0.36, c: [g, g * 0.98, g] }));
      if (bad) {
        const fx = v.x + sn * 1, fy = v.y - cs * 1;
        this.show(FLAME, { x: fx, y: fy, z: z + 4.5, vx: sn, vy: -cs, life: 1, size: 3.6, long: 17, c: [4.8, 1.25, 0.16], a: 0.9 }, p.id * 0.61 + 0.2);
        each(4, 26, (at) => this.add(PUFF, { ...at(rnd() * 3, 2), z: z + 4, vx: p.vx * 0.45 + rnd() * 12, vy: p.vy * 0.45 + rnd() * 12, vz: 12, life: 0.4, size: 2, grow: 4.6, drag: 1.5, a: 0.6, c: [0.05, 0.045, 0.045], hot: 1 }));
      }
    }
  }
  private mt = new THREE.Matrix4();
  private spin = new THREE.Quaternion();
  private spot = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  /** Tracers of light, the airship's slow red shells, and rockets. */
  shots(list: Bullet[], mine: number, alpha: number, alt: number, dt: number) {
    let n = 0;
    for (const b of list) {
      const x = b.px + (b.x - b.px) * alpha, y = b.py + (b.y - b.py) * alpha, v = Math.hypot(b.vx, b.vy) || 1, ux = b.vx / v, uy = b.vy / v, end = Math.min(1, b.life / b.full / 0.3), flown = (b.full - b.life) * v;
      if (b.rocket) {
        if (n < 48) { this.spin.setFromAxisAngle(this.up, Math.atan2(-b.vx, -b.vy)); this.rockets.setMatrixAt(n++, this.mt.compose(this.spot.set(x, alt + 1, y), this.spin, this.one)); }
        this.show(FLAME, { x: x - ux * 11.5, y: y - uy * 11.5, z: alt + 1, vx: ux, vy: uy, life: 1, size: 3, long: 15, c: [4.8, 1.5, 0.25], hot: 0.6 }, b.full + (n % 7) * 0.13);
        this.show(GLOW, { x: x - ux * 6, y: y - uy * 6, z: alt + 1, life: 1, size: 13, c: b.owner === mine ? [2.4, 1.3, 0.4] : [2.6, 0.6, 0.2], a: 0.5 });
        const count = Math.floor(dt * 72 + Math.random());
        for (let i = 0; i < count; i++) { const u = Math.random() * dt, g = 0.5 + Math.random() * 0.2; if (flown > 14) this.add(PUFF, { x: x - ux * (14 + v * u), y: y - uy * (14 + v * u), z: alt + 1 + rnd(), wait: -u, vx: ux * 20 + rnd() * 9, vy: uy * 20 + rnd() * 9, vz: rnd() * 6, life: 0.5 + Math.random() * 0.25, size: 1.5, grow: 5.4, drag: 2, a: 0.42, c: [g, g * 0.98, g * 0.96], hot: 0.3 }); }
      } else if (b.owner < 0) {
        this.show(STREAK, { x: x - ux * 3, y: y - uy * 3, z: alt + 1, vx: ux, vy: uy, life: 1, size: 2.6 * end, long: 13, c: RED });
        this.show(GLOW, { x, y, z: alt + 1, life: 1, size: 8.5 * end, c: [5.5, 0.9, 0.3], a: 0.8 });
      } else {
        const len = Math.min(21, flown + 5) * (0.35 + 0.65 * end), own = b.owner === mine;
        this.show(STREAK, { x: x - ux * len * 0.5, y: y - uy * len * 0.5, z: alt + 1, vx: ux, vy: uy, life: 1, size: 1.25, long: len, c: own ? GOLD : RED, a: 0.35 + 0.65 * end });
        this.show(GLOW, { x: x - ux * 2, y: y - uy * 2, z: alt + 1, life: 1, size: 4.6, c: own ? [3, 1.8, 0.5] : [3.4, 0.65, 0.2], a: 0.55 * end });
      }
    }
    this.rockets.count = n; this.rockets.instanceMatrix.needsUpdate = true;
  }
  /** How strongly recent explosions light up this place, 0..1. */
  light(x: number, y: number) {
    let s = 0;
    for (const b of this.blasts) { const age = this.now - b.at; if (age >= 0 && age < 0.45) s += b.power * (1 - age / 0.45) ** 2 * Math.max(0, 1 - Math.hypot(x - b.x, y - b.y) / 130); }
    return Math.min(1, s);
  }

  // ---- once per picture --------------------------------------------------------
  /** Call before trail() and shots(). */
  begin(dt: number) { this.now += dt; this.clock.value = this.now; this.live = 0; if (this.blasts.length) this.blasts = this.blasts.filter((b) => this.now - b.at < 0.5); }
  end() {
    // Only what is new travels to the graphics card.
    const from = (this.next - Math.min(this.fresh, POOL) + POOL) % POOL, n = Math.min(this.fresh, POOL), first = Math.min(n, POOL - from);
    if (first) this.buffer.addUpdateRange(from * STRIDE, first * STRIDE);
    if (n > first) this.buffer.addUpdateRange(0, (n - first) * STRIDE);
    if (this.live) this.buffer.addUpdateRange(POOL * STRIDE, this.live * STRIDE);
    if (n || this.live) this.buffer.needsUpdate = true;
    if (this.chunkDirty) { this.chunkBuffer.needsUpdate = true; this.chunkDirty = false; }
    this.fresh = 0;
    this.geo.instanceCount = POOL + this.live;
  }
}

/** Lazy smoke over chimneys: a loop that needs no work from the processor. */
export function chimneySmoke(at: THREE.Vector3[]) {
  const PER = 5, g = quad(), a = new Float32Array(at.length * PER * 4);
  at.forEach((p, i) => { for (let k = 0; k < PER; k++) a.set([p.x, p.y, p.z, k / PER + i * 0.377], (i * PER + k) * 4); });
  g.setAttribute('at', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = at.length * PER;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    ...soft, uniforms: { ...uniforms, uNoise: { value: (noiseMap ??= billows()) } },
    vertexShader: `attribute vec4 at; uniform float uTime; uniform vec3 uSun; varying vec2 q; varying vec3 sv; varying vec2 k; void main(){
      float t=fract(uTime/6.5+at.w), s=mix(.9,4.6,pow(t,.7)); q=position.xy; sv=mat3(viewMatrix)*uSun;
      vec3 p=at.xyz+vec3(t*t*13.+sin(uTime*.7+at.w*9.+t*4.)*t*1.6,t*17.,t*t*5.); vec4 v=viewMatrix*vec4(p,1.); float d=-v.z;
      k=vec2(at.w*3.7+floor(uTime/6.5+at.w)*.37,smoothstep(0.,.08,t)*(1.-t)*(1.-smoothstep(750.,1150.,d))); if(k.y<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
      v.xy+=position.xy*s; gl_Position=projectionMatrix*v; }`,
    fragmentShader: `uniform sampler2D uNoise; varying vec2 q; varying vec3 sv; varying vec2 k; void main(){ float r=length(q); if(r>1.) discard;
      vec4 n=texture2D(uNoise,q*.2+k.x); float a=smoothstep(.0,.6,1.-r+(n.r-.5)*.8)*smoothstep(1.,.8,r)*k.y*.62; vec3 N=normalize(vec3(q+(n.gb-.5)*1.6,sqrt(1.-r*r)+.3)); float lit=clamp(dot(N,sv)*.6+.45,0.,1.);
      gl_FragColor=vec4(vec3(.66,.67,.68)*${sunSide}*a,a); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 3;
  return m;
}

// ---- wingtip vapour ------------------------------------------------------------
const POINTS = 46, AGE = 0.72;
interface Spot { x: number; y: number; z: number; a: number; at: number }
/** Two thin ribbons from the wingtips. They always face the camera, so they stay
 *  fine lines from every side, and they coil when the plane rolls. */
export class Vapour {
  readonly mesh: THREE.Mesh;
  private pos = new Float32Array(POINTS * 4 * 3);
  private way = new Float32Array(POINTS * 4 * 3);
  private info = new Float32Array(POINTS * 4 * 3);
  private lines: Spot[][] = [[], []];
  constructor() {
    const g = new THREE.BufferGeometry(), idx: number[] = [], mk = (n: string, d: Float32Array) => g.setAttribute(n, new THREE.BufferAttribute(d, 3).setUsage(THREE.DynamicDrawUsage));
    mk('position', this.pos); mk('way', this.way); mk('info', this.info);
    for (let k = 0; k < 2; k++) for (let i = 0; i < POINTS - 1; i++) { const a = (k * POINTS + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...soft,
      vertexShader: `attribute vec3 way,info; varying vec2 q; void main(){ vec3 v=position-cameraPosition; float d=length(v); vec3 s=cross(way,v/d); s/=max(length(s),.05);
        float w=info.z, m=max(w,d*.0017); q=vec2(info.x*w/m,info.y); gl_Position=projectionMatrix*viewMatrix*vec4(position+s*info.y*m,1.); }`,
      fragmentShader: `varying vec2 q; void main(){ float e=1.-q.y*q.y, a=q.x*e*e*.62; gl_FragColor=vec4(vec3(1.02,1.06,1.12)*a,a); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  draw(v: Pose, alt: number, time: number) {
    const force = v.trail[0][0]?.a ?? 0, strong = Math.max(0, (force - 0.1) / 0.9), lean = -v.bank - v.roll, c = Math.cos(lean), s = Math.sin(lean), ch = Math.cos(v.h), sh = Math.sin(v.h);
    this.lines.forEach((l, k) => {
      const side = k ? 17.6 : -17.6, dx = side * c - 7.2 * s, x = v.x + ch * dx + sh * -1, y = v.y + sh * dx + ch, z = alt + v.bob + side * s + 7.2 * c;
      if (l.length && Math.hypot(l[0].x - x, l[0].y - y) > 130) l.length = 0; // it jumped to a new place
      if (!l.length || time - l[0].at > 1 / 62) { const p = l.length >= POINTS - 1 ? l.pop()! : { x, y, z, a: 0, at: time }; p.x = x; p.y = y; p.z = z; p.a = strong; p.at = time; l.unshift(p); }
      for (let i = 0; i < POINTS; i++) {
        // The first point sits exactly on the wing, so nothing jumps.
        const j = Math.min(i - 1, l.length - 1), p = j < 0 ? { x, y, z, a: strong, at: time } : l[j], a = j <= 0 ? { x, y, z } : l[j - 1], b = l[Math.min(j + 1, l.length - 1)];
        let wx = a.x - b.x, wy = a.y - b.y, wz = a.z - b.z; const m = Math.hypot(wx, wy, wz) || 1; wx /= m; wy /= m; wz /= m;
        const age = Math.min(1, (time - p.at) / AGE), al = p.a * (1 - age) ** 1.6 * Math.min(1, age * 14), w = 0.24 + age * 0.85;
        for (let e = 0; e < 2; e++) {
          const o = ((k * POINTS + i) * 2 + e) * 3;
          this.pos[o] = p.x; this.pos[o + 1] = p.z; this.pos[o + 2] = p.y; this.way[o] = wx; this.way[o + 1] = wz; this.way[o + 2] = wy;
          this.info[o] = i === POINTS - 1 ? 0 : al; this.info[o + 1] = e * 2 - 1; this.info[o + 2] = w;
        }
      }
    });
    for (const n of ['position', 'way', 'info']) this.mesh.geometry.attributes[n].needsUpdate = true;
  }
}
