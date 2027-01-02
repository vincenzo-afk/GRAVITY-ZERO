# Changelog

## 1.5.0, 2 January 2027

### New

- Play online waits twenty seconds for people to arrive, and starts sooner if everyone there presses Start now. It shows
  how many people are online. On the website it also has a link that brings a friend into the same race
- You can join a race in its first three minutes, up from two. People who are still waiting are matched first
- Battery setting. Automatic saves on phones and on unplugged laptops: up to 60 FPS, a softer picture and no bloom, and an
  even 30 FPS on devices that cannot keep up. Menus draw 30 pictures a second everywhere

### Fixed

- Steering into the wall that the signs point at left the craft pinned against it. Now it shifts onto the wall
- Driving straight into a barrier left the craft stuck. Now it slides round
- If the picture turns into one flat colour during a race, the game notices and switches off the effects that can cause it
- The name of a player right behind you no longer hangs in front of the camera

## 1.4.0, 2 January 2027

### New

- Play online: one button looks for other players for three seconds, then starts. People race each other first, and
  computer drivers only fill the empty places
- Arrive in the first two minutes of someone's race and you take over a computer driver
- Multiplayer on every site and in the Android app. A race server on Cloudflare lets players on different sites meet

### Fixed

- The first menu fits in short windows

## 1.3.0, 2 January 2027

### New

- Choose the resolution: automatic, this screen, or 720p, 1080p, 1440p, 4K or 8K. Sizes the device cannot draw are greyed
  out
- Choose the frame rate: match the screen, or up to 30, 60, 90 or 120 a second. Automatic resolution works towards it
- If a graphics card cannot hold 4K or 8K, the game says so and goes back to automatic

### Changed

- About a fifth less work for every picture at low quality: what lies hidden behind the track is no longer shaded, and the
  glow costs a third of what it did

### Fixed

- Moving a volume slider no longer rebuilds the picture

## 1.2.0, 2 January 2027

### New

- Eleven long tracks, each in a place of its own: the solar system, Earth orbit, a volcano, a roller coaster with full
  loops, the open sea, a storm, floating islands, a neon grid, a canyon, polar ice and a crystal cavern
- Races last five minutes or more. Pick Sprint for the three laps of before
- Thirty stages in six chapters, with three stars to win on each
- Challenge a friend: a link with your lap in it, which opens in any browser and needs no server
- New menus: the track itself fills the screen and every course has a card
- A button to star the project on GitHub, where links out are allowed
- Six more patterns, any colour you like for paint and trim, more exhausts, and a colour for the ribbon behind you
- The ribbon behind a craft lights up under boost, and the name of the place appears over the countdown
- A button to copy the invite link of a private race
- Touch controls have settings of their own, apart from the keyboard's: steer by sliding, with buttons or by tilting the
  phone, set sensitivity, size, opacity and vibration, and choose between automatic and manual acceleration
- Move, resize or hide every on-screen button, or swap hands, with one layout for every screen size
- Keyboard: a second key for every action, a ready-made arrow-key set, and gravity strength that can stay on
- Gamepad: every button can be changed, with steering sensitivity and stick dead zone
- Settings are sorted into pages

### Changed

- Random maps are about twice as long and can appear in any of the places. Times and ghosts from the old random maps
  were cleared, as the maps are not the same any more
- The Zero Cup draws three tracks from all there are, then a random map
- Computer drivers handle rows of barriers and swinging barriers better
- The boost has to load before it fires, about eight seconds from empty, and then burns in one go while you hold the
  button. Tapping or holding it no longer gives an endless trickle. Everyone starts empty, computer drivers included
- Drifting loads the boost faster, and violet charge strips still fill it
- The display counts down to the next boost, and the touch Boost button fills as it loads

## 1.1.0, 1 January 2027

### New

- The camera swings round from your craft's nose to its tail during the countdown, and drifts round it after the finish
- Rings of light when gravity shifts, a boost lights or you pass a gate, and a blast of dust or spray on hard landings
- The view leans into corners and widens for a moment when a boost lights
- At high quality, the picture bends briefly as gravity changes sides
- The countdown, place changes, messages, menus and title now move
- New versions go to itch.io automatically once its key is set

Comfort mode leaves out the new camera, screen and HUD movement.

### Faster

- Turning bloom off now saves its drawing work at high quality too
- The graphics card moves the speed lines, so they are no longer sent to it again on every frame

## 1.0.0, 1 January 2027

First public release.

- Racing on floors, walls and ceilings, against five computer drivers or a ghost of your best lap
- Three tracks, endless random maps, five modes, six craft and a garage
- Medals, records and twelve awards
- Keyboard, mouse, gamepad and touch controls
- Multiplayer for up to six when run with the included server
- A portal build for game sites, without multiplayer, as those sites only host files
- A separate CrazyGames build with their SDK: gameplay and loading events, ads between races and account saves
- A web version on GitHub Pages that can be installed and played offline
- An Android app

### Fixed

- The glow at low and medium quality was missing on some graphics drivers
