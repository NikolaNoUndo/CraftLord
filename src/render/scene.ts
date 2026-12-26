import * as THREE from 'three';
import { MAX_HP, WORLD } from '../sim/config';
import { type Plane, type Sim, wrap } from '../sim/sim';
import { buildCliff, buildMap } from './map';
import { type Atlas, type Glyph, LIVERIES, PLANE_H, PLANE_W, BLADE_FRAMES, buildAtlas, planeLayers, smoothUp } from './sprites';

// Colours are used exactly as drawn, with no conversion. Must come before any Color.
THREE.ColorManagement.enabled = false;

export const ALT = 46; // flying height
const HAZE = new THREE.Color('#27343a');
const FOV = 22; //        a long lens: depth without stretching the pixels

const pixelTexture = (c: HTMLCanvasElement) => {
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

interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; glyphs: Glyph[]; colors: THREE.Color[] }
const MAXP = 900, TRAIL = 46;
const FIRE = ['#fff3c4', '#ffc857', '#ec6f35', '#7a3a35', '#3a3437'].map((c) => new THREE.Color(c));
const SMOKE = ['#9b9a90', '#6f726f', '#4a5153'].map((c) => new THREE.Color(c));
const SPARK = ['#ffffff', '#ffd970', '#d86c3a'].map((c) => new THREE.Color(c));
const JET = ['#eafcff', '#9fd8e0', '#5b8ea3'].map((c) => new THREE.Color(c));

interface PlaneView { root: THREE.Group; tilt: THREE.Group; prop: THREE.Mesh; shadow: THREE.Mesh; mats: THREE.ShaderMaterial[]; bank: number; pitch: number; flash: number; tick: number; trail: { x: number; y: number; z: number; a: number }[][]; line: THREE.LineSegments }

