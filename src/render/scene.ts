// The two pixel-art views: "pixel" (tilted camera, layered planes) and "flat"
// (straight from above, plain 2D). They share the map, the sprites and the code.
import * as THREE from 'three';
import { WORLD } from '../sim/config';
import type { Plane, Sim } from '../sim/sim';
import { type GameMap, buildCliff } from './map';
import { noise } from './px';
import { type Atlas, BLADE_FRAMES, LIVERIES, PLANE_H, PLANE_W, ZEP_H, ZEP_W, airshipLayers, buildAtlas, planeLayers, smoothUp } from './sprites';
import { MAXP, View } from './view';

const FOV = 22; // a long lens: depth without stretching the pixels

export const pixelTexture = (c: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
};

// Shared by everything on the ground: drifting cloud shadows (dithered edge)
// and a light haze in the distance.
const GLSL = /* glsl */ `
  uniform float time,base; uniform vec3 haze;
  float bayer(vec2 p){ ivec2 q=ivec2(mod(p,4.)); int i=q.x+q.y*4;
    float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.); return (m[i]+.5)/16.; }
  float h21(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  vec3 weather(vec3 c, vec2 w, float dist){
    vec2 p=floor(w/3.)*3.; float b=bayer(gl_FragCoord.xy);
    float s=vn(p/170.+time*vec2(.05,.03))*.65+vn(p/55.+time*vec2(.05,.03))*.35;
    if(s>.56+b*.06) c*=vec3(.70,.76,.86);
    return mix(c,haze,smoothstep(base+30.,base+330.,dist)*.55);
  }`;

/** Clouds all round the map, sorted from north to south. */
function cloudBank(stepY: number, stepX: number): Item[] {
  const list: Item[] = [], M = 400, rnd = noise(77);
  for (let y = -M, k = 0; y < WORLD + M; y += stepY) for (let x = -M + ((y / stepY) & 1) * (stepX / 2); x < WORLD + M; x += stepX, k++) {
    const jx = x + (rnd(k * 0.7, 3) - 0.5) * 26, jy = y + (rnd(k * 0.7, 9) - 0.5) * 16;
    const out = Math.max(-jx, -(jy - 22), jx - WORLD, jy - 22 - WORLD);
    // The inner border is uneven, like a real bank of clouds.
    if (out < -16 + (rnd(jx / 90, jy / 90) - 0.5) * 56) continue;
    list.push({ kind: 'puff' + Math.floor(rnd(k * 1.3, 5) * 5.99), x: jx, y: jy, z: 4 });
  }
  return list;
}

interface Item { kind: string; x: number; y: number; z?: number; sway?: number; lift?: number }
interface PlaneModel { root: THREE.Group; tilt: THREE.Group; prop: THREE.Mesh; shadow: THREE.Mesh; mats: THREE.ShaderMaterial[]; line: THREE.LineSegments }

export class PixelView extends View {
  protected rows = 250;
  protected pad = 1;
  private tilted = new THREE.PerspectiveCamera(FOV, 1, 50, 4000);
  private above = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  camera: THREE.Camera = this.tilted;
  private uniforms = { time: { value: 0 }, haze: { value: new THREE.Color('#27343a') }, base: { value: 700 }, res: { value: new THREE.Vector2(1, 1) } };
  private atlas: Atlas;
  private atlasTex: THREE.Texture;
  private planes: PlaneModel[] = [];
  private bullets: THREE.InstancedMesh;
  private fx!: { mesh: THREE.Mesh; pos: THREE.InstancedBufferAttribute; uv: THREE.InstancedBufferAttribute; col: THREE.InstancedBufferAttribute };
  private blades: (list: Item[]) => void;
  private crates: (list: Item[]) => void;
  private zep: { root: THREE.Group; shadow: THREE.Mesh; mats: THREE.ShaderMaterial[] };
  private zepFlash = 0;
  private below: THREE.Material[] = []; // everything under the planes
  private mill: { x: number; y: number };
  flat = false;

