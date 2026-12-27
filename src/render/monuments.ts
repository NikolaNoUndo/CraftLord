// Two landmarks: the bronze trumpeter in the village square and the road sign to Viča.
import * as THREE from 'three';
import { DATA, LOW, SIZE } from '../art/trumpeter';
import { type V3, dress, lathe, lin, model, part, picture } from './kit';
import { plinth, wallMaterial } from './village';

type Ground = (x: number, y: number) => number;
const FIGURE = 13.5, PLINTH = 10.4, TURN = -0.95; // units per metre of the figure, height of the stone under it, he looks towards the sun

/** Unpacks the figure that tools/statue.py sculpts. Its colour says how open every spot is. */
function figure() {
  const raw = Uint8Array.from(atob(DATA), (c) => c.charCodeAt(0)), [n, m] = new Uint32Array(raw.buffer, 0, 2);
  const at = new Uint16Array(raw.buffer, 8, n * 3), side = new Int8Array(raw.buffer, 8 + n * 6, n * 3), open = raw.subarray(8 + n * 9, 8 + n * 10);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    pos[i * 3 + k] = LOW[k] + (at[k * n + i] / 4095) * SIZE; nor[i * 3 + k] = side[k * n + i] / 127; col[i * 3 + k] = (open[i] / 255) * (at[n + i] < 90 ? 0.6 : 1); // feet have worn the floor dull
  }
  const g = new THREE.BufferGeometry(), ix = new Uint16Array(raw.slice(8 + n * 10, 8 + n * 10 + m * 2).buffer);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g.setIndex(new THREE.BufferAttribute(ix, 1));
}

/** The trumpet, along z from the lips, with its top towards y. */
function trumpet() {
  const tube = (pts: V3[], r = 0.0098, seg = 40) => part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q)), false, 'centripetal'), seg, r, 10), '#ffffff');
  const ring = (x: number, y: number, z: number, r: number) => part(new THREE.TorusGeometry(r, 0.004, 6, 14), '#ffffff', [x, y, z]);
  const bell = lathe([[0.0105, 0], [0.0125, 0.06], [0.017, 0.12], [0.026, 0.165], [0.044, 0.196], [0.077, 0.214]], 36), inner = bell.clone(), ix = inner.index!;
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); }
  inner.computeVertexNormals();
  const A = 0.015, parts = [
    part(lathe([[0.0125, -0.004], [0.0125, 0.006], [0.0075, 0.022], [0.0065, 0.05]], 16), '#ffffff', [A, 0, 0], [Math.PI / 2, 0, 0]),
    tube([[A, 0, 0.03], [A, 0, 0.18], [A, 0, 0.35], [A, -0.012, 0.385], [A, -0.034, 0.398], [A, -0.056, 0.385], [A, -0.068, 0.35], [A, -0.068, 0.25]]),
    tube([[-A, -0.068, 0.19], [-A, -0.068, 0.12], [-A, -0.056, 0.085], [-A, -0.034, 0.072], [-A, -0.012, 0.085], [-A, 0, 0.12], [-A, 0, 0.25], [-A, 0, 0.41]], 0.0102),
    ...[bell, inner].map((g, i) => part(g, i ? '#8a8a8a' : '#ffffff', [-A, 0, 0.40], [Math.PI / 2, 0, 0])), part(new THREE.TorusGeometry(0.0775, 0.0042, 8, 40), '#ffffff', [-A, 0, 0.614]),
    ring(A, 0, 0.32, 0.012), ring(A, -0.068, 0.32, 0.012), ring(-A, 0, 0.40, 0.012), ring(A, 0, 0.055, 0.0105),
    part(new THREE.CylinderGeometry(0.004, 0.004, 0.034, 6), '#ffffff', [0, 0, 0.30], [0, 0, Math.PI / 2]),
  ];
  for (const z of [0.186, 0.216, 0.246]) parts.push(
    part(new THREE.CylinderGeometry(0.0135, 0.0135, 0.118, 14), '#ffffff', [0, -0.030, z]), part(new THREE.CylinderGeometry(0.0155, 0.0155, 0.008, 14), '#ffffff', [0, 0.029, z]),
    part(new THREE.CylinderGeometry(0.0155, 0.0135, 0.010, 14), '#ffffff', [0, -0.090, z]), part(new THREE.CylinderGeometry(0.0045, 0.0045, 0.036, 8), '#ffffff', [0, 0.046, z]), part(new THREE.CylinderGeometry(0.010, 0.010, 0.005, 12), '#ffffff', [0, 0.064, z]));
  // From the lips, a little upwards.
  return model(...parts).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0.94, -0.342), new THREE.Vector3(0, 0.342, 0.94)).setPosition(0, 1.6, 0.15));
}

/** Old bronze: warm and polished where it stands out, brown in the hollows, a breath of green where rain stays. */
const bronze = () => {
  const mat = dress(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.45, envMapIntensity: 1 }), {
  key: 'bronze', color: `
    float open=vColor.r, worn=smoothstep(.86,1.,open), spot=vn(wp.xz*1.3+wp.y*.9)*.6+vn(wp.xy*4.1+wp.z*3.)*.4, rain=smoothstep(.55,.8,vn(vec2(wp.x*2.3+wp.z*2.3,wp.y*.28)));
    diffuseColor.rgb=mix(vec3(.022,.010,.006),mix(vec3(.19,.080,.028),vec3(.56,.285,.105),worn),smoothstep(.30,.86,open))*(.74+.5*spot);
    float green=clamp((1.-worn)*.5*smoothstep(.4,.7,spot)+rain*.22*(1.-worn*.7),0.,.5);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.040,.115,.085),green);`,
  });
  // Hollows are dull, what stands out shines.
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => { base.call(mat, s, r); s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.95,roughness,smoothstep(.55,.95,open));').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*smoothstep(.2,.8,open);'); };
  return mat;
};

