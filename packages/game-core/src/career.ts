/** Medals, cup points, career totals and awards. Rules only: storing and showing them is the client's job. */
export type Medal = 'gold' | 'silver' | 'bronze';
/**
 * Average speed a lap needs, in m/s. Computer drivers lap at 70 to 75 when cautious and 78 to 84 at their best,
 * on every kind of course, so one scale is fair to fixed and random maps alike.
 */
const PACE: [Medal, number][] = [
  ['gold', 78],
  ['silver', 72],
  ['bronze', 64],
];
export const medalTime = (medal: Medal, length: number) => length / PACE.find((p) => p[0] === medal)![1];
export function medalFor(length: number, lap?: number): Medal | null {
  if (!lap) return null;
  return PACE.find(([, pace]) => length / lap >= pace)?.[0] ?? null;
}
/** The next medal to drive for, or null once gold is won. */
export function nextMedal(length: number, lap?: number): Medal | null {
  const have = medalFor(length, lap);
  return have === 'gold' ? null : have === 'silver' ? 'gold' : have === 'bronze' ? 'silver' : 'bronze';
}

export const CUP_RACES = 4;
export const CUP_POINTS = [10, 7, 5, 3, 2, 1];
export interface Cup {
  /** Races finished so far. */
  done: number;
  tracks: string[];
  points: Record<string, number>;
}
/** The cup after a race that ended in this order. */
export function award(cup: Cup, order: string[]): Cup {
  const points = { ...cup.points };
  order.forEach((name, i) => (points[name] = (points[name] ?? 0) + (CUP_POINTS[i] ?? 0)));
  return { ...cup, done: cup.done + 1, points };
}
/** Names by points. Equal points go to whoever was ahead before, so give `order` from the latest race. */
export const cupTable = (cup: Cup, order: string[] = Object.keys(cup.points)): [string, number][] =>
  order.map((n): [string, number] => [n, cup.points[n] ?? 0]).sort((a, b) => b[1] - a[1]);

export interface Career {
  races: number;
  wins: number;
  podiums: number;
  /** Races finished without falling. */
  clean: number;
  ruthless: number;
  randomWins: number;
  online: number;
  cups: number;
  golds: number;
  metres: number;
  shifts: number;
  falls: number;
  /** Top speed, m/s. */
  top: number;
  crafts: string[];
  awards: string[];
}
export const freshCareer = (): Career => ({
  races: 0,
  wins: 0,
  podiums: 0,
  clean: 0,
  ruthless: 0,
  randomWins: 0,
  online: 0,
  cups: 0,
  golds: 0,
  metres: 0,
  shifts: 0,
  falls: 0,
  top: 0,
  crafts: [],
  awards: [],
});
/** Saved data may be old, damaged or edited, so take only what has the right shape. */
export function readCareer(raw: unknown): Career {
  const c = freshCareer();
  const r = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
  for (const k of Object.keys(c) as (keyof Career)[]) {
    const v = r[k];
    if (Array.isArray(c[k])) {
      if (Array.isArray(v)) Object.assign(c, { [k]: v.filter((x) => typeof x === 'string') });
    } else if (typeof v === 'number' && Number.isFinite(v) && v >= 0) Object.assign(c, { [k]: v });
  }
  return c;
}

export const AWARDS: { id: string; name: string; text: string; won: (c: Career) => boolean }[] = [
  { id: 'start', name: 'First flight', text: 'Finish a race', won: (c) => c.races >= 1 },
  { id: 'win', name: 'Winner', text: 'Win a race', won: (c) => c.wins >= 1 },
  { id: 'clean', name: 'Feet on the deck', text: 'Finish a race without falling', won: (c) => c.clean >= 1 },
  { id: 'gold', name: 'Gold standard', text: 'Win a gold medal', won: (c) => c.golds >= 1 },
  { id: 'shifts', name: 'Which way is up', text: 'Shift gravity 250 times', won: (c) => c.shifts >= 250 },
  { id: 'fast', name: 'Terminal velocity', text: 'Reach 360 km/h', won: (c) => c.top * 3.6 >= 360 },
  { id: 'random', name: 'Off the map', text: 'Win on a random map', won: (c) => c.randomWins >= 1 },
  { id: 'hangar', name: 'Test pilot', text: 'Race all six craft', won: (c) => c.crafts.length >= 6 },
  { id: 'friends', name: 'Good company', text: 'Finish a multiplayer race', won: (c) => c.online >= 1 },
  { id: 'cup', name: 'Cup holder', text: 'Win the Zero Cup', won: (c) => c.cups >= 1 },
  { id: 'ruthless', name: 'No mercy', text: 'Beat ruthless rivals', won: (c) => c.ruthless >= 1 },
  { id: 'far', name: 'Long haul', text: 'Drive 200 km', won: (c) => c.metres >= 200_000 },
];
/** Marks newly earned awards as won and returns their names. */
export function grant(c: Career): string[] {
  const won = AWARDS.filter((a) => !c.awards.includes(a.id) && a.won(c));
  c.awards.push(...won.map((a) => a.id));
  return won.map((a) => a.name);
}
