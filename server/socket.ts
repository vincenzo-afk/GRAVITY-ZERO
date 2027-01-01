import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { Duplex } from 'node:stream';
import { Lobby, type ToClient } from '@gz/game-core';

/** Just enough of the WebSocket protocol (RFC 6455) for short text messages, so no package is needed. */
const MAX = 4096;
/** Messages a second from one player, averaged. The game sends about twenty. */
const RATE = 120;
/** Milliseconds between passing on positions. */
const TURN = 45;
const MAX_SOCKETS = 400;

function frame(op: number, body: Buffer) {
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | op, n]) : Buffer.alloc(n < 65536 ? 4 : 10);
  if (n >= 126) {
    head[0] = 0x80 | op;
    head[1] = n < 65536 ? 126 : 127;
    if (n < 65536) head.writeUInt16BE(n, 2);
    else head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, body]);
}

function accept(socket: Duplex, key: string) {
  const answer = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`,
  );
}

/** Only pages served from this same address may connect, so other sites cannot use a visitor's browser. */
function sameOrigin(req: IncomingMessage) {
  const { origin, host } = req.headers;
  try {
    return !origin || new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Addresses on the local network, for reading out to a friend. Empty when only this computer can connect. */
export function addresses(server: Server): string[] {
  const a = server.address();
  if (!a || typeof a === 'string' || a.address === '127.0.0.1' || a.address === '::1') return [];
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))
    .map((n) => `http://${n!.address}:${a.port}`);
}

/** Adds the game's rooms to a web server, at /race. */
export function attachRaces(server: Server) {
  const lobby = new Lobby(Date.now, () => addresses(server));
  const open = new Set<Duplex>();
  const beatAll = setInterval(() => lobby.tick(), TURN);
  server.on('close', () => clearInterval(beatAll));
  server.on('upgrade', (req, socket: Duplex) => {
    if (req.url?.split('?')[0] !== '/race') return;
    const key = req.headers['sec-websocket-key'];
    if (!key || !sameOrigin(req) || open.size >= MAX_SOCKETS) return void socket.destroy();
    open.add(socket);
    accept(socket, key);
    if ('setNoDelay' in socket) (socket as unknown as { setNoDelay(on: boolean): void }).setNoDelay(true);

    const send = (op: number, body: Buffer) => {
      // A player whose connection has stalled is dropped instead of filling memory.
      if (socket.writableLength > 1 << 20) socket.destroy();
      else if (socket.writable) socket.write(frame(op, body));
    };
    const close = () => {
      send(8, Buffer.alloc(0));
      socket.end();
    };
    const guest = lobby.connect({ send: (m: ToClient) => send(1, Buffer.from(JSON.stringify(m))), close });

    let rest: Buffer = Buffer.alloc(0);
    let allowance = RATE;
    let last = Date.now();
    let heard = Date.now();
    const beat = setInterval(() => {
      if (Date.now() - heard > 25000) socket.destroy();
      else send(9, Buffer.alloc(0));
    }, 8000);
    const over = () => {
      clearInterval(beat);
      if (open.delete(socket)) guest.leave();
    };
    socket.on('close', over);
    socket.on('error', over);
    socket.on('data', (chunk: Buffer) => {
      heard = Date.now();
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      while (rest.length >= 2) {
        const op = rest[0] & 15;
        let size = rest[1] & 127;
        let at = 2;
        if (size === 126) {
          if (rest.length < 4) return;
          size = rest.readUInt16BE(2);
          at = 4;
        }
        // Browsers always mask, and nothing the game sends is long or split up.
        if (size > MAX || !(rest[1] & 128) || !(rest[0] & 128)) return void socket.destroy();
        if (rest.length < at + 4 + size) return;
        const mask = rest.subarray(at, at + 4);
        const body = Buffer.from(rest.subarray(at + 4, at + 4 + size));
        for (let i = 0; i < size; i++) body[i] ^= mask[i & 3];
        rest = rest.subarray(at + 4 + size);
        if (op === 8) return close();
        if (op === 9) send(10, body);
        if (op !== 1) continue;
        allowance = Math.min(RATE, allowance + ((heard - last) / 1000) * RATE) - 1;
        last = heard;
        if (allowance < 0) return void socket.destroy();
        try {
          guest.hear(JSON.parse(body.toString()));
        } catch (e) {
          if (!(e instanceof SyntaxError)) console.error(e);
        }
      }
    });
  });
  return lobby;
}
