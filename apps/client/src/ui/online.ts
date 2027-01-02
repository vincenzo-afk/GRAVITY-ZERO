import { VEHICLES } from '@gz/config';
import type { Level } from '@gz/game-core';
import { getTrack, randomId, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { worldwide, type Online } from '../net';
import { saveSettings, settings } from '../settings';
import { inviteToRoom, linksOut, share } from '../share';
import { el } from './dom';
import type { Menu } from './menu';

/** Name, then start a race or join one. `connect` takes a code, or '' for a new race. */
export function joinScreen(
  menu: Menu,
  code: string,
  problem: string,
  connect: (code: string, pool?: boolean) => void,
  back: () => void,
) {
  const name = el('input', {
    class: 'field wide',
    maxlength: 16,
    value: settings.name,
    placeholder: 'Pilot',
    autocomplete: 'nickname',
  });
  const room = el('input', {
    class: 'field code',
    maxlength: 4,
    value: code,
    placeholder: 'ABCD',
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
  });
  const go = (c: string, pool = false) => {
    settings.name = name.value.trim();
    saveSettings();
    connect(c, pool);
  };
  const join = (e: Event) => {
    e.preventDefault();
    const c = room.value.trim().toUpperCase();
    if (c.length === 4) go(c);
    else room.focus();
  };
  menu.show(
    'sheet small',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Race people'),
      problem && el('p', { class: 'warn', role: 'alert' }, problem),
      el('label', { class: 'line' }, 'Your name', name),
      el('button', { class: 'go', 'data-first': !code, onclick: () => go('', true) }, 'Play online'),
      el(
        'p',
        { class: 'note' },
        'Races you against whoever is playing. Computer drivers fill the empty places.',
      ),
      el('button', { onclick: () => go('') }, 'Start a private race'),
      el(
        'form',
        { class: 'line', onsubmit: join },
        el('label', {}, 'Join with a code ', room),
        el('button', { type: 'submit', 'data-first': !!code }, 'Join'),
      ),
      el('button', { onclick: back }, 'Back'),
    ),
  );
}

const roster = (net: Online) => {
  const room = net.room!;
  return el(
    'table',
    {},
    el(
      'tbody',
      {},
      ...room.players.map((p) =>
        el(
          'tr',
          { class: p.id === net.id ? 'me' : '' },
          el(
            'td',
            {},
            el('i', { class: 'swatch', style: `--c:#${p.style.paint.toString(16).padStart(6, '0')}` }),
          ),
          el('td', {}, p.name, p.id === room.host && !room.open ? ' (host)' : ''),
          el('td', {}, VEHICLES.find((v) => v.id === p.vehicle)?.name ?? ''),
        ),
      ),
    ),
  );
};

/** While the race server is being reached. */
export const searchScreen = (menu: Menu, leave: () => void) =>
  menu.show(
    'sheet small',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Looking for players'),
      el('p', { class: 'search' }, '…'),
      el('p', { class: 'note' }, 'Connecting.'),
      el('div', { class: 'actions' }, el('button', { 'data-first': true, onclick: leave }, 'Cancel')),
    ),
  );

/** Matchmaking: who has been found, and how long it goes on looking. It runs by itself. */
export function poolScreen(menu: Menu, net: Online, leave: () => void) {
  const room = net.room!;
  const clock = el('b', {});
  const others = room.players.length - 1;
  const ready = (room.ready ?? []).includes(net.id);
  menu.show(
    'sheet small',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, others ? `Found ${others} ${others > 1 ? 'players' : 'player'}` : 'Looking for players'),
      el('p', { class: 'search' }, clock),
      el('p', {}, `Next track: ${getTrack(room.track as TrackId).name}`),
      room.online > 1 && el('p', { class: 'note' }, `${room.online} people online now.`),
      roster(net),
      el(
        'p',
        { class: 'note' },
        others
          ? 'Computer drivers fill the empty places. Others can still join for three minutes after the start.'
          : 'Start now and anyone who arrives in the first three minutes still joins you.',
      ),
      worldwide &&
        linksOut &&
        el(
          'button',
          {
            onclick: (e: Event) =>
              void share('Race me in GRAVITY ZERO', inviteToRoom(room.code), e.currentTarget as HTMLElement),
          },
          'Invite a friend',
        ),
      el(
        'div',
        { class: 'actions' },
        el(
          'button',
          {
            class: 'go',
            'data-first': !ready,
            disabled: ready,
            onclick: () => net.send({ t: 'ready' }),
          },
          ready ? 'Waiting for the others' : 'Start now',
        ),
        el('button', { 'data-first': ready, onclick: leave }, 'Cancel'),
      ),
    ),
  );
  const count = () => {
    // Until the room is ready the server has not set a time yet.
    clock.textContent = room.next ? String(Math.max(0, Math.ceil((room.next - net.now) / 1000))) : '…';
    if (clock.isConnected) setTimeout(count, 250);
  };
  count();
}

