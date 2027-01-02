import { RACE } from '@gz/config';

export type RaceLength = 'full' | 'sprint';
/** Enough laps to keep even the fastest driver busy for five minutes, or just a few. */
export const lapsFor = (trackLength: number, length: RaceLength) =>
  length === 'sprint'
    ? RACE.laps
    : Math.max(RACE.laps, Math.ceil((RACE.fullTime * RACE.fastest) / trackLength));

export interface RaceTrackInfo {
  length: number;
  /** Distances along the route. The first is the start/finish line. */
  checkpoints: number[];
}

export type RaceEvent =
  | { type: 'checkpoint'; index: number; time: number }
  | { type: 'lap'; lap: number; lapTime: number; time: number }
  | { type: 'finish'; time: number }
  | { type: 'missed'; index: number };

/** Shortest signed distance from a to b on a loop. */
export function loopDelta(a: number, b: number, length: number): number {
  let d = (b - a) % length;
  if (d > length / 2) d -= length;
  if (d < -length / 2) d += length;
  return d;
}

/**
 * Tracks one racer's checkpoint order, laps and finish. It is told where the
 * vehicle is; it never trusts a caller's claim that a lap is complete.
 */
export class RaceProgress {
  lap = 0;
  /** Index of the gate that must be crossed next. */
  next = 1;
  last = 0;
  finished = false;
  finishTime = 0;
  lapStart = 0;
  lapTimes: number[] = [];
  missed = false;
  private s: number;
  constructor(
    private track: RaceTrackInfo,
    public laps: number,
    startS: number,
  ) {
    this.s = startS;
  }

  /** Monotonic distance used for standings. */
  get distance(): number {
    const { length, checkpoints } = this.track;
    const from = checkpoints[this.last];
    const target = this.next === 0 ? length : checkpoints[this.next];
    const into = Math.min(target - from, loopDelta(from, this.s, length));
    return this.lap * length + from + into;
  }

  update(s: number, time: number, withinGate: boolean): RaceEvent[] {
    const { length, checkpoints } = this.track;
    const events: RaceEvent[] = [];
    const gate = checkpoints[this.next];
    const before = loopDelta(this.s, gate, length);
    const after = loopDelta(s, gate, length);
    const step = loopDelta(this.s, s, length);
    this.s = s;
    if (this.finished) return events;

    const crossed = before > 0 && after <= 0 && step > 0 && step < length / 4;
    if (crossed && withinGate) {
      this.missed = false;
      this.last = this.next;
      if (this.next === 0) {
        const lapTime = time - this.lapStart;
        this.lap++;
        this.lapStart = time;
        this.lapTimes.push(lapTime);
        events.push({ type: 'lap', lap: this.lap, lapTime, time });
        if (this.laps > 0 && this.lap >= this.laps) {
          this.finished = true;
          this.finishTime = time;
          events.push({ type: 'finish', time });
        }
      } else {
        events.push({ type: 'checkpoint', index: this.next, time });
      }
      this.next = (this.next + 1) % checkpoints.length;
    } else if (!this.missed && after < -25 && after > -length / 4) {
      this.missed = true;
      events.push({ type: 'missed', index: this.next });
    } else if (this.missed && after > 0) {
      this.missed = false;
    }
    return events;
  }

  /** Call after the vehicle is put back at its latest valid checkpoint. */
  relocate(s: number) {
    this.s = s;
    this.missed = false;
  }
}

export function standings<T extends { progress: RaceProgress }>(racers: T[]): T[] {
  return [...racers].sort((a, b) => {
    if (a.progress.finished && b.progress.finished) return a.progress.finishTime - b.progress.finishTime;
    if (a.progress.finished !== b.progress.finished) return a.progress.finished ? -1 : 1;
    return b.progress.distance - a.progress.distance;
  });
}
