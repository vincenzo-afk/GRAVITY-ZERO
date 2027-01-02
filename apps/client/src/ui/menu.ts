import type { Challenge, Stage } from '@gz/game-core';
import type { Difficulty } from '@gz/physics';
import { getTrack, randomId, type TrackId } from '@gz/tracks';
import { device } from '../device';
import { keyName, settings, touch, type Action } from '../settings';
import { el, logo, svg } from './dom';
import { homeScreen } from './home';
import { settingsScreen } from './settings';

export type Mode = 'trial' | 'cup' | 'race' | 'rush' | 'practice';
export interface Choice {
  mode: Mode;
  track: TrackId;
  vehicle: string;
  difficulty: Difficulty;
  /** Three, unless it says otherwise. */
  laps?: number;
  stage?: Stage;
  /** Somebody's lap to beat here. */
  beat?: Challenge;
}
export const MODES: { id: Mode; name: string; text: string }[] = [
  { id: 'race', name: 'Race', text: 'Against five rivals, for five minutes or three laps.' },
  {
    id: 'cup',
    name: 'Zero Cup',
    text: 'Four races for points. The last is on a map nobody has seen.',
  },
  { id: 'trial', name: 'Time trial', text: 'Three laps alone with the ghost of your best.' },
  { id: 'rush', name: 'Checkpoint', text: 'Every gate buys time. Each lap buys less.' },
  { id: 'practice', name: 'Practice', text: 'No clock, unlimited gravity energy.' },
];

export interface MenuHooks {
  onStart(): void;
  onStages(): void;
  onTrack(): void;
  onSettings(): void;
  /** Arrange the on-screen controls. */
  onArrange(back: () => void): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onGarage(): void;
  /** Look for other players and race them. */
  onPlayOnline(): void;
  onOnline(): void;
  click(): void;
}
export interface ResultRow {
  place: string;
  name: string;
  time: string;
  me: boolean;
}

export interface ResultAction {
  label: string;
  go: (button: HTMLElement) => void;
}

export function outline(id: TrackId) {
  const t = getTrack(id);
  const pts = t.main.filter((_, i) => i % 4 === 0);
  const xs = pts.map((p) => p.p.x),
    zs = pts.map((p) => p.p.z);
  const x0 = Math.min(...xs),
    z0 = Math.min(...zs),
    w = Math.max(...xs) - x0,
    h = Math.max(...zs) - z0;
  const pad = Math.max(w, h) * 0.06;
  const line = (a: typeof pts) =>
    a.map((p, i) => `${i ? 'L' : 'M'}${p.p.x.toFixed(0)} ${p.p.z.toFixed(0)}`).join('');
  return svg(
    'svg',
    {
      viewBox: `${x0 - pad} ${z0 - pad} ${w + pad * 2} ${h + pad * 2}`,
      class: 'outline',
      'aria-hidden': 'true',
    },
    svg('path', { d: line(pts) + 'Z' }),
    ...t.shifts.map((n) =>
      svg('path', { d: line(pts.filter((p) => p.s >= n.from && p.s <= n.to)), class: 'sig' }),
    ),
  ) as unknown as HTMLElement;
}

export class Menu {
  choice: Choice = { mode: 'race', track: 'meridian', vehicle: settings.vehicle, difficulty: 'beginner' };
  /** The map on offer in the Random slot. */
  rolled: TrackId = randomId();
  /** Waiting for a key or button to bind, so the gamepad must not work the menu meanwhile. */
  capturing = false;

  constructor(
    private root: HTMLElement,
    private hooks: MenuHooks,
  ) {
    root.addEventListener(
      'click',
      (e) => (e.target as Element).closest('button,input,label') && hooks.click(),
    );
  }

  hide() {
    this.root.replaceChildren();
    this.root.className = '';
  }
  show(kind: string, ...nodes: Node[]) {
    this.root.className = kind;
    this.root.replaceChildren(...nodes);
    this.root.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
  }

  radios<T extends string>(
    name: string,
    legend: string,
    items: { id: T; body: Node[]; style?: string }[],
    value: T,
    set: (v: T) => void,
    cls = '',
  ) {
    return el(
      'fieldset',
      { class: `pick ${cls}` },
      el('legend', {}, legend),
      ...items.map((i) => {
        const input = el('input', {
          type: 'radio',
          name,
          value: i.id,
          checked: i.id === value,
          onchange: () => set(i.id),
        });
        return el('label', {}, input, el('span', { class: 'opt', style: i.style }, ...i.body));
      }),
    );
  }

