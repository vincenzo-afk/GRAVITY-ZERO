<div align="center">

# GRAVITY ZERO

**Race at 300 km/h on floors, walls and ceilings. You choose which way is down.**

[![Play in your browser](https://img.shields.io/badge/Play-in_your_browser-45cfee?style=for-the-badge)](https://vincenzo-afk.github.io/GRAVITY-ZERO/)
[![Get the Android app](https://img.shields.io/badge/Get-the_Android_app-ffb340?style=for-the-badge)](https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest)
[![Play on itch.io](https://img.shields.io/badge/Play_on-itch.io-fa5c5c?style=for-the-badge&logo=itchdotio&logoColor=white)](https://vincenzo-afk.itch.io/gravity-zero)
[![Play on Game Jolt](https://img.shields.io/badge/Play_on-Game_Jolt-2f7f6f?style=for-the-badge&logo=gamejolt&logoColor=ccff00)](https://gamejolt.com/games/gravity-zero/1144513)

[![CI](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/ci.yml/badge.svg)](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/ci.yml)
[![Web version](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/pages.yml/badge.svg)](https://github.com/vincenzo-afk/GRAVITY-ZERO/actions/workflows/pages.yml)
[![Stars](https://img.shields.io/github/stars/vincenzo-afk/GRAVITY-ZERO?logo=github)](https://github.com/vincenzo-afk/GRAVITY-ZERO/stargazers)
[![Release](https://img.shields.io/github/v/release/vincenzo-afk/GRAVITY-ZERO)](https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white)

[![GRAVITY ZERO](store-assets/gamejolt/cover.jpg)](https://vincenzo-afk.github.io/GRAVITY-ZERO/)

</div>

Gravity is one of your controls. The road ends, another runs along the wall beside you, and one key makes that wall the
floor. Shift in time and you keep all your speed. Shift late and you fall.

Enjoying it? A star on GitHub helps other players find the game.

## Play

| Where                    | How                                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Browser**              | [Open the game](https://vincenzo-afk.github.io/GRAVITY-ZERO/). Your browser can install it as an app, and it then starts without a connection                                           |
| **Android 8.1 or later** | Download `gravity-zero.apk` from the [latest release](https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest) and open it. Android asks you to allow apps from your browser first |
| **Your own computer**    | [Run it from the source](#run-it). This is the version with multiplayer                                                                                                                 |

Game sites are next: [docs/PUBLISHED.md](docs/PUBLISHED.md) lists where the game is out.

| ![Grand Tour, among the planets](store-assets/itch.io/screenshot-1.jpg) | ![Caldera, across the lava](store-assets/itch.io/screenshot-2.jpg) |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Thunderloop, a roller coaster](store-assets/itch.io/screenshot-3.jpg) | ![Neon Grid](store-assets/itch.io/screenshot-4.jpg)                |
| ![Tidewater Loop, over the sea](store-assets/itch.io/screenshot-5.jpg)  | ![Choosing a track](store-assets/itch.io/screenshot-6.jpg)         |

## What is in the game

- **Modes:** race against five AI drivers, thirty stages, the four-race Zero Cup, time trial with a ghost of your best lap, checkpoint run, practice.
- **Tracks:** fourteen, each in a place of its own. See [the list](#the-tracks).
- **Race length:** full races last five minutes or more, and a sprint is three laps.
- **Stages:** six chapters with three stars to win on every stage. Stars open the next chapter.
- **Random maps:** endless generated courses in any of those places. Each has a number, so you can share it.
- **Challenges:** send a friend a link with your best lap in it. They open it in a browser and try to beat you. It needs no server.
- **Multiplayer:** **Play online** looks for other players for three seconds, then starts. People come first, and computer
  drivers only fill the empty places. Private races for up to six, and ready-made taunts on keys 1 to 6.
- **Career:** medals for lap times, records, totals and twelve awards, kept in the browser.
- **Craft:** Kestrel, Anvil, Wisp, Mantis, Comet and Bulwark, which differ in speed, grip and gravity transition.
- **Garage:** any two colours, twelve patterns, number, exhaust, ribbon of light, wing and a grip or speed setup.
- **Effects:** rings of light on shifts, boosts and gates, landing blasts, sparks, flames, spray, rain, dust and confetti, and
  bloom at every quality.
- **Fall protection:** saves late shifts and short jumps. Turn it off in Settings.
- **Feel:** engine lag, slipstream, suspension, weight transfer, and a camera with its own inertia.
- **Places:** seas, planets, volcanoes, canyons, ice and caverns, each with its own sky, scenery and weather.
- **Look:** physically based materials, sun shadows and sky reflections on medium and high quality. Every texture
  and normal map is painted in code. Without a graphics card the game drops to a simpler low tier.
- **Sky and shadows:** volumetric clouds lit by the sun or moon, and tower shadows across the course at every quality.
- **Global illumination:** light bounces off towers, decks and streets at every quality. High quality adds live bounce
  from flames and neon, and screen-space reflections on the road, strongest on wet maps.
- **Up to 8K and 120 FPS:** choose the quality, the resolution (720p to 8K) and the frame rate (30 to 120) in Settings.
  Sizes the device cannot draw are greyed out. 8K needs one of the fastest graphics cards, and 120 FPS a 120 Hz screen.
  Tick "Show frame rate" to see the result.
- **Smoothness:** resolution follows the frame rate, and lighting is simplified on phones and on computers without a
  graphics card.
- **Options:** remappable controls, touch, gamepad, motion comfort, high-visibility colours, HUD size, quality tiers.

## The tracks

| Track          | Level   | Where it runs                                               |
| -------------- | ------- | ----------------------------------------------------------- |
| Meridian Line  | Learner | A city at golden hour                                       |
| Tidewater Loop | Learner | Open water between green islands                            |
| Grand Tour     | Learner | Through the solar system, past every planet                 |
| Neon Grid      | Learner | An eighties sunset over a grid of light                     |
| Thunderloop    | Racer   | A roller coaster: full loops, drops, balloons and fireworks |
| Caldera        | Racer   | Across a lava field between erupting volcanoes              |
| Helix Foundry  | Racer   | A foundry district in blown dust                            |
| Low Orbit      | Racer   | Round a space station, with the Earth behind it             |
| Vertigo Isles  | Racer   | Islands that float above the clouds                         |
| Tempest Reach  | Racer   | A stormy sea with lightning, rigs and wind turbines         |
| Ember Canyon   | Expert  | Red rock and blown sand                                     |
| Null Cathedral | Expert  | A moonlit city                                              |
| Aurora Vault   | Expert  | Ice and snow under the northern lights                      |
| Crystal Deep   | Expert  | A cavern of glowing crystals                                |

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

The boost takes about eight seconds to load and fires only when it is full. Drifting loads it faster.

Keyboard, gamepad and touch each have a page of their own in Settings, and every key and button can be changed. On a
phone, hold it sideways. You can steer by sliding, with buttons or by tilting, and move or resize every button.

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
picks **Play online**. The game looks for players for three seconds and then starts. Whoever is there races together, and
computer drivers fill only the empty places. Arrive in the first two minutes of a race and you take over one of their craft.
For friends only, pick **Private race** and share its code.

Windows may ask to let Node.js through the firewall the first time; others can only connect if you allow it. To play
over the internet, run the same server (`pnpm build`, then `pnpm tsx server/main.ts`) on a host that supports
WebSockets. One running server is one pool.

Websites that only host files need a race server elsewhere. `server/cloud` holds one for Cloudflare's free plan:

1. `pnpm deploy:races` puts it online and prints its address
2. Build with that address in `VITE_RACE_SERVER`, such as `wss://gravity-zero-races.example.workers.dev/race`

Builds for game sites leave out multiplayer unless that is set.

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
| `packages/tracks`    | Track builder, the courses, geometry queries                   |
| `packages/physics`   | Rapier world, vehicle and gravity controller, AI. No rendering |
| `server`             | Serves the built game and its multiplayer races                |
| `server/cloud`       | The same races, hosted on Cloudflare                           |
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
