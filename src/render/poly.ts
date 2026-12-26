// The low-poly view: real 3D models with flat colours, no outlines and no
// smooth shading. Everything is built from simple shapes in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD, ZEP } from '../sim/config';
import { PICKUPS, type PickupKind, type Plane, type Sim } from '../sim/sim';
import type { GameMap } from './map';
import { noise } from './px';
import { pixelTexture } from './scene';
import { crateFace, face } from './sprites';
import { MAXP, View } from './view';

const SKY = '#c9dfe8';
const PAINT = [
  { main: '#ef5a3c', light: '#ffb257', dark: '#a8324a' }, { main: '#3f8fd9', light: '#9be0f2', dark: '#2b4c94' },
  { main: '#8b5fd0', light: '#e0a6f0', dark: '#51368c' }, { main: '#22a58b', light: '#b9ec8c', dark: '#17646b' },
  { main: '#c9cbd2', light: '#ffffff', dark: '#6f7690' }, { main: '#f0a92e', light: '#fff0a0', dark: '#a85c2c' },
  { main: '#3c4163', light: '#ff6a5a', dark: '#23253f' }, { main: '#ee7fa8', light: '#ffe0d8', dark: '#9c4378' },
];

type V3 = [number, number, number];
/** One coloured piece of a model. */
function part(g: THREE.BufferGeometry, color: string, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv'); geo.deleteAttribute('normal');
  geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size)));
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
function model(...parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals(); // no shared corners, so every face stays flat
  return g;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const rod = (top: number, bottom: number, h: number, sides: number) => new THREE.CylinderGeometry(top, bottom, h, sides);
const ball = (r: number, detail = 0) => new THREE.IcosahedronGeometry(r, detail);
/** A gabled roof, ridge along x. */
function roof(w: number, h: number, d: number) {
  const g = new THREE.BufferGeometry(), x = w / 2, z = d / 2;
  const a = [-x, 0, z], b = [x, 0, z], c = [x, h, 0], e = [-x, h, 0], f = [-x, 0, -z], k = [x, 0, -z];
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, e, k, f, e, k, e, c, b, k, c, f, a, e].flat(), 3));
  return g;
}

