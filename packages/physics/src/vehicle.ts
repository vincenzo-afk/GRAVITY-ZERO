import type RAPIER from '@dimforge/rapier3d-compat';
import { ASSIST, GRAVITY, HANDLING, RACE, type GravityLevel, type VehicleConfig } from '@gz/config';
import { GravityEnergy, loopDelta, type VehicleInput } from '@gz/game-core';
import {
  locate,
  makeProjection,
  nearSurface,
  projectFrames,
  sampleMain,
  type Frame,
  type Surface,
  type Track,
} from '@gz/tracks';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { findTargets, pickTarget, type GravityTarget } from './targeting';
import { flatten, rotateToward } from './vectors';

export type VehicleEvent =
  | { type: 'shift' }
  | { type: 'denied' }
  | { type: 'land'; speed: number }
  | { type: 'pad' }
  | { type: 'charge' }
  | { type: 'boost' }
  | { type: 'boostReady' }
  | { type: 'boostLoading' }
  | { type: 'hit'; speed: number }
  | { type: 'scrape' }
  | { type: 'respawn' };

const proj = makeProjection();
const best = makeProjection();
const q = new Quaternion();
const m = new Matrix4();
const back = new Vector3();
const tmp = new Vector3();
const mainFrame: Frame = makeProjection().frame;

const LEVELS: Record<GravityLevel, number> = {
  low: GRAVITY.lowStrength,
  normal: GRAVITY.defaultStrength,
  high: GRAVITY.highStrength,
};

/** Drives one rigid body: gravity, surface holding, steering and recovery. */
export class VehicleController {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  readonly fwd = new Vector3(0, 0, -1);
  readonly up = new Vector3(0, 1, 0);
  readonly right = new Vector3(1, 0, 0);
  readonly rot = new Quaternion();
  /** Unit vector opposing the current pull. */
  readonly gravityUp = new Vector3(0, 1, 0);
  readonly energy: GravityEnergy;
  /** Surface currently holding the vehicle, -1 in the air. */
  surface = -1;
  lat = 0;
  height = 0;
  s = 0;
  /** Surface being shifted to, -1 when none. */
  target = -1;
  shifting = false;
  airTime = 0;
  lostTime = 0;
  hold = 0;
  /** 0..1. Empty at the start: every boost has to be loaded first. */
  boostTank = 0;
  boosting = false;
  drifting = false;
  padTime = 0;
  fieldTime = 0;
  field: GravityLevel | null = null;
  locked = false;
  level: GravityLevel = 'normal';
  steer = 0;
  /** Engine output, which lags the throttle. */
  spool = 0;
  /** 0..1, how fully the vehicle sits in another's slipstream. */
  draft = 0;
  events: VehicleEvent[] = [];
  targets: GravityTarget[] = [];
  picked: GravityTarget | null = null;

  private yaw = 0;
  /** The button was let go since the last boost, so holding it down never fires the next one. */
  private boostArmed = true;
  private closing = 0;
  private lastSurface = -1;
  private surfaceUp = new Vector3(0, 1, 0);
  private rollAxis = new Vector3();
  private pull = new Vector3();
  private expected = new Vector3();
  private scrapeCooldown = 0;
  /** Seconds spent pressed against the wall that the route goes on to. */
  private lean = 0;
  /** Seconds spent going nowhere under power, and then how long it still slides round what is in the way. */
  private blocked = 0;
  private slip = 0;
  private previousSurface = -1;

  constructor(
    readonly cfg: VehicleConfig,
    private track: Track,
    private body: RAPIER.RigidBody,
    infiniteEnergy: boolean,
  ) {
    this.energy = new GravityEnergy(GRAVITY, cfg.energyRegen, infiniteEnergy);
  }

  get speed() {
    return this.vel.length();
  }
  get grounded() {
    return this.surface >= 0;
  }
  /** Pull currently applied, m/s². */
  get gravityStrength() {
    return this.shifting ? GRAVITY.shiftStrength * this.cfg.gravityTransition : LEVELS[this.level];
  }

