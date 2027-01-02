import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultStyle, sanitizeStyle, SETUPS, tuned, VEHICLES } from '@gz/config';
import {
  cleanName,
  cleanState,
  Lobby,
  POOL_TRACKS,
  STATE_SIZE,
  type RoomInfo,
  type ToClient,
} from '@gz/game-core';
import { TRACK_IDS } from '@gz/tracks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { welcome } from '../server/origins';
import { attachRaces } from '../server/socket';

const join = (room = '', name = 'A') => ({ t: 'join', room, name, vehicle: 'comet', style: defaultStyle() });
const state = Array<number>(STATE_SIZE).fill(1);

describe('cleaning what strangers send', () => {
  it('knows every track there is', () => {
    expect([...POOL_TRACKS].sort()).toEqual([...TRACK_IDS].sort());
  });
  it('makes any style legal', () => {
    expect(sanitizeStyle({ paint: -1, pattern: 99, wing: 'x', number: 4.5, setup: null })).toEqual(
      defaultStyle(),
    );
    expect(sanitizeStyle({ ...defaultStyle(), wing: 'high', number: 42 })).toMatchObject({
      wing: 'high',
      number: 42,
    });
  });
  it('keeps names short and plain, and states finite', () => {
    expect(cleanName('<b>Zoë</b>')).toBe('bZoëb');
    expect(cleanName('  ')).toBe('Pilot');
    expect(cleanName('x'.repeat(99))).toHaveLength(16);
    expect(cleanState(state)).toEqual(state);
    expect(cleanState([...state.slice(1), NaN])).toBeNull();
    expect(cleanState(state.slice(1))).toBeNull();
    expect(cleanState(state.map((v, i) => (i === 2 ? 1e9 : v)))).toBeNull();
  });
  it('makes setups a trade', () => {
    expect(SETUPS).toContain('balanced');
    const [grip, speed] = [tuned(VEHICLES[0], 'grip'), tuned(VEHICLES[0], 'speed')];
    expect(speed.maxSpeed).toBeGreaterThan(grip.maxSpeed);
    expect(speed.grip).toBeLessThan(grip.grip);
  });
});

describe('rooms', () => {
  const guest = (lobby: Lobby) => {
    const got: ToClient[] = [];
    const g = lobby.connect({ send: (m) => got.push(m), close: () => {} });
    const of = <T extends ToClient['t']>(t: T) =>
      got.filter((m): m is Extract<ToClient, { t: T }> => m.t === t);
    return { ...g, of, room: () => of('room').at(-1)!.room as RoomInfo };
  };
  const two = () => {
    const lobby = new Lobby(() => 1000);
    const a = guest(lobby);
    const b = guest(lobby);
    a.hear(join());
    b.hear(join(a.room().code.toLowerCase(), 'B'));
    return { lobby, a, b };
  };
  it('lets friends in by code and nobody in without one', () => {
    const { lobby, a } = two();
    expect(a.room().players.map((p) => p.name)).toEqual(['A', 'B']);
    const c = guest(lobby);
    c.hear(join('ZZZZ1'));
    expect(c.of('error')).toHaveLength(1);
    for (let i = 0; i < 4; i++) guest(lobby).hear(join(a.room().code));
    c.hear(join(a.room().code));
    expect(c.of('error')).toHaveLength(2);
  });
  it('tells players with the same name apart', () => {
    const lobby = new Lobby(() => 0);
    const a = guest(lobby);
    a.hear(join());
    guest(lobby).hear(join(a.room().code));
    expect(a.room().players.map((p) => p.name)).toEqual(['A', 'A 2']);
  });
  it('lets only the host choose and start, and fills the grid', () => {
    const { a, b } = two();
    b.hear({ t: 'pick', track: 'helix', difficulty: 'advanced', bots: false });
    b.hear({ t: 'start' });
    expect(a.room().track).toBe('meridian');
    expect(b.of('go')).toHaveLength(0);
    a.hear({ t: 'pick', track: 'random-16', difficulty: 'advanced', bots: true });
    a.hear({ t: 'pick', track: '../etc', difficulty: 'advanced', bots: true });
    a.hear({ t: 'start' });
    const go = b.of('go')[0];
    expect(go).toMatchObject({ track: 'random-16', at: 7000 });
    expect(go.grid.map((g) => g.owner)).toEqual([0, 0, 0, 0, a.id, b.id]);
  });
  it('lets players speak only for their own craft, and the pilot for bots', () => {
    const { lobby, a, b } = two();
    a.hear({ t: 'start' });
    b.hear({ t: 'state', c: [[0, state]] });
    b.hear({ t: 'state', c: [[4, state]] });
    b.hear({ t: 'done', i: 4, time: 1 });
    lobby.tick();
    expect(a.of('state')).toHaveLength(0);
    expect(a.of('done')).toHaveLength(0);
    b.hear({ t: 'state', c: [[5, state]] });
    a.hear({ t: 'state', c: [[0, state]] });
    lobby.tick();
    lobby.tick();
    expect(a.of('state').map((m) => m.c.map((c) => c[0]))).toEqual([[5]]);
    expect(b.of('state').map((m) => m.c.map((c) => c[0]))).toEqual([[0]]);
    // Finished craft still move, but finish only once.
    b.hear({ t: 'done', i: 5, time: 90 });
    b.hear({ t: 'done', i: 5, time: 10 });
    b.hear({ t: 'state', c: [[5, state]] });
    expect(a.of('done').map((m) => m.time)).toEqual([90]);
    lobby.tick();
    expect(a.of('state')).toHaveLength(2);
  });
  it('hands the bots on when the host goes back or leaves', () => {
    const { lobby, a, b } = two();
    a.hear({ t: 'start' });
    expect(b.room()).toMatchObject({ host: a.id, pilot: a.id, running: true });
    a.hear({ t: 'done', i: 4, time: 80 });
    a.hear({ t: 'back' });
    expect(b.room()).toMatchObject({ host: a.id, pilot: b.id });
    b.hear({ t: 'state', c: [[0, state]] });
    lobby.tick();
    // Nobody in the lobby needs to know.
    expect(a.of('state')).toHaveLength(0);
    a.leave();
    expect(b.room()).toMatchObject({ host: b.id, pilot: b.id });
    expect(b.of('gone').map((m) => m.i)).toEqual([4]);
    b.hear({ t: 'done', i: 5, time: 90 });
    expect(b.room().running).toBe(false);
    b.leave();
    expect(lobby.size).toBe(0);
  });
});

