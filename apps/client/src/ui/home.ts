import { VEHICLES } from '@gz/config';
import {
  ALL_STAGES,
  CUP_RACES,
  formatTime,
  lapsFor,
  medalFor,
  totalStars,
  type RaceLength,
} from '@gz/game-core';
import type { Difficulty } from '@gz/physics';
import { getTrack, MAX_SEED, randomId, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { gpu } from '../device';
import { multiplayer, worldwide } from '../net';
import { backdrop } from '../rendering/palette';
import { getCup, getRecords, saveCup, saveSettings, settings, stars } from '../settings';
import { inviteTo, linksOut, REPO, share } from '../share';
import { goal, medal, recordsScreen } from './career';
import { el, logo } from './dom';
import { githubIcon, starIcon } from './icons';
import { MODES, outline, type Menu, type MenuHooks, type Mode } from './menu';

/** The first menu: what to play, and everything that is not playing. */
export function homeScreen(menu: Menu, hooks: MenuHooks) {
  const cup = getCup();
  const text = Object.fromEntries(MODES.map((m) => [m.id, m.text])) as Record<Mode, string>;
  const back = () => menu.main();
  const item = (name: string, about: string, go: () => void, first = false) =>
    el('button', { 'data-first': first, onclick: go }, el('b', {}, name), el('small', {}, about));
  const mode = (id: Mode, name: string) => item(name, text[id], () => setupScreen(menu, hooks, id));
  const icon = (i: SVGElement) => i as unknown as HTMLElement;
  menu.show(
    'front',
    el(
      'div',
      { class: 'front-page' },
      logo('h1'),
      el(
        'nav',
        { class: 'modes' },
        multiplayer &&
          item('Play online', 'Race whoever is playing right now.', () => hooks.onPlayOnline(), true),
        item('Race', text.race, () => setupScreen(menu, hooks, 'race'), !multiplayer),
        item(
          'Stages',
          `${ALL_STAGES.length} challenges. ${totalStars(stars)} of ${ALL_STAGES.length * 3} stars won.`,
          () => hooks.onStages(),
        ),
        item('Zero Cup', cup ? `Race ${cup.done + 1} of ${CUP_RACES} is next.` : text.cup, () =>
          setupScreen(menu, hooks, 'cup'),
        ),
        mode('trial', 'Time trial'),
        mode('rush', 'Checkpoint'),
        mode('practice', 'Practice'),
        multiplayer &&
          item(
            'Private race',
            worldwide ? 'Race your friends with a code.' : 'Race people on your network with a code.',
            () => hooks.onOnline(),
          ),
      ),
      el(
        'div',
        { class: 'extras' },
        gpu.software &&
          settings.resolution !== 'auto' &&
          el(
            'p',
            { class: 'slow' },
            'The resolution is fixed. This PC draws without its graphics card, so Automatic runs much faster.',
            el(
              'button',
              {
                onclick: () => {
                  settings.resolution = 'auto';
                  saveSettings();
                  hooks.onSettings();
                  back();
                },
              },
              'Run faster',
            ),
          ),
        el('button', { onclick: () => hooks.onGarage() }, 'Garage'),
        el('button', { onclick: () => recordsScreen(menu, back) }, 'Records'),
        el('button', { onclick: () => menu.help(back) }, 'How to drive'),
        el('button', { onclick: () => menu.settings(back) }, 'Settings'),
      ),
    ),
    ...(linksOut
      ? [
          el(
            'div',
            { class: 'corner' },
            el(
              'button',
              {
                onclick: (e: Event) => {
                  const { name } = getTrack(menu.choice.track);
                  void share(
                    `Race me on ${name} in GRAVITY ZERO`,
                    inviteTo(menu.choice.track),
                    e.currentTarget as HTMLElement,
                  );
                },
              },
              'Invite a friend',
            ),
            el(
              'a',
              { class: 'button star-us', href: REPO, target: '_blank', rel: 'noopener' },
              icon(githubIcon()),
              'Star on GitHub',
              icon(starIcon()),
            ),
          ),
        ]
      : []),
  );
}

/** Track, craft and rivals for one mode, over the track itself. */
export function setupScreen(menu: Menu, hooks: MenuHooks, mode: Mode) {
  const c = menu.choice;
  c.mode = mode;
  const cup = mode === 'cup' ? getCup() : null;
  const again = () => setupScreen(menu, hooks, mode);
  /** Building a place takes a moment, so wait until the player settles on one. */
  let wait = 0;
  const visit = (id: TrackId) => {
    c.track = id;
    describe();
    clearTimeout(wait);
    wait = window.setTimeout(() => about.isConnected && hooks.onTrack(), 350);
  };
  const begin = () => {
    clearTimeout(wait);
    hooks.onStart();
  };

  const about = el('div', { class: 'about' });
  const describe = () => {
    const t = getTrack(c.track);
    const lap = getRecords(c.track).lap;
    about.replaceChildren(
      el('h2', {}, mode === 'cup' ? 'Zero Cup' : t.name),
      ...(mode === 'cup'
        ? [el('p', {}, MODES.find((m) => m.id === 'cup')!.text)]
        : [
            el('p', {}, t.blurb),
            el(
              'p',
              { class: 'note' },
              lap ? `Best lap ${formatTime(lap)}. ${goal(c.track, lap)}.` : `${goal(c.track)}.`,
            ),
            ...(seedOf(c.track) === null ? [] : [roller()]),
          ]),
    );
    for (const o of lengths.querySelectorAll('small')) o.textContent = lapText(o.dataset.for as RaceLength);
  };
  /** Roll a new map, or type the number of one a friend has raced. */
  const roller = () => {
    const offer = (id: TrackId) => {
      menu.useRandom(id);
      hooks.onTrack();
      again();
    };
    return el(
      'div',
      { class: 'roller' },
      el('button', { onclick: () => offer(randomId()) }, 'New random map'),
      el(
        'label',
        {},
        'Map number',
        el('input', {
          class: 'field',
          type: 'number',
          inputmode: 'numeric',
          min: 0,
          max: MAX_SEED,
          value: seedOf(menu.rolled),
          onchange: (e: Event) => {
            const n = Math.round(+(e.target as HTMLInputElement).value);
            if (n >= 0 && n <= MAX_SEED) offer(randomId(n));
          },
        }),
      ),
    );
  };

  const tracks = menu.radios(
    'track',
    'Track',
    [...TRACK_IDS, menu.rolled].map((id) => {
      const t = getTrack(id);
      const best = medalFor(t.length, getRecords(id).lap);
      const random = seedOf(id) !== null;
      return {
        id,
        body: [
          outline(id),
          el('b', {}, random ? 'Random map' : t.name),
          el('small', {}, random ? t.name : `${t.difficulty}, ${(t.length / 1000).toFixed(1)} km`),
          ...(best ? [medal(best)] : []),
        ],
        style: backdrop(id),
      };
    }),
    c.track,
    visit,
    'cards',
  );
  const lapText = (l: RaceLength) =>
    mode === 'cup' ? (l === 'full' ? '5 min' : '3 laps') : `${lapsFor(getTrack(c.track).length, l)} laps`;
  const word = (b: string, small?: string, key?: string) => [
    el('b', {}, b),
    ...(small === undefined ? [] : [el('small', { 'data-for': key }, small)]),
  ];
  const lengths = menu.radios<RaceLength>(
    'length',
    'Length',
    [
      { id: 'full', body: word('Full', lapText('full'), 'full') },
      { id: 'sprint', body: word('Sprint', lapText('sprint'), 'sprint') },
    ],
    settings.raceLength,
    (v) => {
      settings.raceLength = v;
      saveSettings();
    },
    'row',
  );
  const racing = mode === 'race' || mode === 'cup';
  const stat = (label: string, v: number) =>
    el('span', { class: 'stat' }, label, el('i', { style: `--v:${v.toFixed(2)}` }));
  menu.show(
    'setup',
    el(
      'header',
      {},
      el('button', { onclick: () => menu.main() }, 'Back'),
      el('h1', {}, MODES.find((m) => m.id === mode)!.name),
      el('p', {}, mode === 'cup' ? '' : MODES.find((m) => m.id === mode)!.text),
    ),
    about,
    ...(mode === 'cup' ? [] : [tracks]),
    el(
      'div',
      { class: 'controls' },
      menu.radios(
        'craft',
        'Craft',
        VEHICLES.map((v) => ({
          id: v.id,
          body: [
            el('b', {}, v.name),
            stat('Speed', (v.maxSpeed - 62) / 16),
            stat('Handling', (v.grip - 4.4) / 3.2),
            stat('Gravity', (v.gravityTransition - 0.6) / 0.75),
          ],
        })),
        c.vehicle,
        (v) => {
          c.vehicle = settings.vehicle = v;
          saveSettings();
          hooks.onTrack();
        },
        'row craft',
      ),
      ...(racing
        ? [
            menu.radios<Difficulty>(
              'diff',
              'Rivals',
              [
                { id: 'beginner', body: word('Cautious') },
                { id: 'intermediate', body: word('Quick') },
                { id: 'advanced', body: word('Ruthless') },
              ],
              c.difficulty,
              (v) => (c.difficulty = v),
              'row',
            ),
            lengths,
          ]
        : []),
    ),
    el(
      'div',
      { class: 'launch' },
      cup &&
        el(
          'button',
          {
            onclick: () => {
              saveCup(null);
              again();
            },
          },
          'Start the cup over',
        ),
      el(
        'button',
        { class: 'go', 'data-first': true, onclick: begin },
        {
          race: 'Start race',
          cup: cup ? `Continue, race ${cup.done + 1} of ${CUP_RACES}` : 'Start the cup',
          trial: 'Start time trial',
          rush: 'Start checkpoint run',
          practice: 'Start practice',
        }[mode],
      ),
    ),
  );
  describe();
  menu.reveal();
}
