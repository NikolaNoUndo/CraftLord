import '@fontsource/jost/latin-700.css';
import '@fontsource/jost/latin-900.css';
import '@fontsource/jost/latin-ext-700.css';
import '@fontsource/jost/latin-ext-900.css';
import './style.css';
import * as THREE from 'three';
import { Sound } from './audio';
import { Controls } from './input';
import { setupPanel } from './panel';
import { PICK_COLOR, WEAPONS } from './render/colors';
import { HdView } from './render/hd';
import { Hud, ranking } from './render/hud';
import { buildMap } from './render/map';
import { COATS } from './render/models';
import { type Link, LinkError, cleanCode, hostLink, joinLink } from './net/link';
import { Client, Host, cleanName } from './net/match';
import { Bot } from './sim/bot';
import { STEP } from './sim/config';
import { Sim, idle } from './sim/sim';

const $ = (id: string) => document.getElementById(id)!;
const BOTS: [string, number][] = [['SOKO', 0.85], ['GAVRAN', 0.65], ['ORAO', 0.75], ['ČAVKA', 0.45], ['KOBAC', 0.65], ['SVRAKA', 0.5], ['VRABAC', 0.35]];

// Let the title appear first; building the world takes a moment.
await new Promise((done) => setTimeout(done, 60));
function makeRenderer() {
  const canvas = $('world') as HTMLCanvasElement;
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  r.outputColorSpace = THREE.LinearSRGBColorSpace;
  canvas.addEventListener('webglcontextlost', lostPicture);
  return r;
}
let rescue = 0, noteTimer = 0;
let gl: THREE.WebGLRenderer;
try { gl = makeRenderer(); } catch (e) { note('Igra ne može da pokrene 3D grafiku (WebGL) u ovom pregledaču.'); throw e; }
const map = buildMap();
const hud = new Hud($('hud') as HTMLCanvasElement);
hud.setMap(map);

// The world takes a moment to build, so it is made ready behind the title.
let view: HdView | undefined;
/** Nobody can start before the world is there. */
function ready(yes: boolean) {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.wait')) b.disabled = !yes;
  $('go').textContent = yes ? 'Poleti' : 'Učitavam';
}
async function build() {
  ready(false);
  try {
    await new Promise<void>((done) => { setTimeout(done, 200); requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))); }); // let the title appear
    const v = new HdView(gl, map);
    v.quality(quality);
    await v.prepare(sim, me);
    v.enter();
    view = v;
    resize();
    document.body.classList.remove('loading');
    ready(true); setState(state);
  } catch (e) {
    console.error(e);
    $('go').textContent = 'Ne radi';
    note('Ovaj računar ili pregledač ne može da pokrene 3D grafiku. Probaj drugi pregledač.');
  }
}
/** The graphics card was reset. Give the browser a moment, then start with a new canvas. */
function lostPicture() {
  if (state === 'play') setState('pause');
  view = undefined;
  document.body.classList.add('loading');
  ready(false);
  note('Grafika je prekinuta, učitavam ponovo.');
  clearTimeout(rescue);
  rescue = window.setTimeout(() => {
    const old = $('world'), fresh = document.createElement('canvas');
    fresh.id = 'world';
    old.replaceWith(fresh);
    try { gl.dispose(); gl = makeRenderer(); void build(); } catch (e) { console.error(e); note('Grafika se nije vratila. Osveži stranicu.'); }
  }, 2500);
}

// ---- picture quality -------------------------------------------------------
type Quality = 'auto' | 'sharp' | 'fast';
const QUALITY = 'craftlord-quality-choice';
let quality: Quality = 'auto';
try { const q = localStorage.getItem(QUALITY); if (q === 'sharp' || q === 'fast') quality = q; } catch { /* storage may be blocked */ }
const qualityButtons = document.querySelectorAll<HTMLButtonElement>('#quality button');
const showQuality = () => { for (const b of qualityButtons) b.setAttribute('aria-pressed', String(b.dataset.quality === quality)); };
for (const b of qualityButtons) b.onclick = () => {
  quality = b.dataset.quality as Quality;
  try { localStorage.setItem(QUALITY, quality); } catch { /* same */ }
  view?.quality(quality); showQuality();
};
showQuality();
function note(text = '', busy = false) {
  const el = $('toast');
  clearTimeout(noteTimer);
  el.textContent = text; el.hidden = !text; el.classList.toggle('busy', busy);
  if (text && !busy) noteTimer = window.setTimeout(() => note(), 7000);
}

