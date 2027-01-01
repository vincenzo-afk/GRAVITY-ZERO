import { RACE } from '@gz/config';
import type { RaceTrackInfo } from './race';

/** Checkpoint mode: a clock that only gates can refill, tighter every lap. */
export class RushClock {
  left = RACE.rushStart;
  expired = false;
  constructor(private track: RaceTrackInfo) {
    this.left += this.section(1, 0);
  }
  /** Seconds granted for driving from the previous gate to gate `next`. */
  section(next: number, lap: number): number {
    const { checkpoints, length } = this.track;
    const to = next === 0 ? length : checkpoints[next];
    const from = checkpoints[(next - 1 + checkpoints.length) % checkpoints.length];
    return (to - from) / (RACE.rushPace * (1 + lap * 0.12));
  }
  /** Returns the time added for the section that now begins. */
  gate(next: number, lap: number): number {
    const add = this.section(next, lap);
    this.left += add;
    return add;
  }
  update(dt: number) {
    if (this.expired) return;
    this.left = Math.max(0, this.left - dt);
    if (this.left === 0) this.expired = true;
  }
}
