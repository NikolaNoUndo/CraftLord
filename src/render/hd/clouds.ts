// Clouds of the HD view. The sea of clouds round the map is one baked surface:
// towers and valleys, with rounded puffs pushed out of it at several sizes.
// Sun shadows and soft occlusion are worked out once, so drawing stays cheap.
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

/** The ring of clouds, cut in pieces so that what is off screen costs nothing. */
export function cloudSea(land: (x: number, y: number) => number) {
  const REACH = 2100, IN = -100, at: number[] = [];
  for (let x = -REACH; x < WORLD + REACH;) { at.push(x); const o = Math.max(-x, x - WORLD); x += o > 420 ? 12 + (o - 420) * 0.035 : o > IN ? 8 : 10; }
  const N = at.length, H = new Float32Array(N * N), O = new Float32Array(N * N), T = new Float32Array(N * N), step = 4;
  const slot = new Uint16Array(Math.ceil((WORLD + 2 * REACH) / step) + 2);
  for (let i = 0, k = 0; i < slot.length; i++) { while (k < N - 2 && at[k + 1] <= i * step - REACH) k++; slot[i] = k; }
  const cell = (v: number) => { let k = slot[Math.max(0, Math.min(slot.length - 1, Math.floor((v + REACH) / step)))]; if (k < N - 2 && at[k + 1] <= v) k++; return k; };
  const height = (x: number, z: number) => {
    const i = cell(x), j = cell(z), u = Math.min(1, Math.max(0, (x - at[i]) / (at[i + 1] - at[i]))), v = Math.min(1, Math.max(0, (z - at[j]) / (at[j + 1] - at[j]))), n = j * N + i;
    return (H[n] * (1 - u) + H[n + 1] * u) * (1 - v) + (H[n + N] * (1 - u) + H[n + N + 1] * u) * v;
  };
  // 1. Towers and valleys. Close to the map they stay below the planes.
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n = j * N + i, x = at[i], z = at[j], dx = Math.max(-x, x - WORLD), dz = Math.max(-z, z - WORLD), o = dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
    O[n] = o;
    if (o < IN - 60) { H[n] = -40; continue; }
    const t = smooth(0.46, 0.76, rough(x / 430 + 3.3, z / 430 + 1.7)), s = rough(x / 170 + 40, z / 170 + 11), e = smooth(IN, 60, o), far = smooth(130, 460, o), out = 1 - 0.6 * smooth(1300, 2000, o);
    const big = puffs(x / 165, 0.5, z / 165);
    const near = 22 + 46 * s + 62 * t + big * 42, deep = -88 + 120 * s + (235 * t + big * (38 + 85 * t)) * out;
    T[n] = t;
    H[n] = (o < 40 ? Math.max(0, land(Math.min(WORLD, Math.max(0, x)), Math.min(WORLD, Math.max(0, z)))) * (1 - smooth(-10, 40, o)) : 0) + mix(-9, mix(near, deep, far), e);
  }
  // 2. Puffs pushed out along the surface.
  const P = new Float32Array(N * N * 3), K = new Float32Array(N * N * 3), hx = SUN.x / Math.hypot(SUN.x, SUN.z), hz = SUN.z / Math.hypot(SUN.x, SUN.z), rise = SUN.y / Math.hypot(SUN.x, SUN.z);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n = j * N + i, x = at[i], z = at[j], y = H[n], o = O[n];
    P[n * 3] = x; P[n * 3 + 1] = y; P[n * 3 + 2] = z;
    if (o < IN - 30) continue;
    const l = Math.max(0, i - 1), r = Math.min(N - 1, i + 1), d = Math.max(0, j - 1), u = Math.min(N - 1, j + 1);
    const gx = -(H[j * N + r] - H[j * N + l]) / (at[r] - at[l]), gz = -(H[u * N + i] - H[d * N + i]) / (at[u] - at[d]), g = 1 / Math.hypot(gx, 1, gz);
    const a = puffs(x / 74, y / 74, z / 74), b = puffs(x / 31 + 9, y / 31, z / 31), e = smooth(IN, 50, o), fine = 1 - smooth(500, 1100, o);
    const push = (a * 34 + b * 13 * fine) * e;
    P[n * 3] += gx * g * push; P[n * 3 + 1] += g * push * 0.9; P[n * 3 + 2] += gz * g * push;
    // 3. Light: how open the spot is, and how much sun gets there.
    const px = P[n * 3], py = P[n * 3 + 1], pz = P[n * 3 + 2];
    let dark = 0, sun = 1;
    for (let q = 0; q < 8; q++) { const c = Math.cos(q * 0.785), s = Math.sin(q * 0.785); dark += Math.min(1, Math.max(0, (height(px + c * 55, pz + s * 55) + 14 - py) / 60)) + Math.min(1, Math.max(0, (height(px + c * 150, pz + s * 150) - py) / 170)); }
    for (let t = 22; t < 620 && sun > 0; t *= 1.28) sun = Math.min(sun, (py + rise * t - height(px + hx * t, pz + hz * t) - 14) / (t * 0.3) + 0.55);
    K[n * 3] = (1 - dark / 16 * 0.95) * (0.55 + 0.45 * Math.min(1, a * 0.75 + b * 0.4));
    K[n * 3 + 1] = Math.max(0, sun);
    K[n * 3 + 2] = smooth(IN + 12, 6, o + (rough(x / 50, z / 50) - 0.5) * 95);
  }
  const pos = new THREE.BufferAttribute(P, 3), light = new THREE.BufferAttribute(K, 3), all: number[] = [], bits: number[][] = [], M = 9;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = j * N + i, d = a + N;
    if (Math.max(O[a], O[a + 1], O[d], O[d + 1]) < IN + 5) continue;
    const l = (bits[Math.floor(j / N * M) * M + Math.floor(i / N * M)] ??= []);
    // The shorter diagonal keeps round shapes round.
    const q = Math.abs(P[a * 3 + 1] - P[d * 3 + 4]) < Math.abs(P[a * 3 + 4] - P[d * 3 + 1]) ? [a, d, d + 1, a, d + 1, a + 1] : [a, d, a + 1, a + 1, d, d + 1];
    for (const v of q) { l.push(v); all.push(v); }
  }
  const whole = new THREE.BufferGeometry(); whole.setAttribute('position', pos); whole.setIndex(all); whole.computeVertexNormals();
  return bits.filter(Boolean).map((l) => {
    const g = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3();
    g.setAttribute('position', pos); g.setAttribute('normal', whole.attributes.normal); g.setAttribute('k', light); g.setIndex(l);
    for (const i of l) box.expandByPoint(v.fromBufferAttribute(pos, i));
    g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return g;
  });
}

