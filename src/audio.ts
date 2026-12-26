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
  shot(vol: number) { this.tone('square', 620, 140, 0.09, 0.35 * vol); }
  hit(vol: number) { this.tone('triangle', 300, 90, 0.12, 0.7 * vol); }
  boom(vol: number) { this.hiss(0.7, 900, 1.6 * vol); this.tone('square', 120, 30, 0.4, 0.5 * vol); }
  boost() { this.hiss(0.6, 2600, 0.7); }
}
