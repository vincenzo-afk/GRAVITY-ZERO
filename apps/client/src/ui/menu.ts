import { VEHICLES } from '@gz/config';
import { CUP_RACES, formatTime, medalFor } from '@gz/game-core';
import type { Difficulty } from '@gz/physics';
import { getTrack, MAX_SEED, randomId, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { device, gpu } from '../device';
import { multiplayer } from '../net';
import { portal } from '../portal';
import {
  ACTIONS,
  getCup,
  getRecords,
  keyName,
  resetKeys,
  saveCup,
  saveSettings,
  settings,
  type Action,
  type Quality,
} from '../settings';
import { goal, medal, recordsScreen } from './career';
import { el, logo, svg } from './dom';

export type Mode = 'trial' | 'cup' | 'race' | 'rush' | 'practice';
export interface Choice {
  mode: Mode;
  track: TrackId;
  vehicle: string;
  difficulty: Difficulty;
}
export const MODES: { id: Mode; name: string; text: string }[] = [
  { id: 'race', name: 'Race', text: 'Three laps against five rivals.' },
  {
    id: 'cup',
    name: 'Zero Cup',
    text: 'Four races on four tracks, ending on a map nobody has seen. Points decide it.',
  },
  { id: 'trial', name: 'Time trial', text: 'Three laps alone with the ghost of your best.' },
  { id: 'rush', name: 'Checkpoint', text: 'Every gate buys time. Each lap buys less.' },
  { id: 'practice', name: 'Practice', text: 'No clock, unlimited gravity energy.' },
];

export interface MenuHooks {
  onStart(): void;
  onTrack(): void;
  onSettings(): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
  onGarage(): void;
  onOnline(): void;
  click(): void;
}
export interface ResultRow {
  place: string;
  name: string;
  time: string;
  me: boolean;
}

function outline(id: TrackId) {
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

const fullScreen = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();

export class Menu {
  choice: Choice = { mode: 'race', track: 'meridian', vehicle: settings.vehicle, difficulty: 'beginner' };
  /** The map on offer in the Random slot. */
  private rolled: TrackId = randomId();
  private listening: ((e: Event) => void) | null = null;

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
    items: { id: T; body: Node[] }[],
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
        return el('label', {}, input, el('span', { class: 'opt' }, ...i.body));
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
    const c = this.choice;
    const cup = getCup();
    const restart = el(
      'button',
      {
        onclick: () => {
          saveCup(null);
          this.main();
        },
      },
      'Start the cup over',
    );
    const note = el('p', { class: 'note' });
    const roller = this.roller();
    const tracks = this.radios(
      'track',
      'Track',
      [...TRACK_IDS, this.rolled].map((id) => {
        const t = getTrack(id);
        const r = getRecords(id);
        return {
          id,
          body: [
            outline(id),
            el(
              'span',
              {},
              el('b', {}, t.name),
              el(
                'small',
                {},
                `${t.difficulty}, ${(t.length / 1000).toFixed(1)} km${seedOf(id) === null ? '' : `, random map ${seedOf(id)}`}`,
              ),
              el('small', {}, r.lap ? `Best lap ${formatTime(r.lap)}. ${goal(id, r.lap)}` : t.blurb),
            ),
            ...(medalFor(t.length, r.lap) ? [medal(medalFor(t.length, r.lap))] : []),
          ],
        };
      }),
      c.track,
      (v) => {
        c.track = v;
        this.hooks.onTrack();
      },
      'tracks',
    );
    const go = el('button', { class: 'go', 'data-first': true, onclick: () => this.hooks.onStart() });
    const refresh = () => {
      const m = MODES.find((x) => x.id === c.mode)!;
      go.textContent = {
        race: 'Start race',
        cup: cup ? `Continue cup, race ${cup.done + 1} of ${CUP_RACES}` : 'Start the cup',
        trial: 'Start time trial',
        rush: 'Start checkpoint run',
        practice: 'Start practice',
      }[c.mode];
      note.textContent = m.text;
      rivals.hidden = c.mode !== 'race' && c.mode !== 'cup';
      tracks.hidden = roller.hidden = c.mode === 'cup';
      restart.hidden = c.mode !== 'cup' || !cup;
    };
    const rivals = this.radios<Difficulty>(
      'diff',
      'Rivals',
      [
        { id: 'beginner', body: ['Cautious'].map((t) => el('b', {}, t)) },
        { id: 'intermediate', body: [el('b', {}, 'Quick')] },
        { id: 'advanced', body: [el('b', {}, 'Ruthless')] },
      ],
      c.difficulty,
      (v) => (c.difficulty = v),
      'row',
    );
    const stat = (label: string, v: number) =>
      el('span', { class: 'stat' }, label, el('i', { style: `--v:${v.toFixed(2)}` }));
    this.show(
      'home',
      el(
        'div',
        { class: 'panel' },
        logo('h1'),
        this.radios(
          'mode',
          'Mode',
          MODES.map((m) => ({ id: m.id, body: [el('b', {}, m.name)] })),
          c.mode,
          (v) => {
            c.mode = v;
            refresh();
          },
          'row',
        ),
        note,
        tracks,
        roller,
        restart,
        this.radios(
          'craft',
          'Craft',
          VEHICLES.map((v) => ({
            id: v.id,
            body: [
              el('b', {}, v.name),
              el('small', {}, v.tagline),
              stat('Speed', (v.maxSpeed - 62) / 16),
              stat('Handling', (v.grip - 4.4) / 3.2),
              stat('Gravity', (v.gravityTransition - 0.6) / 0.75),
            ],
          })),
          c.vehicle,
          (v) => {
            c.vehicle = settings.vehicle = v;
            saveSettings();
            this.hooks.onTrack();
          },
          'craft',
        ),
        rivals,
        el(
          'div',
          { class: 'actions' },
          gpu.software &&
            settings.fullRes &&
            el(
              'p',
              { class: 'slow' },
              'Full resolution is on. This PC draws without its graphics card, so the game runs at less than half speed.',
              el(
                'button',
                {
                  onclick: () => {
                    settings.fullRes = false;
                    saveSettings();
                    this.hooks.onSettings();
                    this.main();
                  },
                },
                'Run faster',
              ),
            ),
          go,
          multiplayer && el('button', { onclick: () => this.hooks.onOnline() }, 'Multiplayer'),
          el('button', { onclick: () => this.hooks.onGarage() }, 'Garage'),
          el('button', { onclick: () => recordsScreen(this, () => this.main()) }, 'Records'),
          el('button', { onclick: () => this.help(() => this.main()) }, 'How to drive'),
          el('button', { onclick: () => this.settings(() => this.main()) }, 'Settings'),
        ),
      ),
    );
    refresh();
  }

  /** Roll a new map, or type the number of one a friend has raced. */
  private roller() {
    const offer = (id: TrackId) => {
      this.rolled = this.choice.track = id;
      this.hooks.onTrack();
      const at = this.root.querySelector('.panel')?.scrollTop ?? 0;
      this.main();
      this.root.querySelector('.panel')!.scrollTop = at;
    };
    const number = el('input', {
      type: 'number',
      inputmode: 'numeric',
      min: 0,
      max: MAX_SEED,
      value: seedOf(this.rolled),
      onchange: (e: Event) => {
        const n = Math.round(+(e.target as HTMLInputElement).value);
        if (n >= 0 && n <= MAX_SEED) offer(randomId(n));
      },
    });
    return el(
      'div',
      { class: 'roller' },
      el('button', { type: 'button', onclick: () => offer(randomId()) }, 'New random map'),
      el('label', {}, 'Map number', number),
    );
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
        'The craft accelerates by itself. Slide your left thumb to steer. Hold Brake, Drift or Boost on the right.',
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
    const s = settings;
    const apply = () => {
      saveSettings();
      this.hooks.onSettings();
    };
    const range = (
      label: string,
      key: 'master' | 'effects' | 'music' | 'lookSensitivity' | 'shake' | 'hudScale',
      min = 0,
      max = 1,
    ) =>
      el(
        'label',
        { class: 'line' },
        label,
        el('input', {
          type: 'range',
          min,
          max,
          step: 0.05,
          value: s[key],
          oninput: (e: Event) => {
            s[key] = +(e.target as HTMLInputElement).value;
            apply();
          },
        }),
      );
    const check = (
      label: string,
      key: 'comfort' | 'colorblind' | 'ghost' | 'fullRes' | 'showFps' | 'bloom' | 'assist' | 'banter',
      hint: string,
    ) =>
      el(
        'label',
        { class: 'line' },
        el('span', {}, label, el('small', {}, hint)),
        el('input', {
          type: 'checkbox',
          checked: s[key],
          onchange: (e: Event) => {
            s[key] = (e.target as HTMLInputElement).checked;
            apply();
          },
        }),
      );
    const quality = el(
      'select',
      {
        onchange: (e: Event) => {
          s.quality = (e.target as HTMLSelectElement).value as Quality;
          apply();
        },
      },
      ...(['auto', 'low', 'medium', 'high'] as Quality[]).map((q) =>
        el('option', { value: q, selected: s.quality === q }, q[0].toUpperCase() + q.slice(1)),
      ),
    );
    const leave = () => {
      this.stopListening();
      back();
    };
    const keys = el('div', { class: 'keys' });
    const draw = () =>
      keys.replaceChildren(
        ...ACTIONS.map((a) => {
          const b = el(
            'button',
            { 'aria-label': `${a.label}: ${keyName(s.keys[a.id])}. Change`, onclick: () => listen(a.id, b) },
            keyName(s.keys[a.id]),
          );
          return el('div', { class: 'line' }, a.label, b);
        }),
      );
    const listen = (id: Action, b: HTMLButtonElement) => {
      this.stopListening();
      b.textContent = 'Press a key';
      b.classList.add('wait');
      const done = (code: string) => {
        this.stopListening();
        // Two actions never share a key: the old owner takes the key being replaced.
        const other = ACTIONS.find((a) => a.id !== id && s.keys[a.id] === code);
        if (other) s.keys[other.id] = s.keys[id];
        s.keys[id] = code;
        apply();
        draw();
      };
      this.listening = (e) => {
        e.preventDefault();
        e.stopPropagation();
        done(e instanceof KeyboardEvent ? e.code : `Mouse${(e as MouseEvent).button}`);
      };
      setTimeout(() => {
        if (!this.listening) return;
        addEventListener('keydown', this.listening, true);
        addEventListener('mousedown', this.listening, true);
      });
    };
    draw();
    this.show(
      'sheet',
      el(
        'div',
        { class: 'panel' },
        el('h2', {}, 'Settings'),
        el(
          'div',
          { class: 'cols' },
          el(
            'section',
            {},
            el('h3', {}, 'Picture'),
            el('label', { class: 'line' }, 'Quality', quality),
            range('HUD size', 'hudScale', 0.75, 1.4),
            check('High-visibility colours', 'colorblind', 'Separates signal colours by brightness'),
            check('Bloom', 'bloom', 'Glow around bright lights'),
            check('Full resolution', 'fullRes', 'Every pixel, up to 4K. Needs a strong graphics card'),
            document.fullscreenEnabled &&
              !portal.ownFullScreen &&
              el(
                'div',
                { class: 'line' },
                'Full screen',
                el('button', { onclick: () => void fullScreen() }, 'Switch'),
              ),
            check('Show frame rate', 'showFps', 'Frames a second and picture size'),
            el('h3', {}, 'Driving'),
            check('Fall protection', 'assist', 'Saves late shifts, short jumps and missed surfaces'),
            check('Banter', 'banter', 'Show what other drivers say about you'),
            el('h3', {}, 'Comfort'),
            check('Motion comfort', 'comfort', 'Slower camera roll, no shake or speed effects'),
            range('Camera shake', 'shake'),
            range('Mouse camera sway', 'lookSensitivity'),
            check('Show ghost', 'ghost', 'Your best lap, in time trial'),
            el('h3', {}, 'Sound'),
            range('Overall', 'master'),
            range('Effects', 'effects'),
            range('Music', 'music'),
          ),
          el(
            'section',
            {},
            el('h3', {}, 'Controls'),
            keys,
            el(
              'button',
              {
                onclick: () => {
                  resetKeys();
                  draw();
                },
              },
              'Restore default controls',
            ),
          ),
        ),
        el(
          'div',
          { class: 'actions' },
          el('button', { class: 'go', 'data-first': true, onclick: leave }, 'Back'),
        ),
      ),
    );
  }
  private stopListening() {
    if (!this.listening) return;
    removeEventListener('keydown', this.listening, true);
    removeEventListener('mousedown', this.listening, true);
    this.listening = null;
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
    on?: { label: string; go: () => void; leave: boolean },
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
        ...lines.map((l) => el('p', { class: 'note' }, l)),
        el('table', {}, body),
        el(
          'div',
          { class: 'actions' },
          on
            ? el('button', { class: 'go', 'data-first': true, onclick: on.go }, on.label)
            : el(
                'button',
                { class: 'go', 'data-first': true, onclick: () => this.hooks.onRestart() },
                'Go again',
              ),
          !on &&
            seedOf(this.choice.track) !== null &&
            el(
              'button',
              {
                onclick: () => {
                  this.useRandom();
                  this.hooks.onRestart();
                },
              },
              'Next random map',
            ),
          (!on || on.leave) && el('button', { onclick: () => this.hooks.onQuit() }, on ? 'Leave' : 'Menu'),
        ),
      ),
    );
    return draw;
  }
}
