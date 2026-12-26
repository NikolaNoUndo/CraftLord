// What every way of drawing the game shares: camera, particles, screen size.
import * as THREE from 'three';
import { LOW_HP, MAX_HP, ROLL } from '../sim/config';
import { type Plane, type Sim, wrap } from '../sim/sim';
import type { Glyph } from './sprites';

// Colours are used exactly as drawn, with no conversion. Must come before any Color.
THREE.ColorManagement.enabled = false;

export type Mode = 'pixel' | 'flat' | 'poly' | 'hd';

const colors = (...c: string[]) => c.map((x) => new THREE.Color(x));
export const FIRE = colors('#fff3c4', '#ffc857', '#ec6f35', '#7a3a35', '#3a3437');
export const SMOKE = colors('#b4b2a6', '#85877f', '#5a6162');
export const SPARK = colors('#ffffff', '#ffd970', '#d86c3a');
export const JET = colors('#eafcff', '#9fd8e0', '#5b8ea3');
const GOLD = colors('#fff8e4', '#ffd970', '#f2b23e');

export interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; glyphs: Glyph[]; colors: THREE.Color[]; seed: number }
export const MAXP = 1000;
export const TRAIL = 40;
export type Ease = (rate: number) => number;
export interface Pose { x: number; y: number; h: number; bank: number; pitch: number; bob: number; roll: number; flash: number; trail: { x: number; y: number; z: number; a: number }[][]; tick: number }

export abstract class View {
  readonly scene = new THREE.Scene();
  abstract camera: THREE.Camera;
  protected abstract rows: number; // about how many game pixels fit top to bottom
  protected parts: Particle[] = [];
  protected poses: Pose[] = [];
  protected yaw = 0;
  protected wide = 0;
  protected shake = 0;
  protected focus = new THREE.Vector3();
  private placed = false;
  protected alt = 46; // flying height; each view can choose its own
  chase = true;
  width = 1; height = 1; pixel = 1;
  // The picture is a little larger than the window (pad, in game pixels). That
  // room lets a pixel-exact view slide by fractions of a pixel: sharp and smooth.
  protected pad = 0;
  private slideX = 0;
  private slideY = 0;
  private window = { w: 1, h: 1, dpr: 1 };

  constructor(protected gl: THREE.WebGLRenderer) {}

