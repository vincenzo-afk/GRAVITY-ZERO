import { SAYINGS } from './banter';
import { sanitizeStyle, VEHICLES, type CraftStyle } from '@gz/config';

/** Everything that players say to each other, and the rules for a room. No sockets in here, so it can be tested. */
export const MAX_PLAYERS = 6;
/** Seconds between the host's start and the lights, for everyone to load. */
export const LEAD = 6;
/** Matchmaking: how long it looks for other players, in ms, before computer drivers fill the empty places. */
export const POOL_WAIT = 20_000;
/** Whoever arrives at the last moment still gets this long to see who is there. */
const LAST_CALL = 5_000;
/** A full race has nobody left to wait for. */
const FULL_WAIT = 3_000;
/** Until this long after the lights, a newcomer takes over a computer driver's craft and races people at once. */
export const DROP_IN = 180_000;
/** A pool race ends this long after its first player is home, and in any case after the limit. */
const STRAGGLERS = 40_000;
const LIMIT = 360_000;
/** Numbers in one craft's state message. */
export const STATE_SIZE = 22;
const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type Level = (typeof LEVELS)[number];

export interface Player {
  id: number;
  name: string;
  vehicle: string;
  style: CraftStyle;
}
/** One place on the grid. Bots have owner 0 and are driven by whoever hosts. */
export interface Place extends Omit<Player, 'id'> {
  owner: number;
}
export interface RoomInfo {
  code: string;
  host: number;
  /** Who drives the bots: the first player still on the track. */
  pilot: number;
  players: Player[];
  track: string;
  difficulty: Level;
  bots: boolean;
  running: boolean;
  /** A room made by matchmaking. It runs itself, for one race. */
  open: boolean;
  /** Server time when matchmaking ends and the race starts, or 0. */
  next: number;
  /** Players in matchmaking who would rather start now. */
  ready: number[];
  /** Everybody connected to this server. */
  online: number;
}
/** Where craft are: each one's place on the grid and its numbers. */
export type Moves = [number, number[]][];
export type ToClient =
  | { t: 'welcome'; id: number; links: string[] }
  | { t: 'room'; room: RoomInfo }
  /** `seat`: join a race under way by taking over this bot. */
  | { t: 'go'; at: number; grid: Place[]; track: string; difficulty: Level; seat?: number }
  | { t: 'swap'; i: number; owner: number; name: string }
  | { t: 'say'; i: number; n: number }
  | { t: 'state'; c: Moves }
  | { t: 'done'; i: number; time: number }
  | { t: 'gone'; i: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; text: string };
export type ToServer =
  | { t: 'join'; room: string; pool?: boolean; name: string; vehicle: string; style: CraftStyle }
  | { t: 'me'; name: string; vehicle: string; style: CraftStyle }
  | { t: 'pick'; track: string; difficulty: Level; bots: boolean }
  | { t: 'start' }
  /** In matchmaking: start as soon as everyone here agrees. */
  | { t: 'ready' }
  /** Back in the lobby, so no longer simulating the race. */
  | { t: 'back' }
  /** Ready to take over the seat that was offered. */
  | { t: 'take' }
  | { t: 'say'; i: number; n: number }
  | { t: 'state'; c: Moves }
  | { t: 'done'; i: number; time: number }
  | { t: 'ping'; c: number };

export interface Link {
  send(m: ToClient): void;
  close(): void;
}

