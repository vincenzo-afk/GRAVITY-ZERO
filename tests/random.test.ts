import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim } from '@gz/physics';
import { getTrack, MAX_SEED, measureTrack, randomId, randomTrack, seedOf, type TrackId } from '@gz/tracks';
import { beforeAll, describe, expect, it } from 'vitest';

describe('random maps', () => {
  beforeAll(() => initPhysics());

  it('reads its number back from an id and rejects anything else', () => {
    expect(seedOf(randomId(417))).toBe(417);
    for (const bad of ['meridian', 'random-', 'random-1x', 'random--1', `random-${MAX_SEED + 1}`])
      expect(seedOf(bad)).toBeNull();
    for (let i = 0; i < 50; i++) expect(seedOf(randomId())).not.toBeNull();
  });

  it('gives the same map for the same number, and different maps otherwise', () => {
    const shape = (seed: number) => randomTrack(seed).main.map((m) => m.p.toArray().map((n) => n.toFixed(3)));
    expect(shape(42)).toEqual(shape(42));
    expect(new Set([1, 2, 3, 4, 5, 6].map((s) => randomTrack(s).length.toFixed(3))).size).toBe(6);
  });

  it('is always a closed, roomy, ordered course', () => {
    for (let seed = 500; seed < 540; seed++) {
      const t = randomTrack(seed);
      const m = measureTrack(t);
      const end = t.main[t.main.length - 1];
      expect(end.p.distanceTo(t.main[0].p)).toBeLessThan(0.1);
      expect(m.minRadius).toBeGreaterThan(60);
      expect(m.clearance).toBeGreaterThan(45);
      expect(m.maxTwist).toBeLessThan(2);
      expect(t.shifts.length).toBeGreaterThanOrEqual(2);
      expect(t.checkpoints.length).toBeGreaterThanOrEqual(4);
      expect([...t.checkpoints].sort((a, b) => a - b)).toEqual(t.checkpoints);
      for (const o of t.obstacles)
        expect(Math.abs(o.lat) + o.sweep + o.half[0]).toBeLessThan(t.surfaces[o.surface].width / 2 + 1);
    }
  });

  it.each([10, 11, 12, 13, 14, 15])('map %i can be raced by a full grid', (seed) => {
    const id: TrackId = randomId(seed);
    const sim = new RaceSim(
      getTrack(id),
      [0, 1, 2, 0, 1, 2].map((v, i) => ({ vehicle: VEHICLES[v], name: String(i) })),
      { laps: 1 },
    );
    const ai = sim.racers.map((_, i) => new AiDriver('intermediate', i + 1));
    while (sim.time < 120 && !sim.racers.every((r) => r.progress.finished))
      sim.step(sim.racers.map((r, i) => ai[i].think(sim, r)));
    expect(sim.racers.every((r) => r.progress.finished)).toBe(true);
    sim.dispose();
  });
});
