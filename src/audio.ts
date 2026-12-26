/** Placeholder sounds made in code; no files needed. */
export class Sound {
  private ctx?: AudioContext;
  private out?: GainNode;
  private engine?: { osc: OscillatorNode; gain: GainNode };
  muted = false;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.out = new GainNode(this.ctx, { gain: 0.25 });
      this.out.connect(this.ctx.destination);
      const osc = new OscillatorNode(this.ctx, { type: 'sawtooth', frequency: 55 });
      const gain = new GainNode(this.ctx, { gain: 0 });
      osc.connect(new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 260 })).connect(gain).connect(this.out);
      osc.start();
      this.engine = { osc, gain };
    } catch { this.ctx = undefined; }
  }
  pause(on: boolean) { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }
  mute() { this.muted = !this.muted; if (this.out) this.out.gain.value = this.muted ? 0 : 0.25; }
  fly(speed: number, on: boolean) {
    if (!this.ctx || !this.engine) return;
    this.engine.osc.frequency.setTargetAtTime(38 + speed * 0.28, this.ctx.currentTime, 0.08);
    this.engine.gain.gain.setTargetAtTime(on ? 0.28 : 0, this.ctx.currentTime, 0.1);
  }
  private tone(type: OscillatorType, from: number, to: number, len: number, vol: number) {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime, o = new OscillatorNode(this.ctx, { type }), g = new GainNode(this.ctx, { gain: vol });
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + len);
  }
  private hiss(len: number, freq: number, vol: number) {
    if (!this.ctx || !this.out) return;
    const n = Math.floor(this.ctx.sampleRate * len), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const s = new AudioBufferSourceNode(this.ctx, { buffer: b });
    s.connect(new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: freq })).connect(new GainNode(this.ctx, { gain: vol })).connect(this.out);
    s.start();
  }
  // A small looping tune: bass, arpeggio and a tick, sixteen steps to a bar.
  private step = 0;
  private next = 0;
  music(on: boolean) {
    const c = this.ctx;
    if (!c || !on || c.state !== 'running') { this.next = 0; return; }
    if (!this.next) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.12) {
      const bar = Math.floor(this.step / 16) % 8, s = this.step % 16, root = [0, 0, -4, -4, 3, 3, -2, -5][bar];
      const hz = (n: number) => 110 * 2 ** (n / 12);
      if ('x..x..x.x..x..x.'[s] === 'x') this.note('triangle', hz(root - 12), 0.13, 0.5);
      const arp = [0, 7, 12, 15, 12, 7, 19, 15][s % 8];
      if (s % 2 === 0 || bar % 4 === 3) this.note('square', hz(root + 12 + arp), 0.08, 0.055);
      if (s % 4 === 2) this.note('square', 5200, 0.012, 0.04);
      if (s % 8 === 0) this.note('sine', 62, 0.1, 0.7);
      this.next += 60 / 138 / 4;
      this.step++;
    }
  }
  private note(type: OscillatorType, f: number, len: number, vol: number) {
    const c = this.ctx!, t = this.next, o = new OscillatorNode(c, { type, frequency: f }), g = new GainNode(c, { gain: vol });
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.out!); o.start(t); o.stop(t + len);
  }
  jam() { this.hiss(0.5, 5200, 0.5); this.tone('square', 210, 70, 0.25, 0.4); }
  pick() { this.tone('square', 440, 880, 0.1, 0.4); this.tone('triangle', 660, 1760, 0.22, 0.6); }
  roll() { this.hiss(0.3, 4200, 0.6); }
  kick() { this.hiss(0.25, 3200, 0.5); this.tone('sawtooth', 160, 420, 0.18, 0.25); }
  rocket(vol: number) { this.hiss(0.35, 1500, 0.9 * vol); }
  fanfare() { this.tone('square', 330, 660, 0.5, 0.4); this.tone('triangle', 495, 990, 0.7, 0.6); }
  shot(vol: number) { this.tone('square', 620, 140, 0.09, 0.35 * vol); }
  hit(vol: number) { this.tone('triangle', 300, 90, 0.12, 0.7 * vol); }
  boom(vol: number) { this.hiss(0.7, 900, 1.6 * vol); this.tone('square', 120, 30, 0.4, 0.5 * vol); }
  boost() { this.hiss(0.6, 2600, 0.7); }
}
