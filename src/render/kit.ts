// Shared pieces : light, sky, haze, and helpers for smooth models.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A colour as the light calculations need it (linear). */
export const lin = (hex: string) => new THREE.Color(hex).convertSRGBToLinear();
/** The same, written into shader code. */
export const L = (hex: string) => { const c = lin(hex); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };

export const SUN = new THREE.Vector3(-0.68, 0.62, 0.38).normalize();
export const uniforms = { uTime: { value: 0 }, uSun: { value: SUN }, uHaze: { value: 1 / 2600 }, uPlain: { value: 0 }, uEasy: { value: 0 }, uSoft: { value: softNoise() } };

/** Soft noise in four layers as a picture that repeats every 16 cells: looking it up is
 *  far cheaper than working it out again for every pixel of the land. */
function softNoise() {
  const S = 512, d = new Uint16Array(S * S), dice = new Float32Array(65536);
  for (let i = 0, s = 77; i < dice.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; dice[i] = (s >>> 8) / 16777216; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let sum = 0;
    for (let o = 0, n = 16, a = 0.5; o < 4; o++, n *= 2, a /= 2) {
      const u = (x / S) * n, v = (y / S) * n, i = Math.floor(u), j = Math.floor(v), f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), p = f(u - i), q = f(v - j);
      const at = (h: number, k: number) => dice[((((k % n) * 131 + (h % n)) * 7) ^ (o * 9176)) & 65535];
      sum += a * ((at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q);
    }
    d[y * S + x] = THREE.DataUtils.toHalfFloat(sum / 0.9375);
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export const GLSL = /* glsl */ `
  uniform float uTime, uHaze, uPlain, uEasy; uniform vec3 uSun; uniform sampler2D uSoft;
  float h21(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ return texture2D(uSoft,p*.0625).r; }
  // Deep blue above, pale at the horizon, clear blue air below it, warm near the sun.
  vec3 sky(vec3 d){
    float s=max(dot(d,uSun),0.), h=clamp(d.y,0.,1.);
    vec3 c=mix(${L('#d3e8f5')},${L('#6db0ec')},smoothstep(0.,.24,h));
    c=mix(c,${L('#1d5fb6')},smoothstep(.12,.85,h));
    c=mix(c,${L('#7fb7ee')},smoothstep(.0,-.3,d.y));
    float az=max(dot(d.xz,uSun.xz),0.)*1.28;
    return c+${L('#ffd6a0')}*(az*az*az*exp(-abs(d.y)*7.)*.16+pow(s,7.)*.14+pow(s,60.)*.5);
  }
  // Slow cloud shadows that travel over the land.
  float shade(vec2 w){ return mix(.34,1.,smoothstep(.66,.5,fbm(w/440.+uTime*vec2(.016,.010)))); }`;

interface Dress { key: string; vertex?: string; color?: string; normal?: string; uniforms?: Record<string, THREE.IUniform>; head?: string; clouds?: boolean }
// Sun shadows fade out where the shadow map ends, so there is no hard line.
const SHADOWS = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll('return mix( 1.0, shadow, shadowIntensity );',
  'vec2 rimuv=abs(shadowCoord.xy-.5); return mix(1.,shadow,shadowIntensity*(1.-smoothstep(.4,.495,max(rimuv.x,rimuv.y))));');
/**
 * Gives a standard material the look of this world: cloud shadows and a haze
 * that melts into the sky. Extra shader code can paint or move the surface.
 */
export function dress<T extends THREE.Material>(mat: T, o: Dress): T {
  mat.customProgramCacheKey = () => 'hd-' + o.key;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, o.uniforms);
    if (o.vertex) s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + o.vertex);
    s.fragmentShader = GLSL + '\n' + (o.head ?? '') + '\n' + s.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', SHADOWS)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 wv=(vec4(-vViewPosition,0.)*viewMatrix).xyz; vec3 wp=cameraPosition+wv; float roughMul=1.;
        ${o.color ?? ''}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (o.normal ?? ''))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${o.clouds === false ? '' : 'float cs=shade(wp.xz); reflectedLight.directDiffuse*=cs; reflectedLight.directSpecular*=cs;'}`)
      .replace('#include <fog_fragment>', `float fd=length(wv)*uHaze; gl_FragColor.rgb=mix(gl_FragColor.rgb, sky(wv/max(length(wv),.001)), (1.-exp(-fd*fd*fd*1.6))*.9);`);
  };
  return mat;
}

// ---- building smooth models ------------------------------------------------
export type V3 = [number, number, number];
export type Paint = string | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color);
export function part(g: THREE.BufferGeometry, paint: Paint, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) {
  const geo = g.index ? g.toNonIndexed() : g;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
  const n = geo.attributes.position.count, a = new Float32Array(n * 3), flat = typeof paint === 'string' ? lin(paint) : undefined;
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) (flat ?? (paint as Exclude<Paint, string>)(p.fromBufferAttribute(geo.attributes.position, i), q.fromBufferAttribute(geo.attributes.normal, i))).toArray(a, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size)));
  return geo;
}
export const model = (...parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;
/** Turned on a lathe: pairs of radius and position along the body. */
export const lathe = (pts: [number, number][], seg = 32) => new THREE.LatheGeometry(new THREE.SplineCurve(pts.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(pts.length * 4).map((p) => new THREE.Vector2(Math.max(0.001, p.x), p.y)), seg);
/** A flat shape with rounded edges, lying down. */
export function slab(s: THREE.Shape, thick: number, bevel = 0.35, curve = 10) {
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: curve });
  return g.translate(0, 0, -thick / 2).rotateX(-Math.PI / 2);
}
/** Wing outline: straight middle, rounded tips. */
export function wingShape(span: number, chord: number, tip = 0.62) {
  const s = new THREE.Shape(), w = span / 2, c = chord / 2, k = w - chord * tip;
  s.moveTo(-k, -c); s.lineTo(k, -c);
  s.bezierCurveTo(w - chord * 0.08, -c, w, -c * 0.5, w, c * 0.15);
  s.bezierCurveTo(w, c * 0.75, w - chord * 0.2, c, k, c);
  s.lineTo(-k, c);
  s.bezierCurveTo(-w + chord * 0.2, c, -w, c * 0.75, -w, c * 0.15);
  s.bezierCurveTo(-w, -c * 0.5, -w + chord * 0.08, -c, -k, -c);
  return s;
}
export function picture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A lighter copy for slow computers: points closer together than `cell` become one. */
export function thin(g: THREE.BufferGeometry, cell: number) {
  const p = g.attributes.position, names = Object.keys(g.attributes), sum = new Map<string, { n: number; v: number[][]; at: number }>(), of: { at: number }[] = [];
  for (let i = 0; i < p.count; i++) {
    const kind = g.attributes.kind ? g.attributes.kind.getX(i) : 0, c = g.attributes.color, key = [p.getX(i) / cell, p.getY(i) / cell, p.getZ(i) / cell].map(Math.round).join() + '|' + kind + (c ? '|' + Math.round(c.getX(i) * 9) + Math.round(c.getY(i) * 9) : '');
    let s = sum.get(key);
    if (!s) sum.set(key, (s = { n: 0, v: names.map((k) => new Array(g.attributes[k].itemSize).fill(0)), at: sum.size }));
    s.n++; names.forEach((k, a) => { for (let q = 0; q < s!.v[a].length; q++) s!.v[a][q] += g.attributes[k].getComponent(i, q); });
    of.push(s);
  }
  const out = new THREE.BufferGeometry(), all = [...sum.values()], ix = g.index, idx: number[] = [], n = ix ? ix.count : p.count, at = (i: number) => of[ix ? ix.getX(i) : i].at;
  names.forEach((k, a) => out.setAttribute(k, new THREE.BufferAttribute(new Float32Array(all.flatMap((s) => { const v = s.v[a].map((x) => x / s.n); if (k !== 'normal') return v; const l = Math.hypot(...v) || 1; return v.map((x) => x / l); })), g.attributes[k].itemSize)));
  for (let i = 0; i < n; i += 3) { const a = at(i), b = at(i + 1), c = at(i + 2); if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  out.setIndex(idx);
  return out;
}
