import { medalFor, type Medal } from './career';

/** What one star of a stage asks for. */
export type Goal =
  | { kind: 'finish' }
  | { kind: 'place'; n: number }
  | { kind: 'falls'; n: number }
  | { kind: 'medal'; medal: Medal }
  | { kind: 'speed'; n: number };

export interface Stage {
  id: string;
  track: string;
  mode: 'race' | 'trial' | 'rush';
  laps: number;
  rivals: 'beginner' | 'intermediate' | 'advanced';
  goals: [Goal, Goal, Goal];
}
export interface Chapter {
  name: string;
  /** Stars it takes to open. */
  need: number;
  stages: Stage[];
}

/** What a run on a stage came to. */
export interface StageRun {
  finished: boolean;
  /** 1 for the winner. */
  place: number;
  falls: number;
  bestLap?: number;
  length: number;
  /** Top speed, m/s. */
  top: number;
}

const finish: Goal = { kind: 'finish' };
const place = (n: number): Goal => ({ kind: 'place', n });
const falls = (n: number): Goal => ({ kind: 'falls', n });
const medal = (m: Medal): Goal => ({ kind: 'medal', medal: m });
const speed = (n: number): Goal => ({ kind: 'speed', n });

type Row = [
  track: string,
  mode: Stage['mode'],
  laps: number,
  rivals: Stage['rivals'],
  ...goals: [Goal, Goal, Goal],
];
const CHAPTERS: [string, number, Row[]][] = [
  [
    'First flight',
    0,
    [
      ['meridian', 'race', 2, 'beginner', finish, place(3), falls(2)],
      ['tidewater', 'race', 1, 'beginner', place(3), place(1), falls(0)],
      ['neon', 'trial', 1, 'beginner', finish, medal('bronze'), speed(340)],
      ['solar', 'race', 1, 'beginner', place(3), place(1), falls(0)],
      ['meridian', 'rush', 2, 'beginner', finish, falls(1), falls(0)],
    ],
  ],
  [
    'Open water',
    6,
    [
      ['tidewater', 'trial', 2, 'beginner', finish, medal('bronze'), medal('silver')],
      ['tempest', 'race', 1, 'beginner', place(4), place(2), falls(1)],
      ['coaster', 'race', 1, 'beginner', place(3), place(1), falls(0)],
      ['random-1204', 'race', 2, 'beginner', place(3), place(1), falls(0)],
      ['tidewater', 'rush', 2, 'beginner', finish, falls(1), falls(0)],
    ],
  ],
  [
    'Fire and steel',
    14,
    [
      ['caldera', 'race', 2, 'beginner', place(3), place(1), falls(0)],
      ['helix', 'race', 3, 'intermediate', place(4), place(2), falls(1)],
      ['ember', 'trial', 1, 'intermediate', finish, medal('bronze'), falls(0)],
      ['caldera', 'rush', 2, 'intermediate', finish, falls(1), falls(0)],
      ['coaster', 'trial', 1, 'intermediate', finish, medal('silver'), speed(350)],
    ],
  ],
  [
    'Thin air',
    24,
    [
      ['orbit', 'race', 2, 'intermediate', place(4), place(1), falls(1)],
      ['vertigo', 'trial', 1, 'intermediate', finish, medal('bronze'), falls(0)],
      ['solar', 'rush', 2, 'intermediate', finish, falls(1), falls(0)],
      ['random-7077', 'race', 3, 'intermediate', place(3), place(1), falls(0)],
      ['vertigo', 'race', 2, 'intermediate', place(3), place(1), falls(0)],
    ],
  ],
  [
    'Cold and dark',
    35,
    [
      ['aurora', 'race', 2, 'intermediate', place(3), place(1), falls(0)],
      ['crystal', 'trial', 1, 'intermediate', finish, medal('silver'), falls(0)],
      ['cathedral', 'race', 3, 'intermediate', place(3), place(1), falls(0)],
      ['aurora', 'rush', 2, 'intermediate', finish, falls(1), falls(0)],
      ['crystal', 'race', 2, 'intermediate', place(3), place(1), falls(0)],
    ],
  ],
  [
    'Zero',
    48,
    [
      ['neon', 'race', 3, 'advanced', place(3), place(1), falls(0)],
      ['ember', 'race', 3, 'advanced', place(3), place(1), falls(0)],
      ['tempest', 'trial', 3, 'advanced', finish, medal('silver'), medal('gold')],
      ['random-90210', 'race', 4, 'advanced', place(3), place(1), falls(0)],
      ['cathedral', 'race', 6, 'advanced', place(3), place(1), falls(0)],
    ],
  ],
];

export const STAGES: Chapter[] = CHAPTERS.map(([name, need, rows], c) => ({
  name,
  need,
  stages: rows.map(([track, mode, laps, rivals, ...goals], i) => ({
    id: `${c + 1}-${i + 1}`,
    track,
    mode,
    laps,
    rivals,
    goals,
  })),
}));
export const ALL_STAGES = STAGES.flatMap((c) => c.stages);

const met = (g: Goal, run: StageRun) => {
  switch (g.kind) {
    case 'finish':
      return true;
    case 'place':
      return run.place <= g.n;
    case 'falls':
      return run.falls <= g.n;
    case 'medal': {
      const order: (Medal | null)[] = [null, 'bronze', 'silver', 'gold'];
      return order.indexOf(medalFor(run.length, run.bestLap)) >= order.indexOf(g.medal);
    }
    case 'speed':
      return run.top * 3.6 >= g.n;
  }
};
/** Which of the three stars a run earned. Giving up earns none. */
export const starsFor = (stage: Stage, run: StageRun) => stage.goals.map((g) => run.finished && met(g, run));

/** Stars won so far, by stage: one bit for each goal, so that they can be won in separate runs. */
export type Stars = Record<string, number>;
export function readStars(raw: unknown): Stars {
  const r = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
  const out: Stars = {};
  for (const { id } of ALL_STAGES) {
    const v = r[id];
    if (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 8) out[id] = v;
  }
  return out;
}
export const hasStar = (stars: Stars, id: string, goal: number) => !!((stars[id] ?? 0) & (1 << goal));
/** Adds a run's stars. Returns how many of them are new. */
export function addStars(stars: Stars, id: string, won: boolean[]): number {
  const before = stars[id] ?? 0;
  const now = won.reduce((bits, w, i) => bits | (w ? 1 << i : 0), before);
  if (now) stars[id] = now;
  return count(now) - count(before);
}
const count = (bits: number) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);
export const totalStars = (stars: Stars) => ALL_STAGES.reduce((n, s) => n + count(stars[s.id] ?? 0), 0);

export function goalText(g: Goal): string {
  switch (g.kind) {
    case 'finish':
      return 'Finish';
    case 'place':
      return g.n === 1 ? 'Win' : `Finish in the top ${g.n}`;
    case 'falls':
      return g.n ? `Fall at most ${g.n === 1 ? 'once' : 'twice'}` : 'Do not fall';
    case 'medal':
      return `Win a ${g.medal} medal`;
    case 'speed':
      return `Reach ${g.n} km/h`;
  }
}