/** Who is here, and what will be raced. The first player decides; the others watch it change. */
export function lobbyScreen(menu: Menu, net: Online, leave: () => void, customise: () => void) {
  const room = net.room!;
  const hosting = net.hosting;
  const pick = (p: Partial<{ track: string; difficulty: Level; bots: boolean }>) =>
    net.send({ t: 'pick', track: room.track, difficulty: room.difficulty, bots: room.bots, ...p });
  const random = seedOf(room.track) !== null;
  const option = (value: string, label: string, on: boolean) => el('option', { value, selected: on }, label);
  const choose = (label: string, onchange: (v: string) => void, ...options: (HTMLElement | false)[]) =>
    el(
      'label',
      { class: 'line' },
      label,
      el(
        'select',
        { disabled: !hosting, onchange: (e: Event) => onchange((e.target as HTMLSelectElement).value) },
        ...options,
      ),
    );
  const invite = worldwide
    ? []
    : net.links.length
      ? net.links
      : /^(localhost|127\.|\[::1\])/.test(location.host)
        ? []
        : [location.origin];
  menu.show(
    'sheet small',
    el(
      'div',
      { class: 'panel' },
      el('h2', {}, 'Race ', el('span', { class: 'code' }, room.code)),
      worldwide
        ? el('p', { class: 'note' }, `Friends anywhere choose Private race and type ${room.code}.`)
        : invite.length
          ? el(
              'p',
              { class: 'note' },
              'Friends on the same network open ',
              ...invite.flatMap((l, i) => [i ? ' or ' : '', el('b', {}, `${l}/?room=${room.code}`)]),
              '.',
            )
          : el(
              'p',
              { class: 'note' },
              'Only this computer can join. Start the game with “pnpm play” to let others in.',
            ),
      (worldwide ? linksOut : invite.length > 0) &&
        el(
          'button',
          {
            onclick: (e: Event) =>
              void share(
                'Race me in GRAVITY ZERO',
                worldwide ? inviteToRoom(room.code) : `${invite[0]}/?room=${room.code}`,
                e.currentTarget as HTMLElement,
              ),
          },
          'Copy invite link',
        ),
      roster(net),
      choose(
        'Track',
        (v) => pick({ track: v === 'random' ? randomId() : v }),
        ...TRACK_IDS.map((id) => option(id, getTrack(id).name, room.track === id)),
        random && hosting && option(room.track, `Random map ${seedOf(room.track)}`, true),
        option(
          random && !hosting ? room.track : 'random',
          random && !hosting ? `Random map ${seedOf(room.track)}` : 'New random map',
          random && !hosting,
        ),
      ),
      choose(
        'Empty places',
        (v) => pick({ bots: v === 'bots' }),
        option('bots', 'Computer drivers', room.bots),
        option('none', 'Leave empty', !room.bots),
      ),
      room.bots &&
        choose(
          'Computer drivers',
          (v) => pick({ difficulty: v as Level }),
          option('beginner', 'Cautious', room.difficulty === 'beginner'),
          option('intermediate', 'Quick', room.difficulty === 'intermediate'),
          option('advanced', 'Ruthless', room.difficulty === 'advanced'),
        ),
      room.running &&
        el(
          'p',
          { class: 'note' },
          hosting
            ? 'Some players are still racing. A new start ends their race.'
            : 'A race is under way. You join the next one.',
        ),
      el(
        'div',
        { class: 'actions' },
        hosting
          ? el(
              'button',
              { class: 'go', 'data-first': true, onclick: () => net.send({ t: 'start' }) },
              'Start race',
            )
          : el('p', { class: 'note' }, 'Waiting for the host to start.'),
        el('button', { onclick: customise }, 'Garage'),
        el('button', { onclick: leave }, 'Leave'),
      ),
    ),
  );
}
export const trackOf = (net: Online) => net.room!.track as TrackId;
