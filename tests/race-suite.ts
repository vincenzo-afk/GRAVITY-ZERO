import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim, type Difficulty } from '@gz/physics';
import { getTrack, type TrackId } from '@gz/tracks';
import { beforeAll, describe, expect, it } from 'vitest';

function race(id: TrackId, difficulty: Difficulty, vehicles: number[], seed = 1, limit = 200, laps = 3) {
  const sim = new RaceSim(
    getTrack(id),
    vehicles.map((v, i) => ({ vehicle: VEHICLES[v], name: String(i) })),
    { laps },
  );
  const ai = sim.racers.map((_, i) => new AiDriver(difficulty, seed + i));
  let respawns = 0;
  let crashes = 0;
  while (sim.time < limit && !sim.racers.every((r) => r.progress.finished)) {
    sim.step(sim.racers.map((r, i) => ai[i].think(sim, r)));
    for (const r of sim.racers) {
      respawns += r.car.events.filter((e) => e.type === 'respawn').length;
      crashes += r.car.events.filter((e) => e.type === 'hit' && e.speed > 20).length;
      r.car.events.length = 0;
    }
  }
  const result = {
    finished: sim.racers.every((r) => r.progress.finished),
    respawns,
    crashes,
    times: sim.racers.map((r) => r.progress.finishTime),
    laps: sim.racers.map((r) => r.progress.lapTimes.length),
  };
  sim.dispose();
  return result;
}

/** One file per track so that the test runner spreads them over workers. */
export function raceSuite(id: TrackId) {
  beforeAll(() => initPhysics());
  describe(`${id} can be raced`, () => {
    it.each(VEHICLES.map((_, i) => i))('vehicle %i laps alone without falling off', (v) => {
      const r = race(id, 'intermediate', [v]);
      expect(r).toMatchObject({ finished: true, respawns: 0, laps: [3] });
    });
    it.each(['beginner', 'intermediate', 'advanced'] as const)('six %s drivers all finish', (d) => {
      expect(race(id, d, [0, 1, 2, 3, 4, 5]).finished).toBe(true);
    });
    it('drivers rarely hit barriers, whatever their temperament', () => {
      let crashes = 0;
      let respawns = 0;
      for (const d of ['beginner', 'intermediate', 'advanced'] as const)
        for (let seed = 1; seed <= 6; seed++) {
          const r = race(id, d, [seed % VEHICLES.length], seed);
          expect(r.finished).toBe(true);
          crashes += r.crashes;
          respawns += r.respawns;
        }
      // 18 races of 3 laps each.
      expect(crashes).toBeLessThanOrEqual(5);
      expect(respawns).toBeLessThanOrEqual(2);
    });
    it('gives the same result every time and rewards skill', () => {
      const fast = race(id, 'advanced', [0]).times;
      expect(race(id, 'advanced', [0]).times).toEqual(fast);
      expect(race(id, 'beginner', [0]).times[0]).toBeGreaterThan(fast[0]);
    });
  });
}

/** A lap of one of the long courses, alone and in a full grid. */
export function worldSuite(ids: TrackId[]) {
  beforeAll(() => initPhysics());
  describe.each(ids)('%s can be raced', (id) => {
    it('by any craft without falling off', () => {
      let crashes = 0;
      for (const v of VEHICLES.keys()) {
        const r = race(id, 'intermediate', [v], 1, 200, 1);
        expect(r).toMatchObject({ finished: true, respawns: 0 });
        crashes += r.crashes;
      }
      expect(crashes).toBeLessThanOrEqual(1);
    });
    it.each(['beginner', 'advanced'] as const)('by six %s drivers at once', (d) => {
      expect(race(id, d, [0, 1, 2, 3, 4, 5], 1, 200, 1).finished).toBe(true);
    });
  });
}
