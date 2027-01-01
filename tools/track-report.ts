/** Prints geometry health for every track: length, tightest arcs and closest self-approach. */
import { getTrack, measureTrack, TRACK_IDS } from '@gz/tracks';

for (const id of TRACK_IDS) {
  const t = getTrack(id);
  const m = measureTrack(t);
  console.log(`\n${t.name}  length ${t.length.toFixed(0)} m, ${t.surfaces.length} surfaces`);
  console.log(
    `  tightest radius ${m.minRadius.toFixed(0)} m at ${m.minRadiusAt.toFixed(0)}, twist ${m.maxTwist.toFixed(2)} deg/m`,
  );
  console.log(
    `  closest self-approach ${m.clearance.toFixed(0)} m between ${m.clearanceAt.map((v) => v.toFixed(0))}`,
  );
  if (process.argv.includes('-v'))
    for (const c of t.main.filter((_, i) => i % 12 === 0))
      console.log(
        `   s${c.s.toFixed(0).padStart(5)} p ${c.p
          .toArray()
          .map((v) => v.toFixed(0))
          .join(',')} f ${c.f
          .toArray()
          .map((v) => v.toFixed(1))
          .join(',')} u ${c.u
          .toArray()
          .map((v) => v.toFixed(1))
          .join(',')}`,
      );
}
