<div align="center">

# GRAVITY ZERO

**Race at 300 km/h on floors, walls and ceilings. You choose which way is down.**

[![Play in your browser](https://img.shields.io/badge/Play-in_your_browser-45cfee?style=for-the-badge)](https://vincenzo-afk.github.io/GRAVITY-ZERO/)
[![Get the Android app](https://img.shields.io/badge/Get-the_Android_app-ffb340?style=for-the-badge)](https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest)

[![CI](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/ci.yml/badge.svg)](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/ci.yml)
[![Web version](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/pages.yml/badge.svg)](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/pages.yml)
[![Release](https://img.shields.io/github/v/release/vincenzo-afk/GRAVITY-ZERO)](https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white)

[![GRAVITY ZERO](store-assets/gamejolt/cover.jpg)](https://vincenzo-afk.github.io/GRAVITY-ZERO/)

</div>

Gravity is one of your controls. The road ends, another runs along the wall beside you, and one key makes that wall the
floor. Shift in time and you keep all your speed. Shift late and you fall.

## Play

| Where                    | How                                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Browser**              | [Open the game](https://vincenzo-afk.github.io/GRAVITY-ZERO/). Your browser can install it as an app, and it then starts without a connection                                           |
| **Android 8.1 or later** | Download `gravity-zero.apk` from the [latest release](https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest) and open it. Android asks you to allow apps from your browser first |
| **Your own computer**    | [Run it from the source](#run-it). This is the version with multiplayer                                                                                                                 |

Game sites are next: [docs/PUBLISHED.md](docs/PUBLISHED.md) lists where the game is out.

| ![Racing beside a rival above the city](store-assets/itch.io/screenshot-1.jpg) | ![Side by side at night](store-assets/itch.io/screenshot-2.jpg) |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| ![Shifting to the ceiling](store-assets/itch.io/screenshot-3.jpg)              | ![The garage](store-assets/itch.io/screenshot-6.jpg)            |

## What is in the game

- **Modes:** race against five AI drivers, the four-race Zero Cup, time trial with a ghost of your best lap, checkpoint run, practice.
- **Tracks:** Meridian Line (learner), Helix Foundry (racer), Null Cathedral (expert).
- **Random maps:** endless generated courses with their own weather. Each has a number, so you can share it.
- **Multiplayer:** a shared pool and private races for up to six, with ready-made taunts on keys 1 to 6.
- **Career:** medals for lap times, records, totals and twelve awards, kept in the browser.
- **Craft:** Kestrel, Anvil, Wisp, Mantis, Comet and Bulwark, which differ in speed, grip and gravity transition.
- **Garage:** paint, second colour, pattern, number, exhaust, wing and a grip or speed setup.
- **Effects:** rings of light on shifts, boosts and gates, landing blasts, sparks, flames, spray, rain, dust and confetti, and
  bloom at every quality.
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

| Command                                     | What it does                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm test`                                 | Rules, track geometry, every shift, full AI races                      |
| `pnpm typecheck`, `pnpm lint`               | Static checks                                                          |
| `pnpm build`                                | Static site in `apps/client/dist`                                      |
| `pnpm package:web`                          | Zip for game sites, in `release/`                                      |
| `pnpm package:apk`                          | Android app, in `release/`. Needs the Android SDK and Java 17 or later |
| `pnpm build:site`                           | The web version on GitHub Pages                                        |
| `pnpm package:crazygames`                   | The same with the CrazyGames SDK, for that site only                   |
| `pnpm play`                                 | Builds, then serves the game and its races                             |
| `pnpm falls`                                | Drives carelessly and lists every fall by cause                        |
| `pnpm track:report`                         | Arc radius, twist and clearance for each track                         |
| `pnpm tsx tools/ai-report.ts helix`         | Where AI drivers crash or fall, over 18 races                          |
| `pnpm tsx tools/lap.ts helix advanced 6 -v` | Race the AI without a browser and print what happened                  |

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
| `android`            | The Android app around the game                                |
| `store-assets`       | Texts, covers and screenshots for game sites                   |
| `apps/client`        | Three.js view, camera, HUD, menus, audio                       |

More detail: [design](GRAVITY_ZERO_README.md), [physics](docs/physics.md), [architecture](docs/architecture.md),
[building tracks](docs/tracks.md) and the [changelog](CHANGELOG.md).

## Contributing

Bug reports and ideas are welcome in [issues](https://github.com/vincenzo-afk/GRAVITY-ZERO/issues). See
[CONTRIBUTING.md](CONTRIBUTING.md) before sending code.

## Licence

[MIT](LICENSE). The Saira Condensed font is under the SIL Open Font License.
