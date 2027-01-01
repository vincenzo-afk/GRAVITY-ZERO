import {
  AWARDS,
  CUP_RACES,
  cupTable,
  formatTime,
  medalFor,
  medalTime,
  nextMedal,
  type Cup,
  type Medal,
} from '@gz/game-core';
import { getTrack, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { multiplayer } from '../net';
import { career, getRecords, raced } from '../settings';
import { el } from './dom';
import type { Menu } from './menu';

const NAMES: Record<Medal, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };
/** A medal with its name, so that it never depends on telling colours apart. */
export const medal = (m: Medal | null) =>
  m ? el('span', { class: `medal ${m}` }, NAMES[m]) : el('span', { class: 'medal' }, 'None');
/** What a lap on this track has earned and what comes next, in words. */
export function goal(id: TrackId, lap?: number): string {
  const { length } = getTrack(id);
  const next = nextMedal(length, lap);
  return next ? `${NAMES[next]} medal: lap under ${formatTime(medalTime(next, length))}` : 'Gold medal won';
}

/** The awards that can be won in this build. */
const awards = AWARDS.filter((a) => multiplayer || a.id !== 'friends');

export function recordsScreen(menu: Menu, back: () => void) {
  const time = (t?: number) => el('td', {}, t ? formatTime(t) : 'None');
  const tracks = [...TRACK_IDS, ...raced()];
  const fact = (label: string, value: string | number) =>
    el('div', { class: 'line' }, label, el('b', {}, String(value)));
  menu.show(
    'sheet',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Records'),
      el(
        'div',
        { class: 'wide' },
        el(
          'table',
          { class: 'records' },
          el(
            'thead',
            {},
            el('tr', {}, ...['Track', 'Medal', 'Best lap', 'Race', 'Checkpoint'].map((h) => el('th', {}, h))),
          ),
          el(
            'tbody',
            {},
            ...tracks.map((id) => {
              const t = getTrack(id);
              const r = getRecords(id);
              const n = seedOf(id);
              return el(
                'tr',
                {},
                el(
                  'td',
                  {},
                  t.name,
                  n !== null && el('small', {}, `Random map ${n}`),
                  el('small', {}, goal(id, r.lap)),
                ),
                el('td', {}, medal(medalFor(t.length, r.lap))),
                time(r.lap),
                time(r.race),
                time(r.rush),
              );
            }),
          ),
        ),
      ),
      el(
        'div',
        { class: 'cols' },
        el(
          'section',
          {},
          el('h3', {}, 'Career'),
          fact('Races finished', career.races),
          fact('Wins', career.wins),
          fact('Podiums', career.podiums),
          fact('Cups won', career.cups),
          fact('Distance', `${(career.metres / 1000).toFixed(1)} km`),
          fact('Gravity shifts', career.shifts),
          fact('Falls', career.falls),
          fact('Top speed', `${Math.round(career.top * 3.6)} km/h`),
        ),
        el(
          'section',
          {},
          el(
            'h3',
            {},
            `Awards, ${awards.filter((a) => career.awards.includes(a.id)).length} of ${awards.length}`,
          ),
          el(
            'ul',
            { class: 'awards' },
            ...awards.map((a) => {
              const won = career.awards.includes(a.id);
              return el(
                'li',
                { class: won ? 'won' : '' },
                el('b', {}, a.name, won && el('span', { class: 'sr' }, ', won')),
                el('small', {}, a.text),
              );
            }),
          ),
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

/** Points so far, between cup races and at the end. */
export function cupScreen(menu: Menu, cup: Cup, order: string[], next: () => void, leave: () => void) {
  const table = cupTable(cup, order);
  const over = cup.done >= CUP_RACES;
  const place = table.findIndex(([n]) => n === 'You');
  menu.show(
    'sheet small',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, over ? (place ? `${table[0][0]} wins the cup` : 'You won the Zero Cup') : 'Zero Cup'),
      el(
        'p',
        { class: 'note' },
        over
          ? `You finished ${['1st', '2nd', '3rd', '4th', '5th', '6th'][place]} overall.`
          : `${cup.done} of ${CUP_RACES} races done. Next: ${getTrack(cup.tracks[cup.done] as TrackId).name}.`,
      ),
      el(
        'table',
        {},
        el(
          'tbody',
          {},
          ...table.map(([name, points], i) =>
            el(
              'tr',
              { class: name === 'You' ? 'me' : '' },
              el('td', {}, String(i + 1)),
              el('td', {}, name),
              el('td', {}, `${points} ${points === 1 ? 'point' : 'points'}`),
            ),
          ),
        ),
      ),
      el(
        'div',
        { class: 'actions' },
        el('button', { class: 'go', 'data-first': true, onclick: next }, over ? 'Done' : 'Next race'),
        !over && el('button', { onclick: leave }, 'Continue later'),
      ),
    ),
  );
}
