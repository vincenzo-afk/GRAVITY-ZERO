import { GRAVITY, HANDLING, VEHICLES } from '@gz/config';
import { emptyInput, type VehicleInput } from '@gz/game-core';
import { AiDriver, initPhysics, RaceSim, rotateToward } from '@gz/physics';
import { getTrack, type ShiftKind, type TrackId } from '@gz/tracks';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => initPhysics());

const solo = (id: TrackId, vehicle = VEHICLES[0]) => {
  const sim = new RaceSim(getTrack(id), [{ vehicle, name: 'T' }], { laps: 3, countdown: 0 });
  return { sim, car: sim.racers[0].car };
};
const run = (sim: RaceSim, seconds: number, input: Partial<VehicleInput> = {}) => {
  for (let i = 0; i < seconds * 60; i++) sim.step([{ ...emptyInput(), ...input }]);
};
const AIM: Record<ShiftKind, [number, number]> = { left: [-1, 0], right: [1, 0], ceiling: [0, 1] };

describe('gravity direction', () => {
  it('turns at a bounded rate and stays unit length', () => {
    const v = new Vector3(0, 1, 0);
    rotateToward(v, new Vector3(1, 0, 0), 0.2, new Vector3(0, 0, 1));
    expect(v.angleTo(new Vector3(0, 1, 0))).toBeCloseTo(0.2);
    expect(v.length()).toBeCloseTo(1);
  });
  it('can reverse completely', () => {
    const v = new Vector3(0, 1, 0);
    const down = new Vector3(0, -1, 0);
    for (let i = 0; i < 40; i++) rotateToward(v, down, 0.1, new Vector3(0, 0, -1));
    expect(v.angleTo(down)).toBeLessThan(0.01);
  });
});

describe('driving', () => {
  it('hovers at rest, accelerates, brakes and steers', () => {
    const { sim, car } = solo('meridian');
    run(sim, 1);
    expect(car.grounded).toBe(true);
    expect(car.height).toBeCloseTo(HANDLING.hoverHeight, 1);
    expect(car.speed).toBeLessThan(0.5);
    run(sim, 2, { throttle: 1 });
    expect(car.speed).toBeGreaterThan(35);
    const lat = car.lat;
    run(sim, 0.4, { throttle: 1, steer: 1 });
    expect(car.lat).toBeGreaterThan(lat + 0.5);
    run(sim, 2, { brake: 1 });
    expect(car.vel.dot(car.fwd)).toBeLessThan(5);
  });
  it('is stopped by rails and barriers rather than passing through', () => {
    const { sim, car } = solo('meridian');
    car.place(20, 0, 60);
    run(sim, 1, { throttle: 1, steer: 1 });
    expect(car.grounded).toBe(true);
    expect(Math.abs(car.lat)).toBeLessThan(9);
    const h = solo('helix');
    const o = h.sim.track.obstacles[0];
    h.car.place(o.s - 20, o.lat, 70);
    run(h.sim, 0.6);
    expect(h.car.s).toBeLessThan(o.s);
  });
  it('loses speed uphill and gains it downhill', () => {
    const coast = (s: number) => {
      const { sim, car } = solo('helix');
      car.place(s, 0, 40);
      const y = car.fwd.y;
      run(sim, 0.5);
      return [y, car.speed];
    };
    const [flatY, flat] = coast(30);
    const [climbY, climb] = coast(200);
    expect(flatY).toBeCloseTo(0);
    expect(climbY).toBeGreaterThan(0.1);
    expect(climb).toBeLessThan(flat - 0.3);
  });
  it('trades grip for speed with gravity strength', () => {
    const top = (level: VehicleInput['level']) => {
      const { sim, car } = solo('meridian');
      car.place(1, 0, 70);
      run(sim, 2, { throttle: 1, level });
      return car.speed;
    };
    expect(top('low')).toBeGreaterThan(top('normal'));
    expect(top('normal')).toBeGreaterThan(top('high'));
  });
});

