import { ALL_STAGES, goalText, hasStar, STAGES, totalStars, type Chapter, type Stage } from '@gz/game-core';
import { getTrack, type TrackId } from '@gz/tracks';
import { stars } from '../settings';
import { backdrop } from '../rendering/palette';
import { el } from './dom';
import { starIcon, starRow } from './icons';
import { outline, type Menu } from './menu';

const won = (s: Stage) => s.goals.map((_, i) => hasStar(stars, s.id, i));
const KIND = { race: 'Race', trial: 'Time trial', rush: 'Checkpoint' };
export const stageName = (s: Stage) => `Stage ${s.id}`;
const laps = (s: Stage) => `${KIND[s.mode]}, ${s.laps} ${s.laps === 1 ? 'lap' : 'laps'}`;
const open = (c: Chapter) => totalStars(stars) >= c.need;

/** The stage after this one, if its chapter is open. */
export function nextStage(s: Stage): Stage | null {
  const next = ALL_STAGES[ALL_STAGES.indexOf(s) + 1];
  return next && open(STAGES.find((c) => c.stages.includes(next))!) ? next : null;
}

/** Every stage in its chapter, with the stars won. */
export function stagesScreen(menu: Menu, go: (s: Stage) => void, back: () => void, at?: Stage) {
  const all = totalStars(stars);
  // Starts on the first stage that has never been finished.
  const first = at ?? ALL_STAGES.find((s) => !stars[s.id]) ?? ALL_STAGES[0];
  menu.show(
    'sheet',
    el(
      'div',
      { class: 'panel stages' },
      el(
        'header',
        {},
        el('h2', {}, 'Stages'),
        el(
          'p',
          { class: 'total' },
          starIcon() as unknown as HTMLElement,
          `${all} of ${ALL_STAGES.length * 3}`,
        ),
        el('button', { onclick: back }, 'Back'),
      ),
      ...STAGES.map((c, n) => {
        const ready = open(c);
        return el(
          'section',
          {},
          el(
            'h3',
            {},
            `${n + 1}. ${c.name}`,
            !ready && el('small', {}, `Opens with ${c.need} stars, ${c.need - all} to go`),
          ),
          el(
            'div',
            { class: 'stage-row' },
            ...c.stages.map((s) =>
              el(
                'button',
                {
                  class: 'stage',
                  style: backdrop(s.track),
                  disabled: !ready,
                  'data-first': ready && s === first,
                  onclick: () => brief(menu, s, go, () => stagesScreen(menu, go, back, s)),
                },
                el('b', {}, s.id),
                el('span', {}, getTrack(s.track as TrackId).name),
                el('small', {}, laps(s)),
                starRow(won(s)),
              ),
            ),
          ),
        );
      }),
    ),
  );
  menu.reveal();
}

/** What a stage asks for, before it starts. */
function brief(menu: Menu, s: Stage, go: (s: Stage) => void, back: () => void) {
  const t = getTrack(s.track as TrackId);
  menu.show(
    'sheet small',
    el(
      'div',
      { class: 'panel' },
      el(
        'div',
        { class: 'hero', style: backdrop(s.track) },
        outline(s.track as TrackId),
        el('div', {}, el('small', {}, stageName(s)), el('h2', {}, t.name)),
      ),
      el('p', { class: 'note' }, `${laps(s)}. ${t.blurb}`),
      goalList(s, won(s)),
      el(
        'div',
        { class: 'actions' },
        el('button', { class: 'go', 'data-first': true, onclick: () => go(s) }, 'Start stage'),
        el('button', { onclick: back }, 'Back'),
      ),
    ),
  );
}

export const goalList = (s: Stage, have: boolean[]) =>
  el(
    'ul',
    { class: 'goals' },
    ...s.goals.map((g, i) =>
      el(
        'li',
        { class: have[i] ? 'won' : '' },
        starIcon(have[i]) as unknown as HTMLElement,
        goalText(g),
        have[i] && el('span', { class: 'sr' }, ', won'),
      ),
    ),
  );