  /**
   * One game pixel is always a whole number of physical screen pixels, also when
   * the system scales the display to 125% or 150%.
   */
  resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr), c = this.gl.domElement;
    this.pixel = Math.max(1, Math.round(h / this.rows));
    this.window = { w, h, dpr };
    this.width = Math.ceil(w / this.pixel) + this.pad * 2;
    this.height = Math.ceil(h / this.pixel) + this.pad * 2;
    this.gl.setSize(this.width, this.height, false);
    c.style.width = (this.width * this.pixel) / dpr + 'px';
    c.style.height = (this.height * this.pixel) / dpr + 'px';
  }

  /** Where a map point lands on screen, as fractions 0..1. */
  project(x: number, y: number, z = this.alt) {
    const v = new THREE.Vector3(x, z, y).project(this.camera);
    const { w, h } = this.window, q = this.pixel;
    return { x: (((v.x * 0.5 + 0.5) * this.width - this.pad) * q - this.slideX) / w, y: (((0.5 - v.y * 0.5) * this.height - this.pad) * q - this.slideY) / h, behind: v.z > 1 };
  }
  /** Shift the finished picture by part of a game pixel. */
  protected slide(x: number, y: number) {
    this.slideX = Math.round(x * this.pixel); this.slideY = Math.round(y * this.pixel);
    const off = this.pad * this.pixel, d = this.window.dpr;
    this.gl.domElement.style.transform = `translate(${-(off + this.slideX) / d}px, ${-(off + this.slideY) / d}px)`;
  }

  abstract draw(sim: Sim, me: Plane, alpha: number, dt: number, time: number): void;

  /** Moves the focus and the viewing direction smoothly after the plane. */
  protected follow(me: Plane, alpha: number, ease: Ease, ahead: number, turning = true) {
    const mx = me.px + (me.x - me.px) * alpha, my = me.py + (me.y - me.py) * alpha;
    // In a drift the camera swings with the nose, so you see what you aim at.
    const go = Math.atan2(me.vx, -me.vy);
    const want = turning ? me.h + wrap(go - me.h) * (me.drifting ? 0.45 : 0.2) : 0;
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * (this.placed ? ease(me.drifting ? 5 : 4.6) : 1));
    this.wide += ((me.boostLeft > 0 ? 1 : 0) - this.wide) * ease(6);
    const far = ahead * (1 + this.wide * 0.5);
    const tx = mx + (turning ? Math.sin(this.yaw) * far : me.vx * 0.22), ty = my + (turning ? -Math.cos(this.yaw) * far : me.vy * 0.22);
    const jump = Math.hypot(tx - this.focus.x, ty - this.focus.z) > 400;
    const k = !this.placed ? 1 : jump ? ease(4) : ease(12);
    this.focus.x += (tx - this.focus.x) * k;
    this.focus.z += (ty - this.focus.z) * k;
    this.placed = true;
  }
  protected jolt(dt: number) {
    this.shake = Math.max(0, this.shake - dt * 18);
    return [(Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake];
  }

  /** Position, lean and trails of one plane, plus the smoke it makes. */
  protected pose(p: Plane, alpha: number, dt: number, time: number, ease: Ease): Pose {
    const v = (this.poses[p.id] ??= { x: 0, y: 0, h: 0, bank: 0, pitch: 0, bob: 0, roll: 0, flash: 0, trail: [[], []], tick: 0 });
    const x = v.x = p.px + (p.x - p.px) * alpha, y = v.y = p.py + (p.y - p.py) * alpha;
    const h = v.h = p.ph + wrap(p.h - p.ph) * alpha;
    v.bob = Math.sin(time * 2.1 + p.id) * 1.2;
    const bank = Math.max(-1.1, Math.min(1.1, p.spin * 0.34 + p.slip * 0.0022));
    v.bank += (bank - v.bank) * ease(10);
    const pitch = p.boostLeft > 0 ? -0.2 : p.input.thrust < 0 ? 0.14 : p.input.thrust > 0 ? -0.05 : 0;
    // A roll is one full turn round the long axis.
    v.roll = p.roll > 0 ? (1 - (p.roll - alpha / 60) / ROLL.time) * 6.283 * p.rollDir : 0;
    v.pitch += (pitch - v.pitch) * ease(6);
    v.flash = Math.max(0, v.flash - dt * 7);

    const force = Math.min(1, Math.abs(p.slip) / 130 + Math.abs(p.spin) * 0.14 + (p.boostLeft > 0 || p.kick > 0 || p.roll > 0 ? 0.7 : 0));
    const a = p.alive ? 0.08 + force * 0.8 : 0;
    v.tick += dt;
    if (v.tick >= 1 / 60 || !v.trail[0].length) { // same trail length on every screen speed
      v.tick %= 1 / 60;
      [-1, 1].forEach((s, k) => {
        const t = v.trail[k], w = 13 * Math.cos(v.bank);
        t.unshift({ x: x + Math.cos(h) * w * s, y: y + Math.sin(h) * w * s, z: this.alt + v.bob + 5 - Math.sin(v.bank) * 13 * s, a: t.length && Math.hypot(t[0].x - x, t[0].y - y) > 130 ? 0 : a });
        if (t.length > TRAIL) t.pop();
      });
    }
    if (!p.alive) return v;
    const bx = x - Math.sin(h) * 13, by = y + Math.cos(h) * 13, r = () => Math.random() - 0.5;
    if ((p.boostLeft > 0 || p.kick > 0.15) && Math.random() < dt * 90)
      this.emit({ x: bx + r() * 4, y: by + r() * 4, vx: r() * 14, vy: r() * 14, max: 0.45, size: 7, colors: JET });
    if (p.drifting && Math.abs(p.slip) > 50 && Math.random() < dt * 60)
      this.emit({ x: bx + r() * 10, y: by + r() * 10, vx: p.vx * 0.2, vy: p.vy * 0.2, max: 0.5, size: 6, glyphs: ['mid', 'light', 'light'], colors: [JET[0], SMOKE[0]] });
    if (p.weapon !== 'gun' && Math.random() < dt * 12)
      this.emit({ x: x + r() * 24, y: y + r() * 18, max: 0.4, size: 8, glyphs: ['plus', 'dot'], colors: GOLD });
    if (p.hp <= MAX_HP / 2 && Math.random() < dt * (p.hp < LOW_HP ? 40 : 14))
      this.emit({ x: x + r() * 6, y: y + r() * 6, vz: 12, max: 0.8, size: 6, colors: p.hp < LOW_HP && Math.random() < 0.5 ? FIRE : SMOKE });
    return v;
  }

  // ---- effects -------------------------------------------------------------
  emit(p: Partial<Particle> & { x: number; y: number }) {
    if (this.parts.length >= MAXP) this.parts.shift();
    const max = p.max ?? 0.5;
    this.parts.push({ z: this.alt, vx: 0, vy: 0, vz: 0, size: 6, glyphs: ['full', 'dark', 'mid', 'light'], colors: SMOKE, seed: Math.random() * 6.283, ...p, max, life: max });
  }
  burst(x: number, y: number, power: number) {
    const big = power > 0.5, n = Math.round(8 + power * 62);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = Math.random() * (70 + power * 45);
      this.emit({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.3) * 50, max: 0.25 + Math.random() * (big ? 0.8 : 0.2), size: big ? 5 + Math.floor(Math.random() * 4) : 8,
        glyphs: big ? ['full', 'full', 'dark', 'mid', 'light'] : ['star', 'plus', 'dot'], colors: big ? FIRE : SPARK });
    }
    if (!big) return;
    for (let i = 0; i < 26; i++) { // a ring of light running outwards
      const a = (i / 26) * 6.283;
      this.emit({ x, y, vx: Math.cos(a) * 230, vy: Math.sin(a) * 230, max: 0.32, size: 6, glyphs: ['full', 'mid', 'light'], colors: SPARK });
    }
  }
  sparkle(x: number, y: number) {
    for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283; this.emit({ x, y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, max: 0.45, size: 8, glyphs: ['star', 'plus', 'dot'], colors: GOLD }); }
  }
  muzzle(x: number, y: number) { this.emit({ x, y, max: 0.07, size: 8, glyphs: ['star', 'plus'], colors: SPARK }); }
  flash(id: number) { if (this.poses[id]) this.poses[id].flash = 1; }
  kick(v: number) { this.shake = Math.min(8, this.shake + v); }
  protected moveParticles(sim: Sim, dt: number) {
    if (dt > 0) for (const b of sim.bullets) if (b.rocket && Math.random() < dt * 60)
      this.emit({ x: b.x, y: b.y, max: 0.5, size: 6, colors: Math.random() < 0.4 ? FIRE : SMOKE });
    this.parts = this.parts.filter((p) => (p.life -= dt) > 0);
    const drag = Math.exp(-2.4 * dt);
    for (const p of this.parts) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
    }
  }

  // ---- shared pieces -------------------------------------------------------
  protected makeTrail(color: string) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 4 * 3), 3));
    g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(TRAIL * 4), 1));
    const line = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color(color) } },
      vertexShader: `attribute float a; varying float v; void main(){ v=a; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 c; varying float v; void main(){ if(v<.02)discard; gl_FragColor=vec4(c,v); }`,
    }));
    line.frustumCulled = false;
    this.scene.add(line);
    return line;
  }
  protected drawTrail(line: THREE.LineSegments, v: Pose) {
    const pos = line.geometry.attributes.position as THREE.BufferAttribute, al = line.geometry.attributes.a as THREE.BufferAttribute;
    let n = 0;
    for (const t of v.trail) for (let i = 0; i < TRAIL; i++) {
      const c = t[Math.min(i, t.length - 1)], d = t[Math.min(i + 1, t.length - 1)], on = c.a > 0 && d.a > 0 ? 1 : 0;
      pos.setXYZ(n, c.x, c.z, c.y); al.setX(n++, c.a * (1 - i / TRAIL) * on);
      pos.setXYZ(n, d.x, d.z, d.y); al.setX(n++, d.a * (1 - (i + 1) / TRAIL) * on);
    }
    pos.needsUpdate = al.needsUpdate = true;
  }

  private tint = new THREE.Color();
  protected makeBullets(size: number) {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, 12), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 300);
    m.frustumCulled = false;
    m.setColorAt(0, this.tint.set('#ffffff'));
    this.scene.add(m);
    return m;
  }
  protected drawBullets(mesh: THREE.InstancedMesh, sim: Sim, me: Plane, alpha: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    mesh.count = Math.min(300, sim.bullets.length);
    for (let i = 0; i < mesh.count; i++) {
      const b = sim.bullets[i], tired = Math.min(1, b.life / b.full / 0.35); // shots shrink as they run out of range
      const s = (b.rocket ? 1.9 : b.owner < 0 ? 2 : 1) * (0.5 + 0.5 * tired);
      q.setFromAxisAngle(up, Math.atan2(-b.vx, -b.vy));
      m.compose(new THREE.Vector3(b.px + (b.x - b.px) * alpha, this.alt + 1, b.py + (b.y - b.py) * alpha), q, new THREE.Vector3(s, s, (b.owner < 0 ? 0.5 : 1) * (0.4 + 0.6 * tired)));
      mesh.setMatrixAt(i, m);
      // Yours are yellow, everybody else's are red: easy to read in a fight.
      mesh.setColorAt(i, this.tint.set(b.owner === me.id ? '#ffe27a' : '#ff6a4d'));
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}
