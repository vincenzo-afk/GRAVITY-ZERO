import { describe, expect, it } from 'vitest';
import {
  CONTROL_IDS,
  CONTROLS,
  defaultLayout,
  defaultTouch,
  inUse,
  lean,
  mirror,
  sanitizeTouch,
  toSpot,
  type Box,
  type Layout,
  type TouchSettings,
} from '../apps/client/src/input/layout';

const phone: Box = { width: 844, height: 390, l: 14, r: 14, t: 12, b: 14, unit: 58.5 };
const upright: Box = { ...phone, width: 390, height: 844 };
const centre = (l: Layout, id: keyof Layout, b: Box) => ({
  x: l[id].x >= 0 ? b.l + l[id].x * b.unit : b.width - b.r + l[id].x * b.unit,
  y: l[id].y >= 0 ? b.height - b.b - l[id].y * b.unit : b.t - l[id].y * b.unit,
});
const overlaps = (t: TouchSettings, b: Box) => {
  const ids = CONTROL_IDS.filter((id) => inUse(id, t));
  return ids.flatMap((a, i) =>
    ids.slice(i + 1).filter((c) => {
      const [p, q] = [centre(t.layout, a, b), centre(t.layout, c, b)];
      return (
        Math.abs(p.x - q.x) < ((CONTROLS[a].w + CONTROLS[c].w) / 2) * b.unit &&
        Math.abs(p.y - q.y) < ((CONTROLS[a].h + CONTROLS[c].h) / 2) * b.unit
      );
    }),
  );
};

describe('touch controls', () => {
  it('do not overlap by default, in either hand, direction or way of steering', () => {
    for (const box of [phone, upright])
      for (const steering of ['slide', 'buttons', 'tilt'] as const)
        for (const layout of [defaultLayout(), mirror(defaultLayout())])
          expect(overlaps({ ...defaultTouch(), steering, auto: false, layout }, box)).toEqual([]);
  });
  it('mirror back to where they were, with left still left of right', () => {
    const d = defaultLayout();
    const m = mirror(d);
    expect(mirror(m)).toEqual(d);
    expect(m.shiftLeft.x).toBeLessThan(m.shiftRight.x);
    expect(m.left.x).toBeLessThan(m.right.x);
  });
  it('stay on the screen wherever they are dropped', () => {
    for (const [x, y] of [
      [-500, -500],
      [9999, 9999],
      [400, 200],
    ]) {
      const spot = toSpot(x, y, 'boost', 1.5, phone);
      const c = centre({ ...defaultLayout(), boost: spot }, 'boost', phone);
      const half = 0.75 * phone.unit - 1;
      expect(c.x).toBeGreaterThan(half);
      expect(c.x).toBeLessThan(phone.width - half);
      expect(c.y).toBeGreaterThan(half);
      expect(c.y).toBeLessThan(phone.height - half);
    }
    const c = centre({ ...defaultLayout(), boost: toSpot(300, 250, 'boost', 1, phone) }, 'boost', phone);
    expect(Math.hypot(c.x - 300, c.y - 250)).toBeLessThan(1);
  });
  it('survive damaged settings, and never lose the pause button', () => {
    for (const bad of [null, 7, 'x', { layout: 3, size: 'big', steering: 'mind' }])
      expect(sanitizeTouch(bad)).toEqual(defaultTouch());
    const t = sanitizeTouch({
      size: 99,
      layout: { pause: { x: NaN, y: 1, k: 50, off: true }, boost: { x: 1, y: 1, k: 1, off: true } },
    });
    expect(t.size).toBe(1.5);
    expect(t.layout.pause).toEqual({ x: defaultLayout().pause.x, y: 1, k: 2 });
    expect(t.layout.boost.off).toBe(true);
  });
  it('read a lean to the right as positive, however the phone is held', () => {
    // Upright: leaning right lowers the right side, which is gamma at a slight recline.
    expect(lean(60, 20, 0)).toBeGreaterThan(0.1);
    expect(lean(60, -20, 0)).toBeLessThan(-0.1);
    // On its side with the top to the left: leaning right lifts the top.
    expect(lean(20, -60, 90)).toBeCloseTo(20 * (Math.PI / 180), 2);
    expect(lean(-20, 60, 270)).toBeCloseTo(20 * (Math.PI / 180), 2);
    expect(lean(0, -60, 90)).toBeCloseTo(0);
  });
});
