import { VEHICLES } from '@gz/config';
import { emptyInput } from '@gz/game-core';
import { initPhysics, RaceSim } from '@gz/physics';
import { getTrack, TRACK_IDS } from '@gz/tracks';
import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => initPhysics());

/** Full throttle from a standstill at `s` with the wheel held. Returns the longest time spent going nowhere. */
function longestStop(id: (typeof TRACK_IDS)[number], s: number, lat: number, steer: number) {
  const sim = new RaceSim(getTrack(id), [{ vehicle: VEHICLES[0], name: 'A' }], { laps: 3, countdown: 0 });
  const { car } = sim.racers[0];
  car.place(s, lat, 20);
  let still = 0;
  let worst = 0;
  for (let t = 0; t < 7; t += sim.dt) {
    sim.step([{ ...emptyInput(), throttle: 1, steer, assist: true }]);
    still = car.speed < 2 && car.hold <= 0 ? still + sim.dt : 0;
    worst = Math.max(worst, still);
  }
  sim.dispose();
  return worst;
}

describe.each(TRACK_IDS)('nobody is trapped on %s', (id) => {
  const track = getTrack(id);
  it('steering into the wall the signs point at shifts onto it', () => {
    for (const n of track.shifts) {
      if (n.kind === 'ceiling') continue;
      for (const steer of [0.4, 1])
        expect(longestStop(id, n.from - 20, 0, n.kind === 'right' ? steer : -steer)).toBeLessThan(2);
    }
  });
  it('driving straight into a barrier ends beside it', () => {
    for (const o of track.obstacles) expect(longestStop(id, o.s - 40, o.lat, 0)).toBeLessThan(2);
  });
});
