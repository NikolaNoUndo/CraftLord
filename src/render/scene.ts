import * as THREE from 'three';
import { MAX_HP, WORLD } from '../sim/config';
import { type Plane, type Sim, wrap } from '../sim/sim';
import { buildCliff, buildMap } from './map';
import { type Atlas, type Glyph, LIVERIES, PLANE_H, PLANE_W, buildAtlas, planeLayers } from './sprites';

// Colours are used exactly as drawn, with no conversion. Must come before any Color.
THREE.ColorManagement.enabled = false;

export const ALT = 46; // flying height
const HAZE = new THREE.Color('#27343a');
const TILT = 0.72; //     0 = props stand straight up, 1 = face the camera fully

const pixelTexture = (c: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
};

// Shared by everything on the ground: drifting cloud shadows and distance haze,
// both dithered so they look drawn in pixels instead of smoothly blended.
const GLSL = /* glsl */ `
  uniform float time; uniform vec3 haze;
  float bayer(vec2 p){ ivec2 q=ivec2(mod(p,4.)); int i=q.x+q.y*4;
    float m[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.); return (m[i]+.5)/16.; }
  float h21(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  vec3 weather(vec3 c, vec2 w, float dist){
    vec2 p=floor(w/3.)*3.; float b=bayer(gl_FragCoord.xy);
    float s=vn(p/170.+time*vec2(.05,.03))*.65+vn(p/55.+time*vec2(.05,.03))*.35;
    if(s>.56+b*.06) c*=vec3(.70,.76,.86);
    float f=smoothstep(330.,980.,dist)*.92;
    return f>b ? mix(c,haze,.62) : mix(c,haze,f*.35);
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
  camera = new THREE.PerspectiveCamera(46, 1, 10, 4000);
  private uniforms = { time: { value: 0 }, haze: { value: HAZE }, right: { value: new THREE.Vector3(1, 0, 0) }, up: { value: new THREE.Vector3(0, 1, 0) } };
  private atlas: Atlas;
  private atlasTex: THREE.Texture;
  private planes: PlaneView[] = [];
  private bullets: THREE.InstancedMesh;
  private parts: Particle[] = [];
  private fx!: { mesh: THREE.Mesh; pos: THREE.InstancedBufferAttribute; uv: THREE.InstancedBufferAttribute; col: THREE.InstancedBufferAttribute };
  private blades: THREE.Mesh;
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
    this.addSprites(map.props.map((p) => ({ ...p, z: 0, scale: 1, tint: [1, 1, 1] as const, sway: /tree|pine|rust|bush/.test(p.kind) ? 1 : 0 })), 1);
    this.addClouds();
    this.blades = this.addBlades(map.mill);

    const g = new THREE.BoxGeometry(1.6, 1.6, 9);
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
    const top = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD), this.groundMaterial(pixelTexture(c)));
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

  /** Thousands of standing sprites in a single draw call. */
  private addSprites(list: { kind: string; x: number; y: number; z: number; scale: number; tint: readonly [number, number, number]; sway: number }[], weather: 0 | 1) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const pos: number[] = [], size: number[] = [], uvr: number[] = [], tint: number[] = [];
    for (const s of list) {
      const a = this.atlas.at[s.kind];
      pos.push(s.x, s.z, s.y);
      size.push(a.w * s.scale, a.h * s.scale, s.sway);
      uvr.push(a.u, a.v, a.du, a.dv);
      tint.push(...s.tint);
    }
    const inst = (n: string, v: number[], k: number) => geo.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(v), k));
    inst('at', pos, 3); inst('size', size, 3); inst('uvr', uvr, 4); inst('tint', tint, 3);
    geo.instanceCount = list.length;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, map: { value: this.atlasTex } },
      vertexShader: `uniform vec3 right,up; uniform float time; attribute vec3 at,size,tint; attribute vec4 uvr;
        varying vec2 vUv; varying vec3 w,tn;
        void main(){ vUv=uvr.xy+uvr.zw*vec2(position.x+.5,position.y); tn=tint;
          float sw=floor(sin(time*1.6+at.x*.05+at.z*.03)*1.5+.5)*.5*size.z*position.y;
          vec3 p=at+right*(position.x*size.x+sw)+up*position.y*size.y; w=vec3(p.x,p.y,at.z);
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `${GLSL} uniform sampler2D map; varying vec2 vUv; varying vec3 w,tn;
        void main(){ vec4 c=texture2D(map,vUv); if(c.a<.5)discard; c.rgb*=tn;
          ${weather ? 'c.rgb=weather(c.rgb,w.xz,distance(w,cameraPosition));' : ''} gl_FragColor=vec4(c.rgb,1.); }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }

  /** Clouds typed out of text-mode shade characters, between plane and ground. */
  private addClouds() {
    const list: Parameters<GameScene['addSprites']>[0] = [];
    for (let k = 0; k < 15; k++) {
      const cx = ((k * 0.618) % 1) * WORLD, cy = ((k * 0.381 + 0.13) % 1) * WORLD, w = 3 + (k % 3), h = 1 + (k % 2);
      for (let j = -h; j <= h; j++) for (let i = -w; i <= w; i++) {
        const q = (i * i) / (w * w) + (j * j) / (h * h) + ((i * 7 + j * 13 + k * 5) & 3) * 0.1;
        if (q > 1.2) continue;
        const t = 0.7 + (j < 0 ? 0.1 : 0);
        list.push({ kind: q < 0.4 ? 'g_mid' : 'g_light', x: cx + i * 16, y: cy + j * 16, z: 22, scale: 2, tint: [t * 0.93, t, t], sway: 0 });
      }
    }
    this.addSprites(list, 0);
  }

  private addBlades(at: { x: number; y: number }) {
    const a = this.atlas.at.blades;
    const geo = new THREE.PlaneGeometry(a.w, a.h), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, a.u + uv.getX(i) * a.du, a.v + uv.getY(i) * a.dv);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.atlasTex, alphaTest: 0.5, side: THREE.DoubleSide }));
    m.position.set(at.x, 25, at.y);
    this.scene.add(m);
    return m;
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
      vertexShader: `uniform vec3 right; attribute vec4 at,uvr; attribute vec3 tint; varying vec2 vUv; varying vec3 tn;
        void main(){ vUv=uvr.xy+uvr.zw*(position.xy+.5); tn=tint; vec4 v=viewMatrix*vec4(at.xyz,1.); v.xy+=position.xy*at.w; gl_Position=projectionMatrix*v; }`,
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
        uniforms: { map: { value: pixelTexture(c) }, flash: { value: 0 } }, side: THREE.DoubleSide,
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
      uniforms: { map: { value: pixelTexture(sil) } }, transparent: true, depthTest: false,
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
    this.parts.push({ z: ALT, vx: 0, vy: 0, vz: 0, size: 5, glyphs: ['full', 'dark', 'mid', 'light'], colors: SMOKE, ...p, max, life: max });
  }
  burst(x: number, y: number, big: boolean) {
    const n = big ? 46 : 7;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = Math.random() * (big ? 95 : 70);
      this.emit({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.3) * 40, max: 0.25 + Math.random() * (big ? 0.8 : 0.2), size: big ? 5 + Math.random() * 6 : 4,
        glyphs: big ? ['full', 'full', 'dark', 'mid', 'light'] : ['star', 'plus', 'dot'], colors: big ? FIRE : SPARK });
    }
  }
  muzzle(x: number, y: number) { this.emit({ x, y, max: 0.07, size: 6, glyphs: ['star', 'plus'], colors: SPARK }); }
  flash(id: number) { if (this.planes[id]) this.planes[id].flash = 1; }
  kick(v: number) { this.shake = Math.min(7, this.shake + v); }

  // ---- drawing ------------------------------------------------------------
  resize(w: number, h: number) {
    this.pixel = Math.max(1, Math.round(h / 290));
    this.width = Math.ceil(w / this.pixel);
    this.height = Math.ceil(h / this.pixel);
    this.gl.setSize(this.width, this.height, false);
    this.canvas.style.width = this.width * this.pixel + 'px';
    this.canvas.style.height = this.height * this.pixel + 'px';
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
    const ahead = 26 + this.wide * 14;
    const tx = mx + (this.chase ? Math.sin(this.yaw) * ahead : me.vx * 0.2), ty = my - (this.chase ? Math.cos(this.yaw) * ahead : -me.vy * 0.2);
    const far = Math.hypot(tx - this.focus.x, ty - this.focus.z) > 400;
    const k = far ? ease(3) : ease(14);
    this.focus.x += (tx - this.focus.x) * k;
    this.focus.z += (ty - this.focus.z) * k;
    const pitch = this.chase ? 0.78 : 1.02, dist = 218 + this.wide * 30;
    this.shake = Math.max(0, this.shake - dt * 16);
    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake;
    this.camera.position.set(
      this.focus.x - Math.sin(this.yaw) * Math.cos(pitch) * dist + sx,
      ALT + Math.sin(pitch) * dist + sy,
      this.focus.z + Math.cos(this.yaw) * Math.cos(pitch) * dist,
    );
    this.camera.fov = 46 + this.wide * 9;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.focus.x + sx, ALT, this.focus.z);
    this.camera.updateMatrixWorld();
    this.uniforms.right.value.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.uniforms.up.value.set(0, 1, 0).lerp(camUp, TILT).normalize();

    this.blades.quaternion.copy(this.camera.quaternion);
    this.blades.rotateZ(-Math.floor(time * 9) * 0.13);
    this.blades.position.y = 23;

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
    const bank = Math.max(-1.05, Math.min(1.05, p.spin * 0.3 + p.slip * 0.0035));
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
    const force = Math.min(1, Math.abs(p.slip) / 60 + Math.abs(p.spin) * 0.16 + (p.boostLeft > 0 ? 0.7 : 0));
    const a = p.alive ? 0.1 + force * 0.75 : 0;
    v.tick += dt;
    const add = v.tick >= 1 / 60 || !v.trail[0].length; // same trail length on every screen speed
    if (add) v.tick %= 1 / 60;
    if (add) [-1, 1].forEach((s, k) => {
      const t = v.trail[k], w = 12 * Math.cos(v.bank);
      t.unshift({ x: x + Math.cos(h) * w * s, y: y + Math.sin(h) * w * s, z: ALT + bob + 5 - Math.sin(v.bank) * 12 * s, a: t.length && Math.hypot(t[0].x - x, t[0].y - y) > 70 ? 0 : a });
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
    if (p.drifting && Math.abs(p.slip) > 25 && Math.random() < dt * 34)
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