  /** Put the vehicle on the racing line at route distance s. */
  place(s: number, lat: number, speed: number) {
    const a = sampleMain(this.track, s, mainFrame);
    const f = mainFrame;
    this.pos.copy(f.p).addScaledVector(f.r, lat).addScaledVector(f.u, HANDLING.hoverHeight);
    this.fwd.copy(f.f);
    this.up.copy(f.u);
    this.gravityUp.copy(f.u);
    this.surfaceUp.copy(f.u);
    this.vel.copy(f.f).multiplyScalar(speed);
    this.expected.copy(this.vel);
    this.surface = this.lastSurface = a.surface;
    this.target = -1;
    this.shifting = false;
    this.airTime = this.lostTime = this.yaw = this.padTime = this.fieldTime = 0;
    this.s = f.s;
    this.lat = lat;
    this.syncBasis();
    this.commit();
  }

  respawn(s: number) {
    this.place(s, 0, 0);
    this.hold = RACE.respawnHold;
    this.energy.add(50);
    this.events.push({ type: 'respawn' });
  }

  /** This craft as a list of numbers, for other players. `time` is the race clock. */
  write(time: number, p: { lap: number; next: number; last: number }): number[] {
    const r = (x: number, k: number) => Math.round(x * k) / k;
    const flags =
      +this.boosting |
      (+(this.padTime > 0) << 1) |
      (+this.drifting << 2) |
      (+this.shifting << 3) |
      (+(this.hold > 0) << 4);
    return [
      r(time, 1000),
      ...this.pos.toArray().map((x) => r(x, 100)),
      ...this.rot.toArray().map((x) => r(x, 1e4)),
      ...this.vel.toArray().map((x) => r(x, 100)),
      r(this.steer, 100),
      r(this.spool, 100),
      flags,
      r(this.s, 10),
      r(this.lat, 100),
      this.surface,
      p.lap,
      p.next,
      p.last,
      r(this.height, 100),
      this.target,
    ];
  }

  /**
   * Move a craft that someone else drives. Their last word is always a little old, so it is carried forward
   * along its own velocity, and the difference is worked off smoothly rather than in jumps.
   */
  follow(d: number[], time: number, dt: number) {
    const age = Math.min(0.35, Math.max(0, time - d[0]));
    this.vel.set(d[8], d[9], d[10]);
    const goal = tmp.set(d[1], d[2], d[3]).addScaledVector(this.vel, age);
    this.pos.addScaledVector(this.vel, time - d[0] > 0.35 ? 0 : dt);
    const off = goal.distanceTo(this.pos);
    this.pos.lerp(goal, off > 25 ? 1 : 1 - Math.exp(-9 * dt));
    q.set(d[4], d[5], d[6], d[7]).normalize();
    this.rot.slerp(q, off > 25 ? 1 : 1 - Math.exp(-12 * dt));
    this.right.set(1, 0, 0).applyQuaternion(this.rot);
    this.up.set(0, 1, 0).applyQuaternion(this.rot);
    this.fwd.set(0, 0, -1).applyQuaternion(this.rot);
    this.gravityUp.copy(this.up);
    [this.steer, this.spool] = [d[11], d[12]];
    this.boosting = !!(d[13] & 1);
    this.padTime = d[13] & 2 ? 0.1 : 0;
    this.drifting = !!(d[13] & 4);
    this.shifting = !!(d[13] & 8);
    this.hold = d[13] & 16 ? 0.1 : 0;
    this.s = locate(this.track, this.pos, d[14]);
    this.lat = d[15];
    this.surface = this.track.surfaces[d[16]] ? d[16] : -1;
    this.height = d[20];
    this.target = this.track.surfaces[d[21]] ? d[21] : -1;
    if (this.target < 0) this.shifting = false;
    if (this.grounded) this.lastSurface = this.surface;
    this.commit();
  }
  /** Start driving a craft that was followed until now, from wherever its last driver left it. */
  takeOver() {
    this.surfaceUp.copy(this.up);
    this.expected.copy(this.vel);
    this.previousSurface = this.lastSurface;
    this.airTime = this.lostTime = this.yaw = 0;
    if (this.shifting) {
      this.surface = -1;
      this.rollAxis.copy(this.fwd).multiplyScalar(this.sideOf(this.target));
    }
    this.syncBasis();
    this.commit();
  }
  /** Out of the race: parked far away, where nothing can touch it. */
  remove() {
    this.pos.set(0, -5000, 0);
    this.vel.set(0, 0, 0);
    this.surface = -1;
    this.commit();
  }

