import type { Input } from './sim/sim';

/** Keyboard and mouse. Uses key positions, so it works on any layout. */
export class Controls {
  private keys = new Set<string>();
  private mouse = new Set<number>();
  /** While flying, Space and arrows must not scroll or press buttons. */
  active = false;
  onKey: (code: string) => void = () => {};

  constructor(area: HTMLElement) {
    const typing = (e: Event) => (e.target as HTMLElement).closest?.('#panel, input');
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(e) && (e.code !== 'KeyT' || !(e.target as HTMLElement).closest('#panel'))) return;
      if (this.active && /^(Key[WASDEQ]|Space|Arrow.*)$/.test(e.code)) e.preventDefault();
      if (!e.repeat) this.onKey(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    area.addEventListener('pointerdown', (e) => { this.mouse.add(e.button); });
    addEventListener('pointerup', (e) => this.mouse.delete(e.button));
    addEventListener('pointercancel', () => this.mouse.clear());
    area.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  release() { this.keys.clear(); this.mouse.clear(); }

  read(out: Input) {
    const k = (...c: string[]) => c.some((x) => this.keys.has(x));
    out.turn = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
    out.thrust = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
    out.drift = k('ShiftLeft', 'ShiftRight') || this.mouse.has(2);
    out.boost = k('Space');
    out.roll = k('KeyQ') || this.mouse.has(1);
    out.fire = k('KeyE') || this.mouse.has(0);
  }
}
