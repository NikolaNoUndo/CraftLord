// Clouds : a real volume of vapour, not a surface. A map says how high
// the clouds stand at every spot, 3D noise carves the billows, and light is followed
// through them. They lie between the land and the planes, so the picture of the clouds
// is made small (they are soft anyway) and laid over the land before planes are drawn.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { WORLD } from '../sim/config';
import { GLSL, L, uniforms } from './kit';

export const FLOOR = -70; //  height of the hazy blue below the clouds
const REACH = 2100, SPAN = WORLD + 2 * REACH, ROOF = 460; // how far out and how high clouds go
const NEAR_ROOF = 205; //     close to the map they stay below the planes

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
/** Round heaps scattered over the plane: 0 between them, up to 1 on top. Each has its own size. */
function heaps(x: number, z: number, few: number) {
  const a = Math.floor(x), b = Math.floor(z);
  let best = 0;
  for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) {
    const h = dice(i, 31, j);
    if (DICE[h + 3] < few) continue;
    const r = 0.5 + DICE[h + 2] * 0.45, dx = x - i - DICE[h], dz = z - j - DICE[h + 1], q = 1 - (dx * dx + dz * dz) / (r * r);
    if (q > 0) best = Math.max(best, Math.sqrt(q) * (0.45 + 0.55 * DICE[h + 3]));
  }
  return best;
}

