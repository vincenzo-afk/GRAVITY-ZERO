# GRAVITY ZERO

> **Bend gravity. Defy the track. Own the race.**

GRAVITY ZERO is a 3D physics-based racing game built around one central idea: **gravity is a driving control**. Instead of staying on a conventional road, racers redirect the force acting on their vehicles to transition between floors, walls, ceilings, floating structures, and other surfaces.

The goal is to make gravity manipulation a skill that players use to find racing lines, maintain speed, recover from mistakes, and outmaneuver opponents. It is designed as a browser-first project with a path toward desktop builds.

> **Project status:** Design and development specification. Features described below are planned; they should not be interpreted as already implemented.

---

## Contents

- [Vision](#vision)
- [Core gameplay](#core-gameplay)
- [Design principles](#design-principles)
- [Game modes](#game-modes)
- [Vehicles and handling](#vehicles-and-handling)
- [Tracks and environments](#tracks-and-environments)
- [Controls](#controls)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Physics and gravity model](#physics-and-gravity-model)
- [Multiplayer design](#multiplayer-design)
- [AI opponents](#ai-opponents)
- [Visual and audio direction](#visual-and-audio-direction)
- [Performance targets](#performance-targets)
- [Development roadmap](#development-roadmap)
- [Repository structure](#repository-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Testing](#testing)
- [Known risks and initial limitations](#known-risks-and-initial-limitations)
- [Contributing](#contributing)
- [License](#license)

---

## Vision

Traditional racing games ask players to master steering, braking, acceleration, and track knowledge. GRAVITY ZERO adds another dimension: **the player controls the direction and magnitude of gravity acting on their vehicle**.

A turn may continue across a wall. A ceiling may become the fastest route. A jump may become an opportunity to redirect the vehicle toward another surface. The track is not just a path to follow; it is a three-dimensional space to navigate.

### Short pitch

Race futuristic vehicles through complex 3D environments where gravity can be redirected. Shift between surfaces, manage momentum, use gravity strategically, and compete for the fastest route through tracks that challenge the usual rules of racing.

### Project goals

1. Make gravity manipulation understandable, responsive, and central to vehicle control.
2. Build a convincing 3D driving and surface-transition physics system.
3. Create tracks that reward experimentation and route mastery.
4. Establish a reliable foundation for online multiplayer.
5. Keep the first playable version achievable for a solo developer and modest hardware.

### Non-goals for the first release

- A massive open world.
- A realistic orbital mechanics simulator.
- Destructible environments everywhere.
- Arbitrary player-generated 3D objects.
- A large vehicle roster or complex progression economy.
- Ranked matchmaking before core multiplayer stability is proven.

---

## Core gameplay

Each race takes place on a 3D course containing multiple surfaces and gravity transition opportunities. Players accelerate, brake, steer, jump, and redirect gravity to move between those surfaces.

### The gravity system

The initial design uses **surface-targeted gravity with controlled directional transitions**.

- The player aims at or selects a valid surface.
- The vehicle's gravity vector turns toward that surface.
- Gravity direction changes smoothly rather than snapping instantly.
- The vehicle retains momentum during the transition.
- Surface contact and adhesion are evaluated by the physics system.
- Players can temporarily reduce gravity to extend a jump or reposition in the air.

The initial control model deliberately avoids unrestricted, unconstrained 360-degree force manipulation as the default. Surface targeting gives players a readable objective and provides the physics system with a clear destination. More advanced free-direction control can be explored after the core handling is stable.

### Gravity strength

The first playable version uses a small set of predictable gravity levels:

| Level | Effect |
|---|---|
| Low | Reduced pull; useful for jumps and repositioning |
| Normal | Standard handling and surface transitions |
| High | Stronger pull toward the selected surface; faster attachment but harsher handling |

Exact force values will be tuned through playtesting and exposed as configuration values rather than treated as final design constants.

### Gravity energy and cooldown

Gravity changes are limited by a regenerating energy resource. This prevents players from switching direction continuously without making gravity control feel unavailable.

- Normal driving does not consume gravity energy.
- Significant gravity redirection consumes energy.
- Energy regenerates while the player is not making a major shift.
- A short transition lock prevents rapid conflicting commands.
- HUD feedback shows current energy and whether a shift is available.

The initial implementation should prioritize readable feedback and fair tuning over complicated resource rules.

### Airborne behaviour

When a vehicle is airborne:

- It keeps its current linear and angular momentum.
- The player can redirect gravity toward a valid surface.
- Gravity changes influence the vehicle over time; they do not teleport it.
- Air control provides limited orientation correction.
- If no valid surface is selected, the vehicle follows the current gravity vector or enters a low-gravity drift state, depending on the current mode.

### Gravity zones

Tracks may contain authored gravity zones that alter the local environment. Examples include low-gravity sections, inversion zones, and regions where gravity direction is constrained. These are track mechanics, not unrestricted global physics changes.

---

## Design principles

- **Readable physics:** Players should understand where gravity is pulling and why the vehicle is moving.
- **Momentum matters:** Gravity redirects motion; it should not erase momentum without a deliberate mechanic.
- **Skill over randomness:** Track hazards and transitions should be learnable and consistent.
- **Fast recovery:** Falling off the track should cost time, not force a long restart.
- **Fair multiplayer:** The server is authoritative over race state and important physics outcomes.
- **Performance first:** Build a stable low-cost simulation before adding expensive visual effects.

---

## Game modes

### Planned for the initial playable release

1. **Time Trial** — Race alone and improve the best valid lap time.
2. **Checkpoint Race** — Complete a course in the correct checkpoint order.
3. **Practice** — Explore vehicle handling and gravity controls without race pressure.

### Planned after the core race loop

- Online casual races.
- Private rooms with shareable room codes.
- AI opponents.
- Global time-trial leaderboards.
- Ghost replays.
- Gravity challenge courses.

Ranked matchmaking, tournaments, and large-scale competitive systems are later-stage possibilities, not launch requirements.

### Race rules

- A race begins after a countdown.
- Checkpoints must be crossed in sequence.
- Missing a checkpoint invalidates the lap until the player returns to the required route or respawns.
- Falling outside the recoverable track area triggers a respawn at the latest valid checkpoint.
- Respawning applies a time penalty.
- The winner is the player who completes the required laps first, subject to valid checkpoint progression.
- Time trials are ranked by valid completion time.

Initial race configuration: **3 laps**, with track-specific configuration supported.

---

## Vehicles and handling

### Initial vehicle

The first vehicle is a futuristic single-seat anti-gravity racer with a readable silhouette and a physics profile tuned for arcade-style competition.

### Handling model

- **Movement:** Arcade-first, physics-driven.
- **Steering:** Vehicle-relative steering with orientation aligned to the current driving surface.
- **Acceleration and braking:** Direct, responsive input with tunable acceleration curves.
- **Drifting:** Controlled lateral slip; optional and tuned after basic handling.
- **Boost:** Short acceleration burst with a cooldown or limited charge.
- **Air control:** Limited pitch/yaw correction while airborne.
- **Surface adhesion:** A controlled force toward the selected or detected surface, separate from the main gravity vector where needed.
- **Collisions:** Rigid-body collision response with tuned restitution and friction.
- **Damage:** Cosmetic only in the first playable version.
- **Destruction:** Not planned for the initial release.

### Vehicle variety

The first milestone uses one vehicle to avoid balancing multiple physics profiles too early. Later vehicles may vary in:

- Gravity transition speed.
- Energy capacity and regeneration.
- Top speed and acceleration.
- Air control.
- Surface adhesion strength.
- Boost capacity.

Vehicle differences should create distinct handling styles, not simple pay-to-win advantages.

---

## Tracks and environments

### Initial environment set

The first track should prove the central mechanic using a compact, hand-built course containing:

- Conventional floor sections.
- Wall-running sections.
- At least one ceiling transition.
- Ramps and airborne gaps.
- Floating platforms.
- Clearly marked checkpoints.
- Safe recovery areas.

### Future environments

- Spherical planetary surfaces with gravity directed toward the planet centre.
- Vertical tunnels.
- Rotating structures.
- Space and asteroid environments.
- Multiple gravity zones in one course.
- Courses with moving platforms and gravity interference.

Planetary and orbital racing are later features. They require a separate gravity-field model and should not block the first surface-transition prototype.

### Track construction

- Initial tracks: hand-built.
- Initial target: one polished prototype track.
- Track data should be represented in a reusable format.
- A track editor and procedural generation are future extensions.
- User-generated track sharing is not part of the first release.

### Hazards

Potential track hazards include gravity inversion zones, moving platforms, gravity wells, magnetic surfaces, rotating structures, and temporary gravity interference. Each hazard should have clear visual and HUD communication before it becomes a competitive obstacle.

---

## Controls

The following is the proposed default keyboard and mouse layout. Controls should be remappable.

### Keyboard and mouse

| Action | Default input |
|---|---|
| Accelerate | `W` |
| Brake / reverse | `S` |
| Steer left / right | `A` / `D` |
| Select / aim at gravity surface | Mouse aim |
| Apply gravity shift | Right mouse button |
| Reduce gravity / low-G | `Q` |
| Increase gravity / high-G | `E` |
| Boost | `Left Shift` |
| Drift | `Space` |
| Reset gravity target | `R` |
| Respawn at checkpoint | `Backspace` |
| Camera look | Mouse movement |
| Pause | `Esc` |

The exact surface-targeting interaction may be refined during prototyping. The implementation must make the selected surface visible and must not require pixel-perfect aiming during high-speed racing.

### Gamepad

- Left stick: steering.
- Right trigger: acceleration.
- Left trigger: brake.
- Right stick: camera.
- Face button: gravity shift.
- Shoulder buttons: gravity strength.
- Face button: boost.
- Menu button: pause.

### Accessibility

Planned options include remappable controls, adjustable camera sensitivity, reduced camera shake, motion-sickness mode, colorblind-friendly indicators, and adjustable HUD scale.

---

## Technology stack

The project is browser-first to make early builds easy to share and test. The architecture should avoid unnecessary coupling to browser-only APIs so a desktop wrapper or alternate client can be considered later.

| Area | Selected technology | Reason |
|---|---|---|
| 3D rendering | Three.js | Mature browser 3D ecosystem and flexible rendering |
| Language | TypeScript | Safer contracts across gameplay and networking code |
| Physics | Rapier 3D | Rigid-body simulation, collision detection, and WASM support |
| Client build tooling | Vite | Fast local development and production bundling |
| Multiplayer transport | WebSocket | Reliable, widely supported client-server transport |
| Multiplayer framework | Colyseus | Room lifecycle and synchronized state foundation |
| Backend runtime | Node.js | Shared TypeScript ecosystem and straightforward deployment |
| Initial persistence | SQLite | Simple local development and lightweight persistence |
| Later persistence | PostgreSQL, if required | Multi-instance or production account and leaderboard storage |
| Tests | Vitest | Unit and integration testing for TypeScript |
| Formatting and linting | ESLint and Prettier | Consistent code quality |
| Package manager | pnpm | Workspace and dependency management |

### Rendering compatibility

WebGL is the initial compatibility target. WebGPU may be evaluated later as an optional rendering path; it is not a requirement for the first playable version.

### Hosting

Development should work locally without paid services. The multiplayer server should be deployable to a self-hosted Linux VPS. Static client builds can be hosted on a static web host. Production hosting costs and capacity will depend on player concurrency and server simulation requirements.

---

## Architecture

The codebase should be organized as a TypeScript monorepo with clear boundaries between the client, shared game rules, and server.

### High-level components

1. **Game client**
   - Rendering and scene management.
   - Input handling.
   - Camera and HUD.
   - Local vehicle prediction.
   - Audio and visual effects.

2. **Shared game package**
   - Input and state types.
   - Track and checkpoint definitions.
   - Vehicle configuration.
   - Gravity configuration.
   - Network message schemas.
   - Shared validation and deterministic utility functions where appropriate.

3. **Physics and gameplay layer**
   - Vehicle rigid-body controller.
   - Gravity vector controller.
   - Surface detection and adhesion.
   - Collision and recovery logic.
   - Race rules and checkpoint validation.

4. **Multiplayer server**
   - Room and match lifecycle.
   - Authoritative race state.
   - Input validation.
   - Physics simulation or authoritative validation.
   - Snapshot distribution.
   - Disconnect and reconnect handling.

5. **Persistence layer**
   - Player identity when accounts are introduced.
   - Race results.
   - Time-trial records.
   - Leaderboards.

### Authority model

The intended online model is **server-authoritative**. Clients send inputs and receive authoritative state updates. Client-side prediction and interpolation are used to keep controls responsive and remote vehicles smooth. The server validates race progression, checkpoint order, finish results, and player actions.

The initial physics implementation should be tested locally before attempting full networked rigid-body synchronization. If the chosen physics stack cannot provide stable authoritative simulation at the required tick rate, the networking design must be adjusted rather than assuming deterministic simulation.

---

## Physics and gravity model

The gravity system is the main technical risk and should be isolated behind a dedicated interface.

### Core responsibilities

- Store the current gravity vector and target vector.
- Validate the selected target surface.
- Interpolate the gravity direction at a controlled rate.
- Apply configurable gravity magnitude.
- Preserve vehicle momentum during transitions.
- Detect nearby surfaces and surface normals.
- Apply surface adhesion when appropriate.
- Handle airborne state and recovery.
- Expose gravity state to the HUD and network layer.

### Surface transitions

The vehicle controller should use the surface normal to calculate a stable orientation target. Orientation should blend toward the new driving frame while the rigid body retains its physical velocity. The controller must avoid sudden camera flips, unstable torque, and abrupt velocity resets.

### Planetary gravity extension

For spherical environments, the gravity direction can be calculated from the vehicle position toward a planet centre:

`gravityDirection = normalize(planetCenter - vehiclePosition)`

This is a future extension. The first prototype should use authored surface targets and local gravity zones.

### Physics tuning

Physics constants must be centralized in configuration files. Avoid scattering force values, damping values, transition rates, and speed limits throughout gameplay code.

---

## Multiplayer design

Online multiplayer is planned, but it should follow a validated single-player physics prototype.

### Initial multiplayer target

- Small rooms: 2–8 racers.
- Private room codes before public matchmaking.
- Server-authoritative race state.
- Server-validated checkpoints and finish order.
- Input-based client/server communication.
- Interpolation for remote vehicles.
- Client-side prediction for the local vehicle where feasible.
- Reconnection support after the basic room flow is stable.

### State that must be synchronized

- Player and vehicle identifiers.
- Vehicle position and orientation.
- Linear and angular velocity, or an equivalent authoritative state.
- Current gravity direction and strength.
- Gravity transition state.
- Boost and other gameplay state.
- Checkpoint and lap progression.
- Respawn and finish state.

### Network considerations

- Use a fixed or controlled server simulation tick.
- Timestamp input and state messages.
- Interpolate remote vehicle snapshots.
- Bound extrapolation to avoid large corrections.
- Validate input ranges and message sizes.
- Never trust client-reported lap completion or leaderboard times.
- Handle disconnects without corrupting room state.

Voice chat, global matchmaking, ranked play, and advanced anti-cheat are outside the first multiplayer milestone.

---

## AI opponents

AI opponents are planned after the vehicle controller and track representation are stable.

### Initial AI approach

Use waypoint and racing-line following with a gravity-aware route graph. Each route segment should describe its target surface, expected gravity transition, speed guidance, and checkpoint relationship.

### Difficulty

- Beginner: conservative speed and early gravity shifts.
- Intermediate: more efficient lines and better boost timing.
- Advanced: tighter lines, faster transitions, and fewer recovery mistakes.

AI vehicles should use the same core vehicle and gravity rules as human players. Avoid rubber-banding in the initial implementation; difficulty should come from driving decisions rather than hidden speed advantages.

Learning-based AI is not required.

---

## Visual and audio direction

### Art direction

A clean, futuristic visual identity with strong contrast between the track, vehicle, and gravity effects.

- **Palette:** dark graphite and deep space tones, with restrained electric cyan and blue accents.
- **Vehicles:** compact futuristic racers with clear orientation cues.
- **Tracks:** bold geometric structures, readable edges, illuminated route markers, and distinct surface materials.
- **Gravity effects:** directional trails, field indicators, subtle distortion, and clear target-surface highlighting.
- **UI:** minimal, high-contrast racing HUD with clear gravity direction and strength indicators.

Visual effects must communicate gameplay state. Decorative effects should not obscure the track or make gravity direction ambiguous.

### Audio

Planned audio includes engine and propulsion sounds, gravity-shift effects, surface-contact sounds, collisions, boost feedback, UI sounds, and environmental ambience. Music may be added using original or appropriately licensed royalty-free material.

Dynamic audio may later respond to gravity intensity, speed, and race position.

---

## Performance targets

Initial targets are goals for profiling, not guarantees.

| Target | Goal |
|---|---|
| Frame rate | 60 FPS target on supported desktop hardware |
| Minimum fallback | Playable at 30 FPS on lower-end systems |
| Graphics API | WebGL baseline |
| Dedicated GPU | Not required as a hard dependency |
| Initial room size | 2–8 players |
| Network | Stable play under ordinary broadband conditions |
| Loading | Keep the first prototype track and assets lightweight |

Performance work should prioritize physics stability, draw-call control, sensible polygon counts, texture budgets, and avoiding unnecessary per-frame allocations.

---

## Development roadmap

The project is developed in milestones. Each milestone should produce a testable result.

### Phase 1 — Core driving prototype

- [ ] Create the TypeScript and Three.js project.
- [ ] Load a test scene and a basic vehicle.
- [ ] Integrate Rapier 3D.
- [ ] Implement acceleration, braking, steering, and collision.
- [ ] Add a chase camera.
- [ ] Tune a stable baseline driving model.

**Exit criterion:** A vehicle can drive, turn, brake, and collide reliably on a conventional track.

### Phase 2 — Gravity prototype

- [ ] Implement gravity vector state and configuration.
- [ ] Add target-surface selection.
- [ ] Implement smooth gravity direction changes.
- [ ] Preserve momentum during transitions.
- [ ] Implement surface detection and adhesion.
- [ ] Add floor-to-wall and wall-to-ceiling transitions.
- [ ] Add gravity HUD indicators.
- [ ] Test recovery and edge cases.

**Exit criterion:** A player can complete a small course containing floor, wall, and ceiling sections without unstable orientation or physics behaviour.

### Phase 3 — First playable race

- [ ] Build one hand-crafted track.
- [ ] Add checkpoints and lap progression.
- [ ] Add countdown, timer, and results screen.
- [ ] Add respawn and recovery.
- [ ] Add boost and tune drifting if appropriate.
- [ ] Add settings and control remapping.

**Exit criterion:** A complete, repeatable single-player time trial works from start to finish.

### Phase 4 — Multiplayer foundation

- [ ] Add Colyseus rooms.
- [ ] Define and validate network message schemas.
- [ ] Synchronize player inputs and vehicle state.
- [ ] Implement authoritative race and checkpoint state.
- [ ] Add remote vehicle interpolation.
- [ ] Test latency, packet loss, and disconnect handling.
- [ ] Add private room codes.

**Exit criterion:** A small group can complete the same race with consistent checkpoint and finish results.

### Phase 5 — Content and AI

- [ ] Add additional vehicle configurations.
- [ ] Add AI racers.
- [ ] Add more track layouts and gravity hazards.
- [ ] Add time-trial records and leaderboards.
- [ ] Add replay or ghost functionality.
- [ ] Improve effects, audio, and menus.

### Phase 6 — Extended systems

- [ ] Evaluate spherical planetary gravity.
- [ ] Add more complex gravity zones.
- [ ] Explore procedural track generation.
- [ ] Consider a track editor.
- [ ] Evaluate desktop packaging.
- [ ] Profile and optimize for broader hardware support.

---

## Repository structure

Proposed monorepo layout:

```text
gravity-zero/
├── apps/
│   ├── client/                 # Three.js browser game
│   │   ├── public/
│   │   └── src/
│   │       ├── audio/
│   │       ├── camera/
│   │       ├── entities/
│   │       ├── input/
│   │       ├── rendering/
│   │       ├── scenes/
│   │       ├── ui/
│   │       └── main.ts
│   └── server/                 # Colyseus multiplayer server
│       └── src/
│           ├── rooms/
│           ├── simulation/
│           ├── services/
│           └── index.ts
├── packages/
│   ├── game-core/              # Shared game rules and types
│   ├── physics/                # Vehicle and gravity controllers
│   ├── tracks/                 # Track definitions and validation
│   └── config/                 # Shared configuration
├── assets/
│   ├── models/
│   ├── textures/
│   ├── audio/
│   └── fonts/
├── docs/
│   ├── architecture.md
│   ├── physics.md
│   ├── multiplayer.md
│   └── controls.md
├── tests/
├── .github/
│   └── workflows/
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .gitignore
├── LICENSE
└── README.md
```

The exact structure may change as implementation begins, but client rendering, shared game rules, physics, and server authority should remain separated.

---

## Getting started

> These commands describe the intended development workflow. They become executable once the initial project scaffold and scripts have been added.

### Prerequisites

- Node.js LTS.
- pnpm.
- Git.
- A modern browser with WebGL support.

### Install

```bash
git clone <repository-url>
cd gravity-zero
pnpm install
```

### Run development

```bash
pnpm dev
```

### Run tests

```bash
pnpm test
```

### Build

```bash
pnpm build
```

The root scripts and workspace commands should be finalized alongside the initial scaffold. Do not assume these commands are available before they are implemented.

---

## Configuration

Gameplay tuning should be configurable without changing controller code.

Example conceptual configuration:

```ts
export interface GravityConfig {
  defaultStrength: number;
  lowStrength: number;
  highStrength: number;
  directionTransitionRate: number;
  energyCapacity: number;
  energyRegenerationRate: number;
  shiftEnergyCost: number;
  shiftCooldownMs: number;
}

export interface VehicleConfig {
  acceleration: number;
  braking: number;
  maxSpeed: number;
  steeringResponse: number;
  airControl: number;
  surfaceAdhesion: number;
  boostForce: number;
}
```

These are configuration shapes, not final numerical tuning values. Actual values should be selected through physics tests and playtesting.

---

## Testing

Testing should cover both ordinary driving and unusual gravity transitions.

### Unit tests

- Gravity direction calculations.
- Gravity strength selection.
- Transition interpolation.
- Energy consumption and regeneration.
- Checkpoint ordering.
- Lap and finish validation.
- Input validation.

### Physics and integration tests

- Floor-to-wall transition.
- Wall-to-ceiling transition.
- Surface loss and reacquisition.
- Gravity change while airborne.
- Collision during a gravity transition.
- High-speed checkpoint crossing.
- Respawn from an invalid position.
- Vehicle behaviour at low and high gravity strengths.

### Multiplayer tests

- Multiple clients joining and leaving.
- Invalid or out-of-range inputs.
- Delayed and reordered messages.
- Client disconnect during a race.
- Reconnection and state restoration.
- Server-authoritative checkpoint validation.
- Consistency of race results.

A successful build is not enough: the game must remain controllable and fair under the physics and network edge cases above.

---

## Known risks and initial limitations

1. **Vehicle orientation stability:** Rotating the driving frame while preserving momentum can cause jitter, unwanted torque, or disorientation.
2. **Surface adhesion:** Too much adhesion can feel like the vehicle is glued to the track; too little can make wall and ceiling driving unreliable.
3. **Camera comfort:** Camera rotation during gravity transitions can cause motion sickness. Camera behaviour needs testing and accessibility options.
4. **Multiplayer physics:** Real-time rigid-body synchronization is difficult. Server authority, prediction, and reconciliation need deliberate design.
5. **Track readability:** Players need to understand which surfaces are valid gravity targets and where the intended route continues.
6. **Scope:** Planetary gravity, procedural tracks, destructible structures, and large multiplayer rooms should not delay the first playable race.

### Initial limitations

- One vehicle.
- One hand-built prototype track.
- Small gravity strength set.
- Surface-targeted gravity rather than unrestricted arbitrary force fields.
- No vehicle destruction.
- No ranked matchmaking.
- No large-scale planetary simulation.
- No user-generated track platform.

These limitations are deliberate. The first objective is to make the central gravity-racing mechanic feel excellent.

---

## Contributing

Contributions are welcome once the repository and contribution workflow are established.

Before submitting a change:

1. Keep physics logic separate from rendering and UI.
2. Avoid introducing unlicensed assets.
3. Add tests for gameplay rules and physics edge cases where practical.
4. Run the project's formatter, linter, and tests.
5. Document changes to controls, configuration, and network messages.

A `CONTRIBUTING.md` and code of conduct can be added when the project moves beyond its initial prototype.

---

## License

The intended license is **MIT**. The repository should include a `LICENSE` file before distribution. Third-party assets and dependencies retain their own licenses; the MIT license does not override those terms.

---

## Project links

- **Repository:** To be added.
- **Live demo:** To be added.
- **Gameplay footage:** To be added.
- **Issue tracker:** To be added.

---

## Final design statement

GRAVITY ZERO is not intended to be a conventional racing game with inverted tracks. Its identity comes from making gravity a first-class driving mechanic.

Players should learn to read surfaces, anticipate transitions, preserve momentum, and choose when to redirect the forces acting on their vehicle. The most satisfying moments should come from executing a difficult gravity transition at speed and discovering a racing line that would be impossible in an ordinary racing game.

**The track is three-dimensional. Gravity is controllable. The fastest route is yours to discover.**
