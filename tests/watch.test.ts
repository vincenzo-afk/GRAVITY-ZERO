import { describe, expect, it } from 'vitest';
import { flat } from '../apps/client/src/rendering/watch';

const picture = (at: (i: number) => number) =>
  Uint8Array.from({ length: 960 * 4 }, (_, i) => (i % 4 === 3 ? 255 : at(i >> 2)));

describe('the watch on the picture', () => {
  it('knows a blank picture, even with film grain on it', () => {
    expect(flat(picture(() => 240))).toBe(true);
    expect(flat(picture((i) => 200 + ((i * 7919) % 17)))).toBe(true);
  });
  it('accepts any picture with something in it', () => {
    expect(flat(picture((i) => (i > 440 && i < 520 ? 90 : 60)))).toBe(false);
    expect(flat(picture((i) => 40 + i / 40))).toBe(false);
    expect(flat(new Uint8Array(0))).toBe(false);
  });
});