const sound = new Sound();
const controls = new Controls($('stage'));
const togglePanel = setupPanel();
function resize() {
  const d = devicePixelRatio || 1;
  view?.resize(innerWidth, innerHeight, d);
  hud.resize(innerWidth, innerHeight, d);
}
addEventListener('resize', resize);

const sim = new Sim((Math.random() * 1e9) | 0);
let me = sim.add('TI', false);
const crew: Bot[] = [];
for (const [name, skill] of BOTS) crew.push(new Bot(sim, sim.add(name, true), skill, crew));
let autopilot = new Bot(sim, me, 0.7); // flies the plane behind the title

// ---- what is on the screen -------------------------------------------------
let state: 'title' | 'lobby' | 'play' | 'pause' | 'end' = 'title', settings = false, endWait = 0;
const pages = document.querySelectorAll<HTMLElement>('#title section');
function setState(s: typeof state) {
  state = s;
  if (s === 'play') settings = false;
  $('title').hidden = s === 'play';
  $('title').className = settings ? 'settings' : s;
  for (const p of pages) p.hidden = p.dataset.on !== (settings ? 'settings' : s);
  $('resume').toggleAttribute('disabled', !view);
  $('pause-note').textContent = online() ? 'Partija i dalje traje, tvoj avion leti pravo.' : '';
  $('again').hidden = !!guest; $('next').hidden = !guest;
  $('stage').classList.toggle('playing', s === 'play');
  controls.active = s === 'play';
  controls.release();
  sound.pause(s === 'pause' && !online());
}
function openSettings(on: boolean) { settings = on; setState(state); }
for (const b of document.querySelectorAll<HTMLElement>('[data-open]')) b.onclick = () => openSettings(true);
for (const b of document.querySelectorAll<HTMLElement>('[data-quit]')) b.onclick = () => quit();
$('back').onclick = () => openSettings(false);

function takeOff() {
  $('result').textContent = '';
  hud.reset(); hud.shout('3 MINUTA!', '#ffc857');
  endWait = 0;
  setState('play');
  sound.start();
  (document.activeElement as HTMLElement | null)?.blur();
}
/** A new match: alone, or for everybody when this computer is the host. */
function play() {
  if (!view || guest) return;
  me.name = playerName();
  sim.restart(); sim.events.length = 0;
  host?.start();
  takeOff();
}
function resume() {
  if (!view) return;
  setState('play');
  sound.start();
  (document.activeElement as HTMLElement | null)?.blur();
}

