import { loopDistance } from './util';
import type { Track } from './geometry';

/** Geometry checks shared by the report tool and the tests. */
export function measureTrack(t: Track) {
  let minRadius = Infinity;
  let minRadiusAt = 0;
  let maxTwist = 0;
  for (const s of t.surfaces)
    for (let i = 1; i < s.frames.length; i++) {
      const a = s.frames[i - 1];
      const b = s.frames[i];
      const ds = a.p.distanceTo(b.p);
      const bend = a.f.angleTo(b.f) / ds;
      if (1 / bend < minRadius) {
        minRadius = 1 / bend;
        minRadiusAt = a.s;
      }
      const u = b.u.clone().addScaledVector(a.f, -b.u.dot(a.f)).normalize();
      maxTwist = Math.max(maxTwist, ((u.angleTo(a.u) / ds) * 180) / Math.PI);
    }
  let clearance = Infinity;
  let clearanceAt = [0, 0];
  for (const a of t.surfaces)
    for (const b of t.surfaces)
      for (let i = 0; i < a.frames.length; i += 3)
        for (let j = 0; j < b.frames.length; j += 3) {
          const p = a.frames[i];
          const q = b.frames[j];
          if (loopDistance(p.s, q.s, t.length) < 110) continue;
          const d = p.p.distanceTo(q.p);
          if (d < clearance) {
            clearance = d;
            clearanceAt = [p.s, q.s];
          }
        }
  return { minRadius, minRadiusAt, maxTwist, clearance, clearanceAt };
}
