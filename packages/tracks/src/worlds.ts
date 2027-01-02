import { TrackBuilder } from './builder';
import { dice, type Dice } from './dice';
import type { ShiftKind, Track } from './geometry';

/** Stretches of road that the long courses are put together from. */
export const piece = {
  shift: (b: TrackBuilder, d: Dice, kind: ShiftKind) =>
    b.straight(d.range(24, 44)).shift(kind, 140).straight(28),
  jump: (b: TrackBuilder, d: Dice) =>
    b.straight(50).zone('boost', 14, 0, 9, 4).jump(d.range(21, 26), 5).straight(74),
  leaps: (b: TrackBuilder, d: Dice) => {
    piece.jump(b, d);
    return b.zone('boost', 14, 0, 9, 4).jump(d.range(21, 25), 5).straight(78);
  },
  /** A gap to be floated over, with low gravity laid on. */
  float: (b: TrackBuilder, d: Dice) =>
    b.straight(70).zone('lowG', 46, 0, 9).jump(d.range(27, 31), 6).straight(84),
  hill: (b: TrackBuilder, d: Dice, up = d.chance(0.5)) =>
    b.hill(d.range(9, 13) * (up ? 1 : -1), 160, d.range(30, 60)).straight(30),
  /** Down a long drop and out along the bottom. */
  dive: (b: TrackBuilder, d: Dice, degrees = 24) =>
    b.hill(-degrees, 130, d.range(50, 80)).zone('boost', 12, 0, 4).straight(40),
  climb: (b: TrackBuilder, d: Dice, degrees = 24) => b.hill(degrees, 130, d.range(50, 80)).straight(36),
  chicane: (b: TrackBuilder, d: Dice) => {
    const a = d.range(20, 30) * (d.chance(0.5) ? 1 : -1);
    return b.corner(a, 115).straight(24).corner(-a, 115).straight(20);
  },
  corkscrew: (b: TrackBuilder, d: Dice) => b.roll(d.chance(0.5) ? 360 : -360, 270).straight(40),
  /** Ends upside down, so that the next one puts it right. */
  twist: (b: TrackBuilder) => b.roll(180, 160).straight(40),
  loop: (b: TrackBuilder, d: Dice) =>
    b.straight(40).zone('boost', 12, 0, 4, 20).loop(d.range(62, 72)).straight(50),
  barrier: (b: TrackBuilder, d: Dice) => b.straight(95).barrier(d.range(-4, 4), 2.5).straight(44),
  sweeper: (b: TrackBuilder, d: Dice) => b.straight(95).barrier(0, 2.5, 0, 4.5, d.range(3.9, 5)).straight(44),
  slalom: (b: TrackBuilder) =>
    b.straight(95).barrier(-4, 2.2).straight(115).barrier(4, 2.2).straight(115).barrier(-4, 2.2).straight(44),
  boost: (b: TrackBuilder, d: Dice) => b.straight(50).zone('boost', 12, d.range(-4, 4), 3.6, 14).straight(10),
  charge: (b: TrackBuilder) => b.straight(50).zone('charge', 14, 0, 9, 8),
  high: (b: TrackBuilder) => {
    const at = b.s;
    b.straight(170);
    return b.alternate('ceiling', at, at + 150, 2);
  },
};

interface Recipe {
  name: string;
  blurb: string;
  difficulty: 'Learner' | 'Racer' | 'Expert';
  /** The roll of the dice that gave the best course. Found with tools/find-course.ts. */
  seed: number;
  /** Everything between the start and the run home. Three right-angle bends, or nearly. */
  lay(b: TrackBuilder, d: Dice, bend: (radius?: number) => void): void;
}

