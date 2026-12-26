// Follows the plane: where the camera looks, and how every plane leans and moves.
import * as THREE from 'three';
import { ROLL } from '../sim/config';
import { type Plane, wrap } from '../sim/sim';

// Colours are used exactly as drawn, with no conversion. Must come before any Color.
THREE.ColorManagement.enabled = false;

const TRAIL = 40;
type Ease = (rate: number) => number;
export interface Pose { x: number; y: number; h: number; bank: number; pitch: number; bob: number; roll: number; flash: number; trail: { x: number; y: number; z: number; a: number }[][]; tick: number }

export abstract class View {
  readonly scene = new THREE.Scene();
  protected poses: Pose[] = [];
  protected yaw = 0;
  protected wide = 0;
  protected shake = 0;
  private hunt = 0; // 0..1, how much the camera cares about the plane you follow
  private preyX = 0;
  private preyY = 0;
  protected focus = new THREE.Vector3();
  protected placed = false;
  protected abstract alt: number; // flying height
  chase = true;
  width = 1; height = 1;

  constructor(protected gl: THREE.WebGLRenderer) {}

  /** Moves the focus and the viewing direction smoothly after the plane. */
  protected follow(me: Plane, prey: Plane | undefined, alpha: number, ease: Ease, ahead: number, turning = true) {
    const mx = me.px + (me.x - me.px) * alpha, my = me.py + (me.y - me.py) * alpha;
    // In a drift the camera swings with the nose, so you see what you aim at.
    // While you hold on to somebody, it also leans towards them, so they stay in the picture.
    this.hunt += ((prey ? me.hold : 0) - this.hunt) * ease(prey ? 5 : 3);
    if (prey) { this.preyX = prey.x; this.preyY = prey.y; }
    const look = this.hunt * Math.max(-0.8, Math.min(0.8, wrap(Math.atan2(this.preyX - me.x, me.y - this.preyY) - me.h)));
    const go = Math.atan2(me.vx, -me.vy);
    const want = turning ? me.h + wrap(go - me.h) * (me.drifting ? 0.45 : 0.2) + look * 0.3 : 0;
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * (this.placed ? ease(me.drifting ? 5 : 4.6) : 1));
    this.wide += ((me.boostLeft > 0 ? 1 : 0) - this.wide) * ease(6);
    const far = ahead * (1 + this.wide * 0.5);
    const tx = mx + (turning ? Math.sin(this.yaw) * far : me.vx * 0.22), ty = my + (turning ? -Math.cos(this.yaw) * far : me.vy * 0.22);
    const toX = this.hunt * Math.max(-130, Math.min(130, this.preyX - mx)) * 0.2, toY = this.hunt * Math.max(-130, Math.min(130, this.preyY - my)) * 0.2;
    const jump = Math.hypot(tx - this.focus.x, ty - this.focus.z) > 400;
    const k = !this.placed ? 1 : jump ? ease(4) : ease(12);
    this.focus.x += (tx + toX - this.focus.x) * k;
    this.focus.z += (ty + toY - this.focus.z) * k;
    this.placed = true;
  }
  /** Position, lean and trails of one plane. */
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
    return v;
  }
  flash(id: number) { if (this.poses[id]) this.poses[id].flash = 1; }
  kick(v: number) { this.shake = Math.min(8, this.shake + v); }
}
