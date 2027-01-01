/** A recorded lap: [x,y,z,qx,qy,qz,qw] at a fixed rate. */
export interface GhostLap {
  time: number;
  vehicle: string;
  frames: number[];
}
export const GHOST_RATE = 12;
const STRIDE = 7;

export class GhostRecorder {
  private frames: number[] = [];
  private next = 0;
  reset() {
    this.frames = [];
    this.next = 0;
  }
  sample(
    t: number,
    p: { x: number; y: number; z: number },
    q: { x: number; y: number; z: number; w: number },
  ) {
    if (t + 1e-6 < this.next) return;
    this.next += 1 / GHOST_RATE;
    const r = (v: number, k: number) => Math.round(v * k) / k;
    this.frames.push(
      r(p.x, 100),
      r(p.y, 100),
      r(p.z, 100),
      r(q.x, 1e3),
      r(q.y, 1e3),
      r(q.z, 1e3),
      r(q.w, 1e3),
    );
  }
  finish(time: number, vehicle: string): GhostLap {
    return { time, vehicle, frames: this.frames };
  }
}

/** Fills `out` with the interpolated pose; returns false once the ghost has finished. */
export function sampleGhost(g: GhostLap, t: number, out: number[]): boolean {
  const count = g.frames.length / STRIDE;
  const f = t * GHOST_RATE;
  const i = Math.floor(f);
  if (i < 0 || i >= count - 1) return false;
  const a = i * STRIDE;
  const b = a + STRIDE;
  const k = f - i;
  let dot = 0;
  for (let j = 3; j < 7; j++) dot += g.frames[a + j] * g.frames[b + j];
  const sign = dot < 0 ? -1 : 1;
  for (let j = 0; j < STRIDE; j++) {
    const to = j < 3 ? g.frames[b + j] : g.frames[b + j] * sign;
    out[j] = g.frames[a + j] + (to - g.frames[a + j]) * k;
  }
  const n = Math.hypot(out[3], out[4], out[5], out[6]) || 1;
  for (let j = 3; j < 7; j++) out[j] /= n;
  return true;
}