  /** Read back what the solver did: contacts change velocity, nothing else may. */
  readBody() {
    const p = this.body.translation();
    const v = this.body.linvel();
    this.pos.set(p.x, p.y, p.z);
    this.vel.set(v.x, v.y, v.z);
    const jolt = tmp.subVectors(this.vel, this.expected).length();
    if (jolt > 5) this.events.push({ type: 'hit', speed: jolt });
    this.s = locate(this.track, this.pos, this.s);
  }

  update(input: VehicleInput, dt: number) {
    if (this.hold > 0) {
      this.hold -= dt;
      this.vel.set(0, 0, 0);
      if (this.hold <= 0) this.vel.copy(this.fwd).multiplyScalar(22);
      this.commit();
      return;
    }
    this.scrapeCooldown -= dt;
    this.fieldTime -= dt;
    if (this.fieldTime <= 0) this.field = null;
    this.level = this.field ?? input.level;
    this.syncBasis();

    this.findGround();
    this.updateTargets(input);
    if (input.assist) {
      this.leanIntoWall(input, dt);
      this.slipRound(input, dt);
      this.saveFromFall();
    }
    this.updateGravity(input, dt);
    if (input.assist && !this.grounded && !this.shifting) this.carryOverGap(dt);
    if (this.grounded) this.readZones(dt);
    this.drive(input, dt);
    if (this.grounded) this.holdToSurface(dt);
    else if (this.shifting) {
      // Pull builds as the vector swings round. Applying it along the destination
      // normal keeps a half-turned vector from flinging the vehicle sideways.
      const ramp = Math.max(0, this.gravityUp.dot(this.pull));
      this.vel.addScaledVector(this.pull, -this.gravityStrength * ramp * dt);
    } else this.vel.addScaledVector(this.gravityUp, -this.gravityStrength * dt);
    this.energy.update(dt, this.shifting);
    this.trackLost(dt);
    this.syncBasis();
    this.commit();
  }

  private findGround() {
    const was = this.surface;
    let id = -1;
    let bestH = Infinity;
    for (const s of this.track.surfaces) {
      if (this.shifting && s.id !== this.target) continue;
      if (!nearSurface(s, this.pos, 6)) continue;
      projectFrames(s.frames, this.pos, proj);
      if (proj.beyond > 0.6 || proj.h > HANDLING.captureHeight || proj.h < -1.6) continue;
      if (Math.abs(proj.lat) > s.width / 2 + 0.5) continue;
      if (proj.frame.u.dot(this.gravityUp) < 0.35) continue;
      if (Math.abs(proj.h) < bestH) {
        bestH = Math.abs(proj.h);
        id = s.id;
        projectFrames(s.frames, this.pos, best);
      }
    }
    this.surface = id;
    if (id < 0) {
      return;
    }
    const u = best.frame.u;
    if (was >= 0 && u.dot(this.surfaceUp) > 0.9) {
      // Carry momentum around the curve instead of letting the spring bleed it.
      q.setFromUnitVectors(this.surfaceUp, u);
      this.vel.applyQuaternion(q);
      this.fwd.applyQuaternion(q);
    } else if (was < 0) {
      this.events.push({ type: 'land', speed: Math.max(0, -this.vel.dot(u)) });
    }
    // Damp against the deck, not the world: off-centre on a corkscrew the deck itself rises.
    const same = was === id && this.hold <= 0;
    this.closing = same ? (best.h - this.height) * HANDLING.tickRate : this.vel.dot(u);
    this.surfaceUp.copy(u);
    this.lat = best.lat;
    this.height = best.h;
    this.lastSurface = id;
    this.shifting = false;
    this.target = -1;
    this.airTime = 0;
  }

