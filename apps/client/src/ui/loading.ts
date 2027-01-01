import { settings, keyName } from '../settings';
import { portal } from '../portal';
import { device } from '../device';

const box = document.getElementById('load')!;
const at = (c: string) => box.querySelector<HTMLElement>(c)!;

const tips = () => {
  const k = settings.keys;
  const key = (a: keyof typeof k) => keyName(k[a]);
  return [
    'Amber edges mean this surface is ending. Another one runs beside it.',
    'Low gravity is faster on straights. High gravity grips in corners.',
    'Sit close behind another craft and the calm air pulls you along.',
    'The outer ring of the dial is energy. One shift uses about a quarter.',
    'Every random map has a number. Give it to a friend to race the same one.',
    ...(device.touch
      ? ['Tap ↺ to go back to the last gate.']
      : [
          `Hold ${key('low')} over a gap to float further.`,
          `Changed your mind? ${key('reset')} calls off a shift halfway.`,
        ]),
  ];
};
let shown = performance.now();

/** The page with the game's name that covers the screen while something is being built. */
export const loading = {
  show(title = '') {
    portal.loading(true);
    const t = tips();
    at('.for').textContent = title;
    at('.tip').textContent = t[Math.floor(Math.random() * t.length)];
    box.hidden = false;
    box.classList.remove('off');
    shown = performance.now();
    this.step(0, '');
  },
  step(part: number, text: string) {
    at('.bar i').style.transform = `scaleX(${part})`;
    at('.what').textContent = text;
  },
  /** Lets the browser draw before the next long job. Hidden pages never draw, so do not wait for them. */
  paint: () =>
    new Promise<void>((ok) => {
      requestAnimationFrame(() => setTimeout(ok));
      setTimeout(ok, 150);
    }),
  /** Long enough to be read rather than to flicker. */
  async settle(ms: number) {
    const left = ms - (performance.now() - shown);
    if (left > 0) await new Promise((ok) => setTimeout(ok, left));
  },
  hide() {
    portal.loading(false);
    box.classList.add('off');
    setTimeout(() => box.classList.contains('off') && (box.hidden = true), 350);
  },
  fail(text: string) {
    portal.loading(false);
    box.hidden = false;
    box.classList.remove('off');
    at('.bar').hidden = true;
    at('.what').textContent = text;
  },
};