describe('every authored shift', () => {
  for (const id of ['meridian', 'helix', 'cathedral'] as const)
    getTrack(id).shifts.forEach((n, k) => {
      for (const vehicle of VEHICLES)
        for (const [speed, lat] of [
          [35, 0],
          [75, 0],
          [70, -5],
          [70, 5],
        ])
          it(`${id} #${k} ${n.kind}, ${vehicle.name} at ${speed} m/s, lane ${lat}`, () => {
            const { sim, car } = solo(id, vehicle);
            car.place(n.from + 6, lat, speed);
            run(sim, 0.05, { throttle: 1 });
            const before = car.speed;
            sim.step([
              { ...emptyInput(), throttle: 1, shift: true, aimX: AIM[n.kind][0], aimY: AIM[n.kind][1] },
            ]);
            expect(car.target).toBe(n.toSurface);
            for (let i = 0; i < 120 && car.surface < 0; i++) sim.step([{ ...emptyInput(), throttle: 1 }]);
            expect(car.surface).toBe(n.toSurface);
            // Momentum survives the transition.
            expect(car.vel.dot(car.fwd)).toBeGreaterThan(before * 0.9);
            run(sim, 0.5, { throttle: 1 });
            expect(car.surface).toBe(n.toSurface);
            expect(car.up.dot(car.gravityUp)).toBeGreaterThan(0.99);
          });
    });
});

describe('edge cases', () => {
  it('uses the route surface when the player gives no aim', () => {
    const { sim, car } = solo('meridian');
    const n = getTrack('meridian').shifts[0];
    car.place(n.from + 6, 0, 60);
    sim.step([{ ...emptyInput(), aimY: 0, shift: true }]);
    expect(car.target).toBe(n.toSurface);
  });
  it('charges energy for a shift and refuses one with nothing in reach', () => {
    const { sim, car } = solo('meridian');
    car.place(getTrack('meridian').shifts[0].from + 6, 0, 60);
    sim.step([{ ...emptyInput(), shift: true, aimX: -1, aimY: 0 }]);
    expect(car.energy.value).toBeLessThanOrEqual(100 - GRAVITY.shiftEnergyCost);
    const other = solo('meridian');
    other.car.place(330, 0, 40);
    other.sim.step([{ ...emptyInput(), shift: true }]);
    expect(other.car.shifting).toBe(false);
    expect(other.car.energy.value).toBe(100);
  });
  it('can cancel a shift and settle back down', () => {
    const { sim, car } = solo('cathedral');
    const n = getTrack('cathedral').shifts[0];
    car.place(n.from + 6, 0, 40);
    sim.step([{ ...emptyInput(), shift: true }]);
    run(sim, 0.15);
    sim.step([{ ...emptyInput(), resetTarget: true }]);
    run(sim, 1);
    expect(car.surface).toBe(n.fromSurface);
  });
  it('survives a collision in the middle of a shift', () => {
    const t = getTrack('meridian');
    const sim = new RaceSim(
      t,
      VEHICLES.slice(0, 2).map((vehicle) => ({ vehicle, name: 'x' })),
      { laps: 1, countdown: 0 },
    );
    const [a, b] = sim.racers.map((r) => r.car);
    a.place(t.shifts[0].from + 6, 3, 55);
    b.place(t.shifts[0].from + 6, -1, 55);
    const go = { ...emptyInput(), aimX: -1, aimY: 0 };
    sim.step([
      { ...go, shift: true },
      { ...go, shift: true },
    ]);
    for (let i = 0; i < 110; i++) sim.step([go, go]);
    for (const c of [a, b]) {
      expect(Number.isFinite(c.pos.x + c.vel.x + c.rot.w)).toBe(true);
      expect(c.surface).toBe(t.shifts[0].toSurface);
    }
  });
  it('returns a vehicle that falls off to its last checkpoint', () => {
    const { sim, car } = solo('meridian');
    const n = getTrack('meridian').shifts[0];
    sim.racers[0].progress.last = 1;
    sim.racers[0].progress.next = 2;
    car.place(n.from + 6, 0, 60);
    let respawned = false;
    for (let i = 0; i < 360 && !respawned; i++) {
      sim.step([emptyInput()]);
      respawned = car.events.some((e) => e.type === 'respawn');
    }
    expect(respawned).toBe(true);
    expect(car.grounded).toBe(true);
    expect(car.s).toBeCloseTo(getTrack('meridian').checkpoints[1] + 2, 0);
  });
});

describe('fall protection', () => {
  /** A full-speed approach to a place where the road changes surface, without ever pressing shift. */
  const missed = (assist: boolean) => {
    let falls = 0;
    for (const id of ['meridian', 'helix', 'cathedral'] as const) {
      const { sim, car } = solo(id);
      const ai = new AiDriver('intermediate', 1);
      while (sim.time < 60) {
        sim.step([{ ...ai.think(sim, sim.racers[0]), shift: false, assist }]);
        falls += car.events.filter((e) => e.type === 'respawn').length;
        car.events.length = 0;
      }
      sim.dispose();
    }
    return falls;
  };
  it('saves a driver who never shifts, and only when it is on', () => {
    expect(missed(true)).toBe(0);
    expect(missed(false)).toBeGreaterThan(0);
  });
  it('holds a craft on the deck where a rail is missing', () => {
    const { sim, car } = solo('meridian');
    const open = sim.track.surfaces.flatMap((f) => f.openings.map((o) => ({ ...o, id: f.id })))[0];
    car.place((open.from + open.to) / 2 - 15, 0, 30);
    for (let i = 0; i < 40; i++) {
      sim.step([{ ...emptyInput(), steer: Math.sign(open.side), throttle: 0.3 }]);
      expect(car.grounded).toBe(true);
    }
  });
});

