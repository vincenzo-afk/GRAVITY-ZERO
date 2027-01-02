# Architecture

`RaceSim` runs a whole race from a list of `VehicleInput` values, one per racer per tick. It has no clock,
input device or renderer. A lint rule keeps browser globals out of `packages/`.

- The client samples devices into a `VehicleInput`, steps the simulation at 60 Hz, and interpolates for drawing.
- AI drivers return the same `VehicleInput`, so they have no hidden advantages.
- `RaceProgress` decides checkpoints, laps and finishes from vehicle positions alone.

## Keeping it smooth

- `renderer.ts` picks a tier. "Auto" gives phones and software rendering the low tier, and drops a slow computer
  from medium to low when the menu or the next run opens.
- Within a tier, resolution falls as soon as frames run long and is raised again cautiously.
- Low-tier materials come from `lit.ts`: the same metal and roughness model, per pixel on a graphics card and per
  vertex without one. Use `World.solid` for new objects; no Three.js lights exist in that tier.
- Craft are instanced: `fleet.ts` draws each part of every craft in one call, and hidden parts are left out.
- `post.ts` holds the high tier's glow and lens. The full-size picture is read once; blurring runs on small copies.
- `clouds.ts` marches through 3D noise into a small panorama, one of 64 slices per frame, and the screen blends the
  two latest pictures. Screen size does not change that cost. Without a graphics card it is made once, at load.
- Shadows come in two maps. `shade.ts` draws towers and decks once per world, for every tier. The sun's own map in
  `world.ts` is sharp, sits ahead of the player and redraws only rails, posts, obstacles and craft.
- `gi.ts` bakes global illumination once per world: a 3D grid holding sky light, street light and one bounce of
  sunlight. Every tier reads it, per vertex without a graphics card.
- `screen.ts` holds the high tier's reflections and on-screen light bounce. Both read a copy of the last frame that
  is at most 1280 pixels wide, so only the reflection march itself grows with resolution.
- Textures are painted once per visit and a track's world is kept, so restarting a race takes milliseconds.
- On Automatic, resolution aims for the chosen frame rate and never exceeds 4K. If a cut does not help, it is undone.
- A player can fix the resolution, up to 8K where the graphics card's texture limit allows. If the page dies while the
  first pictures of 4K or 8K are drawn, the next start is back on Automatic.
- `particles.ts` draws every spark, flame, puff and raindrop in one call; the graphics side moves them.
- Bloom runs on every tier: inside `Post` on high, and as the lighter `Glow` on the others.
- Distant craft drop their small parts.

## Fall protection

With `VehicleInput.assist` on, `vehicle.ts` saves a craft that would otherwise surely fall: it shifts at the last
moment (`beginShift`), carries a slow jump over a gap, and reaches for a nearby surface after leaving the road.
Computer drivers do not use it. `pnpm falls` drives carelessly for a while and lists every fall by cause.

## Multiplayer

Each computer simulates its own craft and hears where the others are, so steering never waits for the network.

- `packages/game-core/src/net.ts` holds the messages and the `Lobby`: rooms, the pool, and who may speak for which
  craft. It has no sockets or timers, so tests can drive it.
- `server/socket.ts` is a small WebSocket server at `/race`. The development server, `vite preview` and
  `server/main.ts` all attach it. It limits size and rate, and `server/origins.ts` lists the sites it accepts.
- `server/cloud/worker.ts` runs the same `Lobby` on Cloudflare, in one Durable Object, so that players on every site meet.
- Positions are sent about twenty times a second, and the server passes them on in one message per turn. Clients
  carry the last one forward along its velocity (`VehicleController.follow`).
- One player, the `pilot`, drives the bots. When the pilot leaves, the next player takes over (`takeOver`).
- The pool has no host: `Lobby.tick` starts a race twenty seconds after its first player arrives, or when
  all of them are ready. A newcomer goes to the busiest room that is waiting, or else to a race in its first three
  minutes, where they take over a bot.
- Players send numbers for taunts, never text.

Results are trusted: a modified client could send false positions or times. Rooms live in one process's memory, so
one server is one pool. Both need work before a public ranking or several servers.

## Screens

`index.html` carries the loading page itself, so the name shows before any script arrives. `loading.ts` fills it in.
`career.ts` in `game-core` has the rules for medals, cup points and awards; the client only stores and shows them.