/** A letter is a few strokes of one width, like on a real sign, so no font has to be loaded. */
const LETTERS: Record<string, { wide: number; path: string; fill?: string }> = {
  V: { wide: 74, path: 'M8 0L37 91L66 0' }, i: { wide: 30, path: 'M15 31V100', fill: 'M6 1H24V18H6Z' },
  č: { wide: 60, path: 'M51 48Q48 39 34 39Q14 39 14 65Q14 92 34 92Q48 92 51 82M17 3L33 18L49 3' },
  a: { wide: 60, path: 'M47 100V58Q47 39 31 39Q19 39 15 48M47 64H30Q13 64 13 79Q13 92 28 92Q43 92 47 80' },
};
const face = (toRight: boolean) => picture(1024, 432, (c) => {
  const frame = (inset: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.roundRect(inset, inset, 1024 - inset * 2, 432 - inset * 2, r); c.fill(); };
  c.fillStyle = '#e9b400'; c.fillRect(0, 0, 1024, 432); frame(0, 50, '#ffc91f'); frame(14, 42, '#15130f'); frame(34, 26, '#ffc91f');
  c.strokeStyle = c.fillStyle = '#15130f'; c.lineJoin = 'miter';
  const k = 2.55; let x = toRight ? 92 : 1024 - 92 - k * [...'Viča'].reduce((s, l) => s + LETTERS[l].wide, 0);
  for (const l of 'Viča') { const g = LETTERS[l]; c.save(); c.translate(x, 88); c.scale(k, k); c.lineWidth = l === 'V' ? 18 : 17; c.stroke(new Path2D(g.path)); if (g.fill) c.fill(new Path2D(g.fill)); c.restore(); x += g.wide * k; }
  c.translate(toRight ? 1024 - 92 : 92, 216); if (toRight) c.scale(-1, 1);
  c.fill(new Path2D('M0 0L116 -92V-30H262V30H116V92Z'));
});

/** A yellow board on one post. `west` is the side of the village it points to. */
function sign() {
  const W = 40, H = W * 432 / 1024, TOP = 32, y = TOP - H / 2, group = new THREE.Group();
  const steel = dress(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.5 }), { key: 'post' });
  const frame = new THREE.Mesh(model(
    part(new THREE.CylinderGeometry(0.72, 0.72, TOP + 5, 16), '#a9adb0', [0, (TOP + 1) / 2 - 2, 0]), part(new THREE.SphereGeometry(0.74, 14, 8), '#a9adb0', [0, TOP + 1, 0]),
    part(new THREE.CylinderGeometry(1.9, 2.3, 2.4, 16), '#a39c90', [0, 0.4, 0]), part(new THREE.BoxGeometry(W, H, 0.5), '#8f9396', [0, y, 1.0]), part(new THREE.BoxGeometry(W, H, 0.5), '#8f9396', [0, y, -1.0]),
    ...[-0.32, 0.32].map((k) => part(new THREE.BoxGeometry(3, 0.7, 2.2), '#7d8184', [0, y + H * k, 0]))), steel);
  group.add(frame);
  for (const back of [false, true]) {
    const map = face(back), board = new THREE.Mesh(new THREE.PlaneGeometry(W, H), dress(new THREE.MeshStandardMaterial({ map, roughness: 0.55, emissive: lin('#ffffff'), emissiveMap: map, emissiveIntensity: 0.14 }), { key: 'board' }));
    board.position.set(0, y, back ? -1.27 : 1.27); board.rotation.y = back ? Math.PI : 0; board.receiveShadow = true;
    group.add(board);
  }
  frame.castShadow = frame.receiveShadow = true;
  return group;
}

export function monuments(props: { kind: string; x: number; y: number }[], ground: Ground) {
  const out: THREE.Object3D[] = [];
  for (const p of props) {
    if (p.kind === 'statue') {
      const g = new THREE.Group(), base = plinth(PLINTH), metal = bronze();
      const stone = new THREE.Mesh(base.solid, wallMaterial()), lamps = new THREE.Mesh(base.glow, new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.1, 2.1, 2.1) }));
      const man = new THREE.Mesh(figure(), metal), horn = new THREE.Mesh(trumpet(), metal);
      for (const m of [man, horn]) { m.scale.setScalar(FIGURE); m.position.set(-Math.sin(TURN) * 0.14 * FIGURE, PLINTH, -Math.cos(TURN) * 0.14 * FIGURE); m.rotation.y = TURN; }
      for (const m of [stone, man, horn]) m.castShadow = m.receiveShadow = true;
      g.add(stone, lamps, man, horn); g.position.set(p.x, ground(p.x, p.y), p.y); out.push(g);
    } else if (p.kind === 'sign') { const s = sign(); s.position.set(p.x, ground(p.x, p.y), p.y); s.rotation.y = 0.12; out.push(s); }
  }
  return out;
}