describe('the pool', () => {
  const setup = () => {
    let now = 1000;
    const lobby = new Lobby(() => now);
    const enter = (name: string) => {
      const got: ToClient[] = [];
      const g = lobby.connect({ send: (m) => got.push(m), close: () => {} });
      g.hear({ ...join('', name), pool: true });
      const of = <T extends ToClient['t']>(t: T) =>
        got.filter((m): m is Extract<ToClient, { t: T }> => m.t === t);
      return { ...g, of, room: () => of('room').at(-1)!.room };
    };
    const pass = (ms: number) => {
      for (const end = now + ms; now < end; now += 500) lobby.tick();
    };
    return { lobby, enter, pass };
  };
  it('looks for twenty seconds, then starts with whoever came and computer drivers', () => {
    const { enter, pass } = setup();
    const a = enter('A');
    pass(14_000);
    expect(a.of('go')).toHaveLength(0);
    const b = enter('B');
    expect(b.room().code).toBe(a.room().code);
    pass(7000);
    const grid = b.of('go')[0].grid;
    expect(grid.filter((g) => g.owner > 0).map((g) => g.name)).toEqual(['A', 'B']);
    expect(grid).toHaveLength(6);
  });
  it('races computer drivers only if nobody is there, and lets a newcomer take the place of one', () => {
    const { lobby, enter, pass } = setup();
    const a = enter('A');
    pass(21_000);
    expect(a.of('go')[0].grid.filter((g) => g.owner === 0)).toHaveLength(5);
    pass(60_000);
    const b = enter('B');
    const { seat } = b.of('go')[0];
    // Until the newcomer is ready, the computer keeps driving.
    a.hear({ t: 'state', c: [[seat!, state]] });
    lobby.tick();
    expect(b.of('state')).toHaveLength(1);
    b.hear({ t: 'take' });
    expect(a.of('swap')[0]).toEqual({ t: 'swap', i: seat, owner: b.id, name: 'B' });
    a.hear({ t: 'state', c: [[seat!, state]] });
    lobby.tick();
    expect(b.of('state')).toHaveLength(1);
    // Too late for anyone else: they get a race of their own instead of a long wait.
    pass(180_000);
    const c = enter('C');
    expect(c.room().code).not.toBe(a.room().code);
    pass(21_000);
    expect(c.of('go')).toHaveLength(1);
  });
  it('starts early only when everyone there agrees', () => {
    const { enter, pass } = setup();
    const a = enter('A');
    const b = enter('B');
    pass(1000);
    a.hear({ t: 'ready' });
    pass(2000);
    expect(b.of('go')).toHaveLength(0);
    expect(b.room()).toMatchObject({ ready: [a.id], online: 2 });
    b.hear({ t: 'ready' });
    pass(500);
    expect(b.of('go')).toHaveLength(1);
  });
  it('gives the last to arrive a moment, and does not wait once it is full', () => {
    const { enter, pass } = setup();
    const a = enter('A');
    pass(19_000);
    enter('B');
    pass(3000);
    expect(a.of('go')).toHaveLength(0);
    for (const n of 'CDEF') enter(n);
    pass(4000);
    expect(a.of('go')[0].grid.every((g) => g.owner > 0)).toBe(true);
  });
  it('prefers people who are still waiting to a race under way', () => {
    const { enter, pass } = setup();
    const a = enter('A');
    enter('B');
    pass(21_000);
    for (const n of 'CDEF') enter(n);
    const g = enter('G');
    expect(g.room().code).not.toBe(a.room().code);
    a.leave();
    expect(enter('H').room().code).toBe(g.room().code);
  });
  it('takes an invited friend into the race, or the next one if that is over', () => {
    const { lobby, enter, pass } = setup();
    const a = enter('A');
    pass(21_000);
    const invited = () => {
      const got: ToClient[] = [];
      lobby.connect({ send: (m) => got.push(m), close: () => {} }).hear(join(a.room().code, 'B'));
      return got;
    };
    expect(invited().some((m) => m.t === 'go' && m.seat !== undefined)).toBe(true);
    pass(200_000);
    const late = invited();
    expect(late.some((m) => m.t === 'room' && m.room.open && m.room.code !== a.room().code)).toBe(true);
  });
  it('fills races with people before opening new ones', () => {
    const { enter, pass } = setup();
    const six = Array.from({ length: 6 }, (_, i) => enter(`P${i}`));
    expect(new Set(six.map((p) => p.room().code)).size).toBe(1);
    const late = enter('P6');
    expect(late.room().code).not.toBe(six[0].room().code);
    pass(21_000);
    expect(six[0].of('go')[0].grid.every((g) => g.owner > 0)).toBe(true);
  });
  it('runs one race per match, and a new search finds people again', () => {
    const { lobby, enter, pass } = setup();
    const a = enter('A');
    const b = enter('B');
    pass(21_000);
    const first = a.room().code;
    a.hear({ t: 'done', i: 4, time: 80 });
    b.hear({ t: 'done', i: 5, time: 81 });
    pass(60_000);
    expect(a.of('go')).toHaveLength(1);
    a.hear({ ...join('', 'A'), pool: true });
    b.hear({ ...join('', 'B'), pool: true });
    expect(a.room().code).not.toBe(first);
    expect(b.room().code).toBe(a.room().code);
    expect(lobby.size).toBe(1);
    pass(21_000);
    expect(b.of('go')).toHaveLength(2);
  });
  it('ends a race without those who never finish', () => {
    const { enter, pass } = setup();
    const a = enter('A');
    enter('B');
    pass(21_000);
    a.hear({ t: 'start' });
    a.hear({ t: 'done', i: 4, time: 80 });
    expect(a.room().running).toBe(true);
    pass(45_000);
    expect(a.room().running).toBe(false);
  });
  it('passes on ready-made remarks only, and not too many', () => {
    const { enter, pass } = setup();
    const a = enter('A');
    const b = enter('B');
    pass(21_000);
    for (const n of [0, 1, 99, 'rude']) a.hear({ t: 'say', i: 4, n });
    b.hear({ t: 'say', i: 4, n: 2 });
    expect(b.of('say')).toEqual([{ t: 'say', i: 4, n: 0 }]);
    pass(2000);
    a.hear({ t: 'say', i: 4, n: 1 });
    expect(b.of('say')).toHaveLength(2);
  });
});

