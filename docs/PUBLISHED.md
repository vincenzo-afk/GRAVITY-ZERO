# Where the game is published

Updated 2 January 2027.

| Platform     | Status                                                          | Link                                                           |
| ------------ | --------------------------------------------------------------- | -------------------------------------------------------------- |
| GitHub Pages | Live                                                            | <https://vincenzo-afk.github.io/GRAVITY-ZERO/>                 |
| Android app  | Attached to the release                                         | <https://github.com/vincenzo-afk/GRAVITY-ZERO/releases/latest> |
| itch.io      | Live, version 1.4.0                                             | <https://vincenzo-afk.itch.io/gravity-zero>                    |
| Game Jolt    | Live, version 1.4.0                                             | <https://gamejolt.com/games/gravity-zero/1144513>              |
| Newgrounds   | Skipped: its rules ask people not to share AI-generated games   |                                                                |
| Y8           | Not submitted yet: its terms need an answer first               |                                                                |
| CrazyGames   | Not submitted yet: new games are accepted again from 10 January |                                                                |
| gd.games     | Skipped: it only hosts games made in GDevelop                   |                                                                |

## How each site gets new versions

| Platform       | Update                                                                      |
| -------------- | --------------------------------------------------------------------------- |
| GitHub Pages   | Automatic on every merge into `main`                                        |
| itch.io        | Automatic on every merge into `main`, once the one-time setup below is done |
| Game Jolt      | By hand. Its upload tool, `gjpush`, needs a token that only testers get     |
| Y8, CrazyGames | By hand. We found no upload tool in their public docs                       |

For the sites updated by hand, open the latest "itch.io" run under Actions and download `game-zips`.

### One-time itch.io setup

1. Create a key at <https://itch.io/user/settings/api-keys>.
2. In this repository, open Settings, then Secrets and variables, then Actions. Add the key as a secret named `BUTLER_API_KEY`. Never put it in a file.
3. Run the "itch.io" workflow once from the Actions tab.
4. On the itch.io edit page, tick "This file will be played in the browser" for the `web` upload, and remove any zip uploaded by hand.
