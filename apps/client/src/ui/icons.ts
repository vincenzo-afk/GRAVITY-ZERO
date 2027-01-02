import { el, svg } from './dom';

const GITHUB =
  'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z';
const STAR =
  'M8 .25a.75.75 0 0 1 .67.42l1.88 3.81 4.21.61a.75.75 0 0 1 .42 1.28l-3.05 2.97.72 4.19a.75.75 0 0 1-1.09.79L8 12.35l-3.77 1.98a.75.75 0 0 1-1.09-.79l.72-4.19L.82 6.37a.75.75 0 0 1 .42-1.28l4.21-.61L7.33.67A.75.75 0 0 1 8 .25Z';
const icon = (path: string, cls: string) =>
  svg('svg', { viewBox: '0 0 16 16', class: `icon ${cls}`, 'aria-hidden': 'true' }, svg('path', { d: path }));

export const githubIcon = () => icon(GITHUB, 'github');
export const starIcon = (won = true) => icon(STAR, won ? 'star won' : 'star');
/** Three stars, filled as far as they are won, with the count in words. */
export const starRow = (won: boolean[]) =>
  el(
    'span',
    { class: 'stars' },
    ...won.map((w) => starIcon(w) as unknown as HTMLElement),
    el('span', { class: 'sr' }, `${won.filter(Boolean).length} of ${won.length} stars`),
  );
