// Everything that grows, placed on the land: woods, bushes, reeds, stones, hay.
import * as THREE from 'three';
import { WORLD } from '../sim/config';
import type { GameMap } from './map';
import { noise } from './noise';
import { L, dress, lin } from './kit';
import { type Land, RIPE } from './land';
import { nature } from './models';

const pal = (...h: string[]) => h.map(lin);
const WOODS = [pal('#4a7440', '#648a49', '#547f50'), pal('#74924a', '#8a9f52', '#688847'), pal('#446f54', '#578466', '#628e60')];
const AUTUMN = pal('#cf8f48', '#c6a350', '#b87048'), PINES = pal('#2f6a48', '#3b7a55', '#467f50', '#2c6152'), BUSH = pal('#708f4a', '#5d7a42', '#889c56'), REEDS = pal('#93a552', '#7c9a4a', '#b3ac62'), STONES = pal('#b4afa2', '#a3a5a3', '#c4baa6');

/** Leaves: fluffy dissolving edges, speckled light, and a gentle wind. */
function leaf(grain: THREE.IUniform) {
  const mat = dress(new THREE.MeshLambertMaterial({ vertexColors: true, alphaToCoverage: true }), {
    key: 'leaf', uniforms: { grain }, head: 'uniform sampler2D grain; varying vec3 vPuff;',
    vertex: `vPuff=mat3(instanceMatrix)*puff.xyz; vec3 ip=vec3(instanceMatrix[3]); float sway=smoothstep(1.,22.,position.y)*puff.w;
      transformed.xz+=sway*vec2(sin(uTime*1.3+ip.x*.031+ip.z*.02),cos(uTime*1.1+ip.z*.037))*.8+sway*sin(uTime*3.6+position.y*.8+position.x*.5+ip.x)*.13;`,
    color: `float soft=step(.01,dot(vPuff,vPuff));
      if(uEasy>.5){ float l=texture2D(grain,(wp.xz+wp.y*vec2(.62,-.71))/34.).b; diffuseColor.rgb*=mix(1.,.62+l*.86,mix(.4,1.,soft)); } else {
      vec2 lu=wp.xz+wp.y*vec2(.62,-.71); vec4 l1=texture2D(grain,lu/58.), l2=texture2D(grain,lu.yx/21.+.4); vec3 vd=normalize(wv);
      float leafy=l1.b*.5+l2.b*.5, face=soft>.5?dot(normalize(vPuff),-vd):1.;
      diffuseColor.rgb*=mix(1.,.5+leafy*.72+l1.g*.28,mix(.4,1.,soft));
      diffuseColor.rgb+=diffuseColor.rgb*${L('#ffe9a8')}*(pow(max(dot(vd,uSun),0.),3.)*.8+.35*smoothstep(.45,.0,face))*soft;
      diffuseColor.a=soft>.5?smoothstep(.06,.3,face+(leafy-.5)*1.25):1.; }`,
  });
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => { base.call(mat, s, r); s.vertexShader = 'attribute vec4 puff; varying vec3 vPuff;\n' + s.vertexShader; };
  return mat;
}

