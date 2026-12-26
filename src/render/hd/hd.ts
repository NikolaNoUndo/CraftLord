// The HD view: the low-poly idea, polished. Smooth models, painted land, live
// water, soft shadows, glow, and full resolution.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WORLD } from '../../sim/config';
import { PICKUPS, type PickupKind, type Plane, type Sim } from '../../sim/sim';
import { type GameMap, LAND } from '../map';
import { noise } from '../px';
import { FIRE, JET, MAXP, SPARK, TRAIL, View } from '../view';
import { GLSL, L, SUN, dress, lin, model, part, uniforms } from './kit';
import { LEVELS, Pace } from './pace';
import { type Craft, airship, balloon, buildings, cloud, craft, crateBox, crateMaterial, nature, sails, wave } from './models';

const CHUNK = WORLD / 6; // props are grouped, so what is off screen costs nothing
const WATER = -2.4;

export class HdView extends View {
  protected rows = 1300; // full resolution; very dense screens use half
  protected alt = 270;
  camera = new THREE.PerspectiveCamera(50, 1, 12, 4200);
  private sun = new THREE.DirectionalLight(lin('#ffe2b8'), 4.4);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private crafts: (Craft & { trail: THREE.Mesh })[] = [];
  private shots: THREE.InstancedMesh;
  private smoke!: { mesh: THREE.Mesh; at: THREE.InstancedBufferAttribute; col: THREE.InstancedBufferAttribute; add: THREE.InstancedBufferAttribute };
  private blades: THREE.Mesh;
  private clouds = new THREE.Group();
  private crates = new Map<number, THREE.Group>();
  private crateMats = {} as Record<PickupKind, THREE.Material>;
  private crateGeo = crateBox();
  private balloonGeo = balloon();
  private cloth = dress(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.4 }), { key: 'cloth', clouds: false });
  private zep = airship();
  private zepFlash = 0;
  // Quality adapts to the computer, see pace.ts.
  private pace = new Pace();
  private clock = 0;
  private full?: { samples: number; shadow: number }; // what the constructor asked for
  private css = { w: 1, h: 1, dpr: 1 };

  constructor(gl: THREE.WebGLRenderer, map: GameMap) {
    super(gl);
    this.addSky();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -560, right: 560, top: 560, bottom: -560, near: 50, far: 1900 });
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 1.2; this.sun.shadow.radius = 2.2;
    this.scene.add(new THREE.HemisphereLight(lin('#cfe4f6'), lin('#6f7a55'), 1.55), this.sun, this.sun.target);

    this.addLand(map);
    this.addProps(map);
    this.addClouds();
    this.blades = new THREE.Mesh(sails(), dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { key: 'house' }));
    this.blades.position.set(map.mill.x, map.height(map.mill.x, map.mill.y) + 29, map.mill.y + 9.5);
    this.blades.castShadow = true;
    this.scene.add(this.blades, this.zep.root);
    for (const k of PICKUPS) this.crateMats[k] = crateMaterial(k);

    this.shots = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.75, 13, 4, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(), 300);
    this.shots.frustumCulled = false;
    this.shots.setColorAt(0, new THREE.Color());
    this.scene.add(this.shots);
    this.makeSmoke();

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(gl, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 1.05);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, rush: { value: 0 }, aspect: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      // Film-like tones, a touch of colour, soft corners, and streaks on boost.
      fragmentShader: `uniform sampler2D tDiffuse; uniform float rush,aspect; varying vec2 vUv;
        vec3 film(vec3 x){ x*=.62; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
        void main(){ vec2 d=vUv-vec2(.5,.45); vec3 c=vec3(0.);
          if(rush>.01){ for(int i=0;i<8;i++) c+=texture2D(tDiffuse,vUv-d*rush*.055*smoothstep(.12,.7,length(d))*float(i)/7.).rgb; c/=8.; } else c=texture2D(tDiffuse,vUv).rgb;
          c=film(c); float g=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(g),c,1.14);
          c=mix(c,c*c*(3.-2.*c),.22); c*=mix(vec3(.97,.99,1.04),vec3(1.03,1.,.965),smoothstep(.15,.75,g));
          c*=1.-.3*smoothstep(.42,1.05,length(d*vec2(min(aspect,1.6)*.8,1.)));
          c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c)); gl_FragColor=vec4(c,1.); }`,
    }));
    this.composer.addPass(this.grade);
  }

  resize(w: number, h: number, dpr: number) {
    this.css = { w, h, dpr };
    super.resize(w, h, dpr);
    this.pace.sized(w * h * dpr * dpr);
    const q = LEVELS[this.pace.level], c = this.composer, sh = this.sun.shadow;
    // Never more pixels than a 2560x1440 screen has: very dense screens hide the difference.
    const k = q.scale * Math.min(1, Math.sqrt(3.7e6 / (this.width * this.height)));
    this.width = Math.max(64, Math.round(this.width * k)); this.height = Math.max(64, Math.round(this.height * k));
    this.full ??= { samples: c.readBuffer.samples, shadow: sh.mapSize.x };
    const samples = Math.round(this.full.samples * q.msaa), size = this.full.shadow * q.shadow;
    for (const t of [c.renderTarget1, c.renderTarget2]) if (t.samples !== samples) { t.samples = samples; t.dispose(); }
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
    c.passes[c.passes.length - 1].needsSwap = false; // it draws to the screen, so one big buffer is enough
    this.gl.setSize(this.width, this.height, false);
    c.setSize(this.width, this.height);
    this.bloom.enabled = q.bloom > 0;
    if (q.bloom > 0 && q.bloom < 1) this.bloom.setSize(this.width * q.bloom, this.height * q.bloom);
    this.grade.uniforms.aspect.value = this.width / this.height;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }
  project(x: number, y: number, z = this.alt) {
    const v = new THREE.Vector3(x, z, y).project(this.camera);
    return { x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, behind: v.z > 1 };
  }
  /** Slow computers get a simpler picture instead of a jerky one. */
  private adapt(dt: number) {
    const now = performance.now(), gap = (now - this.clock) / 1000;
    this.clock = now;
    if (dt <= 0 || document.hidden) { this.pace.rest(1); return; }
    if (this.pace.tick(gap)) this.resize(this.css.w, this.css.h, this.css.dpr);
  }
  /** Call when this view comes on screen: start clean, without a swoop from where it was last used. */
  enter() {
    (this as unknown as { placed: boolean }).placed = false;
    this.parts = []; this.shake = this.wide = 0;
    for (const p of this.poses) if (p) p.trail = [[], []];
    this.pace.rest(3);
  }
  /**
   * Gets everything ready off screen, so the first fight does not stutter:
   * makes one of each thing, compiles the shaders in the background, then
   * draws a tiny hidden frame that sends all models to the graphics card.
   */
  async prepare(sim: Sim, me: Plane) {
    const { gl, composer, scene, camera } = this, sm = gl.shadowMap, was = { on: sm.enabled, type: sm.type };
    const zep = { ...sim.zep, alive: true }, pickups = PICKUPS.map((kind, i) => ({ id: -1 - i, kind, x: me.x + i * 30, y: me.y, life: 9 }));
    const all = Object.create(sim, { zep: { value: zep }, pickups: { value: pickups } }) as Sim;
    const keep = () => { sm.enabled = was.on; sm.type = was.type; };
    let broken = '';
    const report = gl.debug.onShaderError;
    gl.debug.onShaderError = (c, p, v, f) => { broken = [c.getProgramInfoLog(p), c.getShaderInfoLog(v), c.getShaderInfoLog(f)].join('\n').trim() || 'shader'; console.error('HD shader:', broken); };
    const render = composer.render;
    try {
      composer.render = () => {};
      this.draw(all, me, 1, 0, 0);
      gl.setRenderTarget(composer.readBuffer);
      const ready = gl.compileAsync(scene, camera);
      gl.setRenderTarget(null); keep();
      await Promise.race([ready, new Promise((r) => setTimeout(r, 20000))]);
      if (gl.getContext().isContextLost()) throw new Error('context lost');
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.frustumCulled) return;
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).computeBoundingSphere();
        o.frustumCulled = false; hidden.push(o);
      });
      was.on = sm.enabled; was.type = sm.type; // the other view kept drawing meanwhile
      this.draw(all, me, 1, 0, 0);
      composer.render = render; composer.renderToScreen = false;
      composer.render(0);
      for (const o of hidden) o.frustumCulled = true;
    } finally {
      composer.render = render; composer.renderToScreen = true;
      gl.setRenderTarget(null); keep();
      gl.debug.onShaderError = report;
    }
    if (broken) throw new Error('HD shader failed');
  }

  // ---- sky and light --------------------------------------------------------
  private addSky() {
    const mat = new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${GLSL} varying vec3 d; void main(){ vec3 n=normalize(d); vec3 c=sky(n);
        float w=smoothstep(.5,.85,fbm(n.xz/(n.y+.12)*1.3+uTime*.004))*smoothstep(0.,.25,n.y); c=mix(c,vec3(1.),w*.55);
        c+=${L('#ffe6bd')}*smoothstep(.9994,.9998,dot(n,uSun))*18.; gl_FragColor=vec4(c,1.); }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), mat);
    // Reflections on paint and glass come from this same sky.
    const env = new THREE.Scene(), land = new THREE.Mesh(new THREE.CircleGeometry(90, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: lin('#8fa078') }));
    land.position.y = -12;
    env.add(dome, land);
    const p = new THREE.PMREMGenerator(this.gl);
    this.scene.environment = p.fromScene(env, 0, 1, 200).texture;
    p.dispose();
    const far = dome.clone(); far.scale.setScalar(34); far.renderOrder = -10;
    far.onBeforeRender = (_r, _s, cam) => { far.position.setFromMatrixPosition(cam.matrixWorld); far.updateMatrixWorld(); far.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, far.matrixWorld); };
    far.frustumCulled = false;
    this.scene.add(far);
  }

  // ---- land -----------------------------------------------------------------
  /** Soft masks: how much forest, path, water and crop there is at each spot. */
  private masks(map: GameMap) {
    const N = WORLD >> 2, out = new Uint8Array(N * N * 4), kinds = [LAND.forest, LAND.path, LAND.water, LAND.crop];
    const chan = kinds.map((k) => {
      let a = Float32Array.from(map.land, (v) => (v === k ? 1 : 0));
      const pass = (dx: number, dy: number) => { const b = new Float32Array(a.length); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let t = -2; t <= 2; t++) s += a[Math.min(N - 1, Math.max(0, y + t * dy)) * N + Math.min(N - 1, Math.max(0, x + t * dx))]; b[y * N + x] = s / 5; } a = b; };
      for (let r = 0; r < 2; r++) { pass(1, 0); pass(0, 1); }
      return a;
    });
    for (let i = 0; i < N * N; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = Math.round(chan[c][i] * 255);
    // Colour and ploughing direction of every field, spread a little past its edge.
    const crop = map.crop.slice();
    for (let r = 0; r < 4; r++) { const b = crop.slice(); for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = y * N + x; if (!b[i]) crop[i] = b[i - 1] || b[i + 1] || b[i - N] || b[i + N]; } }
    const tones = ['#d9a640', '#c98f38', '#b9b44a', '#e3bd62', '#9a78b4', '#7f9a45', '#d07f4a'].map((h) => new THREE.Color(h)), fields = new Uint8Array(N * N * 4);
    for (let i = 0; i < N * N; i++) { const t = tones[(crop[i] * 5) % 7]; fields.set([t.r * 255, t.g * 255, t.b * 255, crop[i] % 2 ? 255 : 0], i * 4); }
    const tex = (d: Uint8Array<ArrayBuffer>, smooth: boolean) => { const t = new THREE.DataTexture(d, N, N); t.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter; t.minFilter = t.magFilter; t.needsUpdate = true; return t; };
    const water = (x: number, y: number) => { const u = Math.min(N - 1.001, Math.max(0, x / 4 - 0.5)), v = Math.min(N - 1.001, Math.max(0, y / 4 - 0.5)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, w = chan[2]; return (w[j * N + i] * (1 - a) + w[j * N + i + 1] * a) * (1 - b) + (w[(j + 1) * N + i] * (1 - a) + w[(j + 1) * N + i + 1] * a) * b; };
    return { mask: { value: tex(out, true) }, fields: { value: tex(fields, false) }, water };
  }

  private addLand(map: GameMap) {
    const { mask, fields, water } = this.masks(map), N = 240, S = WORLD / N, pos: number[] = [], idx: number[] = [];
    const step = (v: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = i * S, y = j * S, w = water(x, y); pos.push(x, map.height(x, y) * 1.15 * (1 - w) - step(w, 0.22, 0.75) * 7, y); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, d = a + N + 1; idx.push(a, d, a + 1, a + 1, d, d + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const ground = new THREE.Mesh(g, dress(new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.25 }), {
      key: 'land', uniforms: { mask, fields }, head: 'uniform sampler2D mask,fields;',
      color: `
        vec2 w=wp.xz; float far=smoothstep(250.,900.,length(wv));
        float a1=fbm(w/85.), a2=fbm(w/19.+3.), a3=vn(w/3.1), a4=vn(w/1.15);
        vec4 m=texture2D(mask,(w+(vec2(vn(w/7.),vn(w/7.+31.))-.5)*7.)/${WORLD.toFixed(1)});
        vec3 c=mix(${L('#4f7a2f')},${L('#87a543')},smoothstep(.25,.75,a1));
        c=mix(c,${L('#b3b558')},smoothstep(.55,.8,a2)*.55);
        c=mix(c,${L('#3c6a2f')},smoothstep(.5,.25,a2)*.5);
        float wind=vn(vec2(w.x*.02+uTime*.35,w.y*.045)); c*=1.+(wind-.5)*.12;
        c*=mix(.8+.28*a3+.16*a4,1.02,far*.7);
        float bloom1=step(.986,h21(floor(w/1.7)))*smoothstep(.5,.62,vn(w/60.+9.)); c=mix(c,mix(${L('#fff3cf')},${L('#f2a0b4')},step(.5,h21(floor(w/64.)))),bloom1*(1.-far)*.85);
        float forest=smoothstep(.3,.62,m.r); c=mix(c,mix(${L('#1f3a1f')},${L('#3d5a2a')},a3),forest*.92);
        vec4 fl=texture2D(fields,w/${WORLD.toFixed(1)}); vec3 fc=pow(fl.rgb,vec3(2.2));
        float ph=(fl.a>.5?w.x:w.y)*1.25+(a2-.5)*1.4, fw=fwidth(ph), rowsv=mix(.5+.5*sin(ph),.5,smoothstep(.8,2.6,fw));
        fc*=.62+.6*rowsv; fc*=.88+.24*a2; fc=mix(fc,fc*vec3(.8,.95,.7),smoothstep(.6,.8,a1)*.5);
        float crop=smoothstep(.42,.56,m.a); c=mix(c,${L('#53672c')},smoothstep(.2,.42,m.a)*.7); c=mix(c,fc,crop);
        float pth=smoothstep(.36,.56,m.g); vec3 pc=mix(${L('#9a7a52')},${L('#c9a878')},a2*.7+a3*.3); pc*=.88+.2*a4;
        c=mix(c,${L('#77753c')},smoothstep(.16,.4,m.g)*.6); c=mix(c,pc,pth);
        float shore=smoothstep(.1,.3,m.b+(a2-.5)*.08); c=mix(c,mix(${L('#cdb27c')},${L('#b0935f')},a3),shore); c=mix(c,${L('#4b4a35')},smoothstep(.36,.6,m.b));
        diffuseColor.rgb=c;`,
      normal: `vec2 q=wp.xz/2.6; float e=.35, b0=vn(q)+.6*vn(q*2.7), bx=vn(q+vec2(e,0.))+.6*vn((q+vec2(e,0.))*2.7), bz=vn(q+vec2(0.,e))+.6*vn((q+vec2(0.,e))*2.7);
        vec2 bump=vec2(b0-bx,b0-bz)*(.55-.4*pth)*(1.-far*.8); bump+=(fl.a>.5?vec2(1.,0.):vec2(0.,1.))*cos(ph)*-.35*crop*(1.-smoothstep(.8,2.2,fw));
        normal=normalize(normal+(viewMatrix*vec4(bump.x,0.,bump.y,0.)).xyz);`,
    }));
    ground.receiveShadow = true;
    this.scene.add(ground);

    const sea = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { ...uniforms, mask }, transparent: true,
      vertexShader: `varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `${GLSL} uniform sampler2D mask; varying vec3 wp;
        float hgt(vec2 p){ return vn(p*.16+vec2(uTime*.35,uTime*.9))*.6+vn(p*.37-vec2(uTime*.5,-uTime*1.1))*.3+vn(p*.9+uTime*1.3)*.12; }
        void main(){ float m=texture2D(mask,wp.xz/${WORLD.toFixed(1)}).b; if(m<.2)discard;
          vec3 wv=wp-cameraPosition, v=normalize(wv); vec2 p=wp.xz; float e=.7,h=hgt(p);
          vec3 n=normalize(vec3((h-hgt(p+vec2(e,0.)))*1.1,1.,(h-hgt(p+vec2(0.,e)))*1.1));
          float deep=smoothstep(.34,.85,m), f=.04+.96*pow(1.-max(dot(-v,n),0.),5.), s=shade(p);
          vec3 c=mix(${L('#5fb8b0')},${L('#12608a')},deep)*(.55+.55*s);
          c=mix(c,sky(reflect(v,n)),clamp(f*1.4+.12,0.,1.));
          c+=${L('#ffe9c4')}*pow(max(dot(reflect(v,n),uSun),0.),260.)*9.*s;
          float foam=smoothstep(.07,.0,abs(m-.40-.03*sin(uTime*1.3+vn(p*.2)*6.)))*smoothstep(.35,.7,vn(p*.7+uTime*.4)); c=mix(c,vec3(.95),foam*.75);
          c+=vec3(.5)*smoothstep(.80,.9,vn(vec2(p.x*.55,p.y*.12-uTime*1.6)))*deep*.25;
          float fd=length(wv)*uHaze; c=mix(c,sky(v),(1.-exp(-fd*fd*fd*1.6))*.9);
          gl_FragColor=vec4(c,smoothstep(.24,.42,m)*.96); }`,
    }));
    sea.position.set(WORLD / 2, WATER, WORLD / 2);
    this.scene.add(sea);

    const rb = (w: number, h: number, d: number) => new RoundedBoxGeometry(w, h, d, 2, 0.35), parts: THREE.BufferGeometry[] = [];
    for (let k = -14; k <= 14; k++) parts.push(part(rb(2.5, 1.2, 17), k % 2 ? '#a97a50' : '#bd8d60', [k * 2.6, 4.4 - (k * k) * 0.017, 0]));
    for (const z of [-8.4, 8.4]) { for (let k = -3; k <= 3; k++) parts.push(part(rb(1.4, 6.4, 1.4), '#7a5236', [k * 12, 6.4 - k * k * 2.4 * 0.36, z])); for (let k = -3; k < 3; k++) { const y = (q: number) => 9 - q * q * 0.86; parts.push(part(rb(12.4, 0.9, 0.9), '#8f633f', [k * 12 + 6, (y(k) + y(k + 1)) / 2, z], [0, 0, Math.atan2(y(k + 1) - y(k), 12)])); } }
    for (const x of [-17, 17]) parts.push(part(rb(6, 12, 18), '#a59a8a', [x, -2, 0]));
    const bridge = new THREE.Mesh(model(...parts), dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), { key: 'house' }));
    bridge.position.set(map.bridge.x, 0, map.bridge.y);
    bridge.castShadow = bridge.receiveShadow = true;
    this.scene.add(bridge);
  }

  private addProps(map: GameMap) {
    const green = nature(), built = buildings(), rnd = noise(31), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
    const leaf = dress(new THREE.MeshLambertMaterial({ vertexColors: true }), {
      key: 'leaf',
      vertex: `vec3 ip=vec3(instanceMatrix[3]); float sway=smoothstep(3.,22.,position.y); transformed.xz+=sway*vec2(sin(uTime*1.5+ip.x*.04+ip.z*.03),cos(uTime*1.2+ip.z*.05))*.75+sway*sin(uTime*4.+position.y+ip.x)*.12;`,
      color: `float lf=vn(wp.xz*1.5+wp.y*1.1)*.6+vn(wp.xz*3.4-wp.y*2.6)*.4; diffuseColor.rgb*=mix(.62+.76*lf,1.,smoothstep(420.,1000.,length(wv)));`,
    });
    const wall = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.5 }), { key: 'house', color: `diffuseColor.rgb*=.92+.16*vn(wp.xz*1.3+wp.y*2.);` });
    const lamp = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.1, 2.1, 2.1) });
    const lists = new Map<string, { kind: string; at: THREE.Matrix4[]; tone: number[] }>();
    map.props.forEach((p, i) => {
      const r = rnd(i * 1.37, i * 0.73), wood = /tree|pine|rust/.test(p.kind), luck = Math.sin(i * 127.1 + 3.7) * 43758.5453, u = luck - Math.floor(luck);
      if (wood && u > 0.5) return;
      const kind = p.kind.startsWith('tree') ? 'tree' + (i % 3) : p.kind.replace(/^(rust|bush|rock)\d/, '$1'), fixed = /castle|church|windmill/.test(kind);
      const s = wood ? 0.8 + u * 0.95 : /bush|rock|hay/.test(kind) ? 0.75 + r * 0.6 : 1;
      q.setFromAxisAngle(up, fixed ? 0 : /house|ruin/.test(kind) ? Math.round(r * 40) * 0.39 : u * 40);
      m.compose(new THREE.Vector3(p.x, map.height(p.x, p.y) * 1.15 - 0.4, p.y), q, new THREE.Vector3(s, s * (0.9 + r * 0.25), s));
      const key = kind + Math.floor(p.x / CHUNK) + '_' + Math.floor(p.y / CHUNK);
      let l = lists.get(key);
      if (!l) lists.set(key, (l = { kind, at: [], tone: [] }));
      l.at.push(m.clone()); l.tone.push(fixed ? 1 : 0.86 + u * 0.36);
    });
    for (const l of lists.values()) {
      const b = built[l.kind], layers: [THREE.BufferGeometry, THREE.Material, boolean][] = b ? [[b.solid, wall, true], [b.glow, lamp, false]] : [[green[l.kind], leaf, true]];
      for (const [geo, mat, solid] of layers) {
        const mesh = new THREE.InstancedMesh(geo, mat, l.at.length);
        l.at.forEach((x, i) => { mesh.setMatrixAt(i, x); mesh.setColorAt(i, tint.setRGB(l.tone[i], l.tone[i] * (b ? 1 : 0.98), l.tone[i] * (b ? 1 : 0.9))); });
        mesh.castShadow = solid; mesh.receiveShadow = solid;
        this.scene.add(mesh);
      }
    }
  }

  private addClouds() {
    const g = [0, 1, 2].map(cloud), mat = new THREE.ShaderMaterial({
      uniforms, alphaToCoverage: true, defines: {},
      vertexShader: `varying vec3 n,wp; void main(){ mat4 im=mat4(1.);
        #ifdef USE_INSTANCING
        im=instanceMatrix;
        #endif
        vec4 p=modelMatrix*im*vec4(position,1.); wp=p.xyz; n=normalize(mat3(modelMatrix)*mat3(im)*normal); gl_Position=projectionMatrix*viewMatrix*p; }`,
      // Light wraps round and glows through the thin edges, and edges dissolve.
      fragmentShader: `${GLSL} varying vec3 n,wp; void main(){ vec3 wv=wp-cameraPosition, v=normalize(wv);
        float t=fbm(wp.xz*.055+wp.y*.05)*.7+fbm(wp.xz*.16-wp.y*.13+4.)*.3; vec3 nn=normalize(n+(vec3(t,vn(wp.zx*.09),t)-.5)*.75);
        float sunl=clamp(dot(nn,uSun)*.62+.4,0.,1.), rim=1.-max(dot(-v,normalize(n)),0.), up=nn.y*.5+.5;
        vec3 c=mix(${L('#8ea6c4')},${L('#dfe9f2')},up); c=mix(c,${L('#fff4e2')}*1.14,smoothstep(.1,.95,sunl)); c*=.88+.2*t;
        c+=${L('#ffd9a6')}*pow(max(dot(v,uSun),0.),4.)*rim*.8;
        float fd=length(wv)*uHaze; c=mix(c,sky(v),(1.-exp(-fd*fd*fd*1.6))*.75);
        gl_FragColor=vec4(c,smoothstep(1.,.5,rim+(t-.5)*.7)); }`,
    });
    const drift = mat; // the same look, for single clouds between planes and land
    for (let k = 0; k < 11; k++) {
      const c = new THREE.Mesh(g[k % 3], drift);
      c.position.set(((k * 0.618 + 0.1) % 1) * WORLD, 118 + (k % 3) * 24, ((k + 0.5) / 11) * WORLD);
      c.scale.setScalar(0.75 + (k % 3) * 0.25); c.rotation.y = k * 2.4; c.castShadow = false;
      this.clouds.add(c);
    }
    this.scene.add(this.clouds);
    const rnd = noise(61), per = 15, up = new THREE.Vector3(0, 1, 0), lists: THREE.Matrix4[][] = Array.from({ length: 12 }, () => []);
    for (let row = 0; row < 6; row++) for (let i = 0; i < per; i++) for (let side = 0; side < 4; side++) {
      const t = (i + rnd(i * 1.9, side + row * 7)) / per, o = 4 + row * 100 + rnd(i * 2.3, side * 3 + row) * 50, u = -520 + t * (WORLD + 1040), s = 2.3 + rnd(i * 0.9, side + 20) * 1.3 + row * 0.5;
      const p = side === 0 ? [u, -o] : side === 1 ? [u, WORLD + o] : side === 2 ? [-o, u] : [WORLD + o, u];
      lists[side * 3 + ((i + row) % 3)].push(new THREE.Matrix4().compose(new THREE.Vector3(p[0], row * 17 + rnd(i * 3.1, side) * 18 - 4, p[1]), new THREE.Quaternion().setFromAxisAngle(up, i * 1.7 + side + row), new THREE.Vector3(s, s, s)));
    }
    lists.forEach((l, k) => { const b = new THREE.InstancedMesh(g[k % 3], mat, l.length); l.forEach((x, i) => b.setMatrixAt(i, x)); this.scene.add(b); });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms, vertexShader: `varying vec3 wp; void main(){ vec4 p=modelMatrix*vec4(position,1.); wp=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
      fragmentShader: `${GLSL} varying vec3 wp; void main(){ vec3 wv=wp-cameraPosition; float t=fbm(wp.xz/170.+uTime*.01); vec3 c=mix(${L('#a9bfd6')},${L('#f4f3ec')},smoothstep(.3,.7,t)); float fd=length(wv)*uHaze; gl_FragColor=vec4(mix(c,sky(normalize(wv)),(1.-exp(-fd*fd*fd*1.6))*.9),1.); }`,
    }));
    floor.position.set(WORLD / 2, -24, WORLD / 2);
    this.scene.add(floor);
  }

  // ---- smoke, fire and trails -------------------------------------------------
  private makeSmoke() {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (n: string, k: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * k), k); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); return a; };
    const at = mk('at', 4), col = mk('tint', 4), add = mk('extra', 2);
    geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 at,tint; attribute vec2 extra; varying vec2 uvv; varying vec4 t; varying vec2 x; void main(){ uvv=position.xy; t=tint; x=extra;
        vec4 v=viewMatrix*vec4(at.xyz,1.); float s=sin(extra.y),c=cos(extra.y); v.xy+=mat2(c,s,-s,c)*position.xy*at.w; gl_Position=projectionMatrix*v; }`,
      fragmentShader: `${GLSL} varying vec2 uvv; varying vec4 t; varying vec2 x; void main(){ float r=length(uvv); if(r>1.)discard;
        float puff=smoothstep(1.,.15,r+(fbm(uvv*1.9+x.y*3.)-.5)*.75), core=exp(-r*r*5.);
        float a=t.a*mix(puff,core*1.3,x.x); vec3 c=t.rgb*mix(.75+.45*(uvv.y*.5+.5),1.,x.x); gl_FragColor=vec4(c*a,a*(1.-x.x*.85)); }`,
      uniforms,
    }));
    mesh.frustumCulled = false; mesh.renderOrder = 5;
    this.scene.add(mesh);
    this.smoke = { mesh, at, col, add };
  }
  private drawSmoke(sim: Sim, dt: number) {
    this.moveParticles(sim, dt);
    const { mesh, at, col, add } = this.smoke, c = new THREE.Color();
    this.parts.forEach((p, i) => {
      const t = 1 - p.life / p.max, k = Math.min(p.colors.length - 1, t * p.colors.length), a = p.colors[Math.floor(k)], b = p.colors[Math.min(p.colors.length - 1, Math.floor(k) + 1)];
      c.lerpColors(a, b, k % 1).convertSRGBToLinear();
      const hot = p.colors === FIRE ? Math.max(0, 1 - t * 1.7) : p.colors === SPARK ? 1 : p.colors === JET ? 0.8 * (1 - t) : p.colors.length === 2 ? 0 : p.colors[0].r > 0.9 ? 1 : 0;
      c.multiplyScalar(1 + hot * 3.4);
      at.setXYZW(i, p.x, p.z, p.y, p.size * (hot > 0.9 && p.colors !== FIRE ? 0.75 : 0.75 + t * 2.1));
      col.setXYZW(i, c.r, c.g, c.b, (1 - t) ** 1.2 * (hot > 0.5 ? 1 : 0.55));
      add.setXY(i, Math.min(1, hot), p.seed + t * 1.5);
    });
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.parts.length;
    at.needsUpdate = col.needsUpdate = add.needsUpdate = true;
  }

  /** Two soft ribbons of vapour from the wingtips. */
  private ribbon() {
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 4 * 3), 3));
    g.setAttribute('v', new THREE.BufferAttribute(new Float32Array(TRAIL * 4 * 2), 2));
    for (let k = 0; k < 2; k++) for (let i = 0; i < TRAIL - 1; i++) { const a = (k * TRAIL + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec2 v; varying vec2 q; void main(){ q=v; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 q; void main(){ float e=1.-q.y*q.y; gl_FragColor=vec4(vec3(1.25),q.x*e*e*.8); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 4;
    this.scene.add(m);
    return m;
  }
  private drawRibbon(m: THREE.Mesh, v: ReturnType<View['pose']>) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute, q = m.geometry.attributes.v as THREE.BufferAttribute;
    v.trail.forEach((t, k) => {
      for (let i = 0; i < TRAIL; i++) {
        const c = t[Math.min(i, t.length - 1)], a = t[Math.max(0, Math.min(i, t.length - 1) - 1)], b = t[Math.min(i + 1, t.length - 1)];
        let dx = b.x - a.x, dy = b.y - a.y; const l = Math.hypot(dx, dy) || 1, w = 0.35 + (i / TRAIL) * 1.7; dx /= l; dy /= l;
        const n = (k * TRAIL + i) * 2, al = l > 160 ? 0 : c.a * (1 - i / (TRAIL - 1)) * Math.min(1, i / 2);
        pos.setXYZ(n, c.x - dy * w, c.z, c.y + dx * w); pos.setXYZ(n + 1, c.x + dy * w, c.z, c.y - dx * w);
        q.setXY(n, al, -1); q.setXY(n + 1, al, 1);
      }
    });
    pos.needsUpdate = q.needsUpdate = true;
  }
  zepHit() { this.zepFlash = 1; }

  // ---- drawing ----------------------------------------------------------------
  draw(sim: Sim, me: Plane, alpha: number, dt: number, time: number) {
    this.slide(0, 0);
    this.adapt(dt);
    uniforms.uTime.value = time;
    const ease = (r: number) => 1 - Math.exp(-r * dt);
    while (this.crafts.length < sim.planes.length) { const c = craft(this.crafts.length); this.scene.add(c.root); this.crafts.push({ ...c, trail: this.ribbon() }); }
    this.follow(me, alpha, ease, 56, this.chase);
    const [sx, sy] = this.jolt(dt), f = this.focus, pitch = this.chase ? 0.54 : 1, dist = (this.chase ? 186 : 250) - this.wide * 16;
    this.camera.position.set(f.x - Math.sin(this.yaw) * Math.cos(pitch) * dist + sx * 0.7, this.alt + Math.sin(pitch) * dist + sy * 0.7, f.z + Math.cos(this.yaw) * Math.cos(pitch) * dist);
    this.camera.fov = 50 + this.wide * 15;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(f.x + sx * 0.7, this.alt - 3, f.z);
    if (this.chase && this.poses[me.id]) this.camera.rotateZ(-this.poses[me.id].bank * 0.12);
    this.camera.updateMatrixWorld();
    this.grade.uniforms.rush.value = this.wide;
    const snap = (v: number) => Math.round(v / 6) * 6;
    this.sun.target.position.set(snap(f.x + Math.sin(this.yaw) * 210), 60, snap(f.z - Math.cos(this.yaw) * 210));
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 900);
    this.blades.rotation.z = -time * 0.9;
    this.clouds.position.x = Math.sin(time * 0.03) * 60;

    for (const p of sim.planes) {
      const m = this.crafts[p.id], v = this.pose(p, alpha, dt, time, ease);
      m.root.visible = p.alive;
      m.root.position.set(v.x, this.alt + v.bob, v.y);
      m.root.rotation.y = -v.h;
      m.tilt.rotation.set(v.pitch + Math.sin(time * 1.7 + p.id * 2) * 0.02, 0, -v.bank - v.roll + Math.sin(time * 1.3 + p.id) * 0.03);
      m.prop.rotation.z = time * 23;
      wave(m.scarf, time + p.id, -v.bank);
      const shield = p.shield > 0 ? 0.25 + 0.2 * Math.sin(time * 16) : 0;
      m.paint.emissive.setRGB(v.flash * 1.6 + shield * 0.4, v.flash * 1.5 + shield * 0.75, v.flash * 1.4 + shield);
      m.lamps.color.setScalar(Math.sin(time * 5 + p.id) > 0.2 ? 1 : 0.45);
      this.drawRibbon(m.trail, v);
    }
    const z = sim.zep;
    this.zep.root.visible = z.alive;
    this.zep.root.position.set(z.px + (z.x - z.px) * alpha, this.alt + 2 + Math.sin(time * 0.8) * 2, z.py + (z.y - z.py) * alpha);
    this.zep.root.rotation.set(Math.sin(time * 0.6) * 0.02, -z.h, Math.sin(time * 0.5) * 0.03);
    this.zepFlash = Math.max(0, this.zepFlash - dt * 7);
    this.zep.paint.emissive.setScalar(this.zepFlash * 0.5);
    for (const p of this.zep.props) p.rotation.z = time * 15;

    const live = new Set(sim.pickups.map((c) => c.id));
    for (const [id, g] of this.crates) if (!live.has(id)) { this.scene.remove(g); this.crates.delete(id); }
    for (const c of sim.pickups) {
      let g = this.crates.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const box = new THREE.Mesh(this.crateGeo, this.crateMats[c.kind]), top = new THREE.Mesh(this.balloonGeo, this.cloth);
        box.castShadow = top.castShadow = true;
        g.add(box, top); this.crates.set(c.id, g); this.scene.add(g);
      }
      g.position.set(c.x, this.alt - 5 + Math.sin(time * 1.9 + c.id) * 2.5, c.y);
      g.rotation.set(Math.sin(time * 1.5 + c.id) * 0.07, time * 0.9 + c.id, 0);
      g.visible = c.life > 3 || Math.floor(time * 8) % 2 === 0;
    }

    const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
    this.shots.count = Math.min(300, sim.bullets.length);
    for (let i = 0; i < this.shots.count; i++) {
      const b = sim.bullets[i], s = (b.rocket ? 1.8 : b.owner < 0 ? 1.7 : 1) * (0.45 + 0.55 * Math.min(1, b.life / b.full / 0.35));
      q.setFromAxisAngle(up, Math.atan2(-b.vx, -b.vy));
      mt.compose(new THREE.Vector3(b.px + (b.x - b.px) * alpha, this.alt + 1, b.py + (b.y - b.py) * alpha), q, new THREE.Vector3(s, s, b.owner < 0 ? s * 0.4 : s * 1.1));
      this.shots.setMatrixAt(i, mt);
      if (b.owner === me.id) tint.setRGB(7, 4.4, 1.1); else tint.setRGB(7, 1, 0.45);
      this.shots.setColorAt(i, tint);
    }
    this.shots.instanceMatrix.needsUpdate = true;
    this.shots.instanceColor!.needsUpdate = true;
    this.drawSmoke(sim, dt);

    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.composer.render(dt);
  }
}
