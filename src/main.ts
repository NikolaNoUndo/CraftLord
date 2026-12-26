import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/press-start-2p/latin-ext-400.css';
import './style.css';
import * as THREE from 'three';
import { Sound } from './audio';
import { Controls } from './input';
import { setupPanel } from './panel';
import { Hud, WEAPONS, ranking } from './render/hud';
import { buildMap } from './render/map';
import { PolyView } from './render/poly';
import { PixelView } from './render/scene';
import { LIVERIES, PICK_COLOR } from './render/sprites';
import type { Mode } from './render/view';
import { Bot } from './sim/bot';
import { STEP } from './sim/config';
import { Sim } from './sim/sim';

const $ = (id: string) => document.getElementById(id)!;
const BOTS: [string, number][] = [['SOKO', 0.6], ['GAVRAN', 0.4], ['ORAO', 0.55], ['ČAVKA', 0.3], ['KOBAC', 0.5], ['SVRAKA', 0.35], ['VRABAC', 0.25]];
const MODES: Mode[] = ['poly', 'pixel', 'flat'];

// Let the title appear first; painting the map takes a moment.
await new Promise((done) => setTimeout(done, 60));
const gl = new THREE.WebGLRenderer({ canvas: $('world') as HTMLCanvasElement, antialias: false, powerPreference: 'high-performance' });
gl.outputColorSpace = THREE.LinearSRGBColorSpace;
const map = buildMap();

// One game, three ways to draw it. Each view is built the first time it is used.
let pixelView: PixelView | undefined, polyView: PolyView | undefined;
let view!: PixelView | PolyView, mode: Mode = 'poly';
function setMode(m: Mode) {
  mode = m;
  if (m === 'poly') view = polyView ??= new PolyView(gl, map);
  else { pixelView ??= new PixelView(gl, map); pixelView.setFlat(m === 'flat'); view = pixelView; }
  resize();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#modes button')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  try { localStorage.setItem('craftlord-mode', m); } catch { /* storage may be blocked */ }
}

const hud = new Hud($('hud') as HTMLCanvasElement);
const sound = new Sound();
const controls = new Controls($('stage'));
const togglePanel = setupPanel();
function resize() {
  const d = devicePixelRatio || 1;
  view.resize(innerWidth, innerHeight, d);
  hud.resize(innerWidth, innerHeight, d);
}
addEventListener('resize', resize);
let first: string | null = null;
try { first = localStorage.getItem('craftlord-mode'); } catch { /* same */ }
setMode(MODES.includes(first as Mode) ? (first as Mode) : 'poly');
for (const b of document.querySelectorAll<HTMLButtonElement>('#modes button')) b.onclick = () => setMode(b.dataset.mode as Mode);

const sim = new Sim((Math.random() * 1e9) | 0);
const me = sim.add('TI', false);
const crew: Bot[] = [];
for (const [name, skill] of BOTS) crew.push(new Bot(sim, sim.add(name, true), skill, crew));
const autopilot = new Bot(sim, me, 0.7); // flies the plane behind the title

let state: 'title' | 'play' | 'pause' | 'end' = 'title', slow = 0, endWait = 0;
function setState(s: typeof state) {
  state = s;
  $('title').hidden = s === 'play';
  $('go').textContent = s === 'pause' ? 'Nastavi' : s === 'end' ? 'Još jednom' : 'Poleti';
  $('stage').classList.toggle('playing', s === 'play');
  controls.active = s === 'play';
  controls.release();
  sound.pause(s === 'pause');
}
function play() {
  if (state !== 'pause') { sim.restart(); sim.events.length = 0; hud.reset(); hud.shout('OBORI 15!', '#ffc857'); }
  $('result').textContent = '';
  setState('play');
  sound.start();
  (document.activeElement as HTMLElement | null)?.blur();
}
function finish() {
  const order = ranking(sim), place = order.indexOf(me) + 1;
  $('result').textContent = place === 1 ? `Pobeda! ${me.score} poena, nebo je tvoje.` : `${place}. mesto sa ${me.score} poena. Pobednik: ${order[0].name} (${order[0].score}).`;
  sound.fanfare();
  setState('end');
}
$('go').onclick = play;
($('go') as HTMLButtonElement).disabled = false;
$('go').textContent = 'Poleti';
controls.onKey = (c) => {
  if (c === 'Enter' && state !== 'play' && document.activeElement?.tagName !== 'BUTTON') play();
  else if (c === 'Escape' || c === 'KeyP') { if (state === 'play') setState('pause'); else if (state === 'pause') play(); }
  else if (c === 'KeyT') togglePanel();
  else if (c === 'KeyV') setMode(MODES[(MODES.indexOf(mode) + 1) % 3]);
  else if (c === 'KeyC') view.chase = !view.chase;
  else if (c === 'KeyM') sound.mute();
};
addEventListener('blur', () => { if (state === 'play') setState('pause'); });
void document.fonts.load('8px "Press Start 2P"', 'AČĆ').then(() => hud.fontReady());

