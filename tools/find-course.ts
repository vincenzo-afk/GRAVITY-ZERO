/**
 * Searches for a roll of the dice that lays a sound course from a recipe in packages/tracks/src/worlds.ts:
 * `pnpm tsx tools/find-course.ts coaster 50`. It must keep clear of itself and be raced without a fall.
 */
import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim, type Difficulty } from '@gz/physics';
import { measureTrack, worldTrack, type Track, type TrackBuilder, type WorldId } from '@gz/tracks';

const which = process.argv[2] as WorldId;
const end = Date.now() + +(process.argv[3] ?? 50) * 1000;
await initPhysics();

function race(t: Track, difficulty: Difficulty, v: number, seed: number) {
  const sim = new RaceSim(t, [{ vehicle: VEHICLES[v], name: '' }], { laps: 1 });
  const ai = new AiDriver(difficulty, seed);
  let bad = 0;
  const me = sim.racers[0];
  while (sim.time < 110 && !me.progress.finished) {
    sim.step([ai.think(sim, me)]);
    bad += me.car.events.filter((e) => e.type === 'respawn' || (e.type === 'hit' && e.speed > 20)).length;
    me.car.events.length = 0;
  }
  const time = me.progress.finished ? me.progress.finishTime : Infinity;
  sim.dispose();
  return { bad, time };
}

const DRIVES: [Difficulty, number, number][] = [
  ['intermediate', 1, 2],
  ['advanced', 0, 4],
  ['beginner', 2, 3],
  ['advanced', 4, 6],
  ['intermediate', 3, 1],
  ['beginner', 5, 5],
  ['advanced', 1, 9],
];
let best = { bad: Infinity, text: 'nothing sound' };
let [seed, closed, clear] = [0, 0, 0];
while (Date.now() < end && best.bad > 0) {
  seed++;
  const { p, f } = (worldTrack(which, seed, false) as TrackBuilder).cursor;
  const gap = p.length();
  // Most ends are hopelessly placed, and this is the cheap way to tell.
  if (gap < 150 || gap > 900 || Math.abs(p.y) > 130 || f.dot(p.clone().negate().normalize()) < 0.15) continue;
  closed++;
  const t = worldTrack(which, seed) as Track;
  const m = measureTrack(t);
  if (m.minRadius < 58 || m.clearance < 45 || m.maxTwist > 1.7 || t.length < 3600) continue;
  const low = Math.min(...t.surfaces.map((s) => s.min.y));
  if (low < -130) continue;
  clear++;
  let bad = 0;
  const times: number[] = [];
  for (const [d, v, s] of DRIVES) {
    const r = race(t, d, v, s);
    bad += r.time === Infinity ? 99 : r.bad;
    times.push(r.time);
    if (bad >= best.bad) break;
  }
  if (bad < best.bad)
    best = {
      bad,
      text: `seed ${seed}, ${t.length.toFixed(0)} m, radius ${m.minRadius.toFixed(0)}, clearance ${m.clearance.toFixed(0)}, lowest ${low.toFixed(0)}, laps ${times.map((x) => x.toFixed(0))}`,
    };
}
console.log(`${which}: ${seed} tried, ${closed} closed, ${clear} clear, faults ${best.bad}: ${best.text}`);