  constructor(gl: THREE.WebGLRenderer, map: GameMap) {
    super(gl);
    this.mill = map.mill;
    this.scene.background = new THREE.Color('#27343a');
    this.atlas = buildAtlas();
    this.atlasTex = pixelTexture(this.atlas.canvas);
    this.addGround(map.canvas);
    // Sorted from north to south, so nearer sprites cover the ones behind.
    this.batch(map.props.map((p) => ({ ...p, sway: /tree|pine|rust/.test(p.kind) ? 1 : 0 })).sort((a, b) => a.y - b.y), true, 1);
    this.blades = this.batch([{ kind: 'blades0', ...map.mill }], true, 2);
    const n = 26;
    this.batch(Array.from({ length: n }, (_, k) => ({ kind: 'cloud' + (k % 4), x: ((k * 0.618) % 1) * WORLD, y: ((k + 0.5) / n) * WORLD, z: 26 })), false, 4);
    this.batch(cloudBank(30, 46), false, 4);
    this.crates = this.batch([], false, 5, 24);
    this.bullets = this.makeBullets(2);
    this.bullets.renderOrder = 6;
    this.zep = this.makeZep();
    this.makeFx();
  }

  setFlat(flat: boolean) {
    this.flat = flat;
    this.camera = flat ? this.above : this.tilted;
    // Seen from straight above, all ground things have the same depth: rely on
    // the drawing order instead.
    for (const m of this.below) { m.depthTest = m.depthWrite = !flat; }
  }

  resize(w: number, h: number, dpr: number) {
    super.resize(w, h, dpr);
    this.slide(0, 0);
    this.uniforms.res.value.set(this.width, this.height);
    this.tilted.aspect = this.width / this.height;
    this.tilted.updateProjectionMatrix();
    Object.assign(this.above, { left: -this.width / 2, right: this.width / 2, top: this.height / 2, bottom: -this.height / 2 });
    this.above.updateProjectionMatrix();
  }

