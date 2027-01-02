import { HANDLING } from '@gz/config';
import { emptyInput, loopDelta, type VehicleInput } from '@gz/game-core';
import { makeProjection, sampleMain, type Frame, type Obstacle, type Track } from '@gz/tracks';
import { Vector3 } from 'three';
import type { RaceSim, Racer } from './sim';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';

interface Skill {
  /** Share of the theoretical corner speed the driver dares to use. */
  corner: number;
  throttle: number;
  /** 0 never boosts, 1 boosts at the first good chance, and between them the driver sits on a full load. */
  boost: number;
  /** Range of metres into an overlap before shifting. */
  shift: [number, number];
  wander: number;
}
/** Difficulty is judgement only: every driver uses the same vehicle rules. */
export const SKILLS: Record<Difficulty, Skill> = {
  beginner: { corner: 0.78, throttle: 0.84, boost: 0, shift: [4, 30], wander: 2.4 },
  intermediate: { corner: 0.93, throttle: 0.95, boost: 0.5, shift: [6, 26], wander: 1.4 },
  advanced: { corner: 1.05, throttle: 1, boost: 1, shift: [4, 14], wander: 0.6 },
};

const frame: Frame = makeProjection().frame;
const ahead = new Vector3();

function onSurface(track: Track, surface: number, s: number): Frame | null {
  const frames = track.surfaces[surface].frames;
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (s < first.s || s > last.s) return null;
  const i = Math.round(((s - first.s) / (last.s - first.s)) * (frames.length - 1));
  return frames[i];
}

/** Turn rate of a surface at s, 1/m, positive to the right. */
function arc(track: Track, surface: number, s: number): number {
  const a = onSurface(track, surface, s - 6);
  const b = onSurface(track, surface, s + 6);
  return a && b && b.s > a.s ? b.f.clone().sub(a.f).dot(a.r) / (b.s - a.s) : 0;
}

export class AiDriver {
  private skill: Skill;
  private lane: number;
  private base: number;
  private seed: number;
  private shiftAt: number;
  private stuck = 0;
  /** Seconds the boost has been loaded. */
  private readyFor = 0;
  private reverse = 0;
  /** Side chosen for the barrier ahead, kept until it is passed. */
  private dodge = 0;
  private ahead: Obstacle | null = null;
  private lastShiftFrom = -1;

  constructor(difficulty: Difficulty, seed: number) {
    this.skill = SKILLS[difficulty];
    this.seed = (seed * 9301 + 49297) % 233280;
    this.base = this.lane = (this.random() - 0.5) * 9;
    this.shiftAt = this.pickShift();
  }

  private random() {
    this.seed = (this.seed * 9301 + 49297) % 233280;
    return this.seed / 233280;
  }
  private pickShift() {
    const [a, b] = this.skill.shift;
    return a + this.random() * (b - a);
  }

  /**
   * Distance from the lane sets a course, course error sets a turn rate, and the
   * arc itself is fed forward. Steering on distance directly would weave.
   */
  private holdLane(track: Track, car: Racer['car']): number {
    const here = onSurface(track, car.surface, car.s);
    if (!here) return 0;
    const v = Math.max(10, car.speed);
    const course = Math.atan2(car.vel.dot(here.r), Math.max(5, car.vel.dot(here.f)));
    const want = Math.max(-0.22, Math.min(0.22, (this.lane - car.lat) / (0.75 * v)));
    const yaw = arc(track, car.surface, car.s + v * 0.16) * v + 3.6 * (want - course);
    const fast = Math.min(1, v / car.cfg.maxSpeed);
    const most = car.cfg.steeringResponse * (1 + (HANDLING.highSpeedSteer - 1) * fast);
    return Math.max(-1, Math.min(1, yaw / most));
  }

  private pointAt(car: Racer['car'], f: Frame): number {
    ahead.copy(f.p).addScaledVector(f.r, this.lane).sub(car.pos);
    const angle = Math.atan2(ahead.dot(car.right), Math.max(1, ahead.dot(car.fwd)));
    return Math.max(-1, Math.min(1, angle * 3.4));
  }

