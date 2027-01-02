import { CONTROLS, mirror, type ControlId } from '../input/layout';
import type { TouchPad } from '../input/touch';
import { saveTouch, touch } from '../settings';
import { defaultLayout } from '../input/layout';
import { el } from './dom';
import type { Menu } from './menu';

/** Drag, resize and hide the on-screen controls, right where they will be used. */
export function arrange(menu: Menu, pad: TouchPad, back: () => void) {
  let id: ControlId | null = null;
  const text = el('p', {}, 'Drag any control to where your thumb is. Tap one to resize or hide it.');
  const size = el('input', {
    type: 'range',
    min: 0.6,
    max: 2,
    step: 0.05,
    'aria-label': 'Size',
    oninput: () => {
      if (!id) return;
      touch.layout[id].k = +size.value;
      pad.apply();
      saveTouch();
    },
  });
  const hide = el('button', {
    onclick: () => {
      if (!id) return;
      touch.layout[id].off = !touch.layout[id].off;
      changed();
    },
  });
  const tools = el('div', { class: 'slots', hidden: true }, size, hide);
  const draw = () => {
    tools.hidden = !id;
    pad.pick(id);
    if (!id) return;
    const spot = touch.layout[id];
    text.textContent = `${CONTROLS[id].label}${spot.off ? ', hidden' : ''}`;
    size.value = String(spot.k);
    hide.textContent = spot.off ? 'Show' : 'Hide';
    // A race needs a way out and a way to steer.
    hide.hidden = id === 'pause' || id === 'steer';
  };
  const changed = () => {
    pad.apply();
    saveTouch();
    draw();
  };
  const set = (layout: typeof touch.layout) => {
    touch.layout = layout;
    changed();
  };
  pad.edit(true);
  pad.onPick = (v) => {
    id = v;
    draw();
  };
  menu.show(
    'editor',
    el(
      'div',
      { class: 'bar' },
      text,
      tools,
      el('button', { onclick: () => set(mirror(touch.layout)) }, 'Swap hands'),
      el('button', { onclick: () => set(defaultLayout()) }, 'Reset'),
      el(
        'button',
        {
          class: 'go',
          'data-first': true,
          onclick: () => {
            pad.edit(false);
            back();
          },
        },
        'Done',
      ),
    ),
  );
}