  private updateTargets(input: VehicleInput) {
    let preferred = -1;
    for (const n of this.track.shifts)
      if (n.fromSurface === this.lastSurface && loopDelta(this.s, n.to, this.track.length) > 0)
        preferred = n.toSurface;
    this.targets = findTargets(
      this.track,
      { pos: this.pos, vel: this.vel, up: this.up, right: this.right, surface: this.surface, preferred },
      input.aimX,
      input.aimY,
    );
    this.picked = pickTarget(this.targets);
  }

  private beginShift(to: number, roll: number) {
    this.previousSurface = this.lastSurface;
    this.target = to;
    this.shifting = true;
    // Lift clear so the hull does not drag along the surface it is leaving.
    if (this.grounded) this.vel.addScaledVector(this.surfaceUp, 5);
    this.surface = -1;
    this.airTime = 0;
    // Opposite surfaces can be reached by rolling either way; roll toward the aim.
    this.rollAxis.copy(this.fwd).multiplyScalar(roll);
    this.events.push({ type: 'shift' });
  }

  /** Steering into the wall the signs point at is a wish to be on it, not a crash. Costs no energy. */
  private leanIntoWall(input: VehicleInput, dt: number) {
    const side = this.lat > 0 ? 1 : -1;
    const note =
      this.grounded && Math.abs(this.lat) > this.track.surfaces[this.surface].width / 2 - 1.6
        ? this.track.shifts.find(
            (n) =>
              n.fromSurface === this.surface &&
              n.kind === (side > 0 ? 'right' : 'left') &&
              this.s > n.from + 3 &&
              this.s < n.to,
          )
        : undefined;
    const pushing =
      input.steer * side > 0.2 || (input.throttle > 0 && this.fwd.dot(best.frame.r) * side > 0.5);
    this.lean = note && pushing ? this.lean + dt : 0;
    if (!note || this.lean < ASSIST.lean) return;
    this.lean = 0;
    this.beginShift(note.toSurface, side);
  }

  /** Pinned head-on against a barrier, slide out on the side with more room. */
  private slipRound(input: VehicleInput, dt: number) {
    this.slip -= dt;
    this.blocked = this.grounded && input.throttle > 0.3 && this.speed < 3 ? this.blocked + dt : 0;
    if (this.blocked < ASSIST.blocked && this.slip <= 0) return;
    const o = this.track.obstacles.find((x) => x.surface === this.surface && Math.abs(x.s - this.s) < 9);
    if (!o || !this.grounded) return;
    if (this.slip <= 0) this.slip = 0.8;
    const out = Math.abs(o.lat) > 0.5 ? -Math.sign(o.lat) : this.lat < o.lat ? -1 : 1;
    const { r } = best.frame;
    this.vel.addScaledVector(r, out * 8 - this.vel.dot(r));
  }

  /** Shift at the last moment, or reach for whatever can still be landed on. Costs no energy. */
  private saveFromFall() {
    if (this.shifting || this.hold > 0) return;
    const { track } = this;
    if (this.grounded) {
      const here = track.surfaces[this.surface];
      const note = track.shifts.find((n) => n.fromSurface === this.surface);
      if (!note && !here.optional) return;
      const left = here.frames[here.frames.length - 1].s - this.s;
      if (left > Math.max(14, this.vel.dot(this.fwd) * ASSIST.lastChance)) return;
      const want = note ? note.toSurface : sampleMain(track, this.s, mainFrame).surface;
      // The forecast can rule a surface out that the pull toward it would still reach, so go regardless.
      if (want !== this.surface) this.beginShift(want, this.sideOf(want));
      return;
    }
    if (this.lostTime < ASSIST.rescueAfter) return;
    // Only surfaces on this stretch of the route, or a rescue would be a shortcut.
    const t = this.targets.find((x) => {
      projectFrames(x.surface.frames, this.pos, proj);
      return Math.abs(loopDelta(this.s, proj.frame.s, track.length)) < 90;
    });
    if (t) return this.beginShift(t.surface.id, this.sideOf(t.surface.id));
    const next = sampleMain(track, this.s + Math.max(0, this.vel.dot(this.fwd)) * 0.3, mainFrame);
    if (next.gap) return;
    projectFrames(track.surfaces[next.surface].frames, this.pos, proj);
    if (proj.h > -2 && proj.h < GRAVITY.targetRange && proj.beyond < 20)
      this.beginShift(next.surface, this.sideOf(next.surface));
  }
  /** Which way round to roll to reach a surface: 1 right, -1 left. */
  private sideOf(surface: number) {
    projectFrames(this.track.surfaces[surface].frames, this.pos, proj);
    return proj.frame.u.dot(this.right) <= 0 ? 1 : -1;
  }

