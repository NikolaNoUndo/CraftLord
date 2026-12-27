// The world on screen. Smooth models, painted land, live
// water, soft shadows, glow, and full resolution.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PICKUPS, type PickupKind, type Plane, type Sim } from '../sim/sim';
import type { GameMap } from './map';
import { noise } from './noise';
import { View } from './view';
import { Clouds } from './clouds';
import { Effects, Vapour, chimneySmoke } from './effects';
import { grow } from './green';
import { GLSL, L, SUN, dress, lin, model, part, uniforms } from './kit';
import { type Land, makeLand } from './land';
import { COATS, type Craft, airship, balloon, buildings, craft, crateBox, crateMaterial, sails, wave } from './models';
import { wallMaterial } from './village';
import { monuments } from './monuments';
import { LEVELS, Pace, guess } from './pace';

const CHUNK = 320; // props are grouped, so what is off screen costs nothing
const SHADOW = 1180; // width of the area with sun shadows

const SUN_AXES = [new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), new THREE.Vector3(0, 1, 0).cross(SUN).cross(SUN).normalize()];

/** Colours of the airship's cloth and frame, for its wreck. */
const HULL = [[0.58, 0.05, 0.03], [0.9, 0.8, 0.62], [0.74, 0.43, 0.08]] as const;