export class GameScene {
  readonly canvas: HTMLCanvasElement;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 50, 4000);
  private uniforms = { time: { value: 0 }, haze: { value: HAZE }, base: { value: 700 }, res: { value: new THREE.Vector2(1, 1) } };
  private atlas: Atlas;
  private atlasTex: THREE.Texture;
  private planes: PlaneView[] = [];
  private bullets: THREE.InstancedMesh;
  private parts: Particle[] = [];
  private fx!: { mesh: THREE.Mesh; pos: THREE.InstancedBufferAttribute; uv: THREE.InstancedBufferAttribute; col: THREE.InstancedBufferAttribute };
  private blades: THREE.InstancedBufferAttribute;
  private yaw = 0;
  private focus = new THREE.Vector3(WORLD / 2, 0, WORLD / 2);
  private shake = 0;
  private wide = 0;
  chase = true;
  width = 1; height = 1; pixel = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.setClearColor(HAZE);
    this.atlas = buildAtlas();
    this.atlasTex = pixelTexture(this.atlas.canvas);

    const map = buildMap();
    this.addGround(map.canvas);
    this.addSprites(map.props.map((p) => ({ ...p, sway: /tree|pine|rust/.test(p.kind) ? 1 : 0 })), true);
    this.addClouds();
    this.blades = this.addSprites([{ kind: 'blades0', x: map.mill.x, y: map.mill.y + 1, lift: 7 }], true);

    const g = new THREE.BoxGeometry(2, 2, 11);
    this.bullets = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: '#ffe27a' }), 200);
    this.bullets.frustumCulled = false;
    this.scene.add(this.bullets);
    this.makeFx();
  }

  // ---- building the world -------------------------------------------------
  private groundMaterial(tex: THREE.Texture) {
    return new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, map: { value: tex } },
      vertexShader: `varying vec2 vUv; varying vec3 w; void main(){ vUv=uv; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `${GLSL} uniform sampler2D map; varying vec2 vUv; varying vec3 w;
        void main(){ gl_FragColor=vec4(weather(texture2D(map,vUv).rgb,w.xz,distance(w,cameraPosition)),1.); }`,
    });
  }

  private addGround(c: HTMLCanvasElement) {
    const tex = pixelTexture(c);
    tex.minFilter = THREE.LinearMipmapLinearFilter; // no flicker where the map is squeezed
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD), this.groundMaterial(tex));
    top.rotation.x = -Math.PI / 2;
    top.position.set(WORLD / 2, 0, WORLD / 2);
    this.scene.add(top);

    const cliff = pixelTexture(buildCliff());
    cliff.wrapS = THREE.RepeatWrapping;
    const geo = new THREE.PlaneGeometry(WORLD, 48);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (WORLD / 256));
    const mat = this.groundMaterial(cliff);
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(geo, mat), a = (k * Math.PI) / 2;
      m.position.set(WORLD / 2 + (Math.sin(a) * WORLD) / 2, -24, WORLD / 2 + (Math.cos(a) * WORLD) / 2);
      m.rotation.y = a;
      this.scene.add(m);
    }
    // Slow mist far below the floating map.
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `${GLSL} varying vec3 w; void main(){ vec2 p=floor(w.xz/8.)*8.; float b=bayer(gl_FragCoord.xy);
        float n=vn(p/vec2(420.,150.)+time*.04)*.6+vn(p/vec2(130.,60.)-time*.03)*.4;
        vec3 c=haze*.78; if(n>.5+b*.08)c=haze; if(n>.64+b*.08)c=haze*1.22;
        float s=max(abs(w.x-${(WORLD / 2 + 60).toFixed(1)}),abs(w.z-${(WORLD / 2 + 60).toFixed(1)}))-${(WORLD / 2).toFixed(1)}; if(s<0.)c*=.6;
        gl_FragColor=vec4(c,1.); }`,
    }));
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(WORLD / 2, -190, WORLD / 2);
    this.scene.add(mist);
  }

  /**
   * Thousands of standing sprites in a single draw call. Each one is snapped to
   * the screen's pixel grid and drawn 1:1, so every pixel has the same size and
   * hand-drawn art shows up exactly as it was drawn.
   */
  private addSprites(list: { kind: string; x: number; y: number; z?: number; sway?: number; lift?: number }[], weather: boolean) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const pos: number[] = [], size: number[] = [], uvr: number[] = [];
    for (const s of list) {
      const a = this.atlas.at[s.kind];
      pos.push(s.x, s.z ?? 0, s.y);
      size.push(a.w, a.h, s.sway ?? 0, s.lift ?? 0);
      uvr.push(a.u, a.v, a.du, a.dv);
    }
    const inst = (n: string, v: number[], k: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(v), k);
      geo.setAttribute(n, a);
      return a;
    };
    inst('at', pos, 3); inst('size', size, 4);
    const uv = inst('uvr', uvr, 4);
    geo.instanceCount = list.length;
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, map: { value: this.atlasTex } },
      vertexShader: `uniform vec2 res; uniform float time; attribute vec3 at; attribute vec4 size,uvr; varying vec2 vUv; varying vec3 w;
        void main(){ vUv=uvr.xy+uvr.zw*position.xy; w=at;
          vec4 c=projectionMatrix*viewMatrix*vec4(at,1.); vec2 px=(c.xy/c.w*.5+.5)*res;
          float sw=floor(sin(time*1.6+at.x*.05+at.z*.03)*.8+.5)*size.z*position.y;
          px=floor(px-vec2(size.x*.5,0.)+.5)+position.xy*size.xy+vec2(sw,size.w);
          gl_Position=vec4((px/res*2.-1.)*c.w,c.zw); }`,
      fragmentShader: `${GLSL} uniform sampler2D map; varying vec2 vUv; varying vec3 w;
        void main(){ vec4 c=texture2D(map,vUv); if(c.a<.5)discard;
          ${weather ? 'c.rgb=weather(c.rgb,w.xz,distance(w,cameraPosition));' : ''} gl_FragColor=vec4(c.rgb,1.); }`,
    }));
    m.frustumCulled = false;
    this.scene.add(m);
    return uv;
  }

  /** Clouds float between the planes and the ground. */
  private addClouds() {
    const n = 26;
    this.addSprites(Array.from({ length: n }, (_, k) => ({
      kind: 'cloud' + (k % 4), x: ((k * 0.618) % 1) * WORLD, y: ((k + 0.5) / n) * WORLD, z: 26,
    })), false);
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
    this.scene.add(mesh);
    this.fx = { mesh, pos, uv, col };
  }

  // ---- planes -------------------------------------------------------------
  private addPlane(i: number): PlaneView {
    const root = new THREE.Group(), tilt = new THREE.Group();
    tilt.rotation.order = 'YXZ';
    root.add(tilt);
    const geo = new THREE.PlaneGeometry(PLANE_W, PLANE_H).rotateX(-Math.PI / 2);
    const mats: THREE.ShaderMaterial[] = [];
    const layers = planeLayers(LIVERIES[i % LIVERIES.length]);
    // Height of each layer; body layers are doubled so the side looks solid.
    const heights = [[-1.2], [-0.4, 0.3], [1, 1.7], [2.4], [3.2, 4, 4.8], [5.6, 6.2]];
    layers.forEach((c, k) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: pixelTexture(smoothUp(c)) }, flash: { value: 0 } }, side: THREE.DoubleSide,
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform sampler2D map; uniform float flash; varying vec2 vUv; void main(){ vec4 c=texture2D(map,vUv); if(c.a<.5)discard; gl_FragColor=vec4(mix(c.rgb,vec3(1.),flash),1.); }`,
      });
      mats.push(mat);
      for (const y of heights[k]) {
        const m = new THREE.Mesh(geo, mat);
        m.position.y = y;
        tilt.add(m);
      }
    });
    const prop = new THREE.Mesh(new THREE.PlaneGeometry(13, 1.6), new THREE.MeshBasicMaterial({ color: '#e9e2c8', side: THREE.DoubleSide }));
    prop.position.set(0, 1.4, -PLANE_H / 2 + 0.6);
    tilt.add(prop);

    const sil = document.createElement('canvas');
    sil.width = PLANE_W; sil.height = PLANE_H;
    const cx = sil.getContext('2d')!;
    for (const l of layers) cx.drawImage(l, 0, 0);
    const shadow = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { map: { value: pixelTexture(smoothUp(sil)) } }, transparent: true, depthTest: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main(){ if(texture2D(map,vUv).a<.5)discard; gl_FragColor=vec4(.03,.06,.07,.42); }`,
    }));
    this.scene.add(root, shadow);

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 2 * 3), 3));
    lg.setAttribute('a', new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 2), 1));
    const line = new THREE.LineSegments(lg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute float a; varying float v; void main(){ v=a; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float v; void main(){ if(v<.02)discard; gl_FragColor=vec4(.93,.95,.9,v); }`,
    }));
    line.frustumCulled = false;
    this.scene.add(line);
    return { root, tilt, prop, shadow, mats, bank: 0, pitch: 0, flash: 0, tick: 0, trail: [[], []], line };
  }

  // ---- effects ------------------------------------------------------------
  private emit(p: Partial<Particle> & { x: number; y: number }) {
    if (this.parts.length >= MAXP) this.parts.shift();
    const max = p.max ?? 0.5;
    this.parts.push({ z: ALT, vx: 0, vy: 0, vz: 0, size: 6, glyphs: ['full', 'dark', 'mid', 'light'], colors: SMOKE, ...p, max, life: max });
  }
  burst(x: number, y: number, big: boolean) {
    const n = big ? 70 : 8;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = Math.random() * (big ? 95 : 70);
      this.emit({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.3) * 40, max: 0.25 + Math.random() * (big ? 0.8 : 0.2), size: big ? 5 + Math.floor(Math.random() * 4) : 8,
        glyphs: big ? ['full', 'full', 'dark', 'mid', 'light'] : ['star', 'plus', 'dot'], colors: big ? FIRE : SPARK });
    }
  }
  muzzle(x: number, y: number) { this.emit({ x, y, max: 0.07, size: 8, glyphs: ['star', 'plus'], colors: SPARK }); }
  flash(id: number) { if (this.planes[id]) this.planes[id].flash = 1; }
  kick(v: number) { this.shake = Math.min(7, this.shake + v); }

  // ---- drawing ------------------------------------------------------------
  /**
   * One game pixel is always a whole number of physical screen pixels, also when
   * the system scales the display to 125% or 150%. Otherwise some pixels would
   * come out wider than others.
   */
  resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    this.pixel = Math.max(1, Math.round(h / 250));
    this.width = Math.ceil(w / this.pixel);
    this.height = Math.ceil(h / this.pixel);
    this.gl.setSize(this.width, this.height, false);
    this.canvas.style.width = (this.width * this.pixel) / dpr + 'px';
    this.canvas.style.height = (this.height * this.pixel) / dpr + 'px';
    this.uniforms.res.value.set(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Where a map point lands on the low-res screen. */
  project(x: number, y: number, z = ALT) {
    const v = new THREE.Vector3(x, z, y).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (0.5 - v.y * 0.5) * this.height, behind: v.z > 1 };
  }

  draw(sim: Sim, me: Plane, alpha: number, dt: number, time: number) {
    this.uniforms.time.value = time;
    while (this.planes.length < sim.planes.length) this.planes.push(this.addPlane(this.planes.length));
    const ease = (r: number) => 1 - Math.exp(-r * dt);

    // Camera: follows the nose with a little delay. In a drift it leans towards
    // the direction of travel, so you can see the plane sliding sideways.
    const mx = me.px + (me.x - me.px) * alpha, my = me.py + (me.y - me.py) * alpha;
    let want = me.h;
    if (Math.hypot(me.vx, me.vy) > 20) want = me.h + wrap(Math.atan2(me.vx, -me.vy) - me.h) * (me.drifting ? 0.75 : 0.35);
    if (!this.chase) want = 0;
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * ease(this.chase ? 3.6 : 6));
    this.wide += ((me.boostLeft > 0 ? 1 : 0) - this.wide) * ease(5);
    const ahead = 34 + this.wide * 24;
    const tx = mx + (this.chase ? Math.sin(this.yaw) * ahead : me.vx * 0.2), ty = my - (this.chase ? Math.cos(this.yaw) * ahead : -me.vy * 0.2);
    const far = Math.hypot(tx - this.focus.x, ty - this.focus.z) > 400;
    const k = far ? ease(3) : ease(14);
    this.focus.x += (tx - this.focus.x) * k;
    this.focus.z += (ty - this.focus.z) * k;
    const pitch = this.chase ? 0.8 : 1.02;
    // At this distance one map unit covers exactly one game pixel.
    const dist = this.height / (2 * Math.tan((FOV * Math.PI) / 360));
    this.uniforms.base.value = dist;
    this.shake = Math.max(0, this.shake - dt * 16);
    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake;
    this.camera.position.set(
      this.focus.x - Math.sin(this.yaw) * Math.cos(pitch) * dist + sx,
      ALT + Math.sin(pitch) * dist + sy,
      this.focus.z + Math.cos(this.yaw) * Math.cos(pitch) * dist,
    );
    this.camera.fov = FOV * (1 + this.wide * 0.1);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.focus.x + sx, ALT, this.focus.z);
    this.camera.updateMatrixWorld();
    const f = this.atlas.at['blades' + (Math.floor(time * 9) % BLADE_FRAMES)];
    this.blades.setXYZW(0, f.u, f.v, f.du, f.dv);
    this.blades.needsUpdate = true;

    sim.planes.forEach((p, i) => this.drawPlane(this.planes[i], p, alpha, dt, time, ease));

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), upv = new THREE.Vector3(0, 1, 0);
    this.bullets.count = Math.min(200, sim.bullets.length);
    for (let i = 0; i < this.bullets.count; i++) {
      const b = sim.bullets[i];
      q.setFromAxisAngle(upv, Math.atan2(-b.vx, -b.vy));
      m.compose(new THREE.Vector3(b.px + (b.x - b.px) * alpha, ALT + 1, b.py + (b.y - b.py) * alpha), q, one);
      this.bullets.setMatrixAt(i, m);
    }
    this.bullets.instanceMatrix.needsUpdate = true;
    this.drawParticles(dt);
    this.gl.render(this.scene, this.camera);
  }

  private drawPlane(v: PlaneView, p: Plane, alpha: number, dt: number, time: number, ease: (r: number) => number) {
    const x = p.px + (p.x - p.px) * alpha, y = p.py + (p.y - p.py) * alpha;
    const h = p.ph + wrap(p.h - p.ph) * alpha;
    v.root.visible = p.alive;
    const blink = p.shield > 0 && Math.floor(time * 9) % 2 === 0;
    v.shadow.visible = p.alive;
    const bob = Math.sin(time * 2.1 + p.id) * 1.2;
    v.root.position.set(x, ALT + bob, y);
    v.root.rotation.y = -h;
    // Lean into the turn; in a drift the plane also leans against the slide.
    const bank = Math.max(-1.05, Math.min(1.05, p.spin * 0.5 + p.slip * 0.0016));
    v.bank += (bank - v.bank) * ease(9);
    const pitch = p.boostLeft > 0 ? -0.16 : p.input.thrust < 0 ? 0.14 : p.input.thrust > 0 ? -0.05 : 0;
    v.pitch += (pitch - v.pitch) * ease(5);
    v.tilt.rotation.set(v.pitch, 0, -v.bank);
    v.prop.rotation.z = time * 47;
    v.flash = Math.max(0, v.flash - dt * 7);
    for (const mat of v.mats) mat.uniforms.flash.value = v.flash > 0.3 ? 1 : blink ? 0.55 : 0;
    v.shadow.position.set(x + 16, 0.6, y + 20);
    v.shadow.rotation.y = -h;
    v.shadow.scale.x = Math.cos(v.bank);
    if (x + 16 < 0 || y + 20 < 0 || x + 16 > WORLD || y + 20 > WORLD) v.shadow.visible = false;

    // Wingtip trails, stronger the harder you turn, drift or boost.
    const force = Math.min(1, Math.abs(p.slip) / 130 + Math.abs(p.spin) * 0.2 + (p.boostLeft > 0 ? 0.7 : 0));
    const a = p.alive ? 0.1 + force * 0.75 : 0;
    v.tick += dt;
    const add = v.tick >= 1 / 60 || !v.trail[0].length; // same trail length on every screen speed
    if (add) v.tick %= 1 / 60;
    if (add) [-1, 1].forEach((s, k) => {
      const t = v.trail[k], w = 12 * Math.cos(v.bank);
      t.unshift({ x: x + Math.cos(h) * w * s, y: y + Math.sin(h) * w * s, z: ALT + bob + 5 - Math.sin(v.bank) * 12 * s, a: t.length && Math.hypot(t[0].x - x, t[0].y - y) > 130 ? 0 : a });
      if (t.length > TRAIL) t.pop();
    });
    const pos = v.line.geometry.attributes.position as THREE.BufferAttribute, al = v.line.geometry.attributes.a as THREE.BufferAttribute;
    let n = 0;
    for (const t of v.trail) for (let i = 0; i < TRAIL; i++) {
      const c = t[Math.min(i, t.length - 1)], d = t[Math.min(i + 1, t.length - 1)];
      const on = c.a > 0 && d.a > 0 ? 1 : 0;
      pos.setXYZ(n, c.x, c.z, c.y); al.setX(n++, c.a * (1 - i / TRAIL) * on);
      pos.setXYZ(n, d.x, d.z, d.y); al.setX(n++, d.a * (1 - (i + 1) / TRAIL) * on);
    }
    pos.needsUpdate = al.needsUpdate = true;

    if (!p.alive) return;
    const bx = x - Math.sin(h) * 12, by = y + Math.cos(h) * 12, r = () => Math.random() - 0.5;
    if (p.boostLeft > 0 && Math.random() < dt * 90)
      this.emit({ x: bx + r() * 4, y: by + r() * 4, vx: r() * 14, vy: r() * 14, max: 0.45, size: 6, colors: JET });
    if (p.drifting && Math.abs(p.slip) > 50 && Math.random() < dt * 55)
      this.emit({ x: bx + r() * 8, y: by + r() * 8, vx: p.vx * 0.2, vy: p.vy * 0.2, max: 0.5, size: 5, glyphs: ['mid', 'light', 'light'], colors: [JET[0], SMOKE[0]] });
    if (p.hp <= MAX_HP / 2 && Math.random() < dt * (p.hp <= 1 ? 40 : 14))
      this.emit({ x: x + r() * 6, y: y + r() * 6, vz: 12, max: 0.9, size: 6, colors: p.hp <= 1 && Math.random() < 0.4 ? FIRE : SMOKE });
  }

  private drawParticles(dt: number) {
    this.parts = this.parts.filter((p) => (p.life -= dt) > 0);
    const { pos, uv, col, mesh } = this.fx;
    this.parts.forEach((p, i) => {
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const drag = Math.exp(-2.4 * dt);
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      const t = 1 - p.life / p.max;
      const g = this.atlas.at['g_' + p.glyphs[Math.min(p.glyphs.length - 1, Math.floor(t * p.glyphs.length))]];
      const c = p.colors[Math.min(p.colors.length - 1, Math.floor(t * p.colors.length))];
      pos.setXYZW(i, p.x, p.z, p.y, p.size);
      uv.setXYZW(i, g.u, g.v, g.du, g.dv);
      col.setXYZ(i, c.r, c.g, c.b);
    });
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.parts.length;
    pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
  }
}

