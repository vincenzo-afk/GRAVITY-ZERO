# GRAVITY ZERO

A browser racing game where gravity is a driving control. Shift between floors, walls and ceilings at
300 km/h without losing momentum. The full design is in [GRAVITY_ZERO_README.md](GRAVITY_ZERO_README.md).

![Racing beside a rival above the city](store-assets/itch.io/screenshot-1.jpg)

## Play

Links go here as each site publishes the game: itch.io, Game Jolt, Newgrounds, Y8 and CrazyGames. The current state of
each is in [docs/PUBLISHED.md](docs/PUBLISHED.md).

| Night track                                           | On the ceiling                                           | Garage                                           |
| ----------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| ![Night track](store-assets/itch.io/screenshot-2.jpg) | ![On the ceiling](store-assets/itch.io/screenshot-3.jpg) | ![Garage](store-assets/itch.io/screenshot-6.jpg) |

## Controls

| Action                                 | Keyboard and mouse                 | Gamepad                 |
| -------------------------------------- | ---------------------------------- | ----------------------- |
| Accelerate, brake                      | W, S                               | Triggers                |
| Steer                                  | A, D                               | Left stick              |
| Shift gravity to a wall or the ceiling | Arrow keys, or aim and right-click | Aim with right stick, A |
| Low gravity, high gravity              | Hold Q, hold E                     | Bumpers                 |
| Boost, drift                           | Left Shift, Space                  | B, X                    |
| Cancel a shift, back to the last gate  | R, Backspace                       | Y, Back                 |
| Taunt, pause                           | 1 to 6, Esc                        | Up on the pad, Start    |

Every key can be changed in Settings. On a phone, hold it sideways and use the buttons on screen.

## Run it

Needs Node.js 22 or later and pnpm.

```bash
pnpm install
pnpm dev          # then open the address it prints
```

| Command                                     | What it does                                          |
| ------------------------------------------- | ----------------------------------------------------- |
| `pnpm test`                                 | Rules, track geometry, every shift, full AI races     |
| `pnpm typecheck`, `pnpm lint`               | Static checks                                         |
| `pnpm build`                                | Static site in `apps/client/dist`                     |
| `pnpm package:web`                          | Zip for game sites, in `release/`                     |
| `pnpm package:crazygames`                   | The same with the CrazyGames SDK, for that site only  |
| `pnpm play`                                 | Builds, then serves the game and its races            |
| `pnpm falls`                                | Drives carelessly and lists every fall by cause       |
| `pnpm track:report`                         | Arc radius, twist and clearance for each track        |
| `pnpm tsx tools/ai-report.ts helix`         | Where AI drivers crash or fall, over 18 races         |
| `pnpm tsx tools/lap.ts helix advanced 6 -v` | Race the AI without a browser and print what happened |

## Play with others

Run `pnpm play` and give the "On your network" address to people on the same Wi-Fi, on computers or phones. Everyone
picks Multiplayer, then **Play now**. Whoever is there races together, and computer drivers fill the empty places.
Arrive early in a race and you take over one of their craft. For friends only, start a private race and share its code.

Windows may ask to let Node.js through the firewall the first time; others can only connect if you allow it. To play
over the internet, run the same server (`pnpm build`, then `pnpm tsx server/main.ts`) on a host that supports
WebSockets. One running server is one pool.

Hold a phone sideways. Add `?touch` to
try the touch controls on a computer.

Add `?demo&track=cathedral&mode=race` to the address to watch the AI drive.

## What is in the game

- **Modes:** race against five AI drivers, the four-race Zero Cup, time trial with a ghost of your best lap, checkpoint run, practice.
- **Tracks:** Meridian Line (learner), Helix Foundry (racer), Null Cathedral (expert).
- **Random maps:** endless generated courses with their own weather. Each has a number, so you can share it.
- **Multiplayer:** a shared pool and private races for up to six, with ready-made taunts on keys 1 to 6.
- **Career:** medals for lap times, records, totals and twelve awards, kept in the browser.
- **Craft:** Kestrel, Anvil, Wisp, Mantis, Comet and Bulwark, which differ in speed, grip and gravity transition.
- **Garage:** paint, second colour, pattern, number, exhaust, wing and a grip or speed setup.
- **Effects:** sparks, flames, spray, rain, dust and confetti, and bloom at every quality.
- **Fall protection:** saves late shifts and short jumps. Turn it off in Settings.
- **Feel:** engine lag, slipstream, suspension, weight transfer, and a camera with its own inertia.
- **Places:** a city at golden hour, a foundry district in blown dust, and a moonlit night, each with its own sky,
  streets, street lamps and sponsor boards.
- **Look:** physically based materials, sun shadows and sky reflections on medium and high quality. Every texture
  and normal map is painted in code. Without a graphics card the game drops to a simpler low tier.
- **Sky and shadows:** volumetric clouds lit by the sun or moon, and tower shadows across the course at every quality.
- **Global illumination:** light bounces off towers, decks and streets at every quality. High quality adds live bounce
  from flames and neon, and screen-space reflections on the road, strongest on wet maps.
- **4K:** tick "Full resolution" in Settings to draw every pixel, and "Show frame rate" to see the result.
- **Smoothness:** resolution follows the frame rate, and lighting is simplified on phones and on computers without a
  graphics card.
- **Options:** remappable controls, touch, gamepad, motion comfort, high-visibility colours, HUD size, quality tiers.

## Status against the roadmap

Phases 1 to 3 are complete. From phase 5, the AI racers, ghosts, extra craft, extra tracks, local records
and multiplayer (phase 4) are done. Not started: online leaderboards, a server that checks results, and phase 6.

## Layout

| Folder               | Contents                                                       |
| -------------------- | -------------------------------------------------------------- |
| `packages/config`    | Every tuning value                                             |
| `packages/game-core` | Inputs, energy, laps and checkpoints, ghosts. No rendering     |
| `packages/tracks`    | Track builder, the three courses, geometry queries             |
| `packages/physics`   | Rapier world, vehicle and gravity controller, AI. No rendering |
| `server`             | Serves the built game and its multiplayer races                |
| `apps/client`        | Three.js view, camera, HUD, menus, audio                       |

More detail: [physics](docs/physics.md), [architecture](docs/architecture.md),
[building tracks](docs/tracks.md).

MIT licensed. The Saira Condensed font is under the SIL Open Font License.