export function grow(map: GameMap, land: Land): THREE.Object3D[] {
  const kinds = nature(), mat = leaf(land.grain), rnd = noise(31), zone = noise(8), q = new THREE.Quaternion(), e = new THREE.Euler(), tint = new THREE.Color();
  const lists = new Map<string, { kind: string; cx: number; cy: number; at: THREE.Matrix4[]; tone: THREE.Color[] }>();
  const put = (kind: string, x: number, y: number, s: number, tall: number, turn: number, color: THREE.Color, sink = 0.5, lean = 0) => {
    const size = /tree|pine/.test(kind) ? 320 : 480, i = Math.floor(x / size), j = Math.floor(y / size), key = kind + i + '_' + j, cx = (i + 0.5) * size, cy = (j + 0.5) * size;
    let l = lists.get(key);
    if (!l) lists.set(key, (l = { kind, cx, cy, at: [], tone: [] }));
    l.at.push(new THREE.Matrix4().compose(new THREE.Vector3(x - cx, land.height(x, y) - sink * s, y - cy), q.setFromEuler(e.set(lean * Math.sin(turn * 7), turn, lean * Math.cos(turn * 5))), new THREE.Vector3(s, s * tall, s)));
    l.tone.push(color.clone());
  };
  const pick = (list: THREE.Color[], a: number, b: number) => tint.copy(list[Math.floor(a * list.length) % list.length]).lerp(list[Math.floor(a * list.length + 1) % list.length], b * 0.7).multiplyScalar(0.86 + b * 0.3);

  map.props.forEach((p, i) => {
    const { x, y } = p, r = rnd(i * 1.37, i * 0.73), luck = Math.sin(i * 127.1 + 3.7) * 43758.5453, u = luck - Math.floor(luck), v = (u * 97.3) % 1, w = (u * 31.7) % 1;
    const wet = land.edge('water', x, y), road = land.edge('path', x, y);
    if (/tree|pine|rust/.test(p.kind)) {
      if (wet > -5 || road > -3) return;
      const deep = land.edge('forest', x, y), rim = deep < 9;
      if (u > 0.54) { if (rim && u < 0.78) { put('bush', x, y, 0.6 + v * 0.55, 0.9 + w * 0.3, u * 40, pick(BUSH, v, w)); land.shade(x, y, 6, 0.4); } return; }
      const s = (rim ? 0.62 : 0.8) + v * 0.42 + (w > 0.93 ? 0.3 : 0), grove = zone(x / 210 + 3, y / 210), warm = zone(x / 95 + 40, y / 95);
      if (p.kind.startsWith('pine')) put(v > 0.45 ? 'pine0' : 'pine1', x, y, s * 1.02, 0.88 + r * 0.42, u * 40, pick(PINES, w, v), 0.5, 0.03);
      else {
        const gold = warm > 0.83 && w < 0.6, k = grove > 0.56 ? 1 : grove < 0.36 ? 2 : 0, form = w < 0.34 ? 'tree0' : w < 0.62 ? 'tree1' : w < 0.8 || k === 2 ? 'tree2' : k === 1 ? 'tree3' : 'tree0';
        put(form, x, y, s, 0.86 + r * 0.3, u * 40, pick(gold ? AUTUMN : WOODS[v > 0.84 ? (k + 1) % 3 : k], r, w), 0.5, 0.05);
      }
      land.shade(x, y, (rim ? 11 : 13) * s, 0.5);
    } else if (/bush|rock|hay/.test(p.kind)) {
      const kind = p.kind.replace(/\d/, '');
      if (wet > -3 || (road > -1 && kind !== 'hay')) return;
      if (kind === 'hay') { const f = map.crop[(Math.floor(y) >> 2) * (WORLD >> 2) + (Math.floor(x) >> 2)]; if (!RIPE(f) || land.edge('crop', x, y) < 6) return; put('hay', x, y, 0.8 + v * 0.25, 1, u * 40, tint.setScalar(1)); }
      else if (kind === 'rock') put('rock', x, y, 0.55 + v * 0.6, 0.7 + r * 0.4, u * 40, pick(STONES, v, w), 0.4, 0.15);
      else put('bush', x, y, 0.62 + v * 0.62, 0.85 + r * 0.3, u * 40, pick(BUSH, v, w));
      land.shade(x, y, 7, 0.5);
    } else if (!/castle/.test(p.kind)) land.shade(x, y, /church|mill/.test(p.kind) ? 19 : 14, 0.6);
  });

  // Along the river: reeds where the bank is grassy, stones where it is sand.
  land.river.forEach((p, i) => {
    if (p.y < 6 || p.y > WORLD - 6 || Math.abs(p.y - map.bridge.y) < 26) return;
    for (const side of [-1, 1]) for (let k = 0; k < 2; k++) {
      const a = rnd(i * 3.7 + k * 11, side * 5 + 9), b = rnd(i * 2.9 + 50, side * 7 + k * 3 + 20), out = side * (p.half + (a - 0.5) * 3 - 0.6), along = (b - 0.5) * 6, x = p.x + p.ty * out + p.tx * along, y = p.y - p.tx * out + p.ty * along;
      if (x < 4 || x > WORLD - 4 || y < 4 || y > WORLD - 4 || land.edge('water', x, y) > 3) continue;
      const sand = land.sandy(x, y), clump = zone(p.along / 34 + side * 9, 60);
      if (sand < 0.35 && clump > 0.42) put('reed', x, y, 0.7 + b * 0.6, 0.85 + a * 0.4, a * 40, pick(REEDS, a, b), -0.6);
      else if (sand > 0.5 && k === 0 && clump > 0.66) put('stone', x, y, 0.5 + b * 0.9, 0.7 + a * 0.4, a * 40, pick(STONES, b, a), -0.3, 0.2);
    }
  });

  // A chunk far from the camera is drawn with lighter plants, the farthest with fewer
  // of them, or without small ones. Shadows always come from the light version.
  return [...lists.values()].map((l) => {
    const lod = new THREE.LOD(), n = l.at.length, [near, away] = kinds[l.kind];
    // In mixed order, so that leaving out the last ones thins the wood evenly.
    for (let i = n - 1; i > 0; i--) { const k = (i * 7919 + 13) % (i + 1); [l.at[i], l.at[k]] = [l.at[k], l.at[i]]; [l.tone[i], l.tone[k]] = [l.tone[k], l.tone[i]]; }
    let first: THREE.InstancedMesh | undefined;
    const build = (geo: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(geo, mat, first ? 1 : n);
      if (first) { m.instanceMatrix = first.instanceMatrix; m.instanceColor = first.instanceColor; m.count = n; } // the same places, stored once
      else { l.at.forEach((x, i) => { m.setMatrixAt(i, x); m.setColorAt(i, l.tone[i]); }); first = m; }
      m.castShadow = m.receiveShadow = true; return m;
    };
    const full = build(near), group = new THREE.Group().add(full);
    lod.position.set(l.cx, 0, l.cy);
    lod.addLevel(group, 0);
    if (away) {
      const light = build(away), caster = build(away);
      full.castShadow = false;
      caster.onBeforeRender = () => { caster.count = 0; };
      caster.onAfterRender = () => { caster.count = n; };
      group.add(caster);
      const few = build(away);
      few.count = Math.ceil(n * 0.6);
      lod.addLevel(light, 720, 0.04); lod.addLevel(few, 1400, 0.04);
    } else if (/reed|stone/.test(l.kind)) lod.addLevel(new THREE.Object3D(), 1250, 0.04);
    return lod;
  });
}