export class HdView extends View {
  protected alt = 270;
  camera = new THREE.PerspectiveCamera(50, 1, 12, 5600);
  private sun = new THREE.DirectionalLight(lin('#ffe3b4'), 5.1);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private crafts: (Craft & { trail: THREE.Mesh })[] = [];
  private fx!: Effects;
  private sim?: Sim;
  // Camera: 1 = behind the plane, 0 = fixed; springs for the lens and the lean.
  private behind = -1;
  private lens = { x: 0, v: 0 };
  private lean = 0;
  private away = 0;
  private blades: THREE.Mesh;
  private clouds!: Clouds;
  private crates = new Map<number, THREE.Group>();
  private crateMats = {} as Record<PickupKind, THREE.Material>;
  private crateGeo = crateBox();
  private cloth = dress(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.4 }), { key: 'cloth', clouds: false });
  private zep = airship();
  private zepFlash = 0;
  private beat = 0;
  private land!: Land;
  // Quality adapts to the computer, see pace.ts.
  private pace: Pace;
  private clock = 0;
  private full?: { samples: number; shadow: number }; // what the constructor asked for
  private mine = 0; // which plane is yours
  private css = { w: 1, h: 1, dpr: 1 };

  constructor(gl: THREE.WebGLRenderer, map: GameMap) {
    super(gl);
    const c = gl.getContext(), info = c.getExtension('WEBGL_debug_renderer_info');
    this.pace = new Pace(undefined, guess(String(c.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : c.RENDERER)), navigator.hardwareConcurrency));
    this.addSky();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW / 2, right: SHADOW / 2, top: SHADOW / 2, bottom: -SHADOW / 2, near: 50, far: 1900 });
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 1; this.sun.shadow.radius = 2.4;
    this.scene.add(new THREE.HemisphereLight(lin('#a6c9ff'), lin('#66794f'), 1.45), this.sun, this.sun.target);

    this.addLand(map);
    this.addProps(map);
    // Front to back, so that hidden things cost nothing: what stands on the land, the land,
    // the far haze, the sky. Then the clouds over it, then everything that flies.
    this.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.renderOrder) o.renderOrder = -7; });
    this.addClouds(map);
    this.blades = new THREE.Mesh(sails(), dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { key: 'house' }));
    this.blades.position.set(map.mill.x, map.height(map.mill.x, map.mill.y) + 29, map.mill.y + 9.5);
    this.blades.castShadow = true; this.blades.renderOrder = -7;
    this.scene.add(this.blades, this.zep.root);
    for (const k of PICKUPS) this.crateMats[k] = crateMaterial(k);

    this.makeSmoke();

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(gl, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.28, 0.5, 1.3);
    // One tiny, extremely bright pixel must not veil the whole picture.
    this.bloom.materialHighPassFilter.fragmentShader = this.bloom.materialHighPassFilter.fragmentShader.replace('mix( outputColor, texel, alpha )', 'mix( outputColor, min( texel, vec4( 5. ) ), alpha )');
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, rush: { value: 0 }, aspect: { value: 1 }, px: { value: new THREE.Vector4() }, uSoft: uniforms.uSoft, uTime: uniforms.uTime, uHaze: uniforms.uHaze, uSun: uniforms.uSun },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      // Clean tones that keep their colour, cool shadows and warm light, soft corners, and streaks on boost.
      fragmentShader: `${GLSL} uniform sampler2D tDiffuse; uniform float rush,aspect; uniform vec4 px; varying vec2 vUv;
        vec3 tone(vec3 c){ float x=min(c.r,min(c.g,c.b)); c-=x<.08?x-6.25*x*x:.04; float p=max(c.r,max(c.g,c.b)); if(p<.7)return c;
          float q=1.-.09/(p-.4); return mix(vec3(q),c*q/p,1./(.15*(p-q)+1.)); }
        // px: size of one pixel of the world's picture; z = it has jagged edges; w = how much to sharpen.
        float lum(vec3 c){ float l=dot(c,vec3(.3,.59,.11)); return l/(1.+l); }
        vec3 calm(vec2 u){
          vec3 c=texture2D(tDiffuse,u).rgb,n=texture2D(tDiffuse,u-vec2(0.,px.y)).rgb,s=texture2D(tDiffuse,u+vec2(0.,px.y)).rgb,w=texture2D(tDiffuse,u-vec2(px.x,0.)).rgb,e=texture2D(tDiffuse,u+vec2(px.x,0.)).rgb;
          float lc=lum(c),ln=lum(n),ls=lum(s),lw=lum(w),le=lum(e),lo=min(lc,min(min(ln,ls),min(lw,le))),hi=max(lc,max(max(ln,ls),max(lw,le))),gap=hi-lo;
          if(px.z>.5&&gap>max(.03,hi*.14)){ // a jagged edge: blend along it
            float a=lum(texture2D(tDiffuse,u-px.xy).rgb),b=lum(texture2D(tDiffuse,u+vec2(px.x,-px.y)).rgb),d=lum(texture2D(tDiffuse,u+vec2(-px.x,px.y)).rgb),f=lum(texture2D(tDiffuse,u+px.xy).rgb);
            vec2 g=vec2(-((a+b)-(d+f)),(a+d)-(b+f)); g=clamp(g/(min(abs(g.x),abs(g.y))+max((a+b+d+f)*.03,.004)),-5.,5.)*px.xy;
            c=.5*(texture2D(tDiffuse,u-g/6.).rgb+texture2D(tDiffuse,u+g/6.).rgb); lc=lum(c);
          }
          // Bring back the detail that a smaller picture loses, without bright rims.
          float want=clamp(lc+(lc*4.-ln-ls-lw-le)*px.w,max(0.,lo-gap*.12),min(.98,hi+gap*.12)); return c*(want/(1.-want))/max(lc/(1.-lc),1e-4); }
        void main(){ vec2 d=vUv-vec2(.5,.45); float r=length(d); vec3 c=vec3(0.);
          if(rush>.01){ float j=h21(gl_FragCoord.xy); for(int i=0;i<8;i++) c+=texture2D(tDiffuse,vUv-d*rush*.06*smoothstep(.12,.7,r)*(float(i)+j)/8.).rgb; c/=8.;
            vec2 u=d*vec2(aspect,1.); float l=length(u); u/=l; c+=vec3(.8,.92,1.)*smoothstep(.72,.95,vn(u*(34.+l*1.5-uTime*5.)))*smoothstep(.42,.95,l)*rush*.22; } else c=calm(vUv);
          c=max(tone(c*1.12),0.); float g=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(g),c,1.05),0.);
          c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)); g=clamp(dot(c,vec3(.3,.59,.11)),0.,1.);
          c=mix(c,c*c*(3.-2.*c),.24); c*=mix(vec3(.94,.99,1.08),vec3(1.012,1.003,.982),smoothstep(.1,.7,g));
          c*=1.-.2*smoothstep(.45,1.1,length(d*vec2(min(aspect,1.6)*.8,1.)));
          gl_FragColor=vec4(c+(h21(gl_FragCoord.xy+.5)-.5)/255.,1.); }`,
    }));
    this.composer.addPass(this.grade);
  }

  resize(w: number, h: number, dpr: number) {
    this.css = { w, h, dpr };
    this.pace.sized(w * h * dpr * dpr);
    const q = LEVELS[this.pace.level], c = this.composer, sh = this.sun.shadow, el = this.gl.domElement;
    // The canvas always has the full size of the screen (but never more pixels than a
    // 2560x1440 one). Slow computers draw the world smaller and the last pass sharpens it.
    const k = dpr * Math.min(1, Math.sqrt(3.7e6 / Math.max(1, w * h * dpr * dpr))), screen = w * h * k * k;
    const small = Math.min(q.scale, Math.sqrt(q.most / screen)), out = Math.max(small, q.out), W = Math.max(64, Math.round(w * k * out)), H = Math.max(64, Math.round(h * k * out));
    this.width = Math.max(64, Math.round(w * k * small)); this.height = Math.max(64, Math.round(h * k * small));
    this.full ??= { samples: c.readBuffer.samples, shadow: sh.mapSize.x };
    const samples = Math.round(this.full.samples * q.msaa), size = this.full.shadow * q.shadow;
    for (const t of [c.renderTarget1, c.renderTarget2]) if (t.samples !== samples) { t.samples = samples; t.dispose(); }
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); sh.map?.dispose(); sh.map = null; }
    c.passes[c.passes.length - 1].needsSwap = false; // it draws to the screen, so one big buffer is enough
    this.gl.setSize(W, H, false);
    el.style.width = w + 'px'; el.style.height = h + 'px';
    c.setSize(this.width, this.height);
    this.bloom.enabled = q.bloom > 0;
    if (q.bloom > 0 && q.bloom < 1) this.bloom.setSize(this.width * q.bloom, this.height * q.bloom);
    this.clouds.resize(this.width, this.height, q.clouds);
    this.grade.uniforms.aspect.value = this.width / this.height;
    this.grade.uniforms.px.value.set(1 / this.width, 1 / this.height, samples ? 0 : 1, small < 1 ? 0.24 : samples > 2 ? 0.05 : 0.13);
    this.land.simple(this.gl, q.plain > 0);
    uniforms.uEasy.value = q.easy;
    this.crafts.forEach((c, i) => c.light(q.light > (i === this.mine ? 1 : 0))); this.zep.light(q.light > 0);