  /** Over a gap, hold just enough speed, height and line to reach the far side. */
  private carryOverGap(dt: number) {
    const gap = this.track.gaps.find((g) => this.s > g.from - 10 && this.s < g.to + 12);
    if (!gap) return;
    const main = sampleMain(this.track, gap.to + 8, mainFrame);
    const far = mainFrame;
    if (main.gap || far.u.dot(this.gravityUp) < 0.5) return;
    tmp.subVectors(far.p, this.pos);
    const ahead = tmp.dot(far.f);
    const height = -tmp.dot(far.u);
    const lat = -tmp.dot(far.r);
    if (ahead < 0) return;
    const along = this.vel.dot(far.f);
    if (along < ASSIST.gapSpeed) this.vel.addScaledVector(far.f, Math.min(60 * dt, ASSIST.gapSpeed - along));
    const time = ahead / Math.max(10, along);
    const drop = this.vel.dot(far.u);
    // Fall no faster than lands the craft just above the deck.
    const spare = height - HANDLING.hoverHeight - 0.4;
    const pull = this.gravityStrength;
    const landing = drop * time - 0.5 * pull * time * time + spare;
    if (landing < 0)
      this.vel.addScaledVector(
        far.u,
        Math.min(pull * 1.6, (-2 * landing) / Math.max(0.02, time * time)) * dt,
      );
    const edge = this.track.surfaces[main.surface].width / 2 - 3;
    // Where this line would touch down, and the sideways speed that brings it back over the deck.
    const land = lat + this.vel.dot(far.r) * time;
    const over = Math.max(0, Math.abs(land) - edge) * Math.sign(land);
    if (over) this.vel.addScaledVector(far.r, (-over / Math.max(0.1, time)) * Math.min(1, dt * 9));
  }

  private updateGravity(input: VehicleInput, dt: number) {
    if (input.shift) {
      if (this.picked && !this.locked && this.energy.spend()) {
        this.beginShift(this.picked.surface.id, input.aimX > 0.1 ? 1 : -1);
      } else this.events.push({ type: 'denied' });
    }
    if (input.resetTarget && this.shifting && this.previousSurface >= 0) {
      this.target = this.previousSurface;
      this.rollAxis.negate();
    }

    let goal = this.gravityUp;
    if (this.grounded) goal = this.surfaceUp;
    else if (this.shifting) {
      const s: Surface = this.track.surfaces[this.target];
      projectFrames(s.frames, this.pos, proj);
      if (proj.beyond > 30 || proj.h < -5 || Math.abs(proj.lat) > s.width) {
        this.shifting = false;
        this.target = -1;
      } else {
        goal = tmp.copy(proj.frame.u);
        // Drift gently toward the surface so shifts near an edge still land.
        const edge = s.width / 2 - 2.5;
        const over = Math.max(0, Math.abs(proj.lat) - edge) * Math.sign(proj.lat);
        const drift = this.vel.dot(proj.frame.r);
        this.vel.addScaledVector(proj.frame.r, -(over * 30 + drift * 2.5) * dt);
        this.pull.copy(goal);
      }
    }
    const rate = GRAVITY.directionTransitionRate * this.cfg.gravityTransition;
    rotateToward(this.gravityUp, goal, rate * dt, this.rollAxis);
    rotateToward(this.up, this.gravityUp, 11 * dt, this.rollAxis, q);
    this.fwd.applyQuaternion(q);
  }

