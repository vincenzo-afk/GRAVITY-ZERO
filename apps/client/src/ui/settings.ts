import { canDraw, device, gpu, LINES } from '../device';
import { STEERING, type TouchSettings } from '../input/layout';
import { portal } from '../portal';
import {
  ACTIONS,
  bindKey,
  bindPad,
  keyName,
  PAD_ACTIONS,
  padName,
  resetPad,
  resetTouch,
  saveSettings,
  saveTouch,
  RATES,
  settings,
  touch,
  useKeys,
  type Action,
  type Quality,
  type Resolution,
  type Settings,
  type Power,
} from '../settings';
import { el } from './dom';
import type { Menu, MenuHooks } from './menu';

type Numbers<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T] & string;
type Flags<T> = { [K in keyof T]: T[K] extends boolean ? K : never }[keyof T] & string;

const fullScreen = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();

const SIZES: Record<(typeof LINES)[number], string> = {
  720: 'HD, 1280 x 720',
  1080: 'Full HD, 1920 x 1080',
  1440: 'QHD, 2560 x 1440',
  2160: '4K, 3840 x 2160',
  4320: '8K, 7680 x 4320',
};
const screenSize = () =>
  `${Math.round(screen.width * devicePixelRatio)} x ${Math.round(screen.height * devicePixelRatio)}`;

const TABS = {
  picture: 'Picture',
  driving: 'Driving',
  sound: 'Sound',
  touch: 'Touch controls',
  keys: 'Keyboard and mouse',
  pad: 'Gamepad',
};
type Tab = keyof typeof TABS;
let tab: Tab | null = null;

