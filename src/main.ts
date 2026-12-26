import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/press-start-2p/latin-ext-400.css';
import './style.css';
import { Sound } from './audio';
import { Controls } from './input';
import { setupPanel } from './panel';
import { Hud } from './render/hud';
import { GameScene } from './render/scene';
import { LIVERIES } from './render/sprites';
import { Bot } from './sim/bot';
import { STEP } from './sim/config';
import { Sim, idle } from './sim/sim';

const $ = (id: string) => document.getElementById(id)!;
const BOTS: [string, number][] = [['SOKO', 0.75], ['GAVRAN', 0.45], ['ORAO', 0.65], ['ČAVKA', 0.3], ['KOBAC', 0.55]];

// Let the title appear first; painting the map takes a moment.
await new Promise((done) => setTimeout(done, 60));
const view = new GameScene($('world') as HTMLCanvasElement);
const hud = new Hud($('hud') as HTMLCanvasElement);
const sound = new Sound();
const controls = new Controls($('stage'));
const togglePanel = setupPanel();

const sim = new Sim((Math.random() * 1e9) | 0);
const me = sim.add('TI', false);
const bots = BOTS.map(([name, skill]) => new Bot(sim, sim.add(name, true), skill));
// Until the player takes off, a bot flies the plane behind the title.
const autopilot = new Bot(sim, me, 0.6);

let state: 'title' | 'play' | 'pause' = 'title';
function setState(s: typeof state) {
  state = s;
  $('title').hidden = s === 'play';
  $('go').textContent = s === 'pause' ? 'Nastavi' : 'Poleti';
  $('stage').classList.toggle('playing', s === 'play');
  controls.active = s === 'play';
  sound.pause(s === 'pause');
}
function play() {
  if (state === 'title') {
    for (const p of sim.planes) { p.kills = p.deaths = 0; sim.spawn(p); }
    sim.bullets = [];
    Object.assign(me.input, idle());
  }
  controls.release();
  setState('play');
  sound.start();
  (document.activeElement as HTMLElement | null)?.blur();
}
$('go').onclick = play;
$('go').textContent = 'Poleti';
($('go') as HTMLButtonElement).disabled = false;
controls.onKey = (c) => {
  if (c === 'Enter' && state !== 'play') play();
  else if (c === 'Escape' || c === 'KeyP') { if (state === 'play') setState('pause'); else if (state === 'pause') play(); }
  else if (c === 'KeyT') togglePanel();
  else if (c === 'KeyC') view.chase = !view.chase;
  else if (c === 'KeyM') sound.mute();
};
addEventListener('blur', () => { if (state === 'play') setState('pause'); });

const resize = () => view.resize(innerWidth, innerHeight, devicePixelRatio || 1);
addEventListener('resize', resize);
resize();
void document.fonts.load('8px "Press Start 2P"', 'AČĆ').then(() => hud.fontReady());

function react() {
  for (const e of sim.events) {
    const p = sim.planes[e.id], d = Math.hypot(p.x - me.x, p.y - me.y), vol = Math.max(0, 1 - d / 700);
    if (e.type === 'shot') { view.muzzle(e.x, e.y); if (state === 'play') sound.shot(vol * (p === me ? 1 : 0.5)); if (p === me) view.kick(0.5); }
    else if (e.type === 'hit') { view.burst(e.x, e.y, false); view.flash(e.id); sound.hit(vol); if (p === me) view.kick(4); if (e.by === me.id) hud.hitMark(); }
    else if (e.type === 'kill') {
      view.burst(e.x, e.y, true); sound.boom(vol); view.kick(7 * vol);
      hud.say(`${sim.planes[e.by].name} > ${p.name}`, e.by === me.id ? '#ffc857' : LIVERIES[e.by % LIVERIES.length].light);
    } else if (e.type === 'boost' && p === me && state === 'play') { sound.boost(); view.kick(2); }
  }
  sim.events.length = 0;
}

// The rules always run at 60 steps a second, whatever the screen's speed.
let last = performance.now(), bank = 0, clock = 0;
function advance(dt: number) {
  if (state !== 'pause') {
    clock += dt;
    bank += dt;
    if (state === 'play') controls.read(me.input);
    while (bank >= STEP) {
      bank -= STEP;
      if (state === 'title') autopilot.think(STEP);
      for (const b of bots) b.think(STEP);
      sim.step();
    }
    react();
  }
  view.draw(sim, me, bank / STEP, state === 'pause' ? 0 : dt, clock);
  hud.draw(sim, me, view, dt, state !== 'title');
  sound.fly(Math.hypot(me.vx, me.vy), state === 'play' && me.alive);
}
function frame(now: number) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  advance(dt);
  requestAnimationFrame(frame);
}
if (new URLSearchParams(location.search).has('test')) Object.assign(window, { game: { sim, me, view, advance, play } });
else requestAnimationFrame(frame);
