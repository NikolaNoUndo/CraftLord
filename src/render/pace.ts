// Picks the picture quality from how long frames really take.
// Pure logic with no graphics, so it can be tested on its own.

/** Best first. The picture stays sharp as long as possible: extras go first, pixels last.
 *  scale = share of the screen's pixels (per side), most = never more pixels than this;
 *  msaa, shadow and bloom are shares of what the view starts with (0 = off); beat = shadows
 *  are redrawn every so many frames; clouds = pixels for clouds; plants = distance at which
 *  plants get simpler, sparse = how much farther until there are fewer of them; plain = land shown as a painted picture; easy = simpler leaves, light
 *  in clouds and land; light = simpler planes (1 = the others, 2 = yours too); out = share
 *  of the screen's pixels that the last pass fills. */
export const LEVELS = [
  { scale: 1, most: 9e9, msaa: 1, shadow: 1, beat: 2, bloom: 1, clouds: 420e3, plants: 720, sparse: 1400, plain: 0, easy: 0, light: 0, out: 1 },
  { scale: 1, most: 9e9, msaa: 0.5, shadow: 0.5, beat: 2, bloom: 0.5, clouds: 280e3, plants: 560, sparse: 1200, plain: 1, easy: 0, light: 0, out: 1 },
  { scale: 1, most: 9e9, msaa: 0, shadow: 0.5, beat: 2, bloom: 0.5, clouds: 200e3, plants: 440, sparse: 1000, plain: 1, easy: 0, light: 0, out: 1 },
  { scale: 0.88, most: 1.8e6, msaa: 0, shadow: 0.5, beat: 2, bloom: 0.5, clouds: 140e3, plants: 360, sparse: 800, plain: 1, easy: 0, light: 1, out: 1 },
  { scale: 0.76, most: 1.2e6, msaa: 0, shadow: 0.5, beat: 3, bloom: 0, clouds: 90e3, plants: 280, sparse: 650, plain: 1, easy: 0, light: 1, out: 1 },
  { scale: 0.66, most: 850e3, msaa: 0, shadow: 0.5, beat: 3, bloom: 0, clouds: 60e3, plants: 160, sparse: 600, plain: 1, easy: 1, light: 1, out: 1 },
  { scale: 0.58, most: 600e3, msaa: 0, shadow: 0.25, beat: 4, bloom: 0, clouds: 42e3, plants: 0, sparse: 600, plain: 1, easy: 1, light: 1, out: 0.85 },
  { scale: 0.5, most: 400e3, msaa: 0, shadow: 0.25, beat: 6, bloom: 0, clouds: 28e3, plants: 0, sparse: 450, plain: 1, easy: 1, light: 2, out: 0.75 },
];
const LAST = LEVELS.length - 1, KEY = 'craftlord-quality-3', WEEK = 7 * 864e5;

/** A first guess from the name of the graphics card, so that weak computers do not
 *  have to suffer through the best picture first. Measuring corrects it later. */
export function guess(card: string, cores: number): number {
  if (/swiftshader|llvmpipe|basic render|software/i.test(card)) return LAST;
  const level = /nvidia|geforce|rtx|radeon (rx|pro)|arc\W*a\d|apple m/i.test(card) ? 0 : /intel|mali|adreno|powervr|radeon|vega/i.test(card) ? 4 : 2;
  return Math.min(LAST, level + (cores > 0 && cores <= 2 ? 1 : 0));
}

const SLOW = 1 / 48, SMOOTH = 1 / 55, FRAMES = 48;

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }
const browser: Store = {
  getItem: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};

export class Pace {
  level = 0;
  /** Chosen by the player: stay on this level. undefined = choose by speed. */
  fixed?: number;
  private roof = 0; //        never climb above this level again
  private limit = SLOW; //    a frame longer than this is too slow
  private wait = 3; //        seconds before measuring starts
  private times: number[] = [];
  private stalls = 0;
  private good = 0; //        seconds of smooth flight in a row
  private patience = 20; //   how much of that is needed before trying a better level
  private proving = false; // just climbed: is it still smooth?
  private start?: { level: number; time: number }; // where the way down began
  private area = 0;

  constructor(private store: Store = browser, first = 0) {
    this.level = first;
    try {
      const s = JSON.parse(store.getItem(KEY) ?? '{}');
      if (!(Date.now() - s.at < WEEK)) return; // computers change: look again now and then
      const ok = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= LAST;
      if (ok(s.level)) this.level = s.level;
      if (ok(s.roof)) this.roof = Math.min(s.roof, this.level);
      if (s.limit >= SLOW && s.limit < 0.2) this.limit = s.limit;
    } catch { /* not ours or broken: start fresh */ }
  }

  /** Do not judge for a while: the view was just opened, resized or paused. */
  rest(seconds: number) { this.times.length = 0; this.wait = Math.max(this.wait, seconds); }

  /** A much smaller window deserves a new try at the better levels. */
  sized(area: number) {
    if (this.area && area < this.area * 0.75) { this.roof = 0; this.patience = 20; }
    if (area !== this.area) this.rest(1);
    this.area = area;
  }

  /** Give it the real time since the last frame. True: the level changed. */
  tick(dt: number): boolean {
    if (this.fixed !== undefined) { const was = this.level; this.level = this.fixed; return was !== this.level; }
    // One very long frame is a hitch (shaders, another tab). Many in a row are a slow computer.
    if (dt > 0.25) { if (++this.stalls < 4) { this.rest(0.4); return false; } dt = 0.25; } else this.stalls = 0;
    if ((this.wait -= dt) > 0) return false;
    this.wait = 0;
    this.times.push(dt);
    const span = this.times.reduce((a, b) => a + b, 0), n = this.times.length;
    if (n < FRAMES && !(span > 1.6 && n >= 6)) return false;
    // The slowest tenth does not count.
    const kept = this.times.sort((a, b) => a - b).slice(0, Math.ceil(n * 0.9));
    this.times = [];
    return this.judge(kept.reduce((a, b) => a + b, 0) / kept.length, span);
  }

  private judge(time: number, span: number): boolean {
    if (time > this.limit) {
      if (this.good > 0 || this.proving) this.patience = Math.min(600, this.patience * 2);
      if (this.proving) this.roof = Math.min(LAST, this.level + 1);
      this.good = 0; this.proving = false;
      this.start ??= { level: this.level, time };
      if (this.level < LAST) return this.move(Math.min(LAST, this.level + (time > 1 / 14 ? 3 : time > 1 / 26 ? 2 : 1)), true);
      if (this.start.level === LAST || time > 0.15 || time < this.start.time * 0.88) return false;
      // Fewer pixels did not help, so the picture is not what holds it back (a
      // 30 Hz screen, power saving, a slow processor). Give the good one back.
      this.limit = Math.min(0.19, this.start.time * 1.3);
      const back = this.start.level;
      this.start = undefined;
      return this.move(back, true);
    }
    this.start = undefined;
    this.good += span;
    if (this.proving) { if (this.good > 12) { this.proving = false; this.good = 0; this.save(); } return false; }
    // A fast screen shows spare power, so climb sooner there.
    if (this.level <= this.roof || time > SMOOTH || this.good < (time < 1 / 90 ? this.patience / 3 : this.patience)) return false;
    this.good = 0; this.proving = true;
    return this.move(this.level - 1, false);
  }
  private move(to: number, sure: boolean) {
    this.level = to;
    this.rest(1.2);
    if (sure) this.save();
    return true;
  }
  private save() { this.store.setItem(KEY, JSON.stringify({ level: this.level, roof: this.roof, limit: this.limit, at: Date.now() })); }
}