  think(sim: RaceSim, me: Racer): VehicleInput {
    const { track } = sim;
    const car = me.car;
    const input = emptyInput();
    const speed = car.speed;
    const L = track.length;

    // Aim point: stay on the surface underfoot even where the route moves off it.
    const look = 9 + speed * 0.42;
    const sAhead = (car.s + look) % L;
    let f: Frame | null = car.grounded ? onSurface(track, car.surface, sAhead) : null;
    if (!f && car.shifting) f = onSurface(track, car.target, sAhead);
    if (!f) {
      sampleMain(track, sAhead, frame);
      f = frame;
    }

    let want = this.base + Math.sin(sim.time * 0.5 + this.base) * this.skill.wander;
    for (const z of track.zones) {
      const d = loopDelta(car.s, z.from, L);
      if (z.kind === 'boost' && z.surface === car.surface && d > 0 && d < 90) want = z.lat;
    }
    for (const o of sim.racers) {
      if (o === me || o.car.surface !== car.surface) continue;
      const d = loopDelta(car.s, o.car.s, L);
      if (d > 0 && d < 16 && Math.abs(o.car.lat - car.lat) < 2.6 && speed > o.car.speed - 2)
        want = o.car.lat + (car.lat >= o.car.lat ? 3.4 : -3.4);
    }
    let dodging = false;
    // One at a time, nearest first: steering for the barrier after next means hitting the next.
    let next = track.obstacles[0];
    let near = Infinity;
    for (const o of track.obstacles) {
      const d = loopDelta(car.s, o.s, L);
      if (d >= -3 && d < near) [next, near] = [o, d];
    }
    if (near <= 190) {
      const [o, d] = [next, near];
      if (o !== this.ahead) this.dodge = 0;
      this.ahead = o;
      // Judge a moving barrier by where it will be on arrival.
      const eta = sim.time + Math.max(0, d) / Math.max(20, speed);
      const at = o.lat + (o.sweep ? Math.sin((eta * Math.PI * 2) / o.period) * o.sweep : 0);
      const reach = o.half[0] + 3;
      if (this.dodge || Math.abs(want - at) < reach) {
        let side = this.dodge;
        // Stay with a side once chosen, unless the barrier is swinging over to close it.
        if (!side || (o.sweep && at * side > 1.4))
          side = Math.abs(at) > 0.4 ? -Math.sign(at) : car.lat >= at ? 1 : -1;
        this.dodge = side;
        dodging = true;
        want = at + side * reach;
      }
    }
    if (!dodging) this.dodge = 0;
    // Nothing can be corrected in mid-air, so square up before a gap.
    const leap = track.gaps.some((g) => {
      const d = loopDelta(car.s, g.from, L);
      return d > 0 && d < 130;
    });
    if (leap && !dodging) want = 0;
    want = Math.max(-7, Math.min(7, want));
    this.lane += Math.max(-0.12, Math.min(0.12, want - this.lane));

    input.steer = car.grounded ? this.holdLane(track, car) : this.pointAt(car, f);

    // Slow for the tightest arc within braking distance.
    let limit = Infinity;
    let tight = 0;
    for (let d = 0; d < 110; d += 10) {
      const m = sampleMain(track, car.s + d, frame);
      const k = Math.abs(m.curve);
      if (d < 40) tight = Math.max(tight, k);
      if (k < 0.002) continue;
      const corner = (car.cfg.steeringResponse * 0.6 * this.skill.corner) / k;
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 30 * d));
    }
    if (speed > limit + 2) input.brake = Math.min(1, (speed - limit) / 12);
    else if (speed < limit) input.throttle = this.skill.throttle;
    if (tight > 0.011) input.level = 'high';
    this.readyFor = car.boostTank >= 1 ? this.readyFor + sim.dt : 0;
    input.boost =
      !leap &&
      this.skill.boost > 0 &&
      tight < 0.003 &&
      limit > 95 &&
      (car.boosting || this.readyFor > (1 - this.skill.boost) * 8);

    for (const n of track.shifts) {
      if (n.fromSurface !== car.surface) continue;
      const into = car.s - n.from;
      if (into < 0 || car.s > n.to) continue;
      if (this.lastShiftFrom !== n.fromSurface) {
        this.lastShiftFrom = n.fromSurface;
        this.shiftAt = this.pickShift();
      }
      input.boost = false;
      if (into > this.shiftAt && car.energy.ready) {
        input.aimX = n.kind === 'left' ? -1 : n.kind === 'right' ? 1 : 0;
        input.aimY = n.kind === 'ceiling' ? 1 : 0;
        input.shift = car.picked !== null || into > 60;
      }
    }

    this.stuck = speed < 4 && sim.time > 3 && car.hold <= 0 ? this.stuck + sim.dt : 0;
    if (this.stuck > 0.4 && this.reverse <= 0) this.reverse = 1;
    if (this.reverse > 0) {
      this.reverse -= sim.dt;
      input.throttle = 0;
      input.brake = 1;
      input.steer *= -1;
    }
    if (this.stuck > 2.5) {
      input.respawn = true;
      this.stuck = 0;
    }
    return input;
  }
}
