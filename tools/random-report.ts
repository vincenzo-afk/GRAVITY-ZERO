/** Races the AI on many random maps: pnpm tsx tools/random-report.ts <from> <to> */
import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim, type Difficulty } from '@gz/physics';
import { randomTrack } from '@gz/tracks';

const [from, to] = process.argv.slice(2).map(Number);
await initPhysics();
let bad = 0;
let slowest = 0;
for (let seed = from; seed < to; seed++) {
  const t0 = performance.now();
  const track = randomTrack(seed);
  const ms = performance.now() - t0;
  slowest = Math.max(slowest, ms);
  const notes: string[] = [];
  for (const [i, d] of (['beginner', 'intermediate', 'advanced'] as Difficulty[]).entries()) {
    const sim = new RaceSim(track, [{ vehicle: VEHICLES[i], name: 'a' }], { laps: 2 });
    const r = sim.racers[0];
    const ai = new AiDriver(d, seed + 1);
    while (sim.time < 150 && !r.progress.finished) {
      sim.step([ai.think(sim, r)]);
      for (const e of r.car.events)
        if (e.type === 'respawn' || (e.type === 'hit' && e.speed > 20))
          notes.push(`${d[0]}:${e.type}@${r.car.s.toFixed(0)}`);
      r.car.events.length = 0;
    }
    if (!r.progress.finished) notes.push(`${d[0]}:DNF@${r.car.s.toFixed(0)}`);
    sim.dispose();
  }
  if (notes.length) {
    bad++;
    console.log(
      `${seed} ${track.name} ${track.length.toFixed(0)} m`,
      notes.join(' '),
      '| shifts',
      track.shifts.map((n) => `${n.kind[0]}${n.from.toFixed(0)}-${n.to.toFixed(0)}`).join(' '),
      'gaps',
      track.gaps.map((g) => g.from.toFixed(0)).join(' '),
      'bars',
      track.obstacles.map((o) => `${o.s.toFixed(0)}@${o.lat.toFixed(0)}${o.sweep ? '~' : ''}`).join(' '),
    );
  }
}
console.log(
  `${from}-${to}: ${bad} of ${to - from} maps with incidents, slowest build ${slowest.toFixed(0)} ms`,
);
