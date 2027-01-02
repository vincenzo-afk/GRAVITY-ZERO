import { cleanName } from './net';

/** A lap one player dares another to beat. Small enough for a link, so it needs no server. */
export interface Challenge {
  track: string;
  /** Seconds. */
  lap: number;
  by: string;
}

export function challengeLink(base: string, c: { track: string; lap?: number; by?: string }): string {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  u.searchParams.set('track', c.track);
  if (c.lap) u.searchParams.set('beat', c.lap.toFixed(3));
  if (c.lap && c.by) u.searchParams.set('by', c.by);
  return u.href;
}

/** Reads a link somebody sent. Anyone can write one, so nothing in it is taken on trust. */
export function readChallenge(search: string, known: (track: string) => boolean): Challenge | null {
  const q = new URLSearchParams(search);
  const track = q.get('track') ?? '';
  const lap = +(q.get('beat') ?? NaN);
  if (!known(track) || !(lap >= 5 && lap < 1000)) return null;
  return { track, lap, by: cleanName(q.get('by') ?? '') };
}