const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const BOTS = ['Ines Calder', 'Tobias Renn', 'Mika Osei', 'Petra Lund', 'Joao Vance'];
const BOT_PAINT = [0xc9574b, 0x8a7be0, 0x5fae74, 0xd9c45a, 0x9aa6b1];
/** Ids only: the server lays no roads. A test keeps this list in step with the catalogue. */
export const POOL_TRACKS = [
  'meridian',
  'tidewater',
  'solar',
  'neon',
  'coaster',
  'caldera',
  'helix',
  'orbit',
  'vertigo',
  'tempest',
  'ember',
  'cathedral',
  'aurora',
  'crystal',
];
const isTrack = (v: unknown): v is string =>
  typeof v === 'string' && (POOL_TRACKS.includes(v) || /^random-\d{1,5}$/.test(v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Names are shown to others, so keep them short and printable. */
export function cleanName(v: unknown): string {
  const s =
    typeof v === 'string'
      ? v
          .replace(/[^\p{L}\p{N} ._'-]/gu, '')
          .trim()
          .slice(0, 16)
      : '';
  return s || 'Pilot';
}
/** Tells players with the same name apart. */
const numbered = (name: string, before: number) => (before ? `${name} ${before + 1}` : name);

/** A state message as sent by a player, or null if it is not one. */
export function cleanState(d: unknown): number[] | null {
  if (!Array.isArray(d) || d.length !== STATE_SIZE || !d.every(finite)) return null;
  // Nobody is ever kilometres away or faster than sound.
  if (d.slice(1, 4).some((v) => Math.abs(v) > 20000) || d.slice(8, 11).some((v) => Math.abs(v) > 340))
    return null;
  return d as number[];
}

interface Member extends Player {
  link: Link;
}
class Room {
  members: Member[] = [];
  track = 'meridian';
  difficulty: Level = 'intermediate';
  bots = true;
  grid: Place[] = [];
  done = new Set<number>();
  /** Players who have gone back to the lobby. */
  away = new Set<number>();
  /** Newest news of each craft not yet passed on, and who sent it. */
  moves = new Map<number, { from: number; d: number[] }>();
  /** Seats offered to newcomers, by player. */
  seats = new Map<number, number>();
  next = 0;
  at = 0;
  /** When a pool race is called off for those still on the track. */
  ends = 0;
  spoke = new Map<number, number>();
  ready = new Set<number>();
  constructor(
    readonly code: string,
    readonly open: boolean,
    private crowd: () => number,
  ) {}
  get host() {
    return this.members[0]?.id ?? 0;
  }
  get pilot() {
    return this.members.find((m) => !this.away.has(m.id) && this.grid.some((g) => g.owner === m.id))?.id ?? 0;
  }
  /** Racing until every player's craft is home or gone. */
  get running() {
    return this.grid.some((g, i) => g.owner > 0 && !this.done.has(i));
  }
  tell(m: ToClient, except = 0) {
    for (const p of this.members) if (p.id !== except) p.link.send(m);
  }
  show() {
    const { code, host, pilot, track, difficulty, bots, running, open, next } = this;
    const ready = [...this.ready];
    const players = this.members.map(({ id, name, vehicle, style }, i, all) => ({
      id,
      name: numbered(name, all.slice(0, i).filter((o) => o.name === name).length),
      vehicle,
      style,
    }));
    this.tell({
      t: 'room',
      room: {
        code,
        host,
        pilot,
        players,
        track,
        difficulty,
        bots,
        running,
        open,
        next,
        ready,
        online: this.crowd(),
      },
    });
  }
  /** Sends everyone here to the grid. */
  start(now: number) {
    this.done.clear();
    this.away.clear();
    this.moves.clear();
    this.seats.clear();
    this.spoke.clear();
    this.next = 0;
    this.at = now + LEAD * 1000;
    this.ends = this.at + LIMIT;
    const people: Place[] = this.members.map(({ id: owner, name, vehicle, style }, i, all) => ({
      owner,
      name: numbered(name, all.slice(0, i).filter((o) => o.name === name).length),
      vehicle,
      style,
    }));
    const bots: Place[] = (this.bots ? BOTS.slice(0, MAX_PLAYERS - people.length) : []).map((name, i) => ({
      owner: 0,
      name,
      vehicle: VEHICLES[(i + 1) % VEHICLES.length].id,
      style: sanitizeStyle({ paint: BOT_PAINT[i], number: 12 + i * 11, pattern: i }),
    }));
    // Computer drivers start in front, as they do alone.
    this.grid = [...bots, ...people];
    this.tell({
      t: 'go',
      at: this.at,
      grid: this.grid,
      track: this.track,
      difficulty: this.difficulty,
    });
    this.show();
  }
}

/** All rooms on one server. Each connection gets a `Guest`. */
export class Lobby {
  private rooms = new Map<string, Room>();
  private ids = 0;
  constructor(
    private now: () => number,
    private links: () => string[] = () => [],
    private random: () => number = Math.random,
  ) {}

  /** Everybody in a room. */
  private get people() {
    let n = 0;
    for (const r of this.rooms.values()) n += r.members.length;
    return n;
  }
  get size() {
    return this.rooms.size;
  }
  /**
   * Pass on where everyone is. Called on a timer, so that each player gets one message a turn however many
   * craft there are: a slow computer falls behind when it has to take in many small ones.
   */
  tick() {
    for (const r of this.rooms.values()) {
      if (r.open) this.run(r);
      if (!r.moves.size) continue;
      for (const p of r.members) {
        if (r.away.has(p.id)) continue;
        const c: Moves = [];
        for (const [i, m] of r.moves) if (m.from !== p.id) c.push([i, m.d]);
        if (c.length) p.link.send({ t: 'state', c });
      }
      r.moves.clear();
    }
  }
  /** A matched room has no host, so the clock starts its race. */
  private run(r: Room) {
    const now = this.now();
    if (r.running) {
      if (now < r.ends) return;
      r.grid.forEach((_, i) => r.done.add(i));
      return r.show();
    }
    // One race each. Whoever wants another goes through matchmaking again, and may meet someone new.
    if (r.at) return;
    if (!r.next) {
      r.next = now + POOL_WAIT;
      // Somewhere new every time, and a map from the endless ones now and then.
      const pick = Math.floor(this.random() * (POOL_TRACKS.length + 2));
      r.track = POOL_TRACKS[pick] ?? `random-${Math.floor(this.random() * 100000)}`;
      r.show();
    } else if (now >= r.next || r.members.every((m) => r.ready.has(m.id))) r.start(now);
  }
  /** A computer driver's craft that a newcomer could still take over in a race under way, or -1. */
  private spare(r: Room) {
    if (!r.open || !r.running || this.now() > r.at + DROP_IN) return -1;
    const taken = new Set(r.seats.values());
    return r.grid.findIndex((g, i) => g.owner === 0 && !taken.has(i) && !r.done.has(i));
  }
  /**
   * Where people are: the busiest room still looking for players, or else the busiest race that began not long ago.
   * Only if there is neither does a new search begin.
   */
  private pool(): Room | null {
    let best: Room | null = null;
    const worth = (r: Room | null) => (r ? r.members.length + (r.at ? 0 : MAX_PLAYERS) : 0);
    for (const r of this.rooms.values())
      if (this.admits(r) && r.open && r.members.length < MAX_PLAYERS && worth(r) > worth(best)) best = r;
    return best ?? this.fresh(true);
  }
  /** Whether someone who comes in now will race, and not just look on. */
  private admits(r: Room) {
    return !r.open || !r.at || this.spare(r) >= 0;
  }
  /** Lets a newcomer into a race that has only just begun, in place of a computer driver. */
  private dropIn(r: Room, id: number, link: Link) {
    const seat = this.spare(r);
    if (seat < 0) return;
    r.seats.set(id, seat);
    link.send({ t: 'go', at: r.at, grid: r.grid, track: r.track, difficulty: r.difficulty, seat });
  }
  private fresh(open = false): Room | null {
    if (this.rooms.size >= 200) return null;
    for (;;) {
      const code = Array.from({ length: 4 }, () => CODE[Math.floor(this.random() * CODE.length)]).join('');
      if (this.rooms.has(code)) continue;
      const room = new Room(code, open, () => this.people);
      this.rooms.set(code, room);
      return room;
    }
  }

  connect(link: Link) {
    const id = ++this.ids;
    let room: Room | null = null;
    const me = () => room?.members.find((m) => m.id === id);
    const about = (m: Record<string, unknown>) => ({
      name: cleanName(m.name),
      vehicle: VEHICLES.find((v) => v.id === m.vehicle)?.id ?? VEHICLES[0].id,
      style: sanitizeStyle(m.style),
    });
    /** Whether this player may speak for a place on the grid. */
    const mine = (i: unknown): i is number => {
      const g = room && Number.isInteger(i) ? room.grid[i as number] : undefined;
      return !!g && (g.owner === id || (g.owner === 0 && room!.pilot === id));
    };
    const leave = () => {
      if (!room) return;
      const r = room;
      room = null;
      r.members = r.members.filter((m) => m.id !== id);
      r.seats.delete(id);
      r.ready.delete(id);
      if (!r.members.length) return void this.rooms.delete(r.code);
      r.grid.forEach((g, i) => {
        if (g.owner !== id) return;
        // Bots have owner 0, so a place that is given up must not look like one.
        g.owner = -1;
        r.tell({ t: 'gone', i });
      });
      r.show();
    };
    return {
      id,
      leave,
      hear: (raw: unknown) => {
        if (typeof raw !== 'object' || !raw) return;
        const m = raw as Record<string, unknown>;
        if (m.t === 'ping') return finite(m.c) ? link.send({ t: 'pong', c: m.c, s: this.now() }) : undefined;
        if (m.t === 'join') {
          // Looking for another match means leaving the last one.
          if (room && m.pool === true && room.open) leave();
          if (room) return;
          const code = typeof m.room === 'string' ? m.room.trim().toUpperCase() : '';
          const asked = this.rooms.get(code);
          // An invitation into a matched race that is full or nearly over leads to the next one.
          const late = !!asked?.open && (asked.members.length >= MAX_PLAYERS || !this.admits(asked));
          const r = m.pool === true || late ? this.pool() : code ? (asked ?? null) : this.fresh();
          if (!r)
            return link.send({
              t: 'error',
              text: code ? `There is no race with the code ${code.slice(0, 4)}.` : 'The server is full.',
            });
          if (r.members.length >= MAX_PLAYERS) return link.send({ t: 'error', text: 'That race is full.' });
          room = r;
          r.members.push({ id, link, ...about(m) });
          if (r.open && r.next) {
            const now = this.now();
            r.next =
              r.members.length === MAX_PLAYERS
                ? Math.min(r.next, now + FULL_WAIT)
                : Math.max(r.next, now + LAST_CALL);
          }
          link.send({ t: 'welcome', id, links: this.links() });
          r.show();
          return this.dropIn(r, id, link);
        }
        if (!room) return;
        const host = room.host === id && !room.open;
        switch (m.t) {
          case 'me':
            Object.assign(me()!, about(m));
            return room.show();
          case 'pick':
            if (!host) return;
            if (isTrack(m.track)) room.track = m.track;
            room.difficulty = LEVELS.find((l) => l === m.difficulty) ?? room.difficulty;
            room.bots = m.bots === true;
            return room.show();
          case 'start': {
            // A straggler cannot hold up the next race once the host is home.
            if (!host || (room.running && room.grid.some((g, i) => g.owner === id && !room!.done.has(i))))
              return;
            return room.start(this.now());
          }
          case 'ready':
            if (!room.open || room.at || room.ready.has(id)) return;
            room.ready.add(id);
            return room.show();
          case 'take': {
            const i = room.seats.get(id);
            if (i === undefined || !room.grid[i] || room.grid[i].owner !== 0 || room.done.has(i)) return;
            room.seats.delete(id);
            const { name } = me()!;
            Object.assign(room.grid[i], { owner: id, name });
            room.moves.delete(i);
            room.tell({ t: 'swap', i, owner: id, name });
            return room.show();
          }
          case 'say': {
            if (!mine(m.i) || !Number.isInteger(m.n) || !SAYINGS[m.n as number]) return;
            const now = this.now();
            if (now - (room.spoke.get(m.i) ?? -Infinity) < 1500) return;
            room.spoke.set(m.i, now);
            return room.tell({ t: 'say', i: m.i, n: m.n as number }, id);
          }
          case 'back':
            room.away.add(id);
            return room.show();
          case 'state': {
            if (!Array.isArray(m.c)) return;
            for (const e of m.c.slice(0, MAX_PLAYERS) as unknown[]) {
              if (!Array.isArray(e) || !mine(e[0])) continue;
              const d = cleanState(e[1]);
              if (d) room.moves.set(e[0], { from: id, d });
            }
            return;
          }
          case 'done':
            if (!mine(m.i) || room.done.has(m.i) || !finite(m.time) || m.time < 0) return;
            room.done.add(m.i);
            if (room.grid[m.i].owner) room.ends = Math.min(room.ends, this.now() + STRAGGLERS);
            room.tell({ t: 'done', i: m.i, time: m.time }, id);
            if (!room.running) room.show();
        }
      },
    };
  }
}
