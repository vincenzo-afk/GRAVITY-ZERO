import type { VehicleInput } from '@gz/game-core';
import { device } from '../device';
import { saveTouch, touch, type Action } from '../settings';
import { el } from '../ui/dom';
import { CONTROL_IDS, CONTROLS, inUse, lean, toSpot, type Box, type ControlId } from './layout';

type Hold = 'brake' | 'boost' | 'drift' | 'gas' | 'left' | 'right';
type Level = VehicleInput['level'];
/** Lean that gives full lock at normal sensitivity. */
const FULL_LEAN = 0.42;

/** On-screen controls. Each one is placed on its own, so players can put them where their thumbs are. */
export class TouchPad {
  level: Level = 'normal';
  readonly held = new Set<Hold>();
  /** Called in the editor when a control is picked. */
  onPick: (id: ControlId) => void = () => {};
  private slide = 0;
  private tilt = 0;
  private tilting = false;
  private stick = el('i');
  private nodes = {} as Record<ControlId, HTMLElement>;
  private editing = false;
  private load = -1;

  constructor(
    private root: HTMLElement,
    edge: (a: Action) => void,
  ) {
    const tap = (a: Action & ControlId, text: string, label: string, cls = '') =>
      this.button(a, text, label, cls, () => edge(a));
    const hold = (a: Hold, text: string, label = text) =>
      this.button(
        a,
        text,
        label,
        `${a}-key`,
        () => this.held.add(a),
        () => this.held.delete(a),
      );
    const level = (l: 'low' | 'high', text: string) =>
      this.button(
        l,
        text,
        text,
        'level-key',
        () => this.setLevel(this.level === l ? 'normal' : l),
        () => touch.holdLevel && this.level === l && this.setLevel('normal'),
      );
    this.nodes.steer = el('div', { class: 'steer', 'data-id': 'steer', 'aria-hidden': 'true' }, this.stick);
    hold('left', '‹', 'Steer left');
    hold('right', '›', 'Steer right');
    level('low', 'Low G');
    level('high', 'High G');
    tap('shiftLeft', '←', 'Shift to left wall', 'grav-key');
    tap('shiftUp', '↑', 'Shift to ceiling', 'grav-key');
    tap('shiftRight', '→', 'Shift to right wall', 'grav-key');
    hold('drift', 'Drift');
    hold('brake', 'Brake');
    hold('boost', 'Boost');
    hold('gas', 'Gas');
    tap('respawn', '↺', 'Back to the last gate');
    tap('pause', 'II', 'Pause');
    root.replaceChildren(...CONTROL_IDS.map((id) => this.nodes[id]));

    const zone = this.nodes.steer;
    const move = (e: PointerEvent) => {
      const r = zone.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2.5 * touch.sensitivity));
      // Gentle near the middle, so small corrections stay small.
      this.slide = Math.sign(x) * Math.abs(x) ** 1.5;
      this.stick.style.transform = `translateX(${x * r.width * 0.28}px)`;
    };
    const release = () => {
      this.slide = 0;
      this.stick.style.transform = '';
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      move(e);
    });
    zone.addEventListener('pointermove', (e) => zone.hasPointerCapture(e.pointerId) && move(e));
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);

    root.addEventListener('pointerdown', (e) => this.editing && this.grab(e), true);
    this.apply();
  }

  get steer() {
    const keys = (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0);
    return touch.steering === 'tilt' ? this.tilt : this.slide + keys * Math.min(1, touch.sensitivity);
  }
  get gas() {
    return touch.auto || this.held.has('gas');
  }

  private button(id: ControlId, text: string, label: string, cls: string, down: () => void, up?: () => void) {
    const b = el(
      'button',
      { type: 'button', class: cls, 'data-id': id, 'aria-label': label, tabindex: -1 },
      text,
    );
    const end = () => {
      b.classList.remove('on');
      up?.();
    };
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      b.classList.add('on');
      if (touch.haptics) navigator.vibrate?.(12);
      down();
    });
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    this.nodes[id] = b;
  }

  private setLevel(l: Level) {
    this.level = l;
    for (const k of ['low', 'high'] as const) this.nodes[k].classList.toggle('set', k === l);
  }

  /** Put every control where the settings say. */
  apply() {
    this.root.style.setProperty('--size', String(touch.size));
    this.root.style.setProperty('--clear', `${Math.round(touch.opacity * 100)}%`);
    for (const id of CONTROL_IDS) {
      const { x, y, k, off } = touch.layout[id];
      const { w, h } = CONTROLS[id];
      const n = this.nodes[id];
      n.hidden = !inUse(id, touch) || (!!off && !this.editing);
      n.classList.toggle('off', !!off);
      n.style.cssText = [
        `width:calc(${w * k} * var(--u))`,
        `height:calc(${h * k} * var(--u))`,
        x >= 0 ? `left:calc(var(--l) + ${x} * var(--u))` : `left:calc(100% - var(--r) - ${-x} * var(--u))`,
        y >= 0 ? `top:calc(100% - var(--b) - ${y} * var(--u))` : `top:calc(var(--t) + ${-y} * var(--u))`,
        `--k:${k}`,
      ].join(';');
    }
    this.load = -1;
  }

  /** Read the phone's sensors. iPhones ask first, and only after a tap. */
  startTilt() {
    if (this.tilting || touch.steering !== 'tilt' || typeof DeviceOrientationEvent === 'undefined') return;
    const listen = () => {
      this.tilting = true;
      addEventListener('deviceorientation', (e) => {
        if (e.beta === null || e.gamma === null) return;
        const a = lean(e.beta, e.gamma, screen.orientation?.angle ?? 0);
        const x = Math.max(-1, Math.min(1, (a / FULL_LEAN) * touch.sensitivity));
        this.tilt = Math.abs(x) < 0.05 ? 0 : x;
      });
    };
    const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> })
      .requestPermission;
    if (!ask) return listen();
    ask
      .call(DeviceOrientationEvent)
      .then((r) => r === 'granted' && listen())
      .catch(() => {});
  }

  show(on: boolean) {
    if (this.editing) return;
    this.root.hidden = !on || !device.touch;
    document.body.classList.toggle('touch', device.touch);
  }

  /** The Boost button fills from the bottom while it loads, and lights up when it can be used. */
  setBoost(load: number) {
    const k = Math.floor(load * 50) / 50;
    if (k === this.load) return;
    this.load = k;
    this.nodes.boost.style.setProperty('--load', `${k * 100}%`);
    this.nodes.boost.classList.toggle('ready', k >= 1);
  }

  clear() {
    this.held.clear();
    this.slide = 0;
    this.stick.style.transform = '';
    this.setLevel('normal');
    this.root.querySelectorAll('.on').forEach((b) => b.classList.remove('on'));
  }

  /** Show the controls over the menu, to be dragged about instead of used. */
  edit(on: boolean) {
    this.editing = on;
    this.root.classList.toggle('editing', on);
    this.root.hidden = !on;
    this.clear();
    this.apply();
    this.pick(null);
  }
  pick(id: ControlId | null) {
    for (const k of CONTROL_IDS) this.nodes[k].classList.toggle('picked', k === id);
  }

  private box(): Box {
    const c = getComputedStyle(this.root);
    const r = this.root.getBoundingClientRect();
    return {
      width: r.width,
      height: r.height,
      l: parseFloat(c.paddingLeft),
      r: parseFloat(c.paddingRight),
      t: parseFloat(c.paddingTop),
      b: parseFloat(c.paddingBottom),
      unit: this.nodes.pause.offsetWidth / CONTROLS.pause.w / touch.layout.pause.k,
    };
  }
  private grab(e: PointerEvent) {
    const n = (e.target as Element).closest<HTMLElement>('[data-id]');
    if (!n) return;
    e.preventDefault();
    e.stopPropagation();
    const id = n.dataset.id as ControlId;
    this.pick(id);
    this.onPick(id);
    const box = this.box();
    const r = n.getBoundingClientRect();
    const [dx, dy] = [r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY];
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      const was = touch.layout[id];
      touch.layout[id] = { ...was, ...toSpot(m.clientX + dx, m.clientY + dy, id, was.k, box) };
      this.apply();
    };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      saveTouch();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  }
}