function propModels(): Record<string, THREE.BufferGeometry> {
  const tree = (c1: string, c2: string) => model(part(rod(1.2, 1.8, 7, 4), '#8a5648', [0, 3, 0]), part(ball(7.6), c1, [0, 11, 0], [0.3, 0.5, 0], [1.05, 1, 1.05]), part(ball(5.6), c2, [-1.5, 16.5, -1], [0.8, 0.3, 0.4]));
  const pine = (c1: string, c2: string) => model(part(rod(1.2, 1.6, 6, 4), '#6d4650', [0, 2, 0]), part(rod(0, 8, 13, 5), c1, [0, 10, 0]), part(rod(0, 6, 11, 5), c2, [0, 18, 0], [0, 0.6, 0]));
  const house = (wall: string, top: string, tall: number) => model(
    part(box(17, tall, 13), wall, [0, tall / 2, 0]), part(roof(20, 8, 16), top, [0, tall, 0]),
    part(box(3, 5, 3), '#8c4a4e', [5, tall + 6, -3]),
    part(box(3.4, 6, 0.6), '#5b3345', [-3, 3, 6.6]), part(box(3.4, 3, 0.6), '#ffe08a', [4, tall * 0.55, 6.6]), part(box(3.4, 3, 0.6), '#ffe08a', [-3, tall * 0.55, -6.6]), part(box(0.6, 3, 3.4), '#ffe08a', [8.6, tall * 0.55, 0]));
  const tower = (x: number, z: number, h: number) => [part(rod(6, 7, h, 6), '#d9b9a6', [x, h / 2, z]), part(rod(7.4, 6.4, 3, 6), '#b98f88', [x, h, z]), part(rod(0, 7, 11, 6), '#d2484c', [x, h + 6.5, z]), part(box(2, 4, 0.8), '#ffe08a', [x, h * 0.65, z + 6.2])];
  const ruin = (a: number) => model(part(box(4, 15, 4), '#cdb3a4', [-10, 7, 0]), part(box(4, 9, 4), '#b3938c', [-4, 4, a]), part(box(10, 6, 3), '#cdb3a4', [7, 3, -2]), part(box(4, 18, 4), '#b3938c', [12, 9, 4]), part(ball(3), '#a3817f', [2, 1, 7]));
  return {
    tree0: tree('#3f6f49', '#588a55'), tree1: tree('#527f46', '#76a057'), tree2: tree('#3a6b5b', '#4f8770'),
    rust: tree('#8f6147', '#b98a58'),
    pine0: pine('#2f5a49', '#3f7159'), pine1: pine('#34604f', '#4b7d5f'),
    bush: model(part(ball(4.5), '#5a8a4c', [0, 2.5, 0], [0.4, 0, 0], [1.2, 0.9, 1]), part(ball(2.8), '#86a95c', [3, 3, 1.5])),
    rock: model(part(ball(5), '#9a9c94', [0, 2, 0], [0.5, 0.2, 0], [1.2, 0.9, 1]), part(ball(3), '#b9bab0', [4, 1.5, 2])),
    house0: house('#fff0d6', '#d9563f', 9), house1: house('#f7d9b8', '#e8894a', 8),
    house2: house('#e9e6e4', '#4d5a7c', 10), house3: house('#fff0d6', '#5f7396', 8),
    house4: house('#f7d9b8', '#8f4a78', 9), house5: house('#e9e6e4', '#b0568c', 10),
    castle: model(...tower(-24, 12, 26), ...tower(24, 12, 26), ...tower(-20, -20, 32), ...tower(20, -20, 32),
      part(box(48, 15, 5), '#e8cdb6', [0, 7.5, 12]), part(box(44, 17, 5), '#d9b9a6', [0, 8.5, -20]), part(box(5, 15, 32), '#d9b9a6', [-23, 7.5, -4]), part(box(5, 15, 32), '#d9b9a6', [23, 7.5, -4]),
      part(box(20, 27, 16), '#e8cdb6', [0, 13.5, -6]), part(roof(24, 12, 20), '#d2484c', [0, 27, -6]), part(box(8, 10, 1), '#5b3345', [0, 5, 14.8]), part(box(3, 5, 1), '#ffe08a', [-5, 19, 2.3]), part(box(3, 5, 1), '#ffe08a', [5, 19, 2.3])),
    church: model(part(box(10, 26, 10), '#fff0d6', [-9, 13, 0]), part(rod(0, 8, 17, 4), '#3f7a92', [-9, 34, 0], [0, 0.785, 0]), part(box(20, 12, 12), '#f7d9b8', [6, 6, 0]), part(roof(22, 8, 15), '#4c8ea6', [6, 12, 0]), part(box(3, 6, 0.6), '#ffe08a', [2, 6, 6.2]), part(box(3, 6, 0.6), '#ffe08a', [9, 6, 6.2]), part(box(3, 5, 0.6), '#ffe08a', [-9, 18, 5.2])),
    windmill: model(part(rod(5, 9, 28, 6), '#fff0d6', [0, 14, 0]), part(rod(0, 7, 8, 6), '#d9563f', [0, 32, 0]), part(box(4, 7, 1), '#5b3345', [0, 3.5, 8]), part(box(3, 3, 1), '#ffe08a', [0, 16, 6.6])),
    ruin0: ruin(5), ruin1: ruin(-6),
    hay: model(part(rod(4, 4, 6, 7), '#ffd36b', [0, 4, 0], [0, 0.4, 1.57]), part(rod(2.4, 2.4, 6.3, 7), '#e09b3d', [0, 4, 0], [0, 0.4, 1.57])),
  };
}

const flatMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

interface Craft { root: THREE.Group; tilt: THREE.Group; prop: THREE.Object3D; mat: THREE.MeshLambertMaterial; scarf: THREE.Mesh; line: THREE.LineSegments }