// ---- playing with friends ----------------------------------------------------
let host: Host | undefined, guest: Client | undefined, code = '', busy = false;
const online = () => !!(host || guest);
const status = (text = '') => { $('status').textContent = text; };
function sit(p: typeof me) {
  me = p; autopilot = new Bot(sim, me, 0.7);
}
/** Back to the title and to a sky with bots only. */
function quit(why = '') {
  host?.close(); guest?.close(); host = guest = undefined; code = '';
  sim.planes.forEach((p, i) => { p.bot = i > 0; p.far = false; p.name = i ? BOTS[i - 1][0] : playerName(); });
  sit(sim.planes[0]);
  sim.restart(); sim.events.length = 0; hud.reset(); endWait = 0; settings = false;
  setState('title'); status(why);
}
function showLobby() {
  const people = host?.people ?? guest?.people ?? [], full = people.length > 1;
  $('shown').textContent = code;
  $('count').textContent = `U partiji ${people.length} od ${sim.planes.length}`;
  $('people').replaceChildren(...people.map((p) => {
    const li = document.createElement('li'), dot = document.createElement('i');
    dot.style.background = COATS[p.id % COATS.length].main;
    li.append(dot, p.name + (p === me ? ' (ti)' : ''));
    return li;
  }));
  $('launch').hidden = !host;
  $('hint').textContent = guest ? 'Čekamo da domaćin pokrene partiju.' : full ? 'Slobodna mesta popunjavaju botovi.' : 'Pošalji kod drugarima. Mogu da uđu i dok partija traje.';
}
/** Runs one try to connect, with one message at a time. */
async function connect(doing: string, work: () => Promise<void>) {
  if (busy || !view) return;
  if (!nameBox.value.trim()) { status('Prvo upiši ime, da te drugari prepoznaju.'); nameBox.focus(); return; }
  busy = true; status(doing); ready(false); $('go').textContent = 'Poleti';
  try { await work(); status(); } catch (e) {
    if (!(e instanceof LinkError)) console.error(e);
    if (online()) quit();
    status(e instanceof LinkError ? e.message : 'Veza nije uspela. Probaj ponovo.');
  }
  busy = false; ready(!!view);
}
$('create').onclick = () => void connect('Pravim partiju…', async () => {
  const made = await hostLink();
  me.name = playerName(); code = made.code;
  host = new Host(made.link, sim, ['TI', ...BOTS.map((b) => b[0])]);
  host.onChange = showLobby;
  made.link.onLost = () => quit('Veza je prekinuta, partija je zatvorena.');
  setState('lobby'); showLobby();
});
const codeBox = $('code') as HTMLInputElement;
const join = () => {
  const want = cleanCode(codeBox.value);
  codeBox.value = want;
  if (want.length < 4) { status('Kod ima 4 znaka. Dobijaš ga od drugara koji je napravio partiju.'); codeBox.focus(); return; }
  void connect('Ulazim…', async () => {
    let link: Link | undefined = await joinLink(want);
    await new Promise<void>((seated, no) => {
      const late = setTimeout(() => no(new LinkError('Partija je puna ili domaćin ne odgovara.')), 9000);
      const g = new Client(link!, sim, playerName());
      guest = g; code = want;
      g.onLost = (why) => { clearTimeout(late); if (state === 'title') no(new LinkError(why)); else quit(why); };
      g.onStart = () => takeOff();
      g.onEnd = () => finish();
      g.onChange = () => {
        if (g.me !== me) { sit(g.me!); clearTimeout(late); if (state === 'title') setState('lobby'); seated(); }
        showLobby();
      };
    });
    link = undefined;
  });
};
$('join').onclick = join;
codeBox.onkeydown = (e) => { if (e.key === 'Enter') join(); };
$('copy-code').onclick = async () => {
  // On a website a link is handier; inside claude.ai the page has no address of its own.
  const text = 'claude' in window ? code : `${location.origin}${location.pathname}?kod=${code}`;
  try { await navigator.clipboard.writeText(text); $('copy-code').textContent = 'Kopirano'; } catch { getSelection()?.selectAllChildren($('shown')); $('copy-code').textContent = 'Obeleženo'; }
  setTimeout(() => { $('copy-code').textContent = 'Kopiraj'; }, 1600);
};
codeBox.value = cleanCode(new URLSearchParams(location.search).get('kod') ?? '');

// ---- leaderboard -----------------------------------------------------------
// The best results stay in this browser. A shared list for everybody needs a
// server and comes together with multiplayer.
interface Best { name: string; score: number; kills: number; date: string }
const BEST = 'craftlord-best';
function readBest(): Best[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(BEST) ?? '[]');
    return Array.isArray(list) ? list.filter((b) => b && Number.isFinite(b.score) && typeof b.name === 'string') : [];
  } catch { return []; }
}
const nameBox = $('name') as HTMLInputElement;
try { nameBox.value = localStorage.getItem('craftlord-name') ?? ''; } catch { /* storage may be blocked */ }
function playerName() { return nameBox.value.trim() ? cleanName(nameBox.value) : 'TI'; }
nameBox.onkeydown = (e) => { if (e.key === 'Enter' && !busy) { if (codeBox.value) join(); else play(); } };
nameBox.oninput = () => { try { localStorage.setItem('craftlord-name', nameBox.value); } catch { /* same */ } };