/** One small cumulus: a few balls melted together, flat below, puffy on top. */
export function cloud(seed: number) {
  const r = (i: number) => DICE[(seed * 97 + i * 13) & 4095];
  const balls = [[0, 3, 0, 16], [21, 0, 3 + r(1) * 5, 12], [-21, 0, -2 - r(2) * 6, 13], [9, 1, 14, 11], [-8, 1, -13, 12], [5 + r(3) * 6, 12, -4, 11.5], [-9, 9, 5 * r(4), 11], [33 * (r(5) > 0.5 ? 1 : -1), -2, 4, 7.5]];
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 20).deleteAttribute('uv').deleteAttribute('normal')), pos = g.attributes.position, d = new THREE.Vector3(), K = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    let sum = 0;
    for (const [x, y, z, q] of balls) { const b = d.x * x + d.y * y + d.z * z, e = b * b - x * x - y * y - z * z + q * q; if (e > 0) { const t = b + Math.sqrt(e); if (t > 0) sum += t ** 7; } }
    const s = sum ** (1 / 7), x = d.x * s, y = d.y * s, z = d.z * s, a = puffs(x / 15 + seed * 5, y / 15, z / 15), b = puffs(x / 7 + 30, y / 7, z / 7), p = s * 0.86 + a * 6.5 + b * 2;
    pos.setXYZ(i, d.x * p, d.y * p * (d.y < 0 ? 0.55 : 1), d.z * p);
    K.set([(0.6 + 0.4 * Math.min(1, a * 0.8 + b * 0.35)) * (0.72 + 0.28 * smooth(-10, 14, y)), smooth(-16, 8, y + (x * SUN.x + z * SUN.z) * 0.5), 1], i * 3);
  }
  g.setAttribute('k', new THREE.BufferAttribute(K, 3));
  g.computeVertexNormals();
  return g;
}

/** Fine puffs for the shader: slope in red and green, height in blue. Repeats. */
function puffMap() {
  const S = 256, h = new Float32Array(S * S), d = new Uint8Array(S * S * 4);
  for (const [n, amp] of [[5, 0.56], [12, 0.29], [27, 0.15]]) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * n, v = y / S * n, a = Math.floor(u), b = Math.floor(v);
    let best = 0;
    for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) { const k = dice((i + n) % n, n, (j + n) % n), r = 0.62 + DICE[k + 2] * 0.36, dx = u - i - DICE[k], dy = v - j - DICE[k + 1], q = 1 - (dx * dx + dy * dy) / (r * r); if (q > best) best = q; }
    h[y * S + x] += Math.sqrt(best) * amp;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, sx = h[y * S + ((x + 1) & 255)] - h[y * S + ((x + 255) & 255)], sy = h[((y + 1) & 255) * S + x] - h[((y + 255) & 255) * S + x];
    d.set([128 + Math.max(-1, Math.min(1, sx * 5)) * 127, 128 + Math.max(-1, Math.min(1, sy * 5)) * 127, h[i] * 255, 255], i * 4);
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return { value: t };
}

