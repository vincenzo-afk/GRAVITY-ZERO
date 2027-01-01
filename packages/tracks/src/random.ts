import { Vector3 } from 'three';
import { TrackBuilder } from './builder';
import type { ShiftKind, Track } from './geometry';
import { measureTrack } from './measure';

const FIRST = [
  'Amber',
  'Silent',
  'Broken',
  'Iron',
  'Glass',
  'Hollow',
  'Crimson',
  'Northern',
  'Velvet',
  'Ashen',
];
const LAST = [
  'Causeway',
  'Spiral',
  'Meridian',
  'Viaduct',
  'Descent',
  'Circuit',
  'Terrace',
  'Orbit',
  'Passage',
  'Span',
];
export const MAX_SEED = 99999;

/** Small, fast and identical everywhere (mulberry32). */
function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo: number, hi: number) => lo + next() * (hi - lo),
    chance: (p: number) => next() < p,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}
type Dice = ReturnType<typeof dice>;

const side = new Vector3();

/** Bend the route by compass heading, whatever surface it is on. Positive turns right. */
function corner(b: TrackBuilder, degrees: number, radius: number) {
  const { f, u } = b.cursor;
  if (Math.abs(u.y) > 0.7) b.turn(degrees * Math.sign(u.y), radius);
  else {
    // On a wall the surface itself curls, so steering left or right becomes pitch.
    side.set(-f.z, 0, f.x);
    b.pitch(degrees * (u.dot(side) >= 0 ? 1 : -1), Math.max(95, radius));
  }
}

type Feature = 'shift' | 'jump' | 'hill' | 'chicane' | 'corkscrew' | 'barrier' | 'boost' | 'charge';

function lay(b: TrackBuilder, kind: Feature, d: Dice) {
  switch (kind) {
    case 'shift':
      b.straight(d.range(24, 40))
        .shift(d.pick<ShiftKind>(['left', 'right', 'ceiling']), 140)
        .straight(28);
      break;
    case 'jump':
      // The pad spans the deck, so even a slow craft arrives with enough speed.
      b.straight(50).zone('boost', 14, 0, 9, 4).jump(d.range(20, 25), 5).straight(72);
      break;
    case 'hill': {
      const a = d.range(8, 13) * (d.chance(0.5) ? 1 : -1);
      b.hill(a, 160, d.range(30, 60)).straight(30);
      break;
    }
    case 'chicane': {
      const a = d.range(18, 30) * (d.chance(0.5) ? 1 : -1);
      corner(b, a, 115);
      b.straight(24);
      corner(b, -a, 115);
      b.straight(20);
      break;
    }
    case 'corkscrew':
      if (d.chance(0.5)) b.roll(d.chance(0.5) ? 360 : -360, 270).straight(36);
      else b.roll(d.chance(0.5) ? 180 : -180, 160).straight(36);
      break;
    case 'barrier': {
      const moving = d.chance(0.4);
      b.straight(95);
      if (moving) b.barrier(0, 2.5, 0, 4.5, d.range(3.8, 5));
      else b.barrier(d.range(-4, 4), 2.5);
      b.straight(40);
      break;
    }
    case 'boost':
      b.straight(50).zone('boost', 12, d.range(-4, 4), 3.6, 14).straight(10);
      break;
    case 'charge':
      b.straight(40).zone('charge', 14, 0, 9, 8);
      break;
  }
}

function attempt(seed: number, d: Dice, name: string): Track | null {
  const level = seed % 3;
  const b = new TrackBuilder({
    id: `random-${seed}`,
    name,
    blurb: 'Nobody has raced this one yet.',
    difficulty: ['Learner', 'Racer', 'Expert'][level],
  });
  const way = d.chance(0.5) ? 1 : -1;
  const tight = [95, 84, 76][level];
  let shifts = [2, 3, 4][level];

  b.straight(d.range(200, 250)).zone('boost', 12, d.range(-3, 3), 4, 50);
  if (d.chance(0.6)) b.alternate('ceiling', 60, 190, 2);

  // Three or four corners the same way round; close() supplies the last one.
  const corners = d.chance(0.55) ? 3 : 4;
  let left = d.range(255, 285);
  const bag: Feature[] = ['jump', 'hill', 'chicane', 'corkscrew', 'barrier', 'boost', 'charge'];
  for (let c = corners; c > 0; c--) {
    const a = c === 1 ? left : (left / c) * d.range(0.8, 1.2);
    left -= a;
    corner(b, a * way, d.range(tight, tight + 22));
    b.checkpoint().straight(d.range(20, 40));
    if (shifts > 0 && (d.chance(0.8) || shifts >= c)) {
      lay(b, 'shift', d);
      shifts--;
    }
    // Never the same surprise twice on one map, until the bag runs out.
    for (let n = d.chance(0.6) ? 1 : 2; n > 0 && bag.length; n--)
      lay(b, bag.splice(Math.floor(d.next() * bag.length), 1)[0], d);
    if (shifts >= c && c > 1) {
      lay(b, 'shift', d);
      shifts--;
    }
  }
  // Skip the costly checks when the ends are hopelessly placed.
  const { p, f } = b.cursor;
  const gap = p.length();
  if (
    b.s > 2700 ||
    gap < 130 ||
    gap > 620 ||
    Math.abs(p.y) > 110 ||
    f.dot(side.copy(p).negate().normalize()) < 0.1
  )
    return null;
  const t = b.close(d.range(0.9, 1.25));
  let low = Infinity;
  for (const s of t.surfaces) low = Math.min(low, s.min.y);
  if (t.length < 1400 || low < -130) return null;
  const m = measureTrack(t);
  return m.minRadius > 62 && m.clearance > 46 && m.maxTwist < 1.7 ? t : null;
}

/** The same seed always gives the same map, so a number is all it takes to share one. */
export function randomTrack(seed: number): Track {
  const d = dice(seed);
  const name = `${d.pick(FIRST)} ${d.pick(LAST)}`;
  for (let i = 0; i < 4000; i++) {
    const t = attempt(seed, d, name);
    if (t) return t;
  }
  throw new Error(`No drivable map for seed ${seed}`);
}