export class PolyView extends View {
  protected rows = 380;
  protected alt = 270; // high above the hills and treetops
  camera = new THREE.PerspectiveCamera(52, 1, 8, 2600);
  private sun = new THREE.DirectionalLight('#fff1d6', 1.6);
  private crafts: Craft[] = [];
  private bullets: THREE.InstancedMesh;
  private chunks: THREE.InstancedMesh;
  private blades: THREE.Mesh;
  private crateModels = new Map<number, THREE.Group>();
  private crateMats: Record<string, THREE.Material> = {};
  private zep: { root: THREE.Group; mat: THREE.MeshLambertMaterial; props: THREE.Object3D[] };
  private zepFlash = 0;
  private clouds = new THREE.Group();

  constructor(gl: THREE.WebGLRenderer, map: GameMap) {
    super(gl);
    gl.shadowMap.type = THREE.BasicShadowMap; // hard edges fit the style
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 700, 1700);
    this.scene.add(new THREE.HemisphereLight('#f4f8f6', '#7f8f8c', 1.75), this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -680, right: 680, top: 680, bottom: -680, near: 10, far: 1700 });
    this.sun.shadow.bias = -0.002;

    this.addGround(map);
    this.addProps(map);
    this.addClouds();
    const sail = (a: number) => [part(box(1.2, 24, 1), '#8a5648', [Math.sin(a) * -12, Math.cos(a) * 12, 0], [0, 0, a]), part(box(5, 17, 0.6), '#fff8e4', [Math.sin(a) * -14 + Math.cos(a) * 3, Math.cos(a) * 14 + Math.sin(a) * 3, 0], [0, 0, a])];
    this.blades = new THREE.Mesh(model(...[0, 1, 2, 3].flatMap((k) => sail((k * Math.PI) / 2))), flatMaterial());
    this.blades.position.set(map.mill.x, map.height(map.mill.x, map.mill.y) + 29, map.mill.y + 9);
    this.blades.castShadow = true;
    this.scene.add(this.blades);

    for (const k of PICKUPS) this.crateMats[k] = new THREE.MeshLambertMaterial({ map: pixelTexture(crateFace(k)) });
    this.bullets = this.makeBullets(1.8);
    this.chunks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.62, 0), new THREE.MeshLambertMaterial({ emissive: '#ffffff', emissiveIntensity: 0 }), MAXP);
    this.chunks.frustumCulled = false;
    this.chunks.setColorAt(0, new THREE.Color());
    this.scene.add(this.chunks);
    this.zep = this.makeZep();
  }

  resize(w: number, h: number, dpr: number) {
    super.resize(w, h, dpr);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  // ---- world ---------------------------------------------------------------
  /** Gentle hills wearing the same tiles as the 2D map. */
  private addGround(map: GameMap) {
    const N = 180, S = WORLD / N, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { pos.push(i * S, map.height(i * S, j * S), j * S); uv.push(i / N, 1 - j / N); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, d = a + N + 1; idx.push(a, d, a + 1, a + 1, d, d + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const tex = pixelTexture(map.canvas);
    tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8;
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    mat.color.setRGB(1.28, 1.28, 1.2);
    const ground = new THREE.Mesh(g, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    const planks: THREE.BufferGeometry[] = [];
    for (let k = -4; k <= 4; k++) planks.push(part(box(7.4, 1.6, 17), k % 2 ? '#b77a55' : '#cf9468', [k * 8, 5 - Math.abs(k) * 0.9, 0]));
    for (const z of [-8, 8]) planks.push(part(box(70, 1.4, 1.4), '#8a5648', [0, 9, z]));
    const bridge = new THREE.Mesh(model(...planks), flatMaterial());
    bridge.position.set(map.bridge.x, 0, map.bridge.y);
    bridge.castShadow = bridge.receiveShadow = true;
    this.scene.add(bridge);
  }

  private addProps(map: GameMap) {
    const models = propModels(), lists: Record<string, { x: number; y: number; s: number }[]> = {}, rnd = noise(31);
    map.props.forEach((p, i) => {
      const r = rnd(i * 1.37, i * 0.73);
      // Bigger and fewer than in the pixel view: chunky shapes read better.
      const wood = /tree|pine|rust/.test(p.kind);
      const luck = Math.sin(i * 127.1 + 3.7) * 43758.5453;
      if (wood && luck - Math.floor(luck) > 0.42) return; // thinned at random, not in rows
      const kind = p.kind.startsWith('tree') ? 'tree' + (i % 3) : p.kind.replace(/^(rust|bush|rock)\d/, '$1');
      // Grouped by area, so whatever is off screen is not drawn.
      (lists[kind + ':' + Math.floor(p.x / 480) + ':' + Math.floor(p.y / 480)] ??= []).push({ x: p.x, y: p.y, s: wood ? 0.85 + r * 0.6 : /bush|rock|hay/.test(kind) ? 0.8 + r * 0.5 : 1 });
    });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
    for (const [key, list] of Object.entries(lists)) {
      const kind = key.split(':')[0];
      const mesh = new THREE.InstancedMesh(models[kind], flatMaterial(), list.length);
      list.forEach((p, i) => {
        const r = rnd(p.x * 0.31, p.y * 0.37), fixed = /castle|church|windmill/.test(kind);
        q.setFromAxisAngle(up, fixed ? 0 : r * 6.283);
        m.compose(new THREE.Vector3(p.x, map.height(p.x, p.y) - 0.5, p.y), q, new THREE.Vector3(p.s, p.s * (0.9 + r * 0.25), p.s));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, tint.setScalar(fixed ? 1 : 0.94 + r * 0.12));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = !/tree|pine|rust|bush/.test(kind);
      this.scene.add(mesh);
    }
  }

  /** Soft clouds: the shading is painted on, so they stay light and calm. */
  private addClouds() {
    const puff = (k: number) => {
      const g = model(...[[0, 3, 0, 17], [18, 0, 3, 12], [-18, 0, -2, 12.5], [7, 1, 12, 11], [-6, 1, -12, 11]].map(([x, y, z, r], i) => part(ball(r, 1), '#ffffff', [x + ((k * 5 + i * 3) % 5) - 2, y, z], [k, i, 0], [1, 0.78, 1])));
      const n = g.attributes.normal, c = g.attributes.color, low = new THREE.Color('#bccfda'), high = new THREE.Color('#fdfcf6'), t = new THREE.Color();
      for (let i = 0; i < n.count; i++) { t.lerpColors(low, high, Math.min(1, Math.max(0, n.getY(i) * 0.62 + 0.48 - n.getX(i) * 0.12))); c.setXYZ(i, t.r, t.g, t.b); }
      return g;
    };
    const g = [0, 1, 2].map(puff), mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    for (let k = 0; k < 24; k++) { // a few drift between the planes and the ground
      const m = new THREE.Mesh(g[k % 3], mat);
      m.position.set(((k * 0.618) % 1) * WORLD, 110 + (k % 3) * 26, ((k + 0.5) / 24) * WORLD);
      m.scale.setScalar(0.7 + (k % 3) * 0.2);
      m.rotation.y = k * 2.4;
      this.clouds.add(m);
    }
    this.scene.add(this.clouds);
    // A closed bank of clouds round the edge of the map, higher further out.
    const rnd = noise(61), per = 36, up = new THREE.Vector3(0, 1, 0), lists: THREE.Matrix4[][] = [[], [], []];
    for (let row = 0; row < 7; row++) for (let i = 0; i < per; i++) for (let side = 0; side < 4; side++) {
      const t = (i + rnd(i * 1.9, side + row * 7)) / per, o = -6 + row * 74 + rnd(i * 2.3, side * 3 + row) * 40, u = -420 + t * (WORLD + 840);
      const p = side === 0 ? [u, -o] : side === 1 ? [u, WORLD + o] : side === 2 ? [-o, u] : [WORLD + o, u], s = 1.9 + rnd(i * 0.9, side + 20) + row * 0.35;
      lists[(i + row) % 3].push(new THREE.Matrix4().compose(new THREE.Vector3(p[0], row * 15 + rnd(i * 3.1, side) * 14, p[1]), new THREE.Quaternion().setFromAxisAngle(up, i * 1.7 + side), new THREE.Vector3(s, s, s)));
    }
    lists.forEach((l, k) => {
      const bank = new THREE.InstancedMesh(g[k], mat, l.length);
      l.forEach((m, i) => bank.setMatrixAt(i, m));
      bank.frustumCulled = false;
      this.scene.add(bank);
    });
    // Below everything, so no gap ever shows the sky.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshBasicMaterial({ color: '#d3e0e5' }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(WORLD / 2, -20, WORLD / 2);
    this.scene.add(floor);
  }

  // ---- things that fly -----------------------------------------------------
  private sticker(c: HTMLCanvasElement, w: number, h: number) {
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: pixelTexture(c), alphaTest: 0.5, side: THREE.DoubleSide }));
  }

  private addCraft(i: number): Craft {
    const l = PAINT[i % PAINT.length], root = new THREE.Group(), tilt = new THREE.Group(), ship = new THREE.Group();
    const bodyMat = flatMaterial(), flat: V3 = [-Math.PI / 2, 0, 0];
    const strut = (x: number, z: number) => part(box(0.9, 8, 0.9), '#5b3345', [x, 2.6, z]);
    const body = new THREE.Mesh(model(
      part(rod(4.4, 1.7, 19, 6), l.main, [0, 1, 1], flat), part(rod(3.4, 4.8, 4, 6), l.light, [0, 1, -10], flat), part(rod(1, 1.6, 2, 5), l.dark, [0, 1, -12.8], flat),
      part(box(33, 1.5, 8.5), l.main, [0, 7, -4]), part(box(5, 1.7, 8.7), l.light, [-14.2, 7, -4]), part(box(5, 1.7, 8.7), l.light, [14.2, 7, -4]),
      part(box(26, 1.3, 7), l.dark, [0, -1.4, -3]), strut(-10, -2), strut(10, -2), strut(-10, -6), strut(10, -6),
      part(box(13, 1.1, 5), l.main, [0, 1.6, 10]), part(box(1.2, 7, 5.4), l.light, [0, 5, 10.4]),
      part(rod(2.2, 2.2, 1.4, 6), '#3a2f45', [-4, -5.6, -5], [0, 0, 1.57]), part(rod(2.2, 2.2, 1.4, 6), '#3a2f45', [4, -5.6, -5], [0, 0, 1.57]), part(box(8, 0.8, 1), '#5b3345', [0, -4.4, -5]),
      // The pilot: a small robot with an antenna.
      part(box(4.6, 4, 4), i ? '#d8dbe6' : '#ffb257', [0, 6.4, 3.2]), part(box(3.6, 1.6, 0.6), '#2a2230', [0, 6.6, 1.1]), part(box(0.6, 2.6, 0.6), '#5b3345', [0, 9.4, 3.2]), part(ball(1), '#ff5a4d', [0, 11, 3.2]),
    ), bodyMat);
    body.castShadow = true;
    const wing = this.sticker(face(i > 0), 12.5, 8.75);
    wing.rotation.x = -Math.PI / 2;
    wing.position.set(0, 7.9, -4);
    const prop = new THREE.Mesh(model(part(box(15, 1.5, 0.6), '#fff8e4'), part(box(1.5, 15, 0.6), '#fff8e4')), flatMaterial());
    prop.position.set(0, 1, -13.6);
    const scarf = new THREE.Mesh(model(part(box(1.8, 0.7, 7), '#ffd84f', [0, 0, 3.5]), part(box(1.8, 0.7, 5), '#ff8a4d', [0, 0, 9])), flatMaterial());
    scarf.position.set(0, 5, 5);
    ship.add(body, wing, prop, scarf);
    tilt.rotation.order = 'YXZ';
    tilt.add(ship);
    root.add(tilt);
    this.scene.add(root);
    return { root, tilt, prop, mat: bodyMat, scarf, line: this.makeTrail('#ffffff') };
  }

  private makeZep() {
    const root = new THREE.Group(), mat = flatMaterial(), N = 8, L = ZEP.half, R = 19, pos: number[] = [], col: number[] = [], c = new THREE.Color();
    const at = (k: number, a: number) => { const t = (k / N) * 2 - 1, r = R * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.4)); return [Math.cos(a) * r, Math.sin(a) * r, t * L]; };
    for (let k = 0; k < N; k++) for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * 6.283 + 0.39, a1 = ((i + 1) / 8) * 6.283 + 0.39, p = at(k, a0), q = at(k, a1), r = at(k + 1, a0), s = at(k + 1, a1);
      c.set(i % 2 ? '#fff0d6' : '#e2574a');
      pos.push(...p, ...r, ...q, ...q, ...r, ...s);
      for (let v = 0; v < 6; v++) col.push(c.r, c.g, c.b);
    }
    const hull = new THREE.BufferGeometry();
    hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    hull.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    hull.computeVertexNormals();
    mat.side = THREE.DoubleSide;
    const rest = model(
      part(box(42, 2, 16), '#a8324a', [0, 0, 50]), part(box(2, 38, 16), '#a8324a', [0, 0, 50]),
      part(box(10, 8, 34), '#5b3345', [0, -21, -4]), part(box(10.6, 3, 28), '#ffe08a', [0, -20, -4]),
      part(rod(3, 4, 9, 6), '#3a2f45', [-18, -12, 14], [1.57, 0, 0]), part(rod(3, 4, 9, 6), '#3a2f45', [18, -12, 14], [1.57, 0, 0]));
    for (const g of [hull, rest]) { const m = new THREE.Mesh(g, mat); m.castShadow = true; root.add(m); }
    const f = this.sticker(face(true), 26, 18);
    f.rotation.x = -Math.PI / 2;
    f.position.set(0, 20.5, -14);
    root.add(f);
    const props = [-18, 18].map((x) => { const p = new THREE.Mesh(box(13, 1.6, 0.8), new THREE.MeshBasicMaterial({ color: '#fff8e4' })); p.position.set(x, -12, 20); root.add(p); return p; });
    this.scene.add(root);
    return { root, mat, props };
  }
  zepHit() { this.zepFlash = 1; }

  private crate(kind: PickupKind) {
    const g = new THREE.Group(), b = new THREE.Mesh(box(13, 13, 13), this.crateMats[kind]);
    const top = new THREE.Mesh(model(part(ball(10, 0), '#ff7a5c', [0, 21, 0], [0, 0, 0], [1, 1.1, 1]), part(box(0.6, 7, 0.6), '#fff8e4', [3, 10, 0]), part(box(0.6, 7, 0.6), '#fff8e4', [-3, 10, 0])), flatMaterial());
    b.castShadow = top.castShadow = true;
    g.add(b, top);
    return g;
  }

  // ---- drawing -------------------------------------------------------------
  draw(sim: Sim, me: Plane, alpha: number, dt: number, time: number) {
    this.slide(0, 0);
    const ease = (r: number) => 1 - Math.exp(-r * dt);
    while (this.crafts.length < sim.planes.length) this.crafts.push(this.addCraft(this.crafts.length));
    this.follow(me, alpha, ease, 52, this.chase);
    const [sx, sy] = this.jolt(dt), f = this.focus;
    const pitch = this.chase ? 0.6 : 1, dist = (this.chase ? 188 : 240) - this.wide * 14;
    this.camera.position.set(f.x - Math.sin(this.yaw) * Math.cos(pitch) * dist + sx, this.alt + Math.sin(pitch) * dist + sy, f.z + Math.cos(this.yaw) * Math.cos(pitch) * dist);
    this.camera.fov = 52 + this.wide * 14;
    this.camera.updateProjectionMatrix();
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(f.x + sx, this.alt - 4, f.z);
    // The horizon tips a little in turns.
    if (this.chase && this.poses[me.id]) this.camera.rotateZ(-this.poses[me.id].bank * 0.1);
    this.camera.updateMatrixWorld();
    const snap = (v: number) => Math.round(v / 8) * 8; // keeps shadow edges still
    this.sun.target.position.set(snap(f.x + Math.sin(this.yaw) * 90), 0, snap(f.z - Math.cos(this.yaw) * 90));
    this.sun.position.copy(this.sun.target.position).add(new THREE.Vector3(-200, 760, -230));

    this.blades.rotation.z = -time * 1.1;
    this.clouds.position.x = Math.sin(time * 0.02) * 40;

    for (const p of sim.planes) {
      const m = this.crafts[p.id], v = this.pose(p, alpha, dt, time, ease);
      m.root.visible = p.alive;
      m.root.position.set(v.x, this.alt + v.bob, v.y);
      m.root.rotation.y = -v.h;
      m.tilt.rotation.set(v.pitch, 0, -v.bank - v.roll);
      m.prop.rotation.z = time * 41;
      m.scarf.rotation.set(0.15 + Math.sin(time * 17 + p.id) * 0.12, Math.sin(time * 11 + p.id) * 0.25 - v.bank * 0.4, 0);
      const blink = p.shield > 0 && Math.floor(time * 9) % 2 === 0;
      m.mat.emissive.setScalar(v.flash > 0.3 ? 0.7 : blink ? 0.2 : 0);
      this.drawTrail(m.line, v);
    }
    const z = sim.zep;
    this.zep.root.visible = z.alive;
    this.zep.root.position.set(z.px + (z.x - z.px) * alpha, this.alt + 2 + Math.sin(time) * 2, z.py + (z.y - z.py) * alpha);
    this.zep.root.rotation.y = -z.h;
    this.zepFlash = Math.max(0, this.zepFlash - dt * 8);
    this.zep.mat.emissive.setScalar(this.zepFlash * 0.4);
    for (const p of this.zep.props) p.rotation.z = time * 20;

    const live = new Set(sim.pickups.map((c) => c.id));
    for (const [id, g] of this.crateModels) if (!live.has(id)) { this.scene.remove(g); this.crateModels.delete(id); }
    for (const c of sim.pickups) {
      let g = this.crateModels.get(c.id);
      if (!g) { g = this.crate(c.kind); this.crateModels.set(c.id, g); this.scene.add(g); }
      g.position.set(c.x, this.alt - 5 + Math.sin(time * 2.4 + c.id) * 2.5, c.y);
      g.rotation.y = time * 1.3 + c.id;
      g.visible = c.life > 3 || Math.floor(time * 8) % 2 === 0;
    }

    this.drawBullets(this.bullets, sim, me, alpha);
    this.moveParticles(sim, dt);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), at = new THREE.Vector3(), s = new THREE.Vector3();
    this.chunks.count = this.parts.length;
    this.parts.forEach((p, i) => {
      const t = 1 - p.life / p.max;
      q.setFromEuler(e.set(p.seed + time * 3, p.seed * 2, time * 2));
      m.compose(at.set(p.x, p.z, p.y), q, s.setScalar(p.size * (1 - t * t) + 0.01));
      this.chunks.setMatrixAt(i, m);
      this.chunks.setColorAt(i, p.colors[Math.min(p.colors.length - 1, Math.floor(t * p.colors.length))]);
    });
    this.chunks.instanceMatrix.needsUpdate = true;
    this.chunks.instanceColor!.needsUpdate = true;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.autoUpdate = true;
    this.gl.shadowMap.type = THREE.BasicShadowMap;
    this.gl.render(this.scene, this.camera);
  }
}