this.scene.traverse((o) => {
      const l = (o as THREE.LOD).isLOD ? (o as THREE.LOD).levels : undefined;
      if (l?.[2]) { l[1].distance = q.plants; l[2].distance = q.plants + q.sparse; } else if (l?.[1]) l[1].distance = 300 + q.plants * 1.3;
    });
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }
  /** 'auto' measures the computer, 'sharp' always keeps every pixel of the screen, 'fast' saves all it can. */
  quality(want: 'auto' | 'sharp' | 'fast') {
    this.pace.fixed = want === 'sharp' ? 2 : want === 'fast' ? LEVELS.length - 2 : undefined;
    this.pace.rest(1);
    if (this.pace.fixed !== undefined) { this.pace.level = this.pace.fixed; if (this.css.w > 1) this.resize(this.css.w, this.css.h, this.css.dpr); }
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
    this.placed = false;
    this.shake = this.wide = 0;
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
    this.land.paint(gl); this.land.simple(gl, LEVELS[this.pace.level].plain > 0);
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
      await Promise.race([Promise.all([ready, this.clouds.ready(gl, camera)]), new Promise((r) => setTimeout(r, 20000))]);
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
        vec2 q=n.xz/(n.y+.16)*.9+uTime*.003; float w=smoothstep(.52,.78,fbm(q))*smoothstep(.02,.2,n.y); c=mix(c,mix(${L('#c9dcf2')},vec3(1.02,1.,.96),smoothstep(-.06,.1,fbm(q)-fbm(q-uSun.xz*.12))),w*.8);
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
    const far = dome.clone(); far.scale.setScalar(50); far.renderOrder = -4.7;
    far.onBeforeRender = (_r, _s, cam) => { far.position.setFromMatrixPosition(cam.matrixWorld); far.updateMatrixWorld(); far.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, far.matrixWorld); };
    far.frustumCulled = false;
    this.scene.add(far);
  }

  // ---- land -----------------------------------------------------------------
  private addLand(map: GameMap) {
    this.land = makeLand(map);
    for (const m of this.land.meshes) m.renderOrder ||= -5.5;
    this.scene.add(...this.land.meshes);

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
    const built = buildings(), rnd = noise(31), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
    this.scene.add(...grow(map, this.land), ...monuments(map.props, (x, y) => this.land.height(x, y)));
    const wall = wallMaterial(), lamp = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.1, 2.1, 2.1) }), stacks: THREE.Vector3[] = [];
    const lists = new Map<string, { kind: string; at: THREE.Matrix4[]; tone: number[] }>();
    map.props.forEach((p, i) => {
      const r = rnd(i * 1.37, i * 0.73), wood = /tree|pine|rust/.test(p.kind), luck = Math.sin(i * 127.1 + 3.7) * 43758.5453, u = luck - Math.floor(luck);
      if (wood || /bush|rock|hay|statue|sign/.test(p.kind)) return; // see green.ts and monuments.ts
      const kind = p.kind.startsWith('tree') ? 'tree' + (i % 3) : p.kind.replace(/^(rust|bush|rock)\d/, '$1'), fixed = /castle|church|windmill/.test(kind);
      const s = wood ? 0.8 + u * 0.95 : /bush|rock|hay/.test(kind) ? 0.75 + r * 0.6 : 1;
      q.setFromAxisAngle(up, fixed ? 0 : /house|ruin/.test(kind) ? Math.round(r * 40) * 0.39 : u * 40);
      m.compose(new THREE.Vector3(p.x, this.land.height(p.x, p.y) - 0.4, p.y), q, new THREE.Vector3(s, s * (0.9 + r * 0.25), s));
      const key = kind + Math.floor(p.x / CHUNK) + '_' + Math.floor(p.y / CHUNK);
      let l = lists.get(key);
      if (!l) lists.set(key, (l = { kind, at: [], tone: [] }));
      l.at.push(m.clone()); l.tone.push(fixed ? 1 : 0.86 + u * 0.36);
    });
    for (const l of lists.values()) for (const s of built[l.kind]?.smoke ?? []) l.at.forEach((x, i) => { if (l.at.length < 2 || i % 3) stacks.push(new THREE.Vector3(...s).applyMatrix4(x)); });
    this.scene.add(chimneySmoke(stacks));
    for (const l of lists.values()) {
      const b = built[l.kind], layers: [THREE.BufferGeometry, THREE.Material, boolean][] = [[b.solid, wall, true], [b.glow, lamp, false]];
      for (const [geo, mat, solid] of layers) {
        const mesh = new THREE.InstancedMesh(geo, mat, l.at.length);
        l.at.forEach((x, i) => { mesh.setMatrixAt(i, x); mesh.setColorAt(i, tint.setRGB(l.tone[i], l.tone[i] * (b ? 1 : 0.98), l.tone[i] * (b ? 1 : 0.9))); });
        mesh.castShadow = solid; mesh.receiveShadow = solid;
        this.scene.add(mesh);
      }
    }
  }

  private addClouds(map: GameMap) {
    this.clouds = new Clouds((x, y) => this.land.height(x, y), map.props.filter((p) => !/tree|pine|rust|bush|rock|hay/.test(p.kind)));
    this.scene.add(this.clouds.floor, this.clouds.sheet);
  }

  // ---- smoke, fire and trails -------------------------------------------------
  private makeSmoke() { this.fx = new Effects(); this.scene.add(this.fx.group); }
  private drawSmoke(sim: Sim, me: Plane, alpha: number, dt: number) {
    const fx = this.fx;
    this.sim = sim;
    fx.begin(dt);
    for (const p of sim.planes) {
      const v = this.poses[p.id], glow = fx.light(v.x, v.y) + (p.power > 0 ? 0.5 + 0.25 * Math.sin(uniforms.uTime.value * 8) : 0); // the airship's prize shines
      fx.trail(p, v, this.alt, dt);
      if (glow > 0) { const e = this.crafts[p.id].paint.emissive; e.r += glow * 0.5; e.g += glow * 0.24; e.b += glow * 0.08; }
    }
    fx.shots(sim.bullets, me.id, alpha, this.alt, dt);
    fx.end();
  }
  /** Thin vapour from the wingtips. */
  private ribbon() {
    const v = new Vapour();
    this.scene.add(v.mesh);
    v.mesh.userData.vapour = v;
    return v.mesh;
  }
  private drawRibbon(m: THREE.Mesh, v: ReturnType<View['pose']>) { (m.userData.vapour as Vapour).draw(v, this.alt, uniforms.uTime.value); }

  /** Who is at this spot, with its speed and the colours of its paint. */
  private near(x: number, y: number, reach: number) {
    let best: Plane | undefined, d = reach;
    for (const p of this.sim?.planes ?? []) { const q = Math.hypot(p.x - x, p.y - y); if (q < d) { d = q; best = p; } }
    const c = COATS[(best?.id ?? 0) % COATS.length];
    return { p: best, v: [best?.vx ?? 0, best?.vy ?? 0] as const, coat: best ? [c.main, c.light, c.dark].map((h) => { const l = lin(h); return [l.r, l.g, l.b] as const; }) : HULL };
  }
  burst(x: number, y: number, power: number) {
    const z = this.alt + 2, who = this.near(x, y, power > 0.8 ? 6 : 26);
    if (power > 0.8 && !(who.p && !who.p.alive)) this.fx.explode(x, y, z, 1, HULL, [0, 0], Math.random() * 0.4, 1.6); // a piece of the airship
    else if (power > 0.5) this.fx.explode(x, y, z, power, who.coat, [who.v[0] * 0.4, who.v[1] * 0.4]);
    else this.fx.strike(x, y, z, who.coat, who.v, power > 0.1 ? 2 : 1);
  }
  sparkle(x: number, y: number) { this.fx.sparkle(x, y, this.alt + 2, this.near(x, y, 40).v); }
  muzzle(x: number, y: number) { const w = this.near(x, y, 40); this.fx.muzzle(x, y, this.alt + 1, w.v, w.p?.weapon === 'rocket'); }

  // ---- camera -------------------------------------------------------------------
  /** Smooth trembling that dies away by itself, instead of random jumps. */
  private jolt(dt: number) {
    this.shake = Math.max(0, this.shake - dt * (5 + this.shake * 3.4));
    const t = uniforms.uTime.value, k = (this.shake / 8) ** 1.4 * 5.5;
    return [k * (Math.sin(t * 37) * 0.55 + Math.sin(t * 61.7 + 1.3) * 0.3 + Math.sin(t * 23.3 + 4) * 0.35), k * (Math.sin(t * 41.9 + 2.1) * 0.55 + Math.sin(t * 67.3) * 0.3 + Math.sin(t * 19.7 + 0.7) * 0.35)];
  }
  private aim(me: Plane, dt: number) {
    const ease = (r: number) => 1 - Math.exp(-r * dt), f = this.focus, [sx, sy] = this.jolt(dt), on = this.chase ? 1 : 0, l = this.lens, h = Math.min(dt, 0.04);
    this.behind = this.behind < 0 ? on : this.behind + (on - this.behind) * ease(5);
    // After a respawn far away the camera hurries to the new place.
    if (me.alive && Math.hypot(me.x - f.x, me.y - f.z) > 220) { f.x += (me.x - f.x) * ease(9); f.z += (me.y - f.z) * ease(9); }
    // The lens opens with a kick when boost starts and closes softly.
    const boost = me.alive && me.boostLeft > 0;
    l.v += ((this.wide - l.x) * (boost ? 95 : 30) - l.v * (boost ? 11 : 9.5)) * h; l.x += l.v * h;
    this.lean += ((this.poses[me.id]?.bank ?? 0) * this.behind - this.lean) * ease(5.5);
    this.away += ((me.alive ? 0 : 1) - this.away) * ease(me.alive ? 3.5 : 1.8); // step back to see your own wreck
    const b = this.behind, pitch = 1 - 0.46 * b, dist = 256 - 34 * b + l.x * 10 + this.away * 46, flat = Math.cos(pitch) * dist, side = this.lean * -7;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), px = sx * c, pz = sx * s;
    this.camera.position.set(f.x - s * flat + c * side + px, this.alt + Math.sin(pitch) * dist + sy, f.z + c * flat + s * side + pz);
    this.camera.fov = 50 + l.x * (6 + 8 * b);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(f.x + px * 0.6, this.alt - 3 + sy * 0.6, f.z + pz * 0.6);
    this.camera.rotateZ(-this.lean * 0.13 + sx * 0.0035);
    this.camera.updateMatrixWorld();
  }
  zepHit() { this.zepFlash = 1; }

  // ---- drawing ----------------------------------------------------------------
  draw(sim: Sim, me: Plane, alpha: number, dt: number, time: number) {
    this.adapt(dt);
    uniforms.uTime.value = time;
    const ease = (r: number) => 1 - Math.exp(-r * dt);
    while (this.crafts.length < sim.planes.length) { const c = craft(this.crafts.length); c.light(LEVELS[this.pace.level].light > (this.crafts.length === me.id ? 1 : 0)); this.scene.add(c.root); this.crafts.push({ ...c, trail: this.ribbon() }); }
    if (this.mine !== me.id) { this.mine = me.id; const l = LEVELS[this.pace.level].light; this.crafts.forEach((c, i) => c.light(l > (i === me.id ? 1 : 0))); }
    this.follow(me, sim.planes[me.lock], alpha, ease, 62, this.chase);
    this.aim(me, dt);
    const f = this.focus;
    this.grade.uniforms.rush.value = this.wide;
    // Moves in whole shadow pixels, so shadow edges do not crawl.
    const aim = this.sun.target.position.set(f.x + Math.sin(this.yaw) * 210, 60, f.z - Math.cos(this.yaw) * 210), px = SHADOW / this.sun.shadow.mapSize.x;
    for (const axis of SUN_AXES) { const a = aim.dot(axis); aim.addScaledVector(axis, Math.round(a / px) * px - a); }
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 900);
    this.blades.rotation.z = -time * 0.9;

    for (const p of sim.planes) {
      const m = this.crafts[p.id], v = this.pose(p, alpha, dt, time, ease);
      m.root.visible = p.alive;
      m.root.position.set(v.x, this.alt + v.bob, v.y);
      m.root.rotation.y = -v.h;
      m.tilt.rotation.set(v.pitch + Math.sin(time * 1.7 + p.id * 2) * 0.02, 0, -v.bank - v.roll + Math.sin(time * 1.3 + p.id) * 0.03);
      m.prop.rotation.z = time * 23;
      wave(m.scarf, time + p.id, -v.bank);
      m.head.rotation.set(-0.04, -v.bank * 0.35, v.bank * 0.3); // looks into the turn, stays level
      m.mood(v.flash, p.shield > 0 ? 0.8 + 0.2 * Math.sin(time * 12) : 0, p.hp);
      m.lamps.color.setScalar(Math.sin(time * 5 + p.id) > 0.2 ? 1 : 0.45);
      this.drawRibbon(m.trail, v);
    }
    const z = sim.zep;
    this.zep.root.visible = z.alive;
    this.zep.root.position.set(z.px + (z.x - z.px) * alpha, this.alt + 2 + Math.sin(time * 0.8) * 2, z.py + (z.y - z.py) * alpha);
    this.zep.root.rotation.set(Math.sin(time * 0.6) * 0.02, -z.h, Math.sin(time * 0.5) * 0.03);
    this.zepFlash = Math.max(0, this.zepFlash - dt * 7);
    this.zep.paint.emissive.setScalar(this.zepFlash); this.zep.worn(z.hp);
    for (const p of this.zep.props) p.rotation.z = time * 15;

    const live = new Set(sim.pickups.map((c) => c.id));
    for (const [id, g] of this.crates) if (!live.has(id)) { this.scene.remove(g); this.crates.delete(id); }
    for (const c of sim.pickups) {
      let g = this.crates.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const box = new THREE.Mesh(this.crateGeo, this.crateMats[c.kind]), top = new THREE.Mesh(balloon(c.kind), this.cloth);
        box.castShadow = top.castShadow = true;
        g.add(box, top); this.crates.set(c.id, g); this.scene.add(g);
      }
      g.position.set(c.x, this.alt - 5 + Math.sin(time * 1.9 + c.id) * 2.5, c.y);
      g.rotation.set(Math.sin(time * 1.5 + c.id) * 0.07, time * 0.9 + c.id, 0);
      g.visible = c.life > 3 || Math.floor(time * 8) % 2 === 0;
    }

    this.drawSmoke(sim, me, alpha, dt);

    const sm = this.gl.shadowMap;
    sm.enabled = true;
    sm.type = THREE.PCFShadowMap;
    // Shadows are not redrawn every frame: half the work or less, and nobody can tell.
    this.beat = (this.beat + 1) % LEVELS[this.pace.level].beat;
    sm.autoUpdate = false;
    sm.needsUpdate = this.beat === 0 || !this.sun.shadow.map;
    this.clouds.draw(this.gl, this.camera);
    this.composer.render(dt);
  }
}
