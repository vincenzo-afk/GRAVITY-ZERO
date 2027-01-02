import { VEHICLES } from '@gz/config';
import {
  addStars,
  ALL_STAGES,
  challengeLink,
  hasStar,
  lapsFor,
  medalTime,
  readChallenge,
  readStars,
  RushClock,
  STAGES,
  starsFor,
  totalStars,
  type Stage,
  type StageRun,
  type Stars,
} from '@gz/game-core';
import { AiDriver, initPhysics, RaceSim } from '@gz/physics';
import { getTrack, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { beforeAll, describe, expect, it } from 'vitest';

const known = (id: string) => seedOf(id) !== null || (TRACK_IDS as string[]).includes(id);

/** One computer driver alone on a stage, against the clock if it has one. */
function drive(stage: Stage): StageRun {
  const track = getTrack(stage.track as TrackId);
  let best: StageRun | null = null;
  // Nobody gets every stage right the first time, and a craft suits some courses better than others.
  for (const [v, seed] of [
    [0, 1],
    [4, 3],
    [1, 5],
  ]) {
    const sim = new RaceSim(track, [{ vehicle: VEHICLES[v], name: 'a' }], { laps: stage.laps });
    const ai = new AiDriver('advanced', seed);
    const [me] = sim.racers;
    const clock = stage.mode === 'rush' ? new RushClock(track) : null;
    let falls = 0;
    let top = 0;
    while (!me.progress.finished && !clock?.expired && sim.time < 500) {
      sim.step([ai.think(sim, me)]);
      for (const e of me.raceEvents)
        if (e.type === 'checkpoint' || e.type === 'lap') clock?.gate(me.progress.next, me.progress.lap);
      me.raceEvents.length = 0;
      if (sim.time > 0) clock?.update(sim.dt);
      falls += me.car.events.filter((e) => e.type === 'respawn').length;
      me.car.events.length = 0;
      top = Math.max(top, me.car.speed);
    }
    const run = {
      finished: me.progress.finished,
      place: 1,
      falls,
      bestLap: Math.min(...me.progress.lapTimes),
      length: track.length,
      top,
    };
    sim.dispose();
    best = run;
    if (starsFor(stage, run).every(Boolean)) break;
  }
  return best!;
}

describe('stages', () => {
  beforeAll(() => initPhysics());

  it('use real tracks, and every one of them', () => {
    for (const s of ALL_STAGES) expect(known(s.track)).toBe(true);
    for (const id of TRACK_IDS) expect(ALL_STAGES.some((s) => s.track === id)).toBe(true);
  });
  it('can be opened with the stars of the chapters before', () => {
    let before = 0;
    for (const c of STAGES) {
      expect(c.need).toBeLessThanOrEqual(before * 0.7);
      before += c.stages.length * 3;
    }
  });
  it.each(ALL_STAGES.filter((s) => s.mode !== 'race').map((s) => [s.id, s] as const))(
    'stage %s gives all three stars to a good driver',
    (_, s) => {
      expect(starsFor(s, drive(s))).toEqual([true, true, true]);
    },
  );
  it('keep the stars of separate runs and forget nothing', () => {
    const stars: Stars = {};
    expect(addStars(stars, '1-1', [true, false, true])).toBe(2);
    expect(addStars(stars, '1-1', [true, true, false])).toBe(1);
    expect(addStars(stars, '1-1', [false, false, false])).toBe(0);
    expect(totalStars(stars)).toBe(3);
    expect(hasStar(stars, '1-1', 1)).toBe(true);
  });
  it('give nothing for a run that was not finished', () => {
    const run = { finished: false, place: 1, falls: 0, length: 2000, top: 120 };
    expect(starsFor(ALL_STAGES[0], run)).toEqual([false, false, false]);
  });
  it('read saved stars carefully', () => {
    expect(readStars({ '1-1': 5, '1-2': 9, '9-9': 1, '1-3': 'x' })).toEqual({ '1-1': 5 });
    expect(readStars('nonsense')).toEqual({});
  });
});

describe('race length', () => {
  it('lasts five minutes for the fastest driver, and a sprint is three laps', () => {
    for (const id of TRACK_IDS) {
      const { length } = getTrack(id);
      expect((lapsFor(length, 'full') * length) / 86).toBeGreaterThanOrEqual(300);
      expect(lapsFor(length, 'sprint')).toBe(3);
    }
  });
});

describe('challenge links', () => {
  it('survive the trip', () => {
    const link = challengeLink('https://a.example/game/?room=ABCD#x', {
      track: 'solar',
      lap: 61.2345,
      by: 'Zoë',
    });
    expect(link).not.toContain('room');
    expect(readChallenge(new URL(link).search, known)).toEqual({ track: 'solar', lap: 61.234, by: 'Zoë' });
  });
  it('are not taken on trust', () => {
    expect(readChallenge('?track=nowhere&beat=60', known)).toBeNull();
    expect(readChallenge('?track=solar', known)).toBeNull();
    expect(readChallenge('?track=solar&beat=-3', known)).toBeNull();
    expect(readChallenge('?track=solar&beat=60&by=<img src=x>', known)?.by).toBe('img srcx');
  });
  it('keep to times somebody could drive', () => {
    expect(medalTime('gold', 2000)).toBeGreaterThan(5);
  });
});
