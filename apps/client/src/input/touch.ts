import type { VehicleInput } from '@gz/game-core';
import { device } from '../device';
import type { Action } from '../settings';
import { el } from '../ui/dom';

type Hold = 'brake' | 'boost' | 'drift';
type Level = VehicleInput['level'];

/** On-screen controls. The craft accelerates by itself, which leaves two thumbs for everything else. */
export class TouchPad {
  steer = 0;
  level: Level = 'normal';
  readonly held = new Set<Hold>();
  private stick = el('i');
  private zone = el('div', { class: 'steer', 'aria-hidden': 'true' }, this.stick);
  private levels = new Map<Level, HTMLElement>();

  constructor(
    private root: HTMLElement,
    edge: (a: Action) => void,
  ) {
    const tap = (a: Action, text: string, label: string, cls = '') =>
      this.button(text, label, cls, () => edge(a));
    const hold = (a: Hold, text: string) =>
      this.button(
        text,
        text,
        `${a}-key`,
        () => this.held.add(a),
        () => this.held.delete(a),
      );
    const level = (l: Level, text: string) => {
      const b = this.button(text, `${text}, on or off`, 'level-key', () =>
        this.setLevel(this.level === l ? 'normal' : l),
      );
      this.levels.set(l, b);
      return b;
    };
    root.replaceChildren(
      el(
        'div',
        { class: 'left' },
        el('div', { class: 'levels' }, level('low', 'Low G'), level('high', 'High G')),
        this.zone,
      ),
      el(
        'div',
        { class: 'keys-pad' },
        tap('shiftLeft', '←', 'Shift to left wall', 'grav-key'),
        tap('shiftUp', '↑', 'Shift to ceiling', 'grav-key'),
        tap('shiftRight', '→', 'Shift to right wall', 'grav-key'),
        hold('drift', 'Drift'),
        hold('brake', 'Brake'),
        hold('boost', 'Boost'),
      ),
      el(
        'div',
        { class: 'corner' },
        tap('respawn', '↺', 'Back to the last gate'),
        tap('pause', 'II', 'Pause'),
      ),
    );
    const move = (e: PointerEvent) => {
      const r = this.zone.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2.5));
      // Gentle near the middle, so small corrections stay small.
      this.steer = Math.sign(x) * Math.abs(x) ** 1.5;
      this.stick.style.transform = `translateX(${x * r.width * 0.36}px)`;
    };
    const release = () => {
      this.steer = 0;
      this.stick.style.transform = '';
    };
    this.zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.zone.setPointerCapture(e.pointerId);
      move(e);
    });
    this.zone.addEventListener('pointermove', (e) => this.zone.hasPointerCapture(e.pointerId) && move(e));
    this.zone.addEventListener('pointerup', release);
    this.zone.addEventListener('pointercancel', release);
  }

  private button(text: string, label: string, cls: string, down: () => void, up?: () => void) {
    const b = el('button', { type: 'button', class: cls, 'aria-label': label, tabindex: -1 }, text);
    const end = () => {
      b.classList.remove('on');
      up?.();
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      b.classList.add('on');
      down();
    });
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    return b;
  }

  private setLevel(l: Level) {
    this.level = l;
    this.levels.forEach((b, k) => b.classList.toggle('set', k === l));
  }

  show(on: boolean) {
    this.root.hidden = !on || !device.touch;
    document.body.classList.toggle('touch', device.touch);
  }

  /** The Boost button fills from the bottom while it loads, and lights up when it can be used. */
  setBoost(load: number) {
    const k = Math.floor(load * 50) / 50;
    if (k === this.load) return;
    this.load = k;
    const b = this.root.querySelector<HTMLElement>('.boost-key')!;
    b.style.setProperty('--load', `${k * 100}%`);
    b.classList.toggle('ready', k >= 1);
  }
  private load = -1;

  clear() {
    this.held.clear();
    this.steer = 0;
    this.stick.style.transform = '';
    this.setLevel('normal');
    this.root.querySelectorAll('.on').forEach((b) => b.classList.remove('on'));
  }
}