  // ---- building the world -------------------------------------------------
  private groundMaterial(tex: THREE.Texture) {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, map: { value: tex } },
      vertexShader: `varying vec2 vUv; varying vec3 w; void main(){ vUv=uv; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `${GLSL} uniform sampler2D map; varying vec2 vUv; varying vec3 w;
        void main(){ gl_FragColor=vec4(weather(texture2D(map,vUv).rgb,w.xz,distance(w,cameraPosition)),1.); }`,
    });
    this.below.push(m);
    return m;
  }

  private addGround(c: HTMLCanvasElement) {
    const tex = pixelTexture(c);
    tex.minFilter = THREE.LinearMipmapLinearFilter; // no flicker where the map is squeezed
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD), this.groundMaterial(tex));
    top.rotation.x = -Math.PI / 2;
    top.position.set(WORLD / 2, 0, WORLD / 2);
    top.renderOrder = 0;
    this.scene.add(top);

    const cliff = pixelTexture(buildCliff());
    cliff.wrapS = THREE.RepeatWrapping;
    const geo = new THREE.PlaneGeometry(WORLD, 48), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (WORLD / 256));
    const mat = this.groundMaterial(cliff);
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(geo, mat), a = (k * Math.PI) / 2;
      m.position.set(WORLD / 2 + (Math.sin(a) * WORLD) / 2, -24, WORLD / 2 + (Math.cos(a) * WORLD) / 2);
      m.rotation.y = a;
      m.renderOrder = -1;
      this.scene.add(m);
    }
    // Slow mist far below the floating map.
    const mm = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `${GLSL} varying vec3 w; void main(){ vec2 p=floor(w.xz/8.)*8.; float b=bayer(gl_FragCoord.xy);
        float n=vn(p/vec2(420.,150.)+time*.04)*.6+vn(p/vec2(130.,60.)-time*.03)*.4;
        vec3 c=vec3(.71,.77,.79); if(n>.46+b*.08)c=vec3(.765,.81,.815); if(n>.62+b*.08)c=vec3(.875,.894,.87);
        gl_FragColor=vec4(c,1.); }`,
    });
    this.below.push(mm);
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), mm);
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(WORLD / 2, -190, WORLD / 2);
    mist.renderOrder = -2;
    this.scene.add(mist);
  }

  /**
   * Many standing sprites in a single draw call. Each one is snapped to the
   * screen's pixel grid and drawn 1:1, so every pixel has the same size and
   * hand-drawn art shows up exactly as it was drawn. Returns a function that
   * replaces the list, for things that move.
   */
  private batch(first: Item[], ground: boolean, order: number, room = first.length) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (n: string, k: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(room * k), k);
      geo.setAttribute(n, a);
      return a;
    };
    const at = mk('at', 3), size = mk('size', 4), uvr = mk('uvr', 4);
    const set = (list: Item[]) => {
      const n = Math.min(room, list.length);
      for (let i = 0; i < n; i++) {
        const s = list[i], a = this.atlas.at[s.kind];
        at.setXYZ(i, s.x, s.z ?? 0, s.y);
        size.setXYZW(i, a.w, a.h, s.sway ?? 0, s.lift ?? 0);
        uvr.setXYZW(i, a.u, a.v, a.du, a.dv);
      }
      geo.instanceCount = n;
      at.needsUpdate = size.needsUpdate = uvr.needsUpdate = true;
    };
    set(first);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, map: { value: this.atlasTex } },
      vertexShader: `uniform vec2 res; uniform float time; attribute vec3 at; attribute vec4 size,uvr; varying vec2 vUv; varying vec3 w;
        void main(){ vUv=uvr.xy+uvr.zw*position.xy; w=at;
          vec4 c=projectionMatrix*viewMatrix*vec4(at,1.); vec2 px=(c.xy/c.w*.5+.5)*res;
          float sw=floor(sin(time*1.6+at.x*.05+at.z*.03)*.8+.5)*size.z*position.y;
          px=floor(px-vec2(size.x*.5,0.)+.5)+position.xy*size.xy+vec2(sw,size.w);
          gl_Position=vec4((px/res*2.-1.)*c.w,c.zw); }`,
      fragmentShader: `${GLSL} uniform sampler2D map; varying vec2 vUv; varying vec3 w;
        void main(){ vec4 c=texture2D(map,vUv); if(c.a<.5)discard;
          ${ground ? 'c.rgb=weather(c.rgb,w.xz,distance(w,cameraPosition));' : ''} gl_FragColor=vec4(c.rgb,1.); }`,
    });
    if (order < 5) this.below.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = order;
    this.scene.add(m);
    return set;
  }

  private makeFx() {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (n: string, k: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(n, a);
      return a;
    };
    const pos = mk('at', 4), uv = mk('uvr', 4), col = mk('tint', 3);
    geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, map: { value: this.atlasTex } },
      vertexShader: `uniform vec2 res; attribute vec4 at,uvr; attribute vec3 tint; varying vec2 vUv; varying vec3 tn;
        void main(){ vUv=uvr.xy+uvr.zw*(position.xy+.5)*at.w/8.; tn=tint; vec4 c=projectionMatrix*viewMatrix*vec4(at.xyz,1.);
          vec2 px=floor((c.xy/c.w*.5+.5)*res-at.w*.5+.5)+(position.xy+.5)*at.w; gl_Position=vec4((px/res*2.-1.)*c.w,c.zw); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 tn; void main(){ if(texture2D(map,vUv).a<.5)discard; gl_FragColor=vec4(tn,1.); }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    this.scene.add(mesh);
    this.fx = { mesh, pos, uv, col };
  }