  private readZones(dt: number) {
    this.locked = false;
    for (const z of this.track.zones) {
      if (z.surface !== this.surface || this.s < z.from || this.s > z.to) continue;
      if (Math.abs(this.lat - z.lat) > z.halfWidth + 0.8) continue;
      if (z.kind === 'boost') {
        if (this.padTime < HANDLING.padDuration - 0.4) this.events.push({ type: 'pad' });
        this.padTime = HANDLING.padDuration;
      } else if (z.kind === 'charge') {
        if (this.energy.fraction < 0.95) this.events.push({ type: 'charge' });
        this.energy.add(260 * dt);
        this.loadBoost(2 * dt);
      } else if (z.kind === 'lock') this.locked = true;
      else {
        this.field = z.kind === 'lowG' ? 'low' : 'high';
        this.fieldTime = 1;
      }
    }
  }

  private loadBoost(share: number) {
    if (this.boosting || this.boostTank >= 1) return;
    this.boostTank = Math.min(1, this.boostTank + share);
    if (this.boostTank >= 1) this.events.push({ type: 'boostReady' });
  }

  /** Fires from a full load only, burns while held, and then has to load again. Letting go keeps the rest. */
  private updateBoost(held: boolean, vf: number, dt: number) {
    if (this.boosting) {
      this.boostTank = Math.max(0, this.boostTank - dt / this.cfg.boostCapacity);
      this.boosting = held && this.boostTank > 0 && vf > 5;
    } else if (held && this.boostArmed && vf > 5) {
      this.boostArmed = false;
      this.boosting = this.boostTank >= 1;
      this.events.push({ type: this.boosting ? 'boost' : 'boostLoading' });
    }
    if (!held) this.boostArmed = true;
    this.loadBoost((HANDLING.boostRecharge + (this.drifting ? HANDLING.boostDrift : 0)) * dt);
  }

  private drive(input: VehicleInput, dt: number) {
    const c = this.cfg;
    const lv = HANDLING.level[this.level];
    const ground = this.grounded;
    const vf = this.vel.dot(this.fwd);
    this.steer += (input.steer - this.steer) * Math.min(1, 12 * dt);
    this.drifting = input.drift && ground && Math.abs(vf) > 18;

    this.updateBoost(input.boost, vf, dt);
    this.padTime = Math.max(0, this.padTime - dt);

    const fast = Math.min(1, Math.abs(vf) / c.maxSpeed);
    let yaw = this.steer * c.steeringResponse * (1 + (HANDLING.highSpeedSteer - 1) * fast);
    yaw *= Math.min(1, Math.abs(vf) / 10) * (vf < -0.5 ? -1 : 1);
    if (this.drifting) yaw *= HANDLING.driftSteer;
    if (!ground) yaw *= c.airControl;
    this.yaw += (yaw - this.yaw) * Math.min(1, 10 * dt);
    this.fwd.applyAxisAngle(this.up, -this.yaw * dt);
    flatten(this.fwd, this.up).normalize();
    this.right.crossVectors(this.fwd, this.up);

    const powered = this.boosting || this.padTime > 0;
    const vmax =
      c.maxSpeed * (ground ? lv.speed : 1) +
      (powered ? HANDLING.boostSpeedBonus : 0) +
      this.draft * HANDLING.draftSpeed;
    const rate = input.throttle > this.spool ? HANDLING.spoolUp : HANDLING.spoolDown;
    this.spool += (input.throttle - this.spool) * (1 - Math.exp(-rate * dt));
    let a = 0;
    if (input.throttle > 0) a += this.spool * c.acceleration * (1 - Math.max(0, vf / vmax) ** 2);
    else a -= vf * HANDLING.coastDrag;
    if (this.boosting && vf < vmax) a += c.boostForce;
    if (this.padTime > 0 && vf < vmax) a += HANDLING.padImpulse;
    if (vf > vmax) a -= (vf - vmax) * 0.9;
    if (input.brake > 0) a -= input.brake * (vf > 0 ? c.braking : vf > -HANDLING.reverseSpeed ? 18 : 0);
    if (!ground) a *= 0.35;
    else a -= HANDLING.slopePull * this.fwd.y;
    this.vel.addScaledVector(this.fwd, a * dt);

    const side = this.vel.dot(this.right);
    const grip = ground
      ? c.grip * lv.grip * (0.95 + HANDLING.aeroGrip * fast * fast) * (this.drifting ? HANDLING.driftGrip : 1)
      : 0.4;
    const shed = side * (1 - Math.exp(-grip * dt));
    const before = this.vel.length();
    this.vel.addScaledVector(this.right, -shed);
    // Return most of the scrubbed speed so cornering bends momentum rather than eating it.
    if (ground && vf > 5)
      this.vel.addScaledVector(this.fwd, (before - this.vel.length()) * HANDLING.cornerCarry);
  }