const ABYSS = L('#5c9bd9');
/** Looks: `sea` is solid with dissolving edges, `lone` is thin and see-through, `floor` is what shines up from below. */
export function cloudMaterials() {
  const all = { ...uniforms, puffs: puffMap() };
  const paint = (lone: boolean) => new THREE.ShaderMaterial({
    uniforms: all, transparent: lone, depthWrite: !lone, alphaToCoverage: !lone,
    vertexShader: `attribute vec3 k; varying vec3 n,wp,kk; uniform float uTime; void main(){ kk=k; vec4 p=modelMatrix*vec4(position,1.); n=mat3(modelMatrix)*normal;
      p.xyz+=normalize(n)*k.z*${lone ? '.6' : '1.'}*(sin(uTime*.42+dot(p.xyz,vec3(.031,.04,.023)))*2.+sin(uTime*.27-dot(p.xyz,vec3(.013,.02,-.017)))*3.);
      wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${GLSL} uniform sampler2D puffs; varying vec3 n,wp,kk;
      vec4 tri(vec3 p,vec3 w,out vec3 s){ vec4 a=texture2D(puffs,p.zy),b=texture2D(puffs,p.xz),c=texture2D(puffs,p.xy); vec2 x=a.xy*2.-1.,y=b.xy*2.-1.,z=c.xy*2.-1.;
        s=vec3(0.,x.y,x.x)*w.x+vec3(y.x,0.,y.y)*w.y+vec3(z.x,z.y,0.)*w.z; return a*w.x+b*w.y+c*w.z; }
      void main(){ vec3 wv=wp-cameraPosition; float len=length(wv); vec3 v=wv/len, g=normalize(n), s1,s2;
        vec3 w=abs(g)*abs(g)*abs(g); w/=w.x+w.y+w.z;
        float h1=tri(wp/${lone ? '62.' : '165.'}+uTime*vec3(.0035,-.002,.0025),w,s1).b, h2=tri(wp/${lone ? '27.' : '58.'}-uTime*vec3(.004,.005,-.003),w,s2).b, h=h1*.62+h2*.38;
        vec3 N=normalize(g-s1*.85-s2*.5);
        float face=max(dot(-v,g),0.), rim=1.-face, up=N.y*.5+.5, ao=kk.x*mix(.7,1.08,smoothstep(.15,.75,h));
        float lit=smoothstep(-.3,.95,dot(N,uSun))*mix(.12,1.,smoothstep(0.,1.,kk.y));
        vec3 amb=mix(${L('#8b93cc')},${L('#bcd6f7')},up*.75+.25*smoothstep(0.,220.,wp.y))*mix(.5,1.,ao);
        vec3 c=amb*.62+${L('#fff0d8')}*lit*mix(.62,.86,ao);
        // Silver lining: light shines through the thin edge towards the sun.
        float to=max(dot(normalize(v.xz),normalize(uSun.xz)),0.); c+=${L('#ffe2b4')}*to*to*rim*rim*rim*(.25+.55*kk.y);
        ${lone ? '' : `vec2 q=abs(wp.xz-${(WORLD / 2).toFixed(1)})-${(WORLD / 2).toFixed(1)}; c=mix(c,${ABYSS},smoothstep(48.,${FLOOR.toFixed(1)},wp.y+h*18.)*smoothstep(40.,260.,max(q.x,q.y))*.92);`}
        float fd=len*uHaze; c=mix(c,sky(v),(1.-exp(-fd*fd*fd*1.6))*.8);
        ${lone ? `gl_FragColor=vec4(c,smoothstep(.12,.8,face+(h-.5)*.55)*.8);`
    : `float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        gl_FragColor=vec4(c,smoothstep(.02,.34,face+(h-.5)*.4)*smoothstep(.05,.75,kk.z+(h-.5)*.7*(1.-kk.z))+(ign-.5)*.22);`} }`,
  });
  const floor = new THREE.ShaderMaterial({
    uniforms: all,
    vertexShader: `varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `${GLSL} uniform sampler2D puffs; varying vec3 wp; void main(){ vec3 wv=wp-cameraPosition; float len=length(wv), t=fbm(wp.xz/260.+uTime*.006), h=texture2D(puffs,wp.xz/420.+uTime*.0012).b;
      vec3 c=mix(${ABYSS},${L('#cfe2f6')},smoothstep(.42,.85,t+(h-.5)*.4)*.75); float fd=len*uHaze; gl_FragColor=vec4(mix(c,sky(wv/len),(1.-exp(-fd*fd*fd*1.6))*.9),1.); }`,
  });
  return { sea: paint(false), lone: paint(true), floor };
}