function fill(id: string, rows: (string | number)[][], mark = -1) {
  $(id).replaceChildren(...rows.map((cells, i) => {
    const tr = document.createElement('tr');
    if (i === mark) tr.className = 'me';
    tr.append(...cells.map((c) => { const td = document.createElement('td'); td.textContent = String(c); return td; }));
    return tr;
  }));
}
function showBest(mark = -1) {
  const list = readBest().slice(0, 5);
  $('best').hidden = !list.length;
  fill('best-rows', list.map((b, i) => [i + 1, b.name, b.score, b.kills, b.date]), mark);
}
function finish() {
  host?.end();
  const order = ranking(sim), place = order.indexOf(me) + 1;
  $('result').textContent = place === 1 ? 'Pobeda! Nebo je tvoje.' : `${place}. mesto. Pobednik je ${order[0].name}.`;
  fill('match-rows', order.map((p, i) => [i + 1, p.name, p.score, p.kills, p.deaths, Math.round(p.dealt)]), place - 1);
  const now = new Date(), entry: Best = { name: me.name, score: me.score, kills: me.kills, date: `${now.getDate()}.${now.getMonth() + 1}.` };
  const list = [...readBest(), entry].sort((a, b) => b.score - a.score).slice(0, 10);
  try { localStorage.setItem(BEST, JSON.stringify(list)); } catch { /* same */ }
  showBest(list.indexOf(entry));
  sound.fanfare();
  setState('end');
}
showBest();
for (const id of ['go', 'launch', 'again']) $(id).onclick = play;
$('resume').onclick = resume;
controls.onKey = (c) => {
  const onButton = document.activeElement?.tagName === 'BUTTON';
  if (settings) { if (c === 'Escape') openSettings(false); }
  else if (c === 'Enter' && !onButton && !busy) { if (state === 'pause') resume(); else if (state !== 'play') play(); }
  else if (c === 'Escape' || c === 'KeyP') { if (state === 'play') setState('pause'); else if (state === 'pause') resume(); }
  if (c === 'KeyT') togglePanel();
  else if (c === 'KeyC') { if (view) view.chase = !view.chase; }
  else if (c === 'KeyM') sound.mute();
};
// The pause mark on the panel is also a button.
$('stage').addEventListener('pointerdown', (e) => {
  if (e.button || state !== 'play' || !hud.pauseHit(e.clientX, e.clientY)) return;
  e.stopPropagation(); setState('pause');
}, true);
addEventListener('blur', () => { if (state === 'play' && !online()) setState('pause'); });
void Promise.all([700, 900].map((w) => document.fonts.load(`${w} 20px Jost`, 'AČĆ'))).then(() => hud.fontReady());