  private holdToSurface(dt: number) {
    const u = this.surfaceUp;
    const vn = this.closing;
    const c = this.cfg;
    const pull = c.surfaceAdhesion * (HANDLING.hoverHeight - this.height) - HANDLING.hoverDamping * vn;
    this.vel.addScaledVector(u, Math.max(-HANDLING.adhesionLimit - LEVELS[this.level], pull) * dt);

    const surf = this.track.surfaces[this.surface];
    const side = this.lat > 0 ? 1 : -1;
    const limit = surf.width / 2 - 1.2;
    const over = Math.abs(this.lat) - limit;
    if (over <= 0) return;
    // The rail stops where a wall runs alongside, but the field does not: leaving takes a shift.
    const open = surf.openings.some((o) => o.side === side && this.s > o.from && this.s < o.to);
    const r = best.frame.r;
    this.pos.addScaledVector(r, -over * side);
    this.lat = limit * side;
    const out = this.vel.dot(r) * side;
    if (out > 0) this.vel.addScaledVector(r, -out * side * (1 + HANDLING.railRestitution));
    // Nudge the nose along the edge so contact is a glance, not a trap.
    if (this.fwd.dot(r) * side > 0) this.fwd.addScaledVector(r, -this.fwd.dot(r) * 6 * dt).normalize();
    if (open) return;
    this.vel.multiplyScalar(Math.exp(-HANDLING.railDrag * dt));
    if (this.scrapeCooldown <= 0 && this.speed > 8) {
      this.events.push({ type: 'scrape' });
      this.scrapeCooldown = 0.12;
    }
  }

  private trackLost(dt: number) {
    if (this.grounded) {
      this.lostTime = 0;
      return;
    }
    this.airTime += dt;
    if (this.shifting) return;
    let below = false;
    for (const s of this.track.surfaces) {
      if (!nearSurface(s, this.pos, 40)) continue;
      projectFrames(s.frames, this.pos, proj);
      if (
        proj.h > 0 &&
        proj.beyond < 25 &&
        Math.abs(proj.lat) < s.width &&
        proj.frame.u.dot(this.gravityUp) > 0.5
      )
        below = true;
    }
    this.lostTime = below ? 0 : this.lostTime + dt;
  }

  get lost(): boolean {
    sampleMain(this.track, this.s, mainFrame);
    return (
      this.lostTime > RACE.lostAfter ||
      this.airTime > 5 ||
      mainFrame.p.distanceTo(this.pos) > RACE.lostDistance
    );
  }

  private syncBasis() {
    flatten(this.fwd, this.up);
    if (this.fwd.lengthSq() < 1e-4) {
      sampleMain(this.track, this.s, mainFrame);
      flatten(this.fwd.copy(mainFrame.f), this.up);
    }
    this.fwd.normalize();
    this.right.crossVectors(this.fwd, this.up).normalize();
    m.makeBasis(this.right, this.up, back.copy(this.fwd).negate());
    this.rot.setFromRotationMatrix(m);
  }

  private commit() {
    this.body.setTranslation(this.pos, true);
    this.body.setRotation(this.rot, true);
    this.body.setLinvel(this.vel, true);
    this.expected.copy(this.vel);
  }
}