describe('who may connect', () => {
  it('lets in pages that carry the game, and no others', () => {
    for (const o of [
      undefined,
      'http://192.168.1.5:5200',
      'https://vincenzo-afk.github.io',
      'https://html-classic.itch.zone',
      'https://gamejolt.net',
    ])
      expect(welcome(o, '192.168.1.5:5200')).toBe(true);
    for (const o of ['https://example.com', 'https://notitch.zone', 'https://itch.zone.example.com', 'null'])
      expect(welcome(o, 'races.example')).toBe(false);
  });
});

describe('the socket', () => {
  let server: Server;
  let url: string;
  beforeAll(async () => {
    server = createServer();
    attachRaces(server);
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/race`;
  });
  afterAll(() => void server.close());
  const dial = async () => {
    const ws = new WebSocket(url);
    const got: ToClient[] = [];
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)) as ToClient);
    await new Promise((ok, no) => {
      ws.onopen = ok;
      ws.onerror = no;
    });
    const until = async <T extends ToClient['t']>(t: T) => {
      for (;;) {
        const m = got.find((g) => g.t === t);
        if (m) return m as Extract<ToClient, { t: T }>;
        await new Promise((ok) => setTimeout(ok, 5));
      }
    };
    return { ws, got, until, send: (m: unknown) => ws.send(JSON.stringify(m)) };
  };
  it('carries a race between two players', async () => {
    const a = await dial();
    a.send(join());
    const { room } = await a.until('room');
    const b = await dial();
    b.send(join(room.code, 'B'));
    await b.until('room');
    a.send({ t: 'start' });
    const go = await b.until('go');
    expect(go.grid).toHaveLength(6);
    a.send({ t: 'state', c: [[4, state]] });
    expect((await b.until('state')).c).toEqual([[4, state]]);
    a.ws.close();
    expect((await b.until('gone')).i).toBe(4);
    b.ws.close();
  });
  it('drops anyone who sends too much at once', async () => {
    const a = await dial();
    const shut = new Promise((ok) => (a.ws.onclose = ok));
    a.ws.onerror = () => {};
    a.ws.send('x'.repeat(5000));
    await shut;
    const b = await dial();
    b.send('nonsense');
    b.send({ t: 'ping', c: 5 });
    expect((await b.until('pong')).c).toBe(5);
    b.ws.close();
  });
});