const STREAKS = ['', '', 'DUPLO!', 'TROSTRUKO!', 'RASPAD!', 'NEZAUSTAVLJIV!'];
function react() {
  const live = state === 'play';
  const vol = (x: number, y: number) => (live ? Math.max(0, 1 - Math.hypot(x - me.x, y - me.y) / 520) : 0);
  for (const e of sim.events) {
    if (e.type === 'end') { if (live) endWait = 1.2; continue; }
    if (e.type === 'zepIn') { if (live) hud.shout('CEPELIN!', '#ffc857'); continue; }
    if (e.type === 'blast') { view.burst(e.x, e.y, 0.6); sound.boom(vol(e.x, e.y) * 0.6); continue; }
    if (e.type === 'zepHit') { view.zepHit(); view.burst(e.x, e.y, 0); sound.hit(vol(e.x, e.y) * 0.6); if (e.by === me.id) hud.hitMark(); continue; }
    if (e.type === 'zepDown') {
      for (let k = -2; k <= 2; k++) view.burst(e.x + Math.sin(sim.zep.h) * k * 26, e.y - Math.cos(sim.zep.h) * k * 26, 1);
      sound.boom(live ? 1 : 0); view.kick(8);
      if (live) { hud.say(`${sim.planes[e.by].name} > CEPELIN +3`, '#ffc857'); if (e.by === me.id) { hud.shout('CEPELIN +3!', '#ffc857'); slow = 0.16; } }
      continue;
    }
    const p = sim.planes[e.id], mine = p === me;
    if (e.type === 'shot') { view.muzzle(e.x, e.y); if (e.rocket) sound.rocket(vol(e.x, e.y)); else sound.shot(vol(e.x, e.y) * (mine ? 0.8 : 0.3)); if (mine) view.kick(0.4); }
    else if (e.type === 'hit') { view.burst(e.x, e.y, 0); view.flash(e.id); sound.hit(vol(e.x, e.y)); if (mine) { view.kick(4); hud.hurt(); } if (e.by === me.id) hud.hitMark(); }
    else if (e.type === 'kill') {
      view.burst(e.x, e.y, 1); sound.boom(vol(e.x, e.y)); view.kick(8 * vol(e.x, e.y));
      const by = e.by < 0 ? 'CEPELIN' : sim.planes[e.by].name;
      if (live) hud.say(`${by} > ${p.name}`, e.by === me.id ? '#ffc857' : e.by < 0 ? '#e2553d' : LIVERIES[e.by % LIVERIES.length].light);
      if (e.by === me.id && live) { slow = 0.09; if (me.streak > 1) hud.shout(STREAKS[Math.min(5, me.streak)], '#ffc857'); }
    } else if (e.type === 'pickup') {
      view.sparkle(e.x, e.y);
      if (mine && live) { sound.pick(); hud.shout(WEAPONS[e.kind], PICK_COLOR[e.kind]); }
    } else if (mine && live && e.type === 'boost') { sound.boost(); view.kick(2.5); }
    else if (mine && live && e.type === 'kick') { sound.kick(); view.kick(2); }
  }
  sim.events.length = 0;
}

// The rules always run at 60 steps a second, whatever the screen's speed.
let last = performance.now(), bank = 0, clock = 0;
function advance(real: number) {
  let dt = state === 'pause' ? 0 : real;
  if (slow > 0) { slow -= real; dt *= 0.15; } // a blink of slow motion on a kill
  if (state !== 'pause') {
    clock += dt; bank += dt;
    if (state === 'play') controls.read(me.input);
    while (bank >= STEP) {
      bank -= STEP;
      if (state !== 'play') autopilot.think(STEP);
      for (const b of crew) b.think(STEP);
      sim.step();
    }
    react();
    if (endWait > 0 && (endWait -= real) <= 0) finish();
  }
  view.draw(sim, me, bank / STEP, dt, clock);
  hud.draw(sim, me, view, dt, state === 'play' || state === 'pause');
  sound.fly(Math.hypot(me.vx, me.vy), state === 'play' && me.alive);
  sound.music(state === 'play');
}
function frame(now: number) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  advance(dt);
  requestAnimationFrame(frame);
}
if (new URLSearchParams(location.search).has('test')) Object.assign(window, { game: { sim, me, advance, play, setMode, view: () => view } });
else requestAnimationFrame(frame);
