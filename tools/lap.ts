/** Headless lap: pnpm tsx tools/lap.ts <track> [difficulty] [field size] [-v] */
import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim, type Difficulty } from '@gz/physics';
import { getTrack, type TrackId } from '@gz/tracks';

const [id, diff = 'advanced', n = '1'] = process.argv.slice(2);
await initPhysics();
const sim = new RaceSim(
  getTrack(id as TrackId),
  Array.from({ length: +n }, (_, i) => ({ vehicle: VEHICLES[i % 3], name: `${VEHICLES[i % 3].name}${i}` })),
  { laps: 3 },
);
const ai = sim.racers.map((_, i) => new AiDriver(diff as Difficulty, i + 1));
const log = process.argv.includes('-v');
const t0 = performance.now();
while (sim.time < 300 && !sim.racers.every((r) => r.progress.finished)) {
  sim.step(sim.racers.map((r, i) => ai[i].think(sim, r)));
  if (process.argv.includes('-t') && Math.round(sim.time * 60) % 12 === 0) {
    const c = sim.racers[0].car;
    console.log(
      sim.time.toFixed(1),
      's',
      c.s.toFixed(0),
      'surf',
      c.surface,
      '>',
      c.target,
      'lat',
      c.lat.toFixed(1),
      'h',
      c.height.toFixed(1),
      'v',
      c.speed.toFixed(0),
      'cand',
      c.targets.map((t) => t.surface.id + ':' + t.score.toFixed(2)).join(' '),
    );
  }
  for (const r of sim.racers) {
    for (const e of r.car.events)
      if (log || e.type === 'respawn')
        console.log(
          sim.time.toFixed(1),
          r.name,
          JSON.stringify(e),
          's',
          r.car.s.toFixed(0),
          'v',
          r.car.speed.toFixed(0),
          'lat',
          r.car.lat.toFixed(1),
        );
    r.car.events.length = 0;
  }
}
for (const r of sim.order())
  console.log(
    id,
    diff,
    r.name,
    r.progress.lapTimes.map((t) => t.toFixed(2)).join(' '),
    r.progress.finished ? 'FIN' : `DNF lap ${r.progress.lap} s ${r.car.s.toFixed(0)}`,
  );
console.log(
  `sim cost ${((((performance.now() - t0) / (sim.time + 3.2)) * 1000) / 60 / 1000).toFixed(3)} ms/tick`,
);
