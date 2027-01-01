/** Lets a gamepad work the menus: up and down move, left and right change a value, A presses, B goes back. */
const REPEAT = 190;

export class MenuPad {
  private was: boolean[] = [];
  private wait = 0;
  constructor(private root: HTMLElement) {}

  /** Call once a frame while a menu is open. */
  poll(now: number) {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
    if (!p) return;
    const b = p.buttons.map((x) => x.pressed);
    const hit = (n: number) => b[n] && !this.was[n];
    const first = this.was.length > 0;
    const [x, y] = [p.axes[0] ?? 0, p.axes[1] ?? 0];
    const dy = b[12] || y < -0.6 ? -1 : b[13] || y > 0.6 ? 1 : 0;
    const dx = b[14] || x < -0.6 ? -1 : b[15] || x > 0.6 ? 1 : 0;
    // A button still held from the race must not press anything here.
    if (first) {
      if (!dx && !dy) this.wait = 0;
      else if (now > this.wait) {
        this.wait = now + REPEAT;
        if (dy) this.move(dy);
        else this.change(dx);
      }
      if (hit(0)) this.press();
      if (hit(1)) this.back();
    }
    this.was = b;
  }
  /** Forget what was held, when a menu closes. */
  reset() {
    this.was = [];
  }

  /** One stop per button, and one for each group of choices. */
  private stops() {
    return [...this.root.querySelectorAll<HTMLElement>('button, select, input')].filter(
      (e) =>
        e.offsetParent !== null &&
        !(e as HTMLButtonElement).disabled &&
        (!(e instanceof HTMLInputElement) || e.type !== 'radio' || e.checked),
    );
  }
  private move(by: number) {
    const all = this.stops();
    if (!all.length) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = all[at < 0 ? 0 : (at + by + all.length) % all.length];
    to.focus();
    (to.closest('label') ?? to).scrollIntoView({ block: 'nearest' });
  }
  private change(by: number) {
    const e = document.activeElement;
    const tell = (n: Element) => {
      n.dispatchEvent(new Event('input', { bubbles: true }));
      n.dispatchEvent(new Event('change', { bubbles: true }));
    };
    if (e instanceof HTMLSelectElement) {
      e.selectedIndex = Math.min(e.length - 1, Math.max(0, e.selectedIndex + by));
      tell(e);
    } else if (e instanceof HTMLInputElement && e.type === 'radio') {
      const group = [...this.root.querySelectorAll<HTMLInputElement>('input[type=radio]')].filter(
        (r) => r.name === e.name,
      );
      const to = group[(group.indexOf(e) + by + group.length) % group.length];
      to.focus();
      to.click();
      to.closest('label')?.scrollIntoView({ block: 'nearest' });
    } else if (e instanceof HTMLInputElement && e.type === 'range') {
      if (by > 0) e.stepUp();
      else e.stepDown();
      tell(e);
    } else this.move(by);
  }
  private press() {
    const e = document.activeElement;
    if (e instanceof HTMLElement && this.root.contains(e)) e.click();
    else this.stops()[0]?.click();
  }
  private back() {
    const names = ['Back', 'Done', 'Resume', 'Leave'];
    this.stops()
      .find((e) => names.includes(e.textContent ?? ''))
      ?.click();
  }
}