const STREAKS = ['', '', 'DUPLO!', 'TROSTRUKO!', 'RASPAD!', 'NEZAUSTAVLJIV!'];
function react(view: HdView) {
  const live = state === 'play';
  const vol = (x: number, y: number) => (live ? Math.max(0, 1 - Math.hypot(x - me.x, y - me.y) / 520) : 0);
  for (const e of sim.events) {
    if (e.type === 'end') { if (live || (host && state === 'pause')) endWait = 1.2; continue; }
    if (e.type === 'zepIn') { if (live) hud.shout('CEPELIN!', '#ffc857'); continue; }
    if (e.type === 'blast') { view.burst(e.x, e.y, 0.6); sound.boom(vol(e.x, e.y) * 0.6); continue; }
    if (e.type === 'zepHit') { view.zepHit(); view.burst(e.x, e.y, 0); sound.hit(vol(e.x, e.y) * 0.6); if (e.by === me.id) { hud.hitMark(); hud.pop(e.x, e.y, String(e.amount), '#ece6cf'); } continue; }
    if (e.type === 'ram') { view.burst(e.x, e.y, 0.3); view.kick(6 * vol(e.x, e.y)); sound.boom(vol(e.x, e.y) * 0.4); continue; }
    if (e.type === 'zepDown') {
      for (let k = -2; k <= 2; k++) view.burst(e.x + Math.sin(sim.zep.h) * k * 26, e.y - Math.cos(sim.zep.h) * k * 26, 1);
      sound.boom(live ? 1 : 0); view.kick(8);
      if (live) { hud.say(`${sim.planes[e.by].name} > CEPELIN`); if (e.by === me.id) { hud.shout('DUPLA ŠTETA!', '#ffc857'); hud.pop(me.x, me.y, 'PUN ŽIVOT', '#8fe07a'); } }
      continue;
    }
    if (e.type === 'shaken') { const t = sim.planes[e.by]; if (live && e.id === me.id) hud.pop(t.x, t.y, 'IZMAKAO!', '#83d3e0'); continue; }
    if (e.type === 'zepShot') continue;
    const p = sim.planes[e.id], mine = p === me;
    if (e.type === 'shot') { view.muzzle(e.x, e.y); if (e.rocket) sound.rocket(vol(e.x, e.y)); else sound.shot(vol(e.x, e.y) * (mine ? 0.8 : 0.3)); if (mine) view.kick(0.4); }
    else if (e.type === 'hit') { view.burst(e.x, e.y, 0); view.flash(e.id); sound.hit(vol(e.x, e.y)); if (mine) { view.kick(4); if (live) { hud.hurt(); hud.pop(e.x, e.y, '-' + e.amount, '#ff6a4d'); } }
      if (e.by === me.id && live) { hud.hitMark(); hud.pop(e.x, e.y, e.amount + (e.tail ? '!' : ''), e.tail ? '#ffc857' : '#ece6cf'); } }
    else if (e.type === 'kill') {
      view.burst(e.x, e.y, 1); sound.boom(vol(e.x, e.y)); view.kick(8 * vol(e.x, e.y));
      const by = e.by < 0 ? 'CEPELIN' : sim.planes[e.by].name;
      if (live) hud.say(`${by} > ${p.name}`);
      if (e.by === me.id && live) { if (me.streak > 1) hud.shout(STREAKS[Math.min(5, me.streak)], '#ffc857'); }
    } else if (e.type === 'pickup') {
      view.sparkle(e.x, e.y);
      if (mine && live) { sound.pick(); hud.shout(WEAPONS[e.kind], PICK_COLOR[e.kind]); }
    } else if (mine && live && e.type === 'boost') { sound.boost(); view.kick(2.5); }
    else if (mine && live && e.type === 'hot') sound.jam();
    else if (e.type === 'roll') { if (mine && live) sound.roll(); }
    else if (mine && live && e.type === 'dodge') { hud.pop(p.x, p.y, 'IZBEGAO!', '#83d3e0'); sound.pick(); }
    else if (mine && live && e.type === 'kick') {
      sound.kick();
      if (e.perfect) { hud.pop(p.x, p.y, 'SAVRŠENO!', '#ffc857'); view.sparkle(p.x, p.y); sound.pick(); }
    }
  }
  sim.events.length = 0;
}

// The rules always run at 60 steps a second, whatever the screen's speed.
let last = performance.now(), bank = 0, clock = 0;
function advance(real: number) {
  if (!view) return;
  host?.poll(); guest?.poll(real);
  const still = state === 'pause' && !online(), dt = still ? 0 : real;
  if (!still) {
    clock += dt; bank += dt;
    while (bank >= STEP) {
      bank -= STEP;
      if (state === 'play') controls.read(me.input);
      else if (state === 'pause') Object.assign(me.input, idle());
      else autopilot.think(STEP);
      if (guest?.me) guest.step();
      else {
        host?.before(STEP);
        for (const b of crew) if (b.me.bot) b.think(STEP);
        sim.step();
        host?.after();
      }
      react(view);
    }
    host?.send(); guest?.send();
    if (endWait > 0 && (endWait -= real) <= 0) finish();
  }
  if (document.hidden) return;
  if (!gl.getContext().isContextLost()) {
    const draw = () => { view!.draw(sim, me, bank / STEP, dt, clock); hud.draw(sim, me, view!, dt, state === 'play' || state === 'pause'); };
    if (guest) guest.shown(draw); else draw();
  }
  sound.fly(Math.hypot(me.vx, me.vy), state === 'play' && me.alive);
  sound.music(state === 'play');
}
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(online() ? 0.3 : 0.1, Math.max(0, (now - last) / 1000)); // alone the game may slow down, with friends it must keep up
  last = now;
  advance(dt);
}
// Browsers stop drawing a hidden page, but friends still need this computer.
setInterval(() => {
  if (!document.hidden || !online()) return;
  const now = performance.now(), dt = Math.min(1.5, (now - last) / 1000);
  last = now; advance(dt);
}, 50);
if (new URLSearchParams(location.search).has('test')) Object.assign(window, { game: { sim, me: () => me, advance, play, view: () => view, hud } });
else requestAnimationFrame(frame);
setState('title');
void build();
