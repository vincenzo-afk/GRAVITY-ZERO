import { emptyInput, sanitizeInput, type VehicleInput } from '@gz/game-core';
import { device, isMobile } from '../device';
import { settings, type Action } from '../settings';
import { TouchPad } from './touch';

const DEAD = 0.15;
const stick = (v = 0) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

/** Keyboard, mouse, touch and gamepad folded into one VehicleInput per tick. */
export class InputManager {
  aimX = 0;
  aimY = 0;
  onPause: () => void = () => {};
  /** Say one of the ready-made phrases, or any with no number. */
  onSay: (n?: number) => void = () => {};
  private live = false;
  get enabled() {
    return this.live;
  }
  set enabled(on: boolean) {
    this.live = on;
    this.touch.show(on);
  }
  private down = new Set<string>();
  private edges = new Set<Action>();
  private padButtons: boolean[] = [];
  private padAim = false;
  readonly touch: TouchPad;

  constructor(canvas: HTMLElement, touchRoot: HTMLElement) {
    this.touch = new TouchPad(touchRoot, (a) => this.act(a));
    // Laptops with touch screens: whichever was used last decides what is on screen.
    const use = (touch: boolean) => {
      if (device.touch === touch || (isMobile && !touch)) return;
      device.touch = touch;
      this.touch.clear();
      this.touch.show(this.live);
    };
    addEventListener('pointerdown', (e) => use(e.pointerType === 'touch' || (device.touch && this.onPad(e))));
    addEventListener('keydown', () => use(false));
    addEventListener('keydown', (e) => this.press(e.code, e));
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('mousedown', (e) => this.press(`Mouse${e.button}`, e));
    addEventListener('mouseup', (e) => this.down.delete(`Mouse${e.button}`));
    addEventListener('contextmenu', (e) => this.enabled && e.preventDefault());
    addEventListener('blur', () => this.down.clear());
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || device.touch) return;
      const r = Math.min(innerWidth, innerHeight) * 0.34;
      this.padAim = false;
      this.setAim((e.clientX - innerWidth / 2) / r, -(e.clientY - innerHeight / 2) / r);
    });
    canvas.addEventListener('dragstart', (e) => e.preventDefault());
  }

  private onPad(e: Event) {
    return e.target instanceof Element && !!e.target.closest('#touch');
  }

  private act(a: Action) {
    if (!this.live) return;
    if (a === 'pause') this.onPause();
    else this.edges.add(a);
  }

  private setAim(x: number, y: number) {
    const n = Math.max(1, Math.hypot(x, y));
    this.aimX = x / n;
    this.aimY = y / n;
  }

  private press(code: string, e: Event) {
    if (!this.enabled || (e as KeyboardEvent).repeat) {
      if (this.enabled) e.preventDefault();
      return;
    }
    this.down.add(code);
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit && !Object.values(settings.keys).includes(code)) this.onSay(+digit[1] - 1);
    for (const [action, key] of Object.entries(settings.keys) as [Action, string][]) {
      if (key !== code) continue;
      e.preventDefault();
      this.act(action);
    }
  }

  clear() {
    this.touch.clear();
    this.down.clear();
    this.edges.clear();
  }

  private held(a: Action) {
    return this.down.has(settings.keys[a]);
  }

  /** Edge-triggered actions are consumed, so call this once per simulation tick. */
  sample(): VehicleInput {
    const i = emptyInput();
    i.throttle = this.held('accelerate') ? 1 : 0;
    i.brake = this.held('brake') ? 1 : 0;
    i.steer = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    i.boost = this.held('boost');
    i.drift = this.held('drift');
    i.level = this.held('low') ? 'low' : this.held('high') ? 'high' : 'normal';
    i.respawn = this.edges.has('respawn');
    i.resetTarget = this.edges.has('reset');
    i.shift = this.edges.has('shift');
    if (device.touch) {
      const t = this.touch;
      i.steer += t.steer;
      i.brake = t.held.has('brake') ? 1 : i.brake;
      i.throttle = i.brake ? i.throttle : 1;
      i.boost ||= t.held.has('boost');
      i.drift ||= t.held.has('drift');
      if (t.level !== 'normal') i.level = t.level;
      this.aimX = this.aimY = 0;
    }
    this.pad(i);
    i.aimX = this.aimX;
    i.aimY = this.aimY;
    // Direction keys shift at once, no aiming needed.
    for (const [a, x, y] of [
      ['shiftUp', 0, 1],
      ['shiftLeft', -1, 0],
      ['shiftRight', 1, 0],
    ] as const)
      if (this.edges.has(a)) {
        i.shift = true;
        i.aimX = x;
        i.aimY = y;
      }
    this.edges.clear();
    return sanitizeInput(i);
  }

  private pad(i: VehicleInput) {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    if (!p) return;
    const b = p.buttons.map((x) => x.pressed);
    const hit = (n: number) => b[n] && !this.padButtons[n];
    i.steer += stick(p.axes[0]);
    i.throttle = Math.max(i.throttle, p.buttons[7]?.value ?? 0);
    i.brake = Math.max(i.brake, p.buttons[6]?.value ?? 0);
    i.shift ||= hit(0);
    i.boost ||= b[1];
    i.drift ||= b[2];
    i.resetTarget ||= hit(3);
    if (b[4]) i.level = 'low';
    if (b[5]) i.level = 'high';
    i.respawn ||= hit(8);
    if (hit(9)) this.onPause();
    if (hit(12)) this.onSay();
    const ax = stick(p.axes[2]);
    const ay = -stick(p.axes[3]);
    if (ax || ay) this.padAim = true;
    if (this.padAim) this.setAim(ax, ay);
    this.padButtons = b;
  }
}
