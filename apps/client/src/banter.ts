import { line, type Moment } from '@gz/game-core';
import type { Racer, RaceSim } from '@gz/physics';

/** Seconds between remarks, so that they stay funny. */
const QUIET = 9;

/** Watches the order and the falls, and gives computer drivers something to say about them. */
export class Banter {
  private next = 6;
  private checked = 0;
  private ahead = new Map<string, boolean>();
  private held = new Set<number>();
  private home = new Set<number>();
  constructor(private sim: RaceSim) {}

  listen(isBot: (r: Racer) => boolean, people: Racer[]): { i: number; n: number } | null {
    const { sim } = this;
    if (sim.time < 3 || sim.time - this.checked < 0.4) return null;
    this.checked = sim.time;
    let found: { bot: Racer; moment: Moment } | null = null;
    const bots = sim.racers.filter(isBot);
    for (const p of people) {
      const down = p.car.hold > 0;
      const fell = down && !this.held.has(p.index);
      if (down) this.held.add(p.index);
      else this.held.delete(p.index);
      const done = p.progress.finished && !this.home.has(p.index);
      if (done) this.home.add(p.index);
      for (const bot of bots) {
        const gap = bot.progress.distance - p.progress.distance;
        const key = `${bot.index}/${p.index}`;
        const was = this.ahead.get(key);
        // A few metres of slack, so two craft side by side do not argue.
        const now = gap > 4 ? true : gap < -4 ? false : was;
        if (now !== undefined) this.ahead.set(key, now);
        if (Math.abs(gap) > 220) continue;
        if (fell) found = { bot, moment: 'fall' };
        else if (done && bot.progress.finished) found = { bot, moment: 'finish' };
        else if (p.progress.finished || bot.progress.finished) continue;
        else if (was !== undefined && now !== was) found ??= { bot, moment: now ? 'passing' : 'passed' };
      }
    }
    if (!found || sim.time < this.next) return null;
    this.next = sim.time + QUIET;
    return { i: found.bot.index, n: line(found.moment) };
  }
}
