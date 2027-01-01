/** Drives like a hurried person and reports every fall with its cause. Usage: pnpm falls [runs] [track...] */
import { VEHICLES } from '@gz/config';
import { AiDriver, initPhysics, RaceSim } from '@gz/physics';
import { getTrack, type TrackId } from '@gz/tracks';

const [runs = '12', ...names] = process.argv.slice(2);
const assist = !process.env.RAW;
const ids = (
  names.length ? names : ['meridian', 'helix', 'cathedral', 'random-3', 'random-16', 'random-40', 'random-77']
) as TrackId[];
await initPhysics();
const causes = new Map<string, number>();
let minutes = 0;
for (const id of ids) {
  const track = getTrack(id);
  for (let run = 0; run < +runs; run++) {
    let seed = run * 7919 + 17;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const sim = new RaceSim(track, [{ vehicle: VEHICLES[run % VEHICLES.length], name: 'p' }], {
      laps: 0,
      countdown: 0,
    });
    const me = sim.racers[0];
    const ai = new AiDriver(run % 2 ? 'intermediate' : 'advanced', run + 1);
    let slip = 0,
      until = 0,
      level: 'low' | 'normal' | 'high' = 'normal',
      drift = false,
      boost = false,
      late = 0;
    let last = { surface: -1, lat: 0, s: 0, speed: 0, h: 0, t: 0, shifted: false, level: 'normal', vn: 0 };
    while (sim.time < 75) {
      const i = ai.think(sim, me);
      if (sim.time > until) {
        // Overcorrections, held drifts and late shifts, as people do them.
        until = sim.time + 0.3 + rnd() * 1.2;
        slip = rnd() < 0.45 ? (rnd() - 0.5) * 2 : 0;
        level = rnd() < 0.15 ? 'low' : rnd() < 0.2 ? 'high' : 'normal';
        drift = rnd() < 0.12;
        boost = rnd() < 0.5;
        late = rnd() < 0.25 ? 1 : 0;
      }
      i.steer = Math.max(-1, Math.min(1, i.steer + slip));
      i.level = level;
      i.drift = drift;
      i.boost = boost;
      if (late) i.shift = false;
      (i as { assist?: boolean }).assist = assist;
      sim.step([i]);
      const c = me.car;
      let shifted = false;
      for (const e of c.events) {
        if (e.type === 'shift') shifted = true;
        if (e.type === 'respawn') {
          const sf = track.surfaces[last.surface];
          const end = sf ? sf.frames[sf.frames.length - 1].s : 0;
          const open = sf?.openings.some(
            (o) => last.s > o.from && last.s < o.to && o.side === Math.sign(last.lat),
          );
          const gap = track.gaps.some((g) => Math.abs(g.from - last.s) < 12);
          const cause = last.shifted
            ? 'during shift'
            : gap
              ? 'short jump'
              : end - last.s < 12
                ? 'surface ended, no shift'
                : open && Math.abs(last.lat) > sf.width / 2 - 1.5
                  ? 'off the open side'
                  : `solid deck`;
          causes.set(cause, (causes.get(cause) ?? 0) + 1);
          if (process.env.V && (cause === 'solid deck' || process.env.V === '2'))
            console.log(
              id,
              run,
              cause,
              JSON.stringify(last, (_, v) => (typeof v === 'number' ? +v.toFixed(2) : v)),
              'end',
              end.toFixed(0),
            );
          last.shifted = false;
        }
      }
      c.events.length = 0;
      if (c.surface >= 0)
        last = {
          surface: c.surface,
          lat: c.lat,
          s: c.s,
          speed: c.speed,
          h: c.height,
          t: sim.time,
          shifted: false,
          level: c.level,
          vn: c.vel.dot(c.up),
        };
      else if (shifted) last.shifted = true;
    }
    minutes += sim.time / 60;
    sim.dispose();
  }
}
console.log(Object.fromEntries(causes), `in ${minutes.toFixed(0)} minutes of driving`);