export const RECIPES = {
  tidewater: {
    name: 'Tidewater Loop',
    blurb: 'Long bends over open water. Load the boost in one, spend it in the next.',
    difficulty: 'Learner',
    seed: 1,
    lay(b, d, bend) {
      piece.boost(b, d);
      piece.hill(b, d, false);
      piece.jump(b, d);
      piece.chicane(b, d);
      piece.shift(b, d, 'left');
      piece.charge(b);
      bend(150);
      piece.shift(b, d, 'right');
      piece.hill(b, d);
      bend(150);
      piece.high(b);
      piece.jump(b, d);
      piece.barrier(b, d);
      piece.hill(b, d, true);
      piece.chicane(b, d);
      piece.charge(b);
      bend(140);
    },
  },
  vertigo: {
    name: 'Vertigo Isles',
    blurb: 'Wall after wall between islands that float. The floor is only a rumour.',
    difficulty: 'Racer',
    seed: 5,
    lay(b, d, bend) {
      piece.shift(b, d, 'right');
      piece.hill(b, d);
      piece.shift(b, d, 'left');
      piece.jump(b, d);
      piece.charge(b);
      piece.shift(b, d, 'left');
      bend(120);
      piece.boost(b, d);
      piece.shift(b, d, 'right');
      piece.float(b, d);
      bend(110);
      piece.shift(b, d, 'ceiling');
      piece.charge(b);
      piece.chicane(b, d);
      piece.shift(b, d, 'ceiling');
      piece.jump(b, d);
      piece.barrier(b, d);
      bend(110);
    },
  },
  orbit: {
    name: 'Low Orbit',
    blurb: 'Round a space station with the Earth turning below. Up is wherever you say.',
    difficulty: 'Racer',
    seed: 2,
    lay(b, d, bend) {
      piece.float(b, d);
      piece.corkscrew(b, d);
      piece.boost(b, d);
      piece.shift(b, d, 'ceiling');
      piece.chicane(b, d);
      bend(110);
      piece.charge(b);
      piece.twist(b);
      piece.barrier(b, d);
      bend(110);
      piece.float(b, d);
      piece.twist(b);
      piece.shift(b, d, 'left');
      piece.charge(b);
      piece.shift(b, d, 'right');
      piece.sweeper(b, d);
      bend(105);
    },
  },
  solar: {
    name: 'Grand Tour',
    blurb: 'From the Sun to Neptune, a planet at every turn. Mind the asteroid belt.',
    difficulty: 'Learner',
    seed: 1,
    lay(b, d, bend) {
      piece.hill(b, d, true);
      piece.chicane(b, d);
      piece.boost(b, d);
      piece.float(b, d);
      piece.hill(b, d);
      piece.shift(b, d, 'right');
      bend(150);
      piece.charge(b);
      piece.corkscrew(b, d);
      piece.boost(b, d);
      bend(150);
      piece.shift(b, d, 'left');
      piece.slalom(b);
      piece.charge(b);
      piece.float(b, d);
      piece.hill(b, d);
      bend(140);
    },
  },
  caldera: {
    name: 'Caldera',
    blurb: 'Down into the crater, across the lava and out again before it blows.',
    difficulty: 'Racer',
    seed: 13,
    lay(b, d, bend) {
      piece.climb(b, d, 16);
      piece.sweeper(b, d);
      piece.dive(b, d);
      piece.leaps(b, d);
      piece.charge(b);
      bend(105);
      piece.shift(b, d, 'left');
      piece.chicane(b, d);
      bend(110);
      piece.boost(b, d);
      piece.shift(b, d, 'right');
      piece.jump(b, d);
      piece.barrier(b, d);
      piece.climb(b, d, 20);
      piece.charge(b);
      bend(105);
    },
  },
  coaster: {
    name: 'Thunderloop',
    blurb: 'A roller coaster without the rails. Three loops, two drops, hold on.',
    difficulty: 'Racer',
    seed: 3,
    lay(b, d, bend) {
      piece.climb(b, d, 26);
      piece.dive(b, d, 30);
      piece.loop(b, d);
      piece.hill(b, d, true);
      piece.hill(b, d, true);
      bend(100);
      piece.corkscrew(b, d);
      piece.charge(b);
      bend(100);
      piece.loop(b, d);
      piece.climb(b, d, 26);
      piece.jump(b, d);
      piece.dive(b, d, 24);
      piece.loop(b, d);
      piece.shift(b, d, 'ceiling');
      piece.charge(b);
      piece.shift(b, d, 'ceiling');
      bend(100);
    },
  },
  tempest: {
    name: 'Tempest Reach',
    blurb: 'Two leaps back to back in driving rain, then a ceiling that bends.',
    difficulty: 'Racer',
    seed: 3,
    lay(b, d, bend) {
      piece.boost(b, d);
      piece.leaps(b, d);
      piece.hill(b, d, true);
      piece.shift(b, d, 'ceiling');
      piece.chicane(b, d);
      piece.charge(b);
      bend(100);
      piece.shift(b, d, 'ceiling');
      piece.sweeper(b, d);
      bend(100);
      piece.hill(b, d, false);
      piece.slalom(b);
      piece.leaps(b, d);
      piece.charge(b);
      piece.shift(b, d, 'left');
      piece.shift(b, d, 'right');
      bend(95);
    },
  },
  neon: {
    name: 'Neon Grid',
    blurb: 'Nineteen eighty-something, forever. Flat out between the light towers.',
    difficulty: 'Learner',
    seed: 3,
    lay(b, d, bend) {
      piece.boost(b, d);
      piece.high(b);
      piece.slalom(b);
      piece.boost(b, d);
      piece.jump(b, d);
      piece.charge(b);
      bend(130);
      piece.loop(b, d);
      piece.chicane(b, d);
      bend(130);
      piece.boost(b, d);
      piece.sweeper(b, d);
      piece.shift(b, d, 'left');
      piece.charge(b);
      piece.shift(b, d, 'right');
      piece.hill(b, d, true);
      bend(130);
    },
  },
  ember: {
    name: 'Ember Canyon',
    blurb: 'Red rock on both sides and always dropping away. Float the gap or fall short.',
    difficulty: 'Expert',
    seed: 1,
    lay(b, d, bend) {
      piece.hill(b, d, false);
      piece.shift(b, d, 'left');
      piece.sweeper(b, d);
      piece.shift(b, d, 'ceiling');
      piece.chicane(b, d);
      piece.charge(b);
      bend(95);
      piece.shift(b, d, 'right');
      piece.float(b, d);
      bend(95);
      piece.climb(b, d, 18);
      piece.leaps(b, d);
      piece.charge(b);
      piece.shift(b, d, 'left');
      piece.barrier(b, d);
      piece.shift(b, d, 'right');
      bend(90);
    },
  },
  aurora: {
    name: 'Aurora Vault',
    blurb: 'The road rolls right over, then over again. Snow falls whichever way you call down.',
    difficulty: 'Expert',
    seed: 2,
    lay(b, d, bend) {
      piece.corkscrew(b, d);
      piece.shift(b, d, 'ceiling');
      piece.twist(b);
      piece.charge(b);
      piece.hill(b, d, true);
      bend(92);
      piece.shift(b, d, 'right');
      piece.barrier(b, d);
      piece.shift(b, d, 'left');
      bend(92);
      piece.charge(b);
      piece.twist(b);
      piece.sweeper(b, d);
      piece.twist(b);
      piece.jump(b, d);
      piece.corkscrew(b, d);
      bend(90);
    },
  },
  crystal: {
    name: 'Crystal Deep',
    blurb: 'Far underground, lit only by what grows there. The roof is as good a road as any.',
    difficulty: 'Expert',
    seed: 2,
    lay(b, d, bend) {
      piece.dive(b, d, 16);
      piece.shift(b, d, 'ceiling');
      piece.slalom(b);
      piece.shift(b, d, 'left');
      piece.charge(b);
      bend(100);
      piece.chicane(b, d);
      piece.shift(b, d, 'right');
      bend(100);
      piece.charge(b);
      piece.shift(b, d, 'ceiling');
      piece.float(b, d);
      piece.corkscrew(b, d);
      piece.sweeper(b, d);
      piece.climb(b, d, 14);
      bend(92);
    },
  },
} satisfies Record<string, Recipe>;
export type WorldId = keyof typeof RECIPES;
export const WORLD_IDS = Object.keys(RECIPES) as WorldId[];

/** Lays one course from its recipe. The same seed always gives the same road. */
export function worldTrack(id: WorldId, seed = RECIPES[id].seed, home = true): Track | TrackBuilder {
  const r: Recipe = RECIPES[id];
  const d = dice(seed);
  const b = new TrackBuilder({ id, name: r.name, blurb: r.blurb, difficulty: r.difficulty });
  const way = d.chance(0.5) ? 1 : -1;
  let gate = b.s;
  const checkpoint = () => {
    b.checkpoint();
    gate = b.s;
  };
  b.straight(d.range(170, 260)).zone('boost', 12, d.range(-3, 3), 4, 40);
  r.lay(b, d, (radius = 100) => {
    if (b.s - gate > 260) checkpoint();
    b.straight(d.range(10, 120)).corner(way * d.range(66, 108), radius);
    checkpoint();
    b.straight(d.range(30, 120));
  });
  return home ? b.close(d.range(0.9, 1.25)) : b;
}
