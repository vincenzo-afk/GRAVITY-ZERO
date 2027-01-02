# Building tracks

Courses are written as driving directions in `packages/tracks/src/catalog.ts`:

```ts
b.straight(200).turn(90, 95).checkpoint();
b.shift('ceiling', 140); // the floor ends after 140 m, a ceiling begins above it
b.straight(40).jump(24, 5); // 24 m gap, landing 5 m lower
return b.close(); // curve back to the start
```

Turns are relative to the surface being driven. On a wall, `pitch` is what bends the route sideways.

- `alternate(kind, from, to)` adds an optional parallel surface.
- `zone(kind, length, lane, halfWidth, back)` adds boost, charge, lowG, highG or lock areas.
- `barrier(lane, halfWidth, back, sweep, period)` adds an obstacle, moving if `sweep` is set.

After a change run `pnpm track:report`. Keep arcs above 50 m radius and leave at least 120 m of overlap for a
shift. End the route facing roughly toward the start, or `close()` will make a hairpin. Then run `pnpm test`,
which attempts every shift in every craft and races the AI on every track.

## The long courses

`worlds.ts` holds eleven recipes: a list of pieces (shifts, jumps, loops, slaloms) with three bends between them. Small
amounts are rolled from a seed. `pnpm tsx tools/find-course.ts caldera 45` tries seeds for 45 seconds and prints those
that drive cleanly; put the best one in the recipe. What stands around a course is built in
`apps/client/src/rendering/scenery.ts`, chosen by `place` in `palette.ts`. A new track also needs its id in `TRACK_IDS`,
in `POOL_TRACKS` for multiplayer, and in at least one stage in `packages/game-core/src/stages.ts`. Tests check all three.

## Random maps

`random.ts` writes the same directions from a seed: corners that add up to a loop, with shifts, jumps, corkscrews,
chicanes and barriers between them. A layout that crosses itself, bends too tightly or twists too fast is thrown
away and the next one tried. The seed also picks the place and its weather. After changing it, run
`pnpm tsx tools/random-report.ts 0 40`, which races the AI on each map and lists any crashes.