  /** The first thing seen after loading. A key press here also lets the browser play sound. */
  title(next: () => void) {
    const go = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.repeat || e.ctrlKey || e.altKey || e.metaKey)) return;
      e.preventDefault();
      removeEventListener('keydown', go);
      this.hooks.click();
      next();
    };
    addEventListener('keydown', go);
    this.show(
      'title',
      el(
        'button',
        { class: 'start', 'data-first': true, onclick: go },
        logo('h1'),
        el('span', {}, device.touch ? 'Tap to start' : 'Press any key to start'),
      ),
    );
  }

  main() {
    homeScreen(this, this.hooks);
  }
  focus(at: string) {
    this.root.querySelector<HTMLElement>(at)?.focus({ preventScroll: true });
  }
  /** Brings the chosen card into view. */
  reveal() {
    const on =
      this.root.querySelector('.cards input:checked') ?? this.root.querySelector('.stage[data-first]');
    (on?.closest('label') ?? on)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  /** Pick a random map from outside the menu, such as from the results. */
  useRandom(id = randomId()) {
    this.rolled = this.choice.track = id;
  }

  help(back: () => void) {
    const k = (a: Action) => el('kbd', {}, keyName(settings.keys[a]));
    const item = (title: string, ...body: (Node | string)[]) =>
      el('li', {}, el('b', {}, title), el('p', {}, ...body));
    this.show(
      'sheet',
      el(
        'div',
        { class: 'panel' },
        el('h2', {}, 'How to drive'),
        el(
          'ul',
          { class: 'help' },
          ...(device.touch ? this.touchHelp(item) : []),
          !device.touch &&
            item(
              'Drive',
              k('accelerate'),
              ' ',
              k('left'),
              ' ',
              k('brake'),
              ' ',
              k('right'),
              ' to accelerate and steer. ',
              k('drift'),
              ' slides the tail, ',
              k('boost'),
              ' fires the boost once it has loaded. Drifting loads it faster.',
            ),
          !device.touch &&
            item(
              'Shift gravity',
              'Amber edges mean the surface under you is ending and another runs beside it. Move the mouse toward that surface and press ',
              k('shift'),
              ', or use ',
              k('shiftLeft'),
              ' ',
              k('shiftUp'),
              ' ',
              k('shiftRight'),
              ' to go straight there.',
            ),
          item(
            'Read the dial',
            'The arrow is the pull on your craft. Amber arcs are surfaces you can reach right now. The outer ring is energy, and one shift uses about a quarter of it.',
          ),
          !device.touch &&
            item(
              'Change strength',
              'Hold ',
              k('low'),
              ' for low gravity: faster on straights, floats over gaps, slides in corners. Hold ',
              k('high'),
              ' for high gravity: more grip, less speed.',
            ),
          !device.touch &&
            item(
              'Recover',
              'Fall off and you restart at the last gate. Press ',
              k('respawn'),
              ' to do it yourself, or ',
              k('reset'),
              ' to call off a shift halfway.',
            ),
          item(
            'Tease the others',
            device.touch
              ? 'Tap Taunt during a race. Computer drivers will answer back.'
              : 'Press 1 to 6 during a race. Computer drivers will answer back.',
          ),
          item(
            'Gamepad',
            'Left stick steers, triggers drive, right stick aims. A shifts, B boosts, X drifts, bumpers change gravity strength, up on the pad taunts. It works the menus too: A presses, B goes back.',
          ),
        ),
        el(
          'div',
          { class: 'actions' },
          el('button', { class: 'go', 'data-first': true, onclick: back }, 'Back'),
        ),
      ),
    );
  }

  private touchHelp(item: (title: string, ...body: string[]) => HTMLElement) {
    return [
      item(
        'Drive',
        `${touch.auto ? 'The craft accelerates by itself.' : 'Hold Gas to accelerate.'} ${
          {
            slide: 'Slide your thumb on the long pad to steer.',
            buttons: 'Steer with ‹ and ›.',
            tilt: 'Lean your phone like a steering wheel to steer.',
          }[touch.steering]
        } Hold Boost once its button has filled up. Everything can be moved and resized in Settings.`,
      ),
      item(
        'Shift gravity',
        'Amber edges mean the surface under you is ending and another runs beside it. Tap the arrow that points to it: ← or → for a wall, ↑ for the ceiling.',
      ),
      item(
        'Change strength',
        'Tap Low G to go faster on straights and float over gaps, or High G for more grip. Tap again for normal.',
      ),
      item('Recover', 'Fall off and you restart at the last gate. Tap ↺ to do it yourself.'),
    ];
  }

  settings(back: () => void) {
    settingsScreen(this, this.hooks, back);
  }

  /** Between two races, with nothing to press. */
  interval() {
    this.show(
      'sheet small',
      el('div', { class: 'panel' }, el('h2', {}, 'Next race'), el('p', { class: 'note' }, 'Starting soon')),
    );
  }

  pause(online = false) {
    const h = this.hooks;
    const again = () => this.pause(online);
    this.show(
      'sheet small',
      el(
        'div',
        { class: 'panel' },
        el('h2', {}, online ? 'Race menu' : 'Paused'),
        online && el('p', { class: 'note' }, 'The race goes on behind this menu.'),
        el(
          'div',
          { class: 'stack' },
          el('button', { class: 'go', 'data-first': true, onclick: () => h.onResume() }, 'Resume'),
          !online && el('button', { onclick: () => h.onRestart() }, 'Restart'),
          el('button', { onclick: () => this.help(again) }, 'How to drive'),
          el('button', { onclick: () => this.settings(again) }, 'Settings'),
          el('button', { onclick: () => h.onQuit() }, online ? 'Leave race' : 'Quit to menu'),
        ),
      ),
    );
  }

  results(
    title: () => string,
    lines: string[],
    rows: () => ResultRow[],
    /** The first is what most players want next. */
    actions: ResultAction[],
    extra?: Node,
  ) {
    const body = el('tbody');
    const head = el('h2');
    const draw = () => {
      head.textContent = title();
      body.replaceChildren(
        ...rows().map((r) =>
          el(
            'tr',
            { class: r.me ? 'me' : '' },
            el('td', {}, r.place),
            el('td', {}, r.name),
            el('td', {}, r.time),
          ),
        ),
      );
    };
    draw();
    this.show(
      'sheet small',
      el(
        'div',
        { class: 'panel' },
        head,
        ...(extra ? [extra] : []),
        ...lines.map((l) => el('p', { class: 'note' }, l)),
        el('table', {}, body),
        el(
          'div',
          { class: 'actions' },
          ...actions.map(({ label, go }, i) =>
            el(
              'button',
              {
                class: i ? '' : 'go',
                'data-first': !i,
                onclick: (e: Event) => go(e.currentTarget as HTMLElement),
              },
              label,
            ),
          ),
        ),
      ),
    );
    return draw;
  }
}
