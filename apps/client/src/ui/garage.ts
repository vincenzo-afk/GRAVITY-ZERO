import { PATTERNS, SETUPS, VEHICLES, WINGS, type Setup, type Wing } from '@gz/config';
import { saveSettings, settings } from '../settings';
import { el } from './dom';
import type { Menu } from './menu';

const PAINTS: [string, number][] = [
  ['Cyan', 0x2fc4e8],
  ['Blue', 0x2f5fd0],
  ['Violet', 0x8a5fe0],
  ['Pink', 0xf06ab0],
  ['Red', 0xd8392f],
  ['Orange', 0xf08a2c],
  ['Yellow', 0xf2cf3a],
  ['Green', 0x4fb857],
  ['Teal', 0x1f8f86],
  ['White', 0xe6eaed],
  ['Silver', 0x8d979f],
  ['Black', 0x1d2126],
  ['Lime', 0xa8e02f],
  ['Gold', 0xc9962e],
  ['Magenta', 0xd42fb8],
  ['Navy', 0x1c2f66],
];
const FLAMES: [string, number][] = [
  ['Blue', 0xffffff],
  ['Violet', 0xd080ff],
  ['Pink', 0xff70a0],
  ['Green', 0x90ff70],
  ['Gold', 0xffc040],
  ['Red', 0xff5040],
  ['Aqua', 0x50ffe0],
];
const TRAILS: [string, number][] = [
  ['Same as the paint', 0xffffff],
  ['Cyan', 0x45cfee],
  ['Violet', 0x9a6bff],
  ['Pink', 0xff5ab0],
  ['Red', 0xff4a3a],
  ['Gold', 0xffb340],
  ['Green', 0x5dff90],
];
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Paint, parts and setup for the chosen craft, shown live on the craft behind the menu. */
export function garage(menu: Menu, changed: () => void, back: () => void) {
  const s = settings.style;
  const apply = () => {
    saveSettings();
    changed();
  };
  const swatches = (
    legend: string,
    name: string,
    list: [string, number][],
    key: 'paint' | 'trim' | 'flame' | 'trail',
  ) =>
    menu.radios(
      name,
      legend,
      list.map(([label, c]) => ({
        id: String(c),
        // The blue flame is the exhaust's own colour, left untinted.
        body: [
          el('i', {
            class: 'swatch',
            style: `--c:${c !== 0xffffff ? hex(c) : key === 'flame' ? '#6fb4ff' : hex(s.paint)}`,
          }),
          el('span', { class: 'sr' }, label),
        ],
      })),
      String(s[key]),
      (v) => {
        s[key] = +v;
        apply();
      },
      'swatches',
    );
  /** Any colour at all, for those the ready-made ones do not suit. */
  const own = (label: string, key: 'paint' | 'trim' | 'trail') =>
    el(
      'label',
      { class: 'line' },
      label,
      el('input', {
        type: 'color',
        value: hex(key === 'trail' && s.trail === 0xffffff ? s.paint : s[key]),
        onchange: (e: Event) => {
          s[key] = parseInt((e.target as HTMLInputElement).value.slice(1), 16);
          apply();
        },
      }),
    );
  const words = <T extends string>(
    legend: string,
    name: string,
    list: readonly (readonly [T, string])[],
    value: T,
    set: (v: T) => void,
  ) =>
    menu.radios(
      name,
      legend,
      list.map(([id, label]) => ({ id, body: [el('b', {}, label)] })),
      value,
      (v) => {
        set(v);
        apply();
      },
      'three',
    );
  menu.show(
    'home',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Garage'),
      words(
        'Craft',
        'g-craft',
        VEHICLES.map((v) => [v.id, v.name] as const),
        settings.vehicle,
        (v) => (menu.choice.vehicle = settings.vehicle = v),
      ),
      swatches('Paint', 'g-paint', PAINTS, 'paint'),
      own('Paint of your own', 'paint'),
      swatches('Second colour', 'g-trim', PAINTS, 'trim'),
      own('Second colour of your own', 'trim'),
      words(
        'Pattern',
        'g-pattern',
        PATTERNS.map((p, i) => [String(i), p] as const),
        String(s.pattern),
        (v) => (s.pattern = +v),
      ),
      swatches('Exhaust', 'g-flame', FLAMES, 'flame'),
      swatches('Ribbon behind', 'g-trail', TRAILS, 'trail'),
      own('Ribbon of your own', 'trail'),
      words<Wing>(
        'Rear wing',
        'g-wing',
        WINGS.map((w) => [w, { none: 'None', low: 'Low', high: 'High' }[w]] as const),
        s.wing,
        (v) => (s.wing = v),
      ),
      words<Setup>(
        'Setup',
        'g-setup',
        SETUPS.map((w) => [w, { grip: 'More grip', balanced: 'Balanced', speed: 'More speed' }[w]] as const),
        s.setup,
        (v) => (s.setup = v),
      ),
      el(
        'label',
        { class: 'line' },
        'Race number',
        el('input', {
          class: 'field',
          type: 'number',
          inputmode: 'numeric',
          min: 0,
          max: 99,
          value: s.number,
          onchange: (e: Event) => {
            const input = e.target as HTMLInputElement;
            s.number = Math.min(99, Math.max(0, Math.round(+input.value) || 0));
            input.value = String(s.number);
            apply();
          },
        }),
      ),
      el(
        'div',
        { class: 'actions' },
        el('button', { class: 'go', 'data-first': true, onclick: back }, 'Done'),
      ),
    ),
  );
}
