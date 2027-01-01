/** Where AI drivers crash or fall, over many temperaments: pnpm tsx tools/ai-report.ts <track> [trace seed] */
import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim, type Difficulty } from '@gz/physics';
import { getTrack, type TrackId } from '@gz/tracks';

const id = process.argv[2] as TrackId;
const trace = Number(process.argv[3] ?? 0);
await initPhysics();
const track = getTrack(id);
console.log(
  id,
  'barriers',
  track.obstacles.map((o) => `${o.s.toFixed(0)}@${o.lat}`).join(' '),
  'gaps',
  track.gaps.map((g) => g.from.toFixed(0)).join(' '),
);
for (const d of ['beginner', 'intermediate', 'advanced'] as Difficulty[]) {
  const where = new Map<string, number>();
  let time = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const sim = new RaceSim(track, [{ vehicle: VEHICLES[seed % 3], name: 'a' }], { laps: 3 });
    const ai = new AiDriver(d, seed);
    const r = sim.racers[0];
    const log: string[] = [];
    while (sim.time < 200 && !r.progress.finished) {
      const input = ai.think(sim, r);
      sim.step([input]);
      if (Math.round(sim.time * 60) % 10 === 0)
        log.push(
          `${r.car.s.toFixed(0)} surf${r.car.surface} lat${r.car.lat.toFixed(1)} v${r.car.speed.toFixed(0)} steer${input.steer.toFixed(2)} brake${input.brake.toFixed(1)} ${input.level}`,
        );
      for (const e of r.car.events)
        if (e.type === 'respawn' || (e.type === 'hit' && e.speed > 20)) {
          const key = `${e.type}@${Math.round((e.type === 'respawn' ? Number(log.at(-9)?.split(' ')[0]) : r.car.s) / 10) * 10}`;
          where.set(key, (where.get(key) ?? 0) + 1);
          if (seed === trace && d === 'advanced') console.log(key, '\n ', log.slice(-22).join('\n  '));
        }
      r.car.events.length = 0;
    }
    time += r.progress.finishTime || 200;
    sim.dispose();
  }
  console.log(
    ` ${d} avg race ${(time / 6).toFixed(1)} s`,
    [...where].map(([k, n]) => `${k} x${n}`).join(', ') || 'clean',
  );
}
