# Physics and gravity

The world has no global gravity. Each vehicle carries its own gravity vector and applies it itself, in
`packages/physics/src/vehicle.ts`. Every constant is in `packages/config`.

## One tick, 60 times a second

1. **Find ground.** The vehicle is projected onto nearby surfaces. It is held by one if it is within 3.6 m,
   inside the edges, and the surface roughly opposes the current pull.
2. **Carry momentum.** If the surface curves, velocity and heading rotate with its normal.
3. **Pick targets.** `targeting.ts` predicts where a shift would land on each surface. Surfaces that would end
   before touchdown are not offered. Aim is compared by direction, so it does not need to be precise.
4. **Turn gravity.** During a shift the vector turns at up to 7.5 rad/s. The pull acts along the destination
   normal and grows as the vector lines up, so a half-turn does not throw the vehicle sideways.
5. **Drive.** Thrust, steering, and sideways grip. Most speed lost to grip is returned along the nose.
6. **Hover or fall.** A damped spring holds the vehicle at 1.1 m on a surface. Otherwise gravity acts.
7. **Solve contacts.** Rapier resolves craft, barriers and surfaces.

Rotation is set directly and locked in the solver, so contacts cannot spin a vehicle. Edge rails are
computed from the track, not from colliders, which avoids snagging on mesh seams at speed.

## Weight

- The engine lags the throttle, and corners cost about a third of the speed scrubbed by grip.
- Following within 30 m on the same surface gives up to 5 m/s of extra top speed.
- The suspension damps against the deck rather than the world, so a hull follows a corkscrew off-centre.
- Body roll, pitch and heave are drawn on springs in the client and do not affect the simulation.

## Gravity strength

Strength changes handling on a surface and the real pull in the air.

| Level  | Pull    | Grip | Top speed |
| ------ | ------- | ---- | --------- |
| Low    | 13 m/s² | 60%  | 105%      |
| Normal | 32 m/s² | 100% | 100%      |
| High   | 58 m/s² | 150% | 91%       |

Gravity follows the surface you are on, but hills still cost: climbing takes up to 6 m/s² off your
acceleration and descending gives it back. Downforce adds up to 20% of base grip at top speed.
