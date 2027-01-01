import RAPIER from '@dimforge/rapier3d-compat';
import { HANDLING, RACE, type VehicleConfig } from '@gz/config';
import {
  emptyInput,
  loopDelta,
  RaceProgress,
  standings,
  type RaceEvent,
  type VehicleInput,
} from '@gz/game-core';
import { makeProjection, sampleMain, type Obstacle, type Surface, type Track } from '@gz/tracks';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { VehicleController } from './vehicle';

export interface Entrant {
  vehicle: VehicleConfig;
  name: string;
}
export interface Racer {
  index: number;
  name: string;
  car: VehicleController;
  progress: RaceProgress;
  /** Events raised since the client last drained them. */
  raceEvents: RaceEvent[];
  /** Set for a craft driven on another computer: the last state received, if any. */
  remote?: { state: number[] | null };
  gone?: boolean;
}
export interface SimOptions {
  laps: number;
  infiniteEnergy?: boolean;
  countdown?: number;
}

let ready: Promise<void> | null = null;
/** Rapier is WebAssembly and must be initialised once before any simulation. */
export const initPhysics = () => (ready ??= RAPIER.init());

const THICKNESS = 0.8;
const frame = makeProjection().frame;
const tmp = new Vector3();

function surfaceMesh(s: Surface) {
  const verts: number[] = [];
  const idx: number[] = [];
  const w = s.width / 2;
  for (const f of s.frames)
    for (const [x, y] of [
      [-w, 0],
      [w, 0],
      [w, -THICKNESS],
      [-w, -THICKNESS],
    ]) {
      tmp.copy(f.p).addScaledVector(f.r, x).addScaledVector(f.u, y);
      verts.push(tmp.x, tmp.y, tmp.z);
    }
  for (let i = 0; i < s.frames.length - 1; i++)
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      idx.push(a, b, b + 4, a, b + 4, a + 4);
    }
  const e = (s.frames.length - 1) * 4;
  idx.push(0, 2, 1, 0, 3, 2, e, e + 1, e + 2, e, e + 2, e + 3);
  return { verts: new Float32Array(verts), idx: new Uint32Array(idx) };
}

/** Pose of a barrier at simulation time t. */
export function obstaclePose(track: Track, o: Obstacle, t: number, p: Vector3, q: Quaternion) {
  const frames = track.surfaces[o.surface].frames;
  let f = frames[0];
  for (const c of frames) if (Math.abs(c.s - o.s) < Math.abs(f.s - o.s)) f = c;
  const lat = o.lat + (o.sweep ? Math.sin((t * Math.PI * 2) / o.period) * o.sweep : 0);
  p.copy(f.p).addScaledVector(f.r, lat).addScaledVector(f.u, o.half[1]);
  q.setFromRotationMatrix(new Matrix4().makeBasis(f.r, f.u, f.f.clone().negate()));
}

/** The whole race, with no rendering, input device or clock attached. */
export class RaceSim {
  readonly dt = 1 / HANDLING.tickRate;
  readonly racers: Racer[] = [];
  /** Seconds since the start signal; negative during the countdown. */
  time: number;
  private world: RAPIER.World;
  private movers: { body: RAPIER.RigidBody; o: Obstacle }[] = [];
  private idle = emptyInput();

  constructor(
    readonly track: Track,
    entrants: Entrant[],
    readonly options: SimOptions,
  ) {
    this.time = -(options.countdown ?? RACE.countdown);
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = this.dt;
    for (const s of track.surfaces) {
      const { verts, idx } = surfaceMesh(s);
      this.world.createCollider(RAPIER.ColliderDesc.trimesh(verts, idx).setFriction(0));
    }
    const p = new Vector3();
    const q = new Quaternion();
    for (const o of track.obstacles) {
      obstaclePose(track, o, 0, p, q);
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z).setRotation(q),
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(...o.half)
          .setFriction(0)
          .setRestitution(0.35),
        body,
      );
      if (o.sweep) this.movers.push({ body, o });
    }
    entrants.forEach((e, i) => {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().lockRotations().setCcdEnabled(true).setCanSleep(false),
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.95, 0.28, 1.9).setFriction(0).setRestitution(0.25).setMass(1),
        body,
      );
      const car = new VehicleController(e.vehicle, track, body, options.infiniteEnergy ?? false);
      // Grid slots sit just behind the line, two abreast.
      const startS = track.length - 8 - Math.floor(i / 2) * 9 - (i % 2) * 4;
      car.place(startS, entrants.length === 1 ? 0 : i % 2 ? 3.6 : -3.6, 0);
      const progress = new RaceProgress(track, options.laps, startS);
      this.racers.push({ index: i, name: e.name, car, progress, raceEvents: [] });
    });
  }

  step(inputs: (VehicleInput | undefined)[]) {
    this.time += this.dt;
    const live = this.time >= 0;
    for (const m of this.movers) {
      obstaclePose(this.track, m.o, this.time, tmp, q0);
      m.body.setNextKinematicTranslation(tmp);
    }
    for (const r of this.racers) {
      if (r.gone) continue;
      if (r.remote) {
        if (r.remote.state) this.follow(r, r.remote.state);
        continue;
      }
      const input = (live && inputs[r.index]) || this.idle;
      if (live && (input.respawn || r.car.lost) && r.car.hold <= 0) this.recover(r);
      r.car.draft += (this.slipstream(r) - r.car.draft) * 0.06;
      r.car.update(input, this.dt);
    }
    this.world.step();
    for (const r of this.racers) {
      if (r.remote || r.gone) continue;
      r.car.readBody();
      if (!live) continue;
      const gate = this.track.checkpoints[r.progress.next];
      sampleMain(this.track, gate, frame);
      const near = frame.p.distanceTo(r.car.pos) < RACE.gateRadius;
      r.raceEvents.push(...r.progress.update(r.car.s, this.time, near));
    }
  }

  private follow(r: Racer, d: number[]) {
    const { progress: p } = r;
    const gates = this.track.checkpoints.length;
    r.car.follow(d, this.time, this.dt);
    if (p.finished) return;
    p.lap = Math.max(0, Math.floor(d[17]));
    p.next = Math.abs(Math.floor(d[18])) % gates;
    p.last = Math.abs(Math.floor(d[19])) % gates;
    p.relocate(r.car.s);
  }
  /** Drive a craft here that was driven on another computer until now. */
  takeOver(r: Racer) {
    r.remote = undefined;
    r.car.takeOver();
  }
  /** Take a craft out for good, such as when its player leaves. */
  retire(r: Racer) {
    r.gone = true;
    r.car.remove();
  }

  /** Air is calmer directly behind another craft on the same surface. */
  private slipstream(r: Racer): number {
    let best = 0;
    for (const o of this.racers) {
      if (o === r || o.gone || o.car.surface < 0 || o.car.surface !== r.car.surface || o.car.speed < 30)
        continue;
      const gap = loopDelta(r.car.s, o.car.s, this.track.length);
      if (gap < 3 || gap > HANDLING.draftRange || Math.abs(o.car.lat - r.car.lat) > 2.4) continue;
      best = Math.max(best, 1 - gap / HANDLING.draftRange);
    }
    return best;
  }

  recover(r: Racer) {
    // The start line lies at 0, so a fresh lap restarts just past it.
    const s = this.track.checkpoints[r.progress.last] + 2;
    r.car.respawn(s);
    r.progress.relocate(s);
  }

  order(): Racer[] {
    return standings(this.racers);
  }

  dispose() {
    this.world.free();
  }
}
const q0 = new Quaternion();
