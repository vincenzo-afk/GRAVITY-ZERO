import { award, cupTable, grant, medalFor, medalTime, nextMedal, readCareer } from '@gz/game-core';
import { GRAVITY, RACE } from '@gz/config';
import {
  formatTime,
  GhostRecorder,
  GravityEnergy,
  loopDelta,
  ordinal,
  RaceProgress,
  RushClock,
  sampleGhost,
  sanitizeInput,
  standings,
} from '@gz/game-core';
import { describe, expect, it } from 'vitest';

const track = { length: 1000, checkpoints: [0, 300, 700] };
/** Drive from `from` by `dist` metres, 5 m per tick at 50 m/s. */
function drive(
  p: RaceProgress,
  from: number,
  dist: number,
  t0 = 0,
  gate: (s: number) => boolean = () => true,
) {
  const out = [];
  for (let d = 5; d <= dist; d += 5)
    out.push(...p.update((from + d) % 1000, t0 + d / 50, gate((from + d) % 1000)));
  return out;
}

describe('gravity energy', () => {
  it('spends, locks out, then regenerates', () => {
    const e = new GravityEnergy(GRAVITY);
    expect(e.spend()).toBe(true);
    expect(e.value).toBe(100 - GRAVITY.shiftEnergyCost);
    expect(e.spend()).toBe(false);
    e.update(GRAVITY.shiftCooldownMs / 1000 + 0.01, true);
    expect(e.value).toBe(100 - GRAVITY.shiftEnergyCost);
    expect(e.ready).toBe(true);
    e.update(60, false);
    expect(e.value).toBe(100);
  });
  it('refuses a shift it cannot afford, unless infinite', () => {
    const e = new GravityEnergy(GRAVITY);
    e.value = GRAVITY.shiftEnergyCost - 1;
    expect(e.spend()).toBe(false);
    e.infinite = true;
    expect(e.spend()).toBe(true);
  });
});

describe('race progress', () => {
  it('does not count the grid crossing of the start line as a lap', () => {
    const p = new RaceProgress(track, 3, 990);
    expect(drive(p, 990, 50)).toEqual([]);
    expect(p.lap).toBe(0);
  });
  it('records gates, laps and the finish in order', () => {
    const p = new RaceProgress(track, 2, 990);
    const types = drive(p, 990, 2020).map((e) => e.type);
    expect(types).toEqual(['checkpoint', 'checkpoint', 'lap', 'checkpoint', 'checkpoint', 'lap', 'finish']);
    expect(p.finished).toBe(true);
    expect(p.lapTimes).toHaveLength(2);
    expect(p.lapTimes[1]).toBeCloseTo(20, 1);
  });
  it('will not complete a lap after a missed gate', () => {
    const p = new RaceProgress(track, 1, 990);
    const e = drive(p, 990, 1100, 0, (s) => s < 290 || s > 320);
    expect(e.map((x) => x.type)).toContain('missed');
    expect(p.lap).toBe(0);
    expect(p.next).toBe(1);
  });
  it('recovers from a miss by returning to the last gate', () => {
    const p = new RaceProgress(track, 1, 990);
    drive(p, 990, 400, 0, () => false);
    expect(p.missed).toBe(true);
    p.relocate(2);
    expect(drive(p, 2, 320).map((x) => x.type)).toEqual(['checkpoint']);
  });
  it('ignores teleports and reversing over the line', () => {
    const p = new RaceProgress(track, 1, 250);
    expect(p.update(800, 1, true)).toEqual([]);
    const q = new RaceProgress(track, 1, 310);
    expect(q.update(290, 1, true)).toEqual([]);
    expect(q.next).toBe(1);
  });
  it('ranks finishers by time and the rest by distance', () => {
    const mk = (s: number) => ({ progress: new RaceProgress(track, 1, s) });
    const a = mk(10),
      b = mk(200),
      c = mk(100);
    a.progress.finished = true;
    a.progress.finishTime = 40;
    expect(standings([c, b, a])).toEqual([a, b, c]);
  });
  it('measures the short way round', () => {
    expect(loopDelta(990, 10, 1000)).toBe(20);
    expect(loopDelta(10, 990, 1000)).toBe(-20);
  });
});

describe('checkpoint clock', () => {
  it('expires once and refills less each lap', () => {
    const r = new RushClock(track);
    expect(r.left).toBeCloseTo(RACE.rushStart + 300 / RACE.rushPace);
    expect(r.section(2, 1)).toBeLessThan(r.section(2, 0));
    expect(r.section(0, 0)).toBeCloseTo(300 / RACE.rushPace);
    r.update(999);
    expect(r.expired).toBe(true);
    expect(r.left).toBe(0);
  });
});

describe('ghosts', () => {
  it('replays what was recorded', () => {
    const g = new GhostRecorder();
    for (let t = 0; t < 2; t += 1 / 60) g.sample(t, { x: t * 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
    const lap = g.finish(2, 'kestrel');
    const out: number[] = [];
    expect(sampleGhost(lap, 1, out)).toBe(true);
    expect(out[0]).toBeCloseTo(10, 0);
    expect(sampleGhost(lap, 5, out)).toBe(false);
  });
});

describe('input and text', () => {
  it('clamps or discards illegal input', () => {
    const i = sanitizeInput({ throttle: 9, steer: NaN, brake: 'x', level: 'huge', shift: 1, aimX: -4 });
    expect(i).toMatchObject({ throttle: 1, steer: 0, brake: 0, level: 'normal', shift: false, aimX: -1 });
  });
  it('formats times and places', () => {
    expect(formatTime(59.9996)).toBe('1:00.000');
    expect(formatTime(Infinity)).toBe('-:--.---');
    expect([1, 2, 3, 4, 11, 21].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '21st']);
  });
});

describe('career', () => {
  it('gives medals by pace, whatever the length', () => {
    expect([20, 30, 35, 50].map((t) => medalFor(2400, t))).toEqual(['gold', 'gold', 'bronze', null]);
    expect(medalFor(2400, undefined)).toBeNull();
    for (const m of ['gold', 'silver', 'bronze'] as const)
      expect(medalFor(1700, medalTime(m, 1700) - 0.001)).toBe(m);
    expect(nextMedal(2400, 20)).toBeNull();
    expect(nextMedal(2400)).toBe('bronze');
  });
  it('adds up a cup and breaks ties by the latest race', () => {
    let cup = { done: 0, tracks: ['a', 'b'], points: {} };
    cup = award(cup, ['A', 'B', 'C']);
    cup = award(cup, ['B', 'A', 'C']);
    expect(cup.done).toBe(2);
    expect(cupTable(cup, ['B', 'A', 'C'])).toEqual([
      ['B', 17],
      ['A', 17],
      ['C', 10],
    ]);
  });
  it('repairs saved totals and grants each award once', () => {
    const c = readCareer({ races: 1, wins: 'many', metres: -5, crafts: ['a', 3], awards: null });
    expect(c).toMatchObject({ races: 1, wins: 0, metres: 0, crafts: ['a'], awards: [] });
    expect(grant(c)).toEqual(['First flight']);
    expect(grant(c)).toEqual([]);
  });
});
