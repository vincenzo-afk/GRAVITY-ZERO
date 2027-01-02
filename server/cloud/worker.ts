import { Lobby, type ToClient } from '@gz/game-core';
import { welcome } from '../origins';

/**
 * The race server for Cloudflare Workers. One Durable Object holds every room, so everybody who plays online meets
 * in the same pool, whichever site they play on. Deploy with `pnpm deploy:races`.
 */
const MAX = 4096;
/** Messages a second from one player, averaged. The game sends about twenty. */
const RATE = 120;
/** Milliseconds between passing on positions. */
const TURN = 45;
const MAX_SOCKETS = 400;
/** A player who has sent nothing for this long is gone. The game pings every few seconds. */
const SILENCE = 25_000;

/** The few parts of the Workers runtime used here, so that its types need no package. */
interface Socket {
  accept(): void;
  send(text: string): void;
  close(code?: number): void;
  addEventListener(type: string, go: (e: { data?: unknown }) => void): void;
}
declare const WebSocketPair: new () => { 0: Socket; 1: Socket };
interface Env {
  RACES: { idFromName(name: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } };
}

export class Races {
  private lobby = new Lobby(Date.now);
  private open = new Map<Socket, { heard: number; over: () => void }>();
  private clock: ReturnType<typeof setInterval> | undefined;

  fetch(): Response {
    if (this.open.size >= MAX_SOCKETS) return new Response('Full', { status: 503 });
    const { 0: theirs, 1: ours } = new WebSocketPair();
    ours.accept();
    const over = () => {
      if (!this.open.delete(ours)) return;
      guest.leave();
      try {
        ours.close(1000);
      } catch {
        // Closed already.
      }
      if (this.open.size) return;
      // Nobody is left, so let the object sleep.
      clearInterval(this.clock);
      this.clock = undefined;
    };
    const guest = this.lobby.connect({
      send: (m: ToClient) => {
        try {
          ours.send(JSON.stringify(m));
        } catch {
          over();
        }
      },
      close: over,
    });
    const me = { heard: Date.now(), over };
    this.open.set(ours, me);
    this.clock ??= setInterval(() => this.turn(), TURN);
    let allowance = RATE;
    ours.addEventListener('close', over);
    ours.addEventListener('error', over);
    ours.addEventListener('message', ({ data }) => {
      const now = Date.now();
      allowance = Math.min(RATE, allowance + ((now - me.heard) / 1000) * RATE) - 1;
      me.heard = now;
      if (typeof data !== 'string' || data.length > MAX || allowance < 0) return over();
      try {
        guest.hear(JSON.parse(data));
      } catch (e) {
        if (!(e instanceof SyntaxError)) console.error(e);
      }
    });
    return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
  }
  private turn() {
    this.lobby.tick();
    const now = Date.now();
    for (const { heard, over } of [...this.open.values()]) if (now - heard > SILENCE) over();
  }
}

export default {
  fetch(request: Request, env: Env): Response | Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/race') return new Response('GRAVITY ZERO race server', { status: 200 });
    if (request.headers.get('upgrade') !== 'websocket')
      return new Response('WebSocket only', { status: 426 });
    if (!welcome(request.headers.get('origin'), url.host))
      return new Response('Not allowed', { status: 403 });
    return env.RACES.get(env.RACES.idFromName('pool')).fetch(request);
  },
};
