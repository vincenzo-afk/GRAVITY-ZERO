# Release plan, v1.0.0

## What the project is

| Item            | Finding                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| Engine          | None. TypeScript with Three.js for drawing and Rapier (WebAssembly) for physics                                 |
| Workspace       | pnpm 11, Node.js 22 or later                                                                                    |
| Development run | `pnpm install`, then `pnpm dev`                                                                                 |
| Build           | `pnpm build`, which runs Vite                                                                                   |
| Output          | `apps/client/dist`: 8 files, about 5 MB, with relative paths                                                    |
| Checks          | `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, all run by CI                                  |
| Third-party art | None. Textures, models and sound are made in code. The font is Saira Condensed, under the SIL Open Font License |

## Multiplayer on game portals

Multiplayer needs the Node.js server in `server/`. Portals only host files, so the button could not work there. The
portal build leaves out Multiplayer and the one award that depends on it, and store texts do not mention it. The
full game with multiplayer still runs from this repository with `pnpm play`.

## Builds

| Zip                           | Branch                | For                                |
| ----------------------------- | --------------------- | ---------------------------------- |
| `gravity-zero-web.zip`        | `release/web-build`   | itch.io, Game Jolt, Newgrounds, Y8 |
| `gravity-zero-crazygames.zip` | `platform/crazygames` | CrazyGames, with their SDK         |

Zips are not committed. The generic one is attached to the GitHub Release.

## Platforms

| Platform   | Plan              | Notes                                                                                    |
| ---------- | ----------------- | ---------------------------------------------------------------------------------------- |
| itch.io    | Publish           | `index.html` in the zip, at most 1,000 files and 500 MB unpacked                         |
| Game Jolt  | Publish           | Image sizes to be read from its form after sign-in                                       |
| Newgrounds | Publish           | Image sizes to be read from its form after sign-in                                       |
| Y8         | Submit for review | Uses the developer portal at developer.y8.com. Ads need the Y8 SDK, so none are included |
| CrazyGames | Submit for review | SDK v3. Covers 1920x1080, 800x1200 and 800x800. Ads stay off during their Basic Launch   |
| gd.games   | Skip              | It only hosts games made with GDevelop, and this is not one                              |

## Steps

1. Import the source on `release/web-build`, add the portal build and test it in a browser.
2. Add the CrazyGames SDK on `platform/crazygames`.
3. Make store texts, covers and screenshots in `store-assets/`.
4. Open pull requests into `main`. Merge after checks pass and the owner approves.
5. Tag `v1.0.0` and create the GitHub Release.
6. Upload to each platform and record links in [PUBLISHED.md](PUBLISHED.md).

## Left to the owner

- Signing in to each site, and any CAPTCHA, two-factor code or email check.
- Accepting each site's terms.
- Confirming the licence.
- Approving the merges.
- Waiting for Y8 and CrazyGames to review the game.