describe('craft driven elsewhere', () => {
  it('follow what was sent, and can be taken out', () => {
    const make = () =>
      new RaceSim(
        getTrack('meridian'),
        [0, 1].map((i) => ({ vehicle: VEHICLES[i], name: String(i) })),
        { laps: 3, countdown: 0 },
      );
    const [here, there] = [make(), make()];
    const ai = new AiDriver('advanced', 1);
    const copy = there.racers[0];
    copy.remote = { state: null };
    let worst = 0;
    for (let i = 0; i < 60 * 20; i++) {
      const r = here.racers[0];
      here.step([ai.think(here, r)]);
      // Twenty messages a second, each a tenth of a second late.
      if (i % 3 === 0) {
        const d = r.car.write(here.time, r.progress);
        queue.push({ at: i + 6, d });
      }
      while (queue.length && queue[0].at <= i) copy.remote.state = queue.shift()!.d;
      there.step([]);
      if (i > 60) worst = Math.max(worst, copy.car.pos.distanceTo(r.car.pos));
    }
    expect(worst).toBeLessThan(6);
    expect(copy.progress.next).toBe(here.racers[0].progress.next);
    there.retire(copy);
    there.step([]);
    expect(there.racers[1].car.grounded).toBe(true);
  });
  it('can be taken over at any moment, even halfway through a shift', () => {
    for (let at = 10; at < 14; at += 0.45) {
      const [there, here] = [0, 1].map(
        () =>
          new RaceSim(getTrack('meridian'), [{ vehicle: VEHICLES[1], name: '' }], { laps: 3, countdown: 0 }),
      );
      const ai = new AiDriver('advanced', 1);
      const [a, b] = [there.racers[0], here.racers[0]];
      b.remote = { state: null };
      while (there.time < at) {
        there.step([ai.think(there, a)]);
        b.remote.state = a.car.write(there.time, a.progress);
        here.step([]);
      }
      here.takeOver(b);
      const next = new AiDriver('advanced', 1);
      for (let i = 0; i < 480; i++) here.step([next.think(here, b)]);
      expect(b.car.events.filter((e) => e.type === 'respawn')).toHaveLength(0);
      expect(b.car.speed).toBeGreaterThan(30);
      there.dispose();
      here.dispose();
    }
  });
  const queue: { at: number; d: number[] }[] = [];
});

describe('boost', () => {
  const loaded = 1 / HANDLING.boostRecharge;
  const count = (car: ReturnType<typeof solo>['car'], type: string) =>
    car.events.filter((e) => e.type === type).length;

  it('starts empty and refuses to fire until it has loaded', () => {
    const { sim, car } = solo('meridian');
    run(sim, 1.5, { throttle: 1 });
    run(sim, 0.5, { throttle: 1, boost: true });
    expect(car.boosting).toBe(false);
    expect(count(car, 'boostLoading')).toBe(1);
    expect(car.boostTank).toBeCloseTo(2 * HANDLING.boostRecharge, 1);
  });
  it('burns once per load, however long the button is held', () => {
    const { sim, car } = solo('meridian');
    run(sim, loaded + 0.1);
    expect(car.boostTank).toBe(1);
    expect(count(car, 'boostReady')).toBe(1);
    car.place(20, 0, 40);
    run(sim, 0.1, { throttle: 1, boost: true });
    expect(car.boosting).toBe(true);
    run(sim, car.cfg.boostCapacity, { throttle: 1, boost: true });
    expect(car.boosting).toBe(false);
    car.boostTank = 1;
    car.place(20, 0, 40);
    run(sim, 0.5, { throttle: 1, boost: true });
    expect(car.boosting).toBe(false);
    expect(count(car, 'boost')).toBe(1);
  });
  it('cannot be tapped for a steady trickle', () => {
    const { sim, car } = solo('meridian');
    car.boostTank = 1;
    car.place(20, 0, 40);
    run(sim, 0.2, { throttle: 1, boost: true });
    run(sim, 0.1, { throttle: 1 });
    expect(car.boostTank).toBeGreaterThan(0.8);
    run(sim, 0.2, { throttle: 1, boost: true });
    expect(car.boosting).toBe(false);
  });
});