  // ---- planes and airship: flat layers stacked on top of each other --------
  private stack(layers: { canvas: HTMLCanvasElement; y: number[] }[], w: number, h: number) {
    const geo = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), group = new THREE.Group(), mats: THREE.ShaderMaterial[] = [];
    for (const l of layers) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: pixelTexture(smoothUp(l.canvas)) }, flash: { value: 0 } }, side: THREE.DoubleSide,
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform sampler2D map; uniform float flash; varying vec2 vUv; void main(){ vec4 c=texture2D(map,vUv); if(c.a<.5)discard; gl_FragColor=vec4(mix(c.rgb,vec3(1.),flash),1.); }`,
      });
      mats.push(mat);
      for (const y of l.y) {
        const m = new THREE.Mesh(geo, mat);
        m.position.y = y;
        m.renderOrder = 5;
        group.add(m);
      }
    }
    const sil = document.createElement('canvas');
    sil.width = layers[0].canvas.width; sil.height = layers[0].canvas.height;
    const cx = sil.getContext('2d')!;
    for (const l of layers) cx.drawImage(l.canvas, 0, 0);
    const shadow = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      // Blending without "transparent", so shadows are drawn before the planes.
      uniforms: { map: { value: pixelTexture(smoothUp(sil)) } }, blending: THREE.CustomBlending, depthTest: false, depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main(){ if(texture2D(map,vUv).a<.5)discard; gl_FragColor=vec4(.03,.06,.07,.42); }`,
    }));
    shadow.renderOrder = 3;
    this.scene.add(shadow);
    return { group, mats, shadow };
  }

  private addPlane(i: number): PlaneModel {
    const root = new THREE.Group(), heights = [[-1.2], [-0.4, 0.3], [1, 1.7], [2.4], [3.2, 4, 4.8], [5.6, 6.2]];
    const { group: tilt, mats, shadow } = this.stack(planeLayers(LIVERIES[i % LIVERIES.length]).map((canvas, k) => ({ canvas, y: heights[k] })), PLANE_W, PLANE_H);
    tilt.rotation.order = 'YXZ';
    root.add(tilt);
    const prop = new THREE.Mesh(new THREE.PlaneGeometry(13, 1.6), new THREE.MeshBasicMaterial({ color: '#e9e2c8', side: THREE.DoubleSide }));
    prop.position.set(0, 1.4, -PLANE_H / 2 + 0.6);
    prop.renderOrder = 5;
    tilt.add(prop);
    this.scene.add(root);
    return { root, tilt, prop, shadow, mats, line: this.makeTrail('#edf2e6') };
  }
  private makeZep() {
    const { group: root, mats, shadow } = this.stack(airshipLayers(), ZEP_W, ZEP_H);
    this.scene.add(root);
    return { root, mats, shadow };
  }
  zepHit() { this.zepFlash = 1; }

  private placeShadow(s: THREE.Mesh, x: number, y: number, h: number, on: boolean) {
    s.position.set(x + 16, 0.6, y + 20);
    s.rotation.y = -h;
    s.visible = on && x + 16 > 0 && y + 20 > 0 && x + 16 < WORLD && y + 20 < WORLD;
  }

  // ---- drawing ------------------------------------------------------------
  draw(sim: Sim, me: Plane, alpha: number, dt: number, time: number) {
    this.uniforms.time.value = time;
    const ease = (r: number) => 1 - Math.exp(-r * dt);
    while (this.planes.length < sim.planes.length) this.planes.push(this.addPlane(this.planes.length));
    this.follow(me, alpha, ease, 44, this.chase && !this.flat);
    const [sx, sy] = this.jolt(dt), f = this.focus;
    if (this.flat) {
      // Whole pixels only: the map and all sprites stay perfectly sharp.
      const rx = Math.round(f.x + sx), ry = Math.round(f.z + sy);
      this.slide(f.x + sx - rx, f.z + sy - ry); // the rest is moved smoothly on screen
      const x = rx + (this.width % 2) / 2, y = ry + (this.height % 2) / 2;
      this.above.position.set(x, 900, y);
      this.above.up.set(0, 0, -1);
      this.above.lookAt(x, 0, y);
      this.uniforms.base.value = 1e5;
    } else {
      this.slide(0, 0);
      const pitch = this.chase ? 0.82 : 1.02;
      // At this distance one map unit covers exactly one game pixel.
      const dist = this.height / (2 * Math.tan((FOV * Math.PI) / 360));
      this.uniforms.base.value = dist;
      this.tilted.position.set(f.x - Math.sin(this.yaw) * Math.cos(pitch) * dist + sx, this.alt + Math.sin(pitch) * dist + sy, f.z + Math.cos(this.yaw) * Math.cos(pitch) * dist);
      this.tilted.fov = FOV * (1 + this.wide * 0.1);
      this.tilted.updateProjectionMatrix();
      this.tilted.lookAt(f.x + sx, this.alt, f.z);
    }
    this.camera.updateMatrixWorld();
    this.blades([{ kind: 'blades' + (Math.floor(time * 9) % BLADE_FRAMES), x: this.mill.x, y: this.mill.y + 1, lift: 7 }]);
    this.crates(sim.pickups.filter((c) => c.life > 3 || Math.floor(time * 8) % 2).map((c) => ({ kind: 'crate_' + c.kind, x: c.x, y: c.y, z: this.alt - 6, lift: Math.round(Math.sin(time * 2.4 + c.id) * 2) - 12 })));

    for (const p of sim.planes) {
      const m = this.planes[p.id], v = this.pose(p, alpha, dt, time, ease);
      m.root.visible = p.alive;
      m.root.position.set(v.x, this.alt + v.bob, v.y);
      m.root.rotation.y = -v.h;
      if (this.flat) { m.tilt.rotation.set(0, 0, 0); m.tilt.scale.set(Math.cos(v.bank * 0.8 + v.roll), 1, 1); }
      else { m.tilt.rotation.set(v.pitch, 0, -v.bank - v.roll); m.tilt.scale.set(1, 1, 1); }
      m.prop.rotation.z = time * 47;
      const blink = p.shield > 0 && Math.floor(time * 9) % 2 === 0;
      for (const mat of m.mats) mat.uniforms.flash.value = v.flash > 0.3 ? 1 : blink ? 0.55 : 0;
      this.placeShadow(m.shadow, v.x, v.y, v.h, p.alive);
      m.shadow.scale.x = Math.cos(v.bank);
      this.drawTrail(m.line, v);
    }
    const z = sim.zep, zx = z.px + (z.x - z.px) * alpha, zy = z.py + (z.y - z.py) * alpha;
    this.zep.root.visible = z.alive;
    this.zep.root.position.set(zx, this.alt - 4, zy);
    this.zep.root.rotation.y = -z.h;
    this.zepFlash = Math.max(0, this.zepFlash - dt * 8);
    for (const mat of this.zep.mats) mat.uniforms.flash.value = this.zepFlash > 0.3 ? 0.6 : 0;
    this.placeShadow(this.zep.shadow, zx, zy, z.h, z.alive);

    this.drawBullets(this.bullets, sim, me, alpha);
    this.moveParticles(sim, dt);
    const { pos, uv, col, mesh } = this.fx;
    this.parts.forEach((p, i) => {
      const t = 1 - p.life / p.max, pick = <T,>(a: T[]) => a[Math.min(a.length - 1, Math.floor(t * a.length))];
      const g = this.atlas.at['g_' + pick(p.glyphs)], c = pick(p.colors);
      pos.setXYZW(i, p.x, p.z, p.y, p.size);
      uv.setXYZW(i, g.u, g.v, g.du, g.dv);
      col.setXYZ(i, c.r, c.g, c.b);
    });
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.parts.length;
    pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
    this.gl.render(this.scene, this.camera);
  }
}
