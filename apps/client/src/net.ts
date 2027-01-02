import type { Place, RoomInfo, ToClient, ToServer } from '@gz/game-core';

export interface Start {
  /** Server time of the lights, in ms. */
  at: number;
  grid: Place[];
  track: string;
  difficulty: RoomInfo['difficulty'];
  /** Set when joining a race under way: the bot to take over. */
  seat?: number;
}

/**
 * Game portals and GitHub Pages only host files, so builds for them use the race server in `server/cloud`. Set
 * VITE_RACE_SERVER to use another, or to nothing to leave multiplayer out.
 */
const HOSTED =
  (import.meta.env.VITE_RACE_SERVER as string | undefined) ??
  'wss://gravity-zero-races.agentcove.workers.dev/race';
const filesOnly = ['portal', 'crazygames', 'site'].includes(import.meta.env.MODE);
export const multiplayer = !filesOnly || !!HOSTED;
/** Players can be anywhere, not only on this network. */
export const worldwide = filesOnly && !!HOSTED;
const address = () =>
  worldwide ? HOSTED : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/race`;
/** How long to wait for the server to answer, in ms, before giving up on it. */
const PATIENCE = 5000;

/** One connection to a race server, and the clock shared with it. */
export class Online {
  id = 0;
  room: RoomInfo | null = null;
  links: string[] = [];
  onRoom: () => void = () => {};
  onGo: (s: Start) => void = () => {};
  onState: (i: number, d: number[]) => void = () => {};
  onDone: (i: number, time: number) => void = () => {};
  onGone: (i: number) => void = () => {};
  onSwap: (i: number, owner: number, name: string) => void = () => {};
  onSay: (i: number, n: number) => void = () => {};
  onEnd: (why: string) => void = () => {};
  private ws: WebSocket;
  private offset = 0;
  private best = Infinity;
  private timer = 0;
  private over = false;

  constructor(hello: Extract<ToServer, { t: 'join' }>) {
    this.ws = new WebSocket(address());
    setTimeout(() => this.id || this.end('The race server did not answer.'), PATIENCE);
    this.ws.onopen = () => {
      this.send(hello);
      let n = 0;
      const ping = () => {
        this.send({ t: 'ping', c: performance.now() });
        // A quick burst to set the clock, then now and again.
        this.timer = window.setTimeout(ping, n++ < 6 ? 150 : 4000);
      };
      ping();
    };
    this.ws.onmessage = (e) => this.hear(JSON.parse(String(e.data)) as ToClient);
    this.ws.onclose = () =>
      this.end(this.id ? 'The connection to the race was lost.' : 'No race server answered here.');
  }

  /** The server's clock, in ms. */
  get now() {
    return performance.now() + this.offset;
  }
  get hosting() {
    return !!this.room && this.room.host === this.id;
  }
  get piloting() {
    return !!this.room && this.room.pilot === this.id;
  }
  send(m: ToServer) {
    // Old positions are worthless, so skip them while the line is clogged.
    if (this.ws.readyState !== WebSocket.OPEN || (m.t === 'state' && this.ws.bufferedAmount > 8192)) return;
    this.ws.send(JSON.stringify(m));
  }
  private end(why: string) {
    if (this.over) return;
    this.over = true;
    clearTimeout(this.timer);
    this.ws.close();
    if (why) this.onEnd(why);
  }
  leave() {
    this.end('');
  }

  private hear(m: ToClient) {
    if (this.over) return;
    switch (m.t) {
      case 'welcome':
        this.id = m.id;
        this.links = m.links;
        break;
      case 'room':
        this.room = m.room;
        this.onRoom();
        break;
      case 'go':
        this.onGo(m);
        break;
      case 'state':
        for (const [i, d] of m.c) this.onState(i, d);
        break;
      case 'swap':
        this.onSwap(m.i, m.owner, m.name);
        break;
      case 'say':
        this.onSay(m.i, m.n);
        break;
      case 'done':
        this.onDone(m.i, m.time);
        break;
      case 'gone':
        this.onGone(m.i);
        break;
      case 'pong': {
        // The quickest round trip gives the truest clock.
        const trip = performance.now() - m.c;
        if (trip < this.best) {
          this.best = trip;
          this.offset = m.s + trip / 2 - performance.now();
        }
        // Let the estimate age, so that clocks that drift are noticed.
        this.best += 0.5;
        break;
      }
      case 'error':
        this.end(m.text);
    }
  }
}