/** Top and bottom of the clouds, and the height of the land, for every spot. */
function cloudMap(land: (x: number, y: number) => number, keep: { kind: string; x: number; y: number }[]) {
  const N = 576, raw = new Float32Array(N * N * 4), data = new Uint16Array(N * N * 4), half = THREE.DataUtils.toHalfFloat, edge = (v: number) => Math.min(WORLD, Math.max(0, v));
  // Small lone clouds over the land, never two on one spot.
  const lone = Array.from({ length: Math.round((WORLD / 520) ** 2) }, (_, k, n = Math.round((WORLD / 520) ** 2)) => ({ x: ((k * 0.618 + 0.13) % 1) * WORLD, z: ((k + 0.5) / n) * WORLD, r: 40 + DICE[k * 7] * 26, turn: DICE[k * 7 + 1] * 3, y: 88 + DICE[k * 7 + 2] * 30 }));
  // None hangs between the player and the statue or the sign: those are seen from the south.
  for (const p of keep) if (/statue|sign/.test(p.kind)) for (const c of lone) { const dx = c.x - p.x, dz = c.z - p.y - 70, d = Math.hypot(dx, dz) || 1; if (d < 250) { c.x += (dx / d) * (250 - d); c.z += (dz / d) * (250 - d); } }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N) * SPAN - REACH, z = ((j + 0.5) / N) * SPAN - REACH, a = Math.max(-x, x - WORLD), b = Math.max(-z, z - WORLD), far = a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b);
    let o = far;
    if (far > -560 && far < 320) {
      // The shore wanders: big bays, round lobes and stray patches, but never over a building.
      let free = 1;
      for (const p of keep) { const d = Math.hypot(p.x - x, p.y - z); if (d < 270) free = Math.min(free, smooth(100, 270, d)); }
      const bay = 170 * smooth(0.34, 0.78, soft(x / 360 + 3, z / 360 + 8)) + 125 * heaps(x / 185, z / 185, 0.35) + 80 * rough(x / 110, z / 110 + 6) - 45, stray = 220 * smooth(0.6, 0.84, soft(x / 125 + 50, z / 125 + 17)) * smooth(-560, -330, far);
      o += (Math.max(0, bay) * smooth(-460, -140, far) + stray) * free * smooth(320, 60, far);
    }
    const floor = far < 60 ? Math.max(-4, land(edge(x), edge(z))) * smooth(60, 0, far) + FLOOR * smooth(0, 60, far) : FLOOR;
    const deep = smooth(140, 620, o), s = rough(x / 300 + 40, z / 300 + 11);
    const near = (30 + 62 * s + 78 * heaps(x / 230 + 9, z / 230, 0.25)) * mix(0.3, 1, smooth(-340, -60, far)), out = -48 + 150 * s + 150 * heaps(x / 420, z / 420 + 5, 0.3) + 270 * heaps(x / 760 + 2, z / 760, 0.45) * smooth(500, 1100, o);
    let top = Math.max(0, floor) + mix(-46, mix(near, out, deep), smooth(-130, 90, o)) + Math.min(0, o + 130) * 0.5, base = -300;
    top = Math.min(top, mix(NEAR_ROOF, ROOF, smooth(420, 900, far)));
    if (o < -190) {
      // Only lone clouds here: vapour between a bottom and a top that close towards the rim.
      let best = -1e9; const fit = smooth(-190, -330, o);
      for (const c of lone) {
        const dx = x - c.x, dz = z - c.z; if (Math.abs(dx) > 200 || Math.abs(dz) > 200) continue;
        const u = (dx * Math.cos(c.turn) + dz * Math.sin(c.turn)) * 0.7, v = dz * Math.cos(c.turn) - dx * Math.sin(c.turn), q = fit - Math.hypot(u, v) / c.r - (rough(x / 44, z / 44) - 0.5) * 0.55, up = (q > 0 ? Math.sqrt(q) * 0.85 : q * 0.8) * c.r;
        if (up > best) { best = up; top = c.y + up - (1 - fit) * 220; base = c.y - up * 0.45; } // sinks out of sight before it meets the cloud sea
      }
      if (best < -1e8) { top = -120; base = 100; }
    }
    raw.set([top, base, floor, 1], (j * N + i) * 4);
  }
  // The steeper the side, the shorter the way to it.
  const C = SPAN / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (j * N + i) * 4, h = (a: number, b: number) => raw[(Math.min(N - 1, Math.max(0, j + b)) * N + Math.min(N - 1, Math.max(0, i + a))) * 4]; raw[q + 3] = Math.max(0.3, 1 / Math.hypot(1, (h(1, 0) - h(-1, 0)) / (2 * C), (h(0, 1) - h(0, -1)) / (2 * C))); }
  for (let i = 0; i < raw.length; i++) data[i] = half(raw[i]);
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Billows in 3D that repeat without a seam: large ones in red, small ones in green. */
function billows() {
  const S = 64, d = new Uint8Array(S ** 3 * 2);
  const cells = (n: number, seed: number) => {
    const p = new Float32Array(n * n * n * 3); for (let i = 0; i < p.length; i++) p[i] = DICE[(i * 7 + seed * 131 + ((i * i) % 911)) & 4095];
    // Distance to the closest point, squared, 0..1.
    return (x: number, y: number, z: number) => {
      const u = (x / S) * n, v = (y / S) * n, w = (z / S) * n, a = Math.floor(u), b = Math.floor(v), c = Math.floor(w); let best = 1;
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (let k = c - 1; k <= c + 1; k++) {
        const q = (((i + n) % n) + ((j + n) % n) * n + ((k + n) % n) * n * n) * 3, dx = u - i - p[q], dy = v - j - p[q + 1], dz = w - k - p[q + 2], r = dx * dx + dy * dy + dz * dz;
        if (r < best) best = r;
      }
      return 1 - best;
    };
  };
  const a = cells(4, 1), b = cells(9, 2), c = cells(17, 3), e = cells(6, 4), f = cells(13, 5);
  for (let z = 0, i = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, i += 2) {
    const m = b(x, y, z);
    d[i] = Math.max(0, a(x, y, z) * 0.6 + m * 0.28 + c(x, y, z) * 0.12) * 255; d[i + 1] = Math.max(0, e(x, y, z) * 0.62 + f(x, y, z) * 0.38) * 255;
  }
  const t = new THREE.Data3DTexture(d, S, S, S);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

const MARCH = /* glsl */ `${GLSL}
  precision highp sampler3D;
  uniform sampler2D field; uniform sampler3D billow; uniform mat4 eye; uniform vec3 at; uniform vec2 lens; varying vec2 vUv;
  vec4 look(vec2 w){ return texture2D(field,(w+${REACH.toFixed(1)})/${SPAN.toFixed(1)}); }
  // How deep a spot lies inside the clouds; below 0 it is outside.
  float deepness(vec3 p,vec4 m,float fine){
    float s=min(m.r-p.y,p.y-m.g)*m.a; if(s<-60.)return s+24.;
    vec3 q=p+uTime*vec3(2.6,.5,1.7);
    s+=(texture(billow,q/470.).r-.72)*92.;
    if(fine>.5) s+=(texture(billow,(q+uTime*vec3(0.,-1.4,0.))/118.).g-.7)*30.;
    return s; }
  void main(){
    vec3 v=normalize((eye*vec4((vUv*2.-1.)*lens,-1.,0.)).xyz);
    float t=at.y>${ROOF.toFixed(1)}?(at.y-${ROOF.toFixed(1)})/max(-v.y,1e-4):0.; if(v.y>=0.&&at.y>${ROOF.toFixed(1)}){ gl_FragColor=vec4(0.); return; }
    float end=v.y<0.?min((at.y+72.)/-v.y,5200.):v.y<.12?5200.:0.;
    float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), clear=1., mean=0., weight=0.; vec3 sum=vec3(0.);
    float g=dot(v,uSun), phase=.8+.4*pow(max(g,0.),5.); t+=ign*9.;
    for(int i=0;i<72;i++){
      if(t>end||clear<.015)break;
      vec3 p=at+v*t; vec4 m=look(p.xz); if(p.y<m.b)break;
      float s=deepness(p,m,1.), least=7.+t*.0062;
      if(s<=0.){ t+=max(least,-s*.8); continue; }
      // Follow the light towards the sun, coarsely.
      float od=0.; vec3 a=p+uSun*13.,b=p+uSun*40.,c=p+uSun*105.;
      if(uEasy<.5) od+=clamp(deepness(a,look(a.xz),1.)/20.,0.,1.)*22.; else od+=clamp(s/20.,0.,1.)*22.; od+=clamp(deepness(b,look(b.xz),0.)/20.,0.,1.)*42.; od+=clamp(deepness(c,look(c.xz),0.)/20.,0.,1.)*85.;
      float dense=smoothstep(0.,26.,s)*.062, sun=exp(-od*.04)*.7+exp(-od*.0095)*.3, open=exp(-max(m.r-p.y,0.)*.013), crisp=1.-.45*exp(-s*.16);
      // Creases between the billows get less of the sky.
      float crease=smoothstep(.42,.86,texture(billow,(p+uTime*vec3(2.6,.5,1.7))/118.).g*.5+texture(billow,(p+uTime*vec3(2.6,.5,1.7))/470.).r*.5);
      vec3 light=${L('#fff1da')}*1.12*sun*phase*crisp*mix(.7,1.,crease)+mix(${L('#5f7fc0')},${L('#a9c8f2')},open)*(.18+.42*open)*mix(.52,1.,crease);
      float keep=exp(-dense*least), take=clear*(1.-keep);
      sum+=light*take; mean+=t*take; weight+=take; clear*=keep; t+=least;
    }
    if(weight<.002){ gl_FragColor=vec4(0.); return; }
    float fd=mean/weight*uHaze, all=1.-clear; all=smoothstep(0.,.97,all); vec3 c=sum/weight;
    c=mix(c,sky(v),(1.-exp(-fd*fd*fd*1.6))*.88);
    gl_FragColor=vec4(c*all,all);
  }`;

export class Clouds {
  /** Goes into the scene: lays the clouds over land and sky. */
  sheet: THREE.Mesh;
  floor: THREE.Mesh;
  private small = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private quad: FullScreenQuad;
  private march: THREE.ShaderMaterial;

  constructor(land: (x: number, y: number) => number, keep: { kind: string; x: number; y: number }[]) {
    this.march = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, field: { value: cloudMap(land, keep) }, billow: { value: billows() }, eye: { value: new THREE.Matrix4() }, at: { value: new THREE.Vector3() }, lens: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: MARCH, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.march);
    // Drawn together with solid things (not see-through ones), so that planes come after it.
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { small: { value: this.small.texture }, px: { value: new THREE.Vector2(1, 1) } }, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      // Four soft taps hide the grain of the small picture.
      fragmentShader: 'uniform sampler2D small; uniform vec2 px; varying vec2 vUv; void main(){ gl_FragColor=(texture2D(small,vUv+px*vec2(.75,.25))+texture2D(small,vUv+px*vec2(-.25,.75))+texture2D(small,vUv+px*vec2(-.75,-.25))+texture2D(small,vUv+px*vec2(.25,-.75)))*.25; }',
    }));
    this.sheet.frustumCulled = false; this.sheet.renderOrder = -4;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(WORLD * 6, WORLD * 6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms, vertexShader: 'varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
      fragmentShader: `${GLSL} varying vec3 wp; void main(){ vec3 wv=wp-cameraPosition; float len=length(wv);
        vec3 c=mix(${L('#5592d6')},${L('#cfe2f6')},smoothstep(.42,.85,fbm(wp.xz/260.+uTime*.006))*.75); float fd=len*uHaze; gl_FragColor=vec4(mix(c,sky(wv/len),(1.-exp(-fd*fd*fd*1.6))*.9),1.); }`,
    }));
    this.floor.position.set(WORLD / 2, FLOOR, WORLD / 2); this.floor.renderOrder = -4.8;
  }
  /** Size of the picture and how many pixels the clouds may use. */
  resize(w: number, h: number, budget: number) {
    const k = Math.min(0.6, Math.sqrt(budget / (w * h))), a = Math.max(8, Math.round(w * k)), b = Math.max(8, Math.round(h * k));
    this.small.setSize(a, b);
    ((this.sheet.material as THREE.ShaderMaterial).uniforms.px.value as THREE.Vector2).set(1 / a, 1 / b);
  }
  /** Before the scene is drawn, with the camera already in place. */
  draw(gl: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera) {
    const u = this.march.uniforms, tall = Math.tan((cam.fov * Math.PI) / 360), was = gl.getRenderTarget();
    u.eye.value.copy(cam.matrixWorld); u.at.value.setFromMatrixPosition(cam.matrixWorld); u.lens.value.set(tall * cam.aspect, tall);
    gl.setRenderTarget(this.small); this.quad.render(gl); gl.setRenderTarget(was);
  }
  /** Compiles the big shader without stopping the game. */
  ready(gl: THREE.WebGLRenderer, cam: THREE.Camera) {
    const s = new THREE.Scene(); s.add(new THREE.Mesh(this.sheet.geometry, this.march));
    gl.setRenderTarget(this.small); const p = gl.compileAsync(s, cam); gl.setRenderTarget(null);
    return p;
  }
}