/** Each way of playing has a page of its own, so changing one never touches another. */
export function settingsScreen(menu: Menu, hooks: MenuHooks, back: () => void) {
  let stop = () => {};
  const inputs = <T extends Settings | TouchSettings>(of: T, save: () => void) => {
    const apply = () => {
      save();
      hooks.onSettings();
    };
    return {
      apply,
      range: (label: string, key: Numbers<T>, min = 0, max = 1) =>
        el(
          'label',
          { class: 'line' },
          label,
          el('input', {
            type: 'range',
            min,
            max,
            step: 0.05,
            value: of[key],
            oninput: (e: Event) => {
              (of as unknown as Record<string, unknown>)[key] = +(e.target as HTMLInputElement).value;
              apply();
            },
          }),
        ),
      check: (label: string, key: Flags<T>, hint: string) =>
        el(
          'label',
          { class: 'line' },
          el('span', {}, label, el('small', {}, hint)),
          el('input', {
            type: 'checkbox',
            checked: of[key],
            onchange: (e: Event) => {
              (of as unknown as Record<string, unknown>)[key] = (e.target as HTMLInputElement).checked;
              apply();
            },
          }),
        ),
    };
  };
  const s = inputs(settings, saveSettings);
  const t = inputs(touch, saveTouch);

  /** Waits for the next key, mouse button or gamepad button, whichever `kind` asks for. */
  const listen = (b: HTMLElement, kind: 'key' | 'pad', done: (key: string, button: number) => void) => {
    stop();
    b.textContent = kind === 'key' ? 'Press a key' : 'Press a button';
    b.classList.add('wait');
    menu.capturing = true;
    let live = true;
    const end = (key: string, button = -1) => {
      stop();
      done(key, button);
      draw();
    };
    const key = (e: Event) => {
      const code = e instanceof KeyboardEvent ? e.code : `Mouse${(e as MouseEvent).button}`;
      if (kind === 'pad' && code !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (kind === 'pad') {
        stop();
        draw();
      } else end(code);
    };
    let was: boolean[] | null = null;
    const poll = () => {
      if (!live) return;
      const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === 'standard');
      const now = p?.buttons.map((x) => x.pressed) ?? null;
      const n = now && was ? now.findIndex((v, i) => v && !was![i]) : -1;
      was = now;
      if (n >= 0) return end('', n);
      requestAnimationFrame(poll);
    };
    stop = () => {
      live = false;
      menu.capturing = false;
      removeEventListener('keydown', key, true);
      removeEventListener('mousedown', key, true);
      stop = () => {};
    };
    // The click that got here must not count as the answer.
    setTimeout(() => {
      if (!live) return;
      addEventListener('keydown', key, true);
      if (kind === 'key') addEventListener('mousedown', key, true);
      else poll();
    });
  };

  /** A list to pick from, with a line on what the present choice means. */
  const choice = (
    label: string,
    hint: string,
    options: [value: string, name: string, off?: boolean][],
    value: string,
    set: (v: string) => void,
  ) =>
    el(
      'label',
      { class: 'line' },
      el('span', {}, label, el('small', {}, hint)),
      el(
        'select',
        {
          'data-key': label,
          onchange: (e: Event) => {
            set((e.target as HTMLSelectElement).value);
            s.apply();
            draw();
            menu.focus(`[data-key="${label}"]`);
          },
        },
        ...options.map(([v, name, off]) =>
          el('option', { value: v, selected: v === value, disabled: !!off }, name),
        ),
      ),
    );
  const cols = (a: (Node | false)[], b: (Node | false)[]) =>
    el('div', { class: 'cols' }, el('section', {}, ...a), el('section', {}, ...b));
  const pages: Record<Tab, () => Node[]> = {
    picture: () => [
      cols(
        [
          choice(
            'Quality',
            {
              auto: 'Picks what this device can keep up with',
              low: 'Simple light, for phones and old computers',
              medium: 'Real shadows and reflections',
              high: 'Everything, with light that bounces. Needs a strong graphics card',
            }[settings.quality],
            (['auto', 'low', 'medium', 'high'] as Quality[]).map((q) => [
              q,
              q === 'auto' ? 'Automatic' : q[0].toUpperCase() + q.slice(1),
            ]),
            settings.quality,
            (v) => (settings.quality = v as Quality),
          ),
          choice(
            'Resolution',
            settings.resolution === 'auto'
              ? 'As sharp as the frame rate allows, up to 4K'
              : settings.resolution === 'screen'
                ? 'Every pixel of this screen'
                : settings.resolution >= 2160
                  ? 'Only the fastest graphics cards keep this smooth'
                  : 'Always this size, whatever the frame rate',
            [
              ['auto', 'Automatic'],
              ['screen', `This screen, ${screenSize()}`],
              ...LINES.map((l): [string, string, boolean] => [
                String(l),
                `${SIZES[l]}${canDraw(l) ? '' : ' (not on this device)'}`,
                !canDraw(l),
              ]),
            ],
            String(settings.resolution),
            (v) => (settings.resolution = (v === 'auto' || v === 'screen' ? v : +v) as Resolution),
          ),
          choice(
            'Frame rate',
            gpu.hz ? `This screen shows up to ${gpu.hz} a second` : 'No screen shows more than its own rate',
            RATES.map((r) => [String(r), r ? `Up to ${r} FPS` : 'Match the screen']),
            String(settings.fps),
            (v) => (settings.fps = +v),
          ),
          s.check('Bloom', 'bloom', 'Glow around bright lights'),
          choice(
            'Battery',
            {
              auto: 'Saves on phones, and on laptops that are not plugged in',
              save: 'Cooler and longer: up to 60 FPS, a softer picture and no bloom',
              full: 'Everything the device can do, whatever it costs',
            }[settings.power],
            [
              ['auto', 'Automatic'],
              ['save', 'Save battery'],
              ['full', 'Full power'],
            ],
            settings.power,
            (v) => (settings.power = v as Power),
          ),
          document.fullscreenEnabled &&
            !portal.ownFullScreen &&
            el(
              'div',
              { class: 'line' },
              'Full screen',
              el('button', { onclick: () => void fullScreen() }, 'Switch'),
            ),
        ],
        [
          s.range('HUD size', 'hudScale', 0.75, 1.4),
          s.check('High-visibility colours', 'colorblind', 'Separates signal colours by brightness'),
          s.check('Show frame rate', 'showFps', 'Frames a second and picture size'),
        ],
      ),
    ],
    driving: () => [
      cols(
        [
          s.check('Fall protection', 'assist', 'Saves late shifts, short jumps and missed surfaces'),
          s.check('Show ghost', 'ghost', 'Your best lap, in time trial'),
          s.check('Banter', 'banter', 'Show what other drivers say about you'),
        ],
        [
          s.check('Motion comfort', 'comfort', 'Slower camera roll, no shake or speed effects'),
          s.range('Camera shake', 'shake'),
          s.range('Mouse camera sway', 'lookSensitivity'),
        ],
      ),
    ],
    sound: () => [s.range('Overall', 'master'), s.range('Effects', 'effects'), s.range('Music', 'music')],
    touch: () => [
      menu.radios(
        'steering',
        'Steering',
        STEERING.map((id) => ({
          id,
          body: [el('b', {}, { slide: 'Slide', buttons: 'Buttons', tilt: 'Tilt' }[id])],
        })),
        touch.steering,
        (v) => {
          touch.steering = v;
          t.apply();
        },
        'row',
      ),
      cols(
        [
          t.range('Steering sensitivity', 'sensitivity', 0.4, 2),
          t.range('Button size', 'size', 0.7, 1.5),
          t.range('Button opacity', 'opacity', 0.15, 1),
        ],
        [
          t.check('Accelerate by itself', 'auto', 'Turn off for a Gas button'),
          t.check('Hold for Low and High G', 'holdLevel', 'Otherwise a tap turns them on and off'),
          t.check('Vibrate', 'haptics', 'A short tick on each press, where the phone allows it'),
        ],
      ),
      el(
        'div',
        { class: 'buttons' },
        el(
          'button',
          { onclick: () => hooks.onArrange(() => settingsScreen(menu, hooks, back)) },
          'Move and resize buttons',
        ),
        el(
          'button',
          {
            onclick: () => {
              resetTouch();
              hooks.onSettings();
              draw();
            },
          },
          'Restore touch defaults',
        ),
      ),
    ],
    keys: () => {
      const slot = (a: { id: Action; label: string }, kind: 'keys' | 'spare') => {
        const code = settings[kind][a.id];
        const name = code ? keyName(code) : 'Add';
        const b: HTMLButtonElement = el(
          'button',
          {
            class: code ? '' : 'empty',
            'aria-label': `${a.label}, ${kind === 'keys' ? 'first' : 'second'} key: ${code ? name : 'none'}. Change`,
            onclick: () => listen(b, 'key', (key) => bindKey(a.id, kind, key)),
          },
          name,
        );
        return b;
      };
      const lines = ACTIONS.map((a) =>
        el(
          'div',
          { class: 'line' },
          a.label,
          el('span', { class: 'slots' }, slot(a, 'keys'), slot(a, 'spare')),
        ),
      );
      const preset = (set: 'wasd' | 'arrows', text: string) =>
        el(
          'button',
          {
            onclick: () => {
              useKeys(set);
              draw();
            },
          },
          text,
        );
      return [
        cols(lines.slice(0, 8), [
          ...lines.slice(8),
          s.check('Gravity strength stays on', 'stickyLevel', 'Press once for low or high, again for normal'),
        ]),
        el(
          'div',
          { class: 'buttons' },
          preset('wasd', 'Drive with WASD (default)'),
          preset('arrows', 'Drive with the arrow keys'),
        ),
      ];
    },
    pad: () => {
      const lines = PAD_ACTIONS.map((a) => {
        const name = padName(settings.pad[a.id]);
        const b: HTMLButtonElement = el(
          'button',
          {
            class: settings.pad[a.id] < 0 ? 'empty' : '',
            'aria-label': `${a.label}: ${name}. Change`,
            onclick: () => listen(b, 'pad', (_, button) => bindPad(a.id, button)),
          },
          name,
        );
        return el('div', { class: 'line' }, a.label, b);
      });
      return [
        cols(lines.slice(0, 8), [
          ...lines.slice(8),
          s.range('Steering sensitivity', 'padSteer', 0.5, 2),
          s.range('Stick dead zone', 'padDead', 0, 0.4),
        ]),
        el(
          'div',
          { class: 'buttons' },
          el(
            'button',
            {
              onclick: () => {
                resetPad();
                draw();
              },
            },
            'Restore gamepad defaults',
          ),
        ),
      ];
    },
  };

  const body = el('div', { class: 'tab-body' });
  const tabs = el('div', { class: 'tabs', role: 'tablist' });
  let at: Tab = tab ?? (device.touch ? 'touch' : 'picture');
  const draw = () => {
    body.replaceChildren(...pages[at]());
    for (const b of tabs.children)
      b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === at));
  };
  tabs.append(
    ...(Object.keys(TABS) as Tab[]).map((id) =>
      el(
        'button',
        {
          role: 'tab',
          'data-tab': id,
          onclick: () => {
            stop();
            at = tab = id;
            draw();
          },
        },
        TABS[id],
      ),
    ),
  );
  draw();
  menu.show(
    'sheet',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Settings'),
      tabs,
      body,
      el(
        'div',
        { class: 'actions' },
        el(
          'button',
          {
            class: 'go',
            'data-first': true,
            onclick: () => {
              stop();
              back();
            },
          },
          'Back',
        ),
      ),
    ),
  );
}
