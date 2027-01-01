import { getTrack, makeProjection, measureTrack, projectFrames, sampleMain, TRACK_IDS } from '@gz/tracks';
import { describe, expect, it } from 'vitest';

describe.each(TRACK_IDS)('%s', (id) => {
  const t = getTrack(id);
  it('closes its loop', () => {
    const a = t.main[0];
    const b = t.main[t.main.length - 1];
    expect(a.p.distanceTo(b.p)).toBeLessThan(0.1);
    expect(a.u.dot(b.u)).toBeGreaterThan(0.999);
    expect(a.f.dot(b.f)).toBeGreaterThan(0.99);
  });
  it('has driveable arcs and keeps clear of itself', () => {
    const m = measureTrack(t);
    expect(m.minRadius).toBeGreaterThan(50);
    expect(m.clearance).toBeGreaterThan(40);
    expect(m.maxTwist).toBeLessThan(2);
  });
  it('has ordered checkpoints and markings that sit on their surfaces', () => {
    expect([...t.checkpoints].sort((a, b) => a - b)).toEqual(t.checkpoints);
    for (const z of t.zones) {
      const f = t.surfaces[z.surface].frames;
      expect(z.from).toBeGreaterThanOrEqual(f[0].s - 5);
      expect(z.to).toBeLessThanOrEqual(f[f.length - 1].s + 5);
    }
    for (const o of t.obstacles)
      expect(Math.abs(o.lat) + o.sweep + o.half[0]).toBeLessThan(t.surfaces[o.surface].width / 2 + 1);
  });
  it('projects points back to where they were placed', () => {
    const f = makeProjection().frame;
    const p = makeProjection();
    for (let s = 10; s < t.length; s += 37) {
      const m = sampleMain(t, s, f);
      if (m.gap) continue;
      projectFrames(
        t.surfaces[m.surface].frames,
        f.p.clone().addScaledVector(f.r, 5).addScaledVector(f.u, 1),
        p,
      );
      expect(p.lat).toBeCloseTo(5, 0);
      expect(p.h).toBeCloseTo(1, 0);
    }
  });
});
