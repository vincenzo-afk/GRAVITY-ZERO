import { TrackBuilder } from './builder';
import type { Track } from './geometry';
import { MAX_SEED, randomTrack } from './random';
import { worldTrack, type WorldId } from './worlds';

/** Floor, wall, bowl, platforms, ceiling: every core idea once, with room to breathe. */
function meridian(): Track {
  const b = new TrackBuilder({
    id: 'meridian',
    name: 'Meridian Line',
    blurb: 'One wall, one ceiling, one leap. Learn to read the surfaces here.',
    difficulty: 'Learner',
  });
  b.straight(230).zone('boost', 12, 0, 4, 60);
  b.alternate('ceiling', 60, 220, 2);
  b.turn(90, 95).checkpoint().straight(50);
  b.shift('left', 140);
  b.straight(20).pitch(90, 115).checkpoint().zone('boost', 12, 0, 4, 90);
  b.straight(30).shift('right', 140).checkpoint();
  b.hill(-10, 160, 60).straight(60).zone('boost', 14, 0, 9, 4).jump(24, 5);
  b.straight(60).zone('charge', 14, 0, 9, 20).jump(24, 5);
  b.straight(160).barrier(0, 2.5, 30);
  const bend = b.s;
  b.turn(90, 90).checkpoint();
  b.alternate('right', bend - 60, b.s - 10, 1);
  b.straight(40).shift('ceiling', 150);
  b.straight(30).zone('boost', 12, -4, 3).turn(-90, 95).checkpoint();
  b.shift('ceiling', 150);
  return b.close();
}

/** Climbs by corkscrew and wall. Rewards holding high gravity through tight arcs. */
function helix(): Track {
  const b = new TrackBuilder({
    id: 'helix',
    name: 'Helix Foundry',
    blurb: 'Corkscrews and tight climbs. Hold high gravity to stay on the line.',
    difficulty: 'Racer',
  });
  b.straight(160).zone('boost', 12, 4, 3.5, 30).barrier(-4, 3, 40);
  b.hill(14, 130, 50).checkpoint();
  const bend = b.s;
  b.turn(-120, 75).zone('boost', 12, -5, 3, 50).straight(40);
  b.alternate('ceiling', bend - 60, b.s, 2);
  b.roll(360, 260).checkpoint().straight(30);
  b.shift('right', 130);
  b.pitch(100, 90).checkpoint().zone('charge', 14, 0, 9, 60);
  b.straight(20).shift('left', 130);
  b.straight(50).barrier(0, 2.5, 10, 5, 4.5).turn(-60, 70).checkpoint();
  b.straight(110).zone('lowG', 46, 0, 9).jump(30, 6).straight(70);
  return b.close();
}

/** Four orientations a lap. The quickest way through is rarely the floor. */
function cathedral(): Track {
  const b = new TrackBuilder({
    id: 'cathedral',
    name: 'Null Cathedral',
    blurb: 'Surfaces change faster than you can name them. Plan two shifts ahead.',
    difficulty: 'Expert',
  });
  b.straight(140).zone('boost', 12, 0, 4, 40);
  b.shift('ceiling', 130).checkpoint();
  b.turn(-90, 80).straight(20);
  b.shift('left', 130).checkpoint();
  b.pitch(-90, 120).zone('boost', 12, 0, 4, 40).barrier(3, 2.5, 0, 4, 3.6);
  b.straight(30).shift('ceiling', 130).checkpoint();
  b.straight(30).zone('charge', 14, 0, 9).straight(20).jump(24, 5).straight(70);
  b.pitch(90, 110).checkpoint().zone('boost', 12, 0, 4, 60);
  b.shift('right', 130).straight(60).barrier(-4, 2.5);
  const bend = b.s;
  b.turn(90, 85).checkpoint();
  b.alternate('right', bend - 50, b.s, 1);
  return b.close();
}

const city = { meridian, helix, cathedral };
type FixedId = keyof typeof city | WorldId;
export type TrackId = FixedId | `random-${number}`;
/** From the gentlest to the hardest, roughly. */
export const TRACK_IDS: FixedId[] = [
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
const lay = (id: FixedId) =>
  id in city ? city[id as keyof typeof city]() : (worldTrack(id as WorldId) as Track);

/** Seed of a random map's id, or null for the fixed tracks and anything malformed. */
export function seedOf(id: string): number | null {
  const m = /^random-(\d{1,5})$/.exec(id);
  return m && +m[1] <= MAX_SEED ? +m[1] : null;
}
export const randomId = (seed = Math.floor(Math.random() * (MAX_SEED + 1))): TrackId => `random-${seed}`;

const cache = new Map<TrackId, Track>();
export function getTrack(id: TrackId): Track {
  let t = cache.get(id);
  if (t) return t;
  const seed = seedOf(id);
  // Keep only the newest random map; players may roll dozens.
  if (seed !== null) for (const k of cache.keys()) if (seedOf(k) !== null) cache.delete(k);
  t = seed !== null ? randomTrack(seed) : lay(id as FixedId);
  cache.set(id, t);
  return t;
}
