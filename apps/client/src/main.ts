import '@fontsource/saira-condensed/latin-500.css';
import '@fontsource/saira-condensed/latin-600.css';
import '@fontsource/saira-condensed/latin-700.css';
import './style.css';
import { VEHICLES } from '@gz/config';
import {
  addStars,
  ALL_STAGES,
  award,
  CUP_RACES,
  cupTable,
  emptyInput,
  formatTime,
  grant,
  hasStar,
  lapsFor,
  medalFor,
  PLAYER_SAYINGS,
  readChallenge,
  starsFor,
  type Cup,
  type Stage,
} from '@gz/game-core';
import { AiDriver, initPhysics } from '@gz/physics';
import { getTrack, randomId, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { AudioEngine } from './audio/audio';
import { ChaseCamera } from './camera/chase';
import { device, gpu } from './device';
import { InputManager } from './input/input';
import { multiplayer, Online, type Start } from './net';
import { portal } from './portal';
import { rate } from './power';
import { Renderer } from './rendering/renderer';
import { standing } from './rendering/world';
import { Session, type Outcome } from './session';
import {
  career,
  getCup,
  getRecords,
  keyName,
  raced,
  records,
  saveCareer,
  saveCup,
  saveSettings,
  saveStars,
  settings,
  stars,
  tryResolution,
} from './settings';
import { inviteTo, linksOut, share } from './share';
import { arrange } from './ui/arrange';
import { cupScreen } from './ui/career';
import { garage } from './ui/garage';
import { loading } from './ui/loading';
import { el } from './ui/dom';
import { Menu, type ResultAction } from './ui/menu';
import { MenuPad } from './ui/pad';
import { joinScreen, lobbyScreen, poolScreen, searchScreen, trackOf } from './ui/online';
import { goalList, nextStage, stagesScreen } from './ui/stages';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud')!;
const menuRoot = document.getElementById('menu')!;

async function boot() {
  loading.show();
  loading.step(0.35, 'Starting physics');
  await initPhysics();
  loading.step(0.5, 'Preparing graphics');
  await loading.paint();
  tryResolution();
  const renderer = new Renderer(canvas);
  renderer.onLost = () => {
    const fixed = settings.resolution !== 'auto';
    settings.resolution = 'auto';
    saveSettings();
    loading.fail(
      fixed
        ? 'The graphics card could not hold a picture this large, so the resolution is back on Automatic. Reload the page to go on.'
        : 'The graphics card stopped drawing. Reload the page to go on.',
    );
  };
  renderer.onMended = (again) =>
    session?.announce(
      again
        ? 'The picture broke again. Restart the race for simpler graphics.'
        : 'The picture broke, so some effects are off now.',
    );
  const chase = new ChaseCamera();
  const audio = new AudioEngine();
  portal.onMute = () => audio.applyVolume();
  const input = new InputManager(canvas, document.getElementById('touch')!);
  let session: Session;
  let state: 'load' | 'menu' | 'run' | 'paused' | 'results' = 'menu';
  let redraw: (() => void) | null = null;
  let net: Online | null = null;
  /** The online race on screen, if any, and whether the menu is open over it. */
  let race: Start | null = null;
  let over = false;

  /** Adds what the player did in a run to the career totals. */
  const bank = (s: Session) => {
    if (s === menuShow) return;
    career.metres += s.tally.metres;
    career.shifts += s.tally.shifts;
    career.falls += s.tally.falls;
    career.top = Math.max(career.top, s.tally.top);
    Object.assign(s.tally, { metres: 0, shifts: 0, falls: 0 });
    saveCareer();
  };
  /** The run behind the menu, which the computer drives. */
  let menuShow: Session | null = null;
  /** The track of the cup race being driven, if it is one. */
  let cup: Cup | null = null;
  /** The stage being driven, if it is one. */
  let stage: Stage | null = null;
  const real = (id: string) => seedOf(id) !== null || (TRACK_IDS as string[]).includes(id);
  /** A lap somebody sent a link to. It stands until the page is closed. */
  const dare = readChallenge(location.search, real);
  const finished = (o: Outcome, s: Session) => {
    const fell = s.tally.falls > 0;
    const order = o.order?.();
    if (order) {
      const place = s.sim.order().indexOf(s.me);
      career.races++;
      if (place === 0) career.wins++;
      if (place < 3) career.podiums++;
      if (!fell) career.clean++;
      if (race) career.online++;
      else if (place === 0 && s.choice.difficulty === 'advanced') career.ruthless++;
      if (place === 0 && seedOf(s.choice.track) !== null) career.randomWins++;
      if (!career.crafts.includes(s.choice.vehicle)) career.crafts.push(s.choice.vehicle);
    }
    const ids = [...new Set([...TRACK_IDS, ...raced(), s.choice.track])];
    career.golds = ids.filter((id) => medalFor(getTrack(id).length, getRecords(id).lap) === 'gold').length;
    bank(s);
    return news();
  };
  const news = () => {
    const won = grant(career);
    saveCareer();
    return won.length ? [`New award: ${won.join(', ')}.`] : [];
  };
  const open = (attract: boolean) => {
    if (session) bank(session);
    session?.dispose();
    renderer.settleTier();
    hudRoot.hidden = attract;
    if (attract) {
      if (race) net?.send({ t: 'back' });
      race = null;
    }
    const laps = (track: string) => lapsFor(getTrack(track as TrackId).length, settings.raceLength);
    const { track } = menu.choice;
    const choice = race
      ? { ...menu.choice, mode: 'race' as const, track: race.track as TrackId, difficulty: race.difficulty }
      : stage && !attract
        ? {
            ...menu.choice,
            mode: stage.mode,
            track: stage.track as TrackId,
            difficulty: stage.rivals,
            laps: stage.laps,
            stage,
          }
        : cup && !attract
          ? {
              ...menu.choice,
              mode: 'race' as const,
              track: cup.tracks[cup.done] as TrackId,
              laps: laps(cup.tracks[cup.done]),
            }
          : {
              ...menu.choice,
              laps: menu.choice.mode === 'race' ? laps(track) : undefined,
              beat: dare?.track === track ? dare : undefined,
            };
    session = new Session(
      choice,
      attract,
      renderer.tier !== 'low',
      chase,
      audio,
      hudRoot,
      renderer.gl,
      net && race ? { link: net, start: race } : undefined,
    );
    menuShow = attract ? session : null;
    const run = session;
    for (const n of [canvas, hudRoot]) {
      n.classList.remove('fade');
      void n.offsetWidth;
      n.classList.add('fade');
    }
    session.onEnd = (o) => {
      portal.playing(false);
      state = 'results';
      input.enabled = false;
      over = false;
      const news = finished(o, run);
      redraw = menu.results(o.title, [...o.lines, ...news], o.rows, ...after(o, run));
      hudRoot.hidden = true;
    };
  };
  /** Phones play in landscape and without browser bars, where the browser allows it. */
  const fillScreen = async () => {
    if (portal.ownFullScreen || !device.touch || document.fullscreenElement) return;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape');
    } catch {
      /* iPhones refuse both. The game plays in any shape of window. */
    }
  };
  const pickStage = (at?: Stage) => {
    if (stage) {
      stage = null;
      open(true);
      audio.suspend(false);
    }
    state = 'menu';
    input.enabled = false;
    over = false;
    redraw = null;
    stagesScreen(
      menu,
      (s) => {
        stage = s;
        void play();
      },
      () => menu.main(),
      at,
    );
  };
  /** What the player can do after the results, and anything more there is to show. */
  const after = (o: Outcome, s: Session): [ResultAction[], Node?] => {
    const again = { label: 'Go again', go: () => void play() };
    const leave = { label: 'Menu', go: () => quit() };
    if (race)
      return [
        [
          net?.room?.open ? { label: 'Next race', go: search } : { label: 'Back to the lobby', go: lobby },
          { ...leave, label: 'Leave' },
        ],
      ];
    if (stage) {
      const now = stage;
      const won = starsFor(now, o.run);
      const fresh = addStars(stars, now.id, won);
      if (fresh) saveStars();
      if (ALL_STAGES.every((x) => stars[x.id] === 7)) portal.celebrate();
      const next = nextStage(now);
      const on = {
        label: 'Next stage',
        go: () => {
          stage = next;
          void play();
        },
      };
      const list = { label: 'All stages', go: () => pickStage(now) };
      const all = now.goals.every((_, i) => hasStar(stars, now.id, i));
      // Whoever won all there is to win here wants the next one. Others may like another try.
      const order = !next ? [again] : all || won[0] ? [on, again] : [again, on];
      return [
        [...order, list],
        goalList(
          now,
          now.goals.map((_, i) => hasStar(stars, now.id, i)),
        ),
      ];
    }
    if (!cup) {
      const { track, mode } = s.choice;
      const lap = o.run.bestLap;
      return [
        [
          again,
          ...(seedOf(track) === null
            ? []
            : [
                {
                  label: 'Next random map',
                  go: () => {
                    menu.useRandom();
                    void play();
                  },
                },
              ]),
          ...(linksOut && lap && mode !== 'practice'
            ? [
                {
                  label: 'Challenge a friend',
                  go: (b: HTMLElement) =>
                    void share(
                      `Beat my lap of ${formatTime(lap)} on ${getTrack(track).name} in GRAVITY ZERO`,
                      inviteTo(track, lap),
                      b,
                    ),
                },
              ]
            : []),
          leave,
        ],
      ];
    }
    const standings = {
      label: 'Cup standings',
      go: () => {
        const order = o.order!();
        const now = (cup = award(cup!, order));
        const over = now.done >= CUP_RACES;
        saveCup(over ? null : now);
        if (over && cupTable(now, order)[0][0] === 'You') {
          career.cups++;
          portal.celebrate();
        }
        news();
        redraw = null;
        const leave = () => quit();
        cupScreen(menu, now, order, over ? leave : () => void play(), leave);
      },
    };
    return [[standings]];
  };
  /** Three places drawn from all there are, gentlest first, and then a map nobody has seen. */
  const cupTracks = () => {
    const pool = [...TRACK_IDS];
    while (pool.length > CUP_RACES - 1) pool.splice(Math.floor(Math.random() * pool.length), 1);
    return [...pool, randomId()];
  };
  /** Each load cancels the one before it. */
  let loads = 0;
  const play = async () => {
    input.touch.startTilt();
    if (!demo) void fillScreen();
    audio.unlock();
    audio.suspend(false);
    const next = state === 'results';
    menu.hide();
    redraw = null;
    over = false;
    state = 'load';
    input.enabled = false;
    const id = ++loads;
    if (next && !race && portal.interval) {
      menu.interval();
      await portal.interval();
      if (id !== loads) return;
      menu.hide();
    }
    if (race) stage = null;
    if (race || stage || menu.choice.mode !== 'cup') cup = null;
    else if (!cup || cup.done >= CUP_RACES) {
      cup = getCup() ?? { done: 0, tracks: cupTracks(), points: {} };
      saveCup(cup);
    }
    const track = (race?.track ?? stage?.track ?? cup?.tracks[cup.done] ?? menu.choice.track) as TrackId;
    const wait = !standing(track);
    if (wait) {
      loading.show(getTrack(track).name);
      loading.step(
        0.2,
        stage
          ? `Stage ${stage.id}`
          : cup
            ? `Zero Cup, race ${cup.done + 1} of ${CUP_RACES}`
            : 'Building the course',
      );
      await loading.paint();
      if (id !== loads) return;
    }
    open(false);
    if (wait) {
      loading.step(0.8, 'Lining up the grid');
      await loading.paint();
      if (id !== loads) return;
      // The first picture is the slowest, as the graphics driver has to prepare every material.
      session.update(0, emptyInput, 0, 0);
      renderer.render(session.scene, chase.camera, 0);
      loading.step(1, 'Ready');
      // Others are already counting down in an online race.
      if (!race) await loading.settle(900);
      if (id !== loads) return;
      loading.hide();
    }
    state = 'run';
    portal.playing(true);
    input.clear();
    input.enabled = true;
    canvas.focus();
  };
  const pause = (left = false) => {
    if (state !== 'run' || over) return;
    input.enabled = false;
    if (race) {
      // Others are still racing, so only the menu opens.
      over = true;
      input.clear();
      return menu.pause(true);
    }
    state = 'paused';
    // Portals notice by themselves when the player looks away.
    if (!left) portal.playing(false);
    audio.suspend(true);
    menu.pause();
  };
  const resume = () => {
    state = 'run';
    portal.playing(true);
    over = false;
    menu.hide();
    audio.suspend(false);
    input.clear();
    input.enabled = true;
  };
  const quit = () => {
    portal.playing(false);
    if (stage) return pickStage(stage);
    cup = null;
    net?.leave();
    net = null;
    over = false;
    state = 'menu';
    input.enabled = false;
    open(true);
    audio.suspend(false);
    menu.main();
  };
  const look = () =>
    [settings.quality, settings.resolution, settings.fps, settings.bloom, settings.power].join();
  let drawn = look();
  const menu = new Menu(menuRoot, {
    onStart: () => {
      stage = null;
      void play();
    },
    onStages: () => pickStage(),
    onRestart: () => void play(),
    onResume: resume,
    onTrack: () => open(true),
    onGarage: () =>
      garage(
        menu,
        () => open(true),
        () => menu.main(),
      ),
    onPlayOnline: () => search(),
    onOnline: () => join(''),
    onQuit: () => quit(),
    onArrange: (back) => arrange(menu, input.touch, back),
    onSettings: () => {
      input.touch.apply();
      input.touch.startTilt();
      audio.applyVolume();
      // Building the picture's buffers again takes a moment, so not for every move of a volume slider.
      if (look() !== drawn) {
        drawn = look();
        tryResolution();
        renderer.applyQuality();
      }
      hudRoot.style.setProperty('--hud', String(settings.hudScale));
    },
    click: () => {
      audio.unlock();
      audio.click();
    },
  });
  /** Show the room, with its track running behind it. */
  const lobby = () => {
    if (!net?.room) return;
    // Matchmaking is soon over, too short to build its track behind the menu.
    const matching = net.room.open;
    const fresh = state !== 'menu' || race !== null || (!matching && menu.choice.track !== trackOf(net));
    state = 'menu';
    over = false;
    input.enabled = false;
    redraw = null;
    if (!matching) menu.choice.track = trackOf(net);
    if (fresh) open(true);
    audio.suspend(false);
    if (matching) return poolScreen(menu, net, () => quit());
    lobbyScreen(
      menu,
      net,
      () => {
        net?.leave();
        net = null;
        join('');
      },
      () => {
        tuning = true;
        garage(
          menu,
          () => {
            open(true);
            net?.send({ t: 'me', name: settings.name, vehicle: settings.vehicle, style: settings.style });
          },
          () => {
            tuning = false;
            lobby();
          },
        );
      },
    );
  };
  /** In the garage: news from the room must not close it. */
  let tuning = false;
  const connect = (room: string, pool: boolean) => {
    net?.leave();
    const link = (net = new Online({
      t: 'join',
      room,
      pool,
      name: settings.name,
      vehicle: settings.vehicle,
      style: settings.style,
    }));
    tuning = false;
    link.onRoom = () => state === 'menu' && !tuning && lobby();
    link.onGo = (start) => {
      tuning = false;
      race = start;
      const people = start.grid.filter((g) => g.owner > 0 && g.owner !== link.id).length;
      void play().then(() => {
        if (!pool || state !== 'run') return;
        session.announce(
          people
            ? `Racing ${people} ${people > 1 ? 'people' : 'person'}`
            : 'Nobody else online. Racing computer drivers.',
        );
      });
    };
    link.onEnd = (why) => {
      if (net !== link) return;
      net = null;
      loads++;
      loading.hide();
      const playing = state !== 'menu' || race;
      state = 'menu';
      over = false;
      input.enabled = false;
      // No server to play on, such as without a connection: computer drivers it is.
      if (pool && !link.id) {
        menu.choice.mode = 'race';
        menu.useRandom();
        return void play().then(() => session.announce('Could not connect. Racing computer drivers.'));
      }
      if (playing) open(true);
      join('', why);
    };
  };
  /** Matchmaking: twenty seconds to find other players, then a race whoever is there. */
  const search = () => {
    const racing = race !== null;
    if (racing) {
      net?.leave();
      net = null;
      state = 'menu';
      over = false;
      input.enabled = false;
      open(true);
    }
    cup = null;
    stage = null;
    searchScreen(menu, () => quit());
    connect('', true);
  };
  const join = (code: string, problem = '') =>
    joinScreen(
      menu,
      code,
      problem,
      (room, pool = false) => (pool ? search() : connect(room, false)),
      () => menu.main(),
    );
  input.onPause = () => pause();
  input.onSay = (n = Math.floor(Math.random() * PLAYER_SAYINGS)) => {
    if (state === 'run' && n < PLAYER_SAYINGS) session.say(n);
  };
  addEventListener('keydown', (e) => {
    if (
      e.code === 'Escape' &&
      (state === 'paused' || over) &&
      !e.repeat &&
      menuRoot.querySelector('.small') &&
      !input.enabled
    ) {
      // The press that opened this menu also reaches here, so ignore that one.
      if (performance.now() - pausedAt > 200) resume();
    }
  });
  let pausedAt = 0;
  const markPause = input.onPause;
  input.onPause = () => {
    pausedAt = performance.now();
    markPause();
  };
  // An online race goes on without the window, so there is nothing to pause: just let go of the controls.
  const away = () => (race ? input.clear() : pause(true));
  addEventListener('blur', away);
  document.addEventListener('visibilitychange', () => document.hidden && away());

  // ?demo lets the AI drive a chosen run: handy for previews and smoke tests.
  const q = new URLSearchParams(location.search);
  const pick = <T extends string>(name: string, ok: readonly T[], fallback: T) =>
    ok.find((v) => v === q.get(name)) ?? fallback;
  menu.choice.track = pick('track', TRACK_IDS, 'meridian');
  const asked = q.get('track') ?? '';
  if (asked === 'random') menu.useRandom();
  else if (seedOf(asked) !== null) menu.useRandom(asked as TrackId);
  menu.choice.mode = pick('mode', ['race', 'cup', 'trial', 'rush', 'practice'], 'race');
  menu.choice.vehicle = pick(
    'craft',
    VEHICLES.map((v) => v.id),
    settings.vehicle,
  );
  const demo = q.has('demo') ? new AiDriver('advanced', 9) : null;

  records.enabled = !demo;

  loading.step(0.7, `Building ${getTrack(menu.choice.track).name}`);
  await loading.paint();
  open(true);
  session!.update(0, emptyInput, 0, 0);
  renderer.render(session!.scene, chase.camera, 0);
  loading.step(1, 'Ready');
  await loading.paint();
  loading.hide();
  if (demo) void play();
  else if (dare)
    menu.show(
      'sheet small',
      el(
        'div',
        { class: 'panel' },
        el('h2', {}, `${dare.by} dares you`),
        el('p', {}, `Lap ${getTrack(dare.track as TrackId).name} in under ${formatTime(dare.lap)}.`),
        el(
          'p',
          { class: 'note' },
          device.touch
            ? 'The long pad on the left steers, and the arrows shift gravity when edges turn amber.'
            : `${keyName(settings.keys.accelerate)} goes, ${keyName(settings.keys.left)} and ${keyName(settings.keys.right)} steer, and the arrow keys shift gravity when edges turn amber.`,
        ),
        el(
          'div',
          { class: 'actions' },
          el(
            'button',
            {
              class: 'go',
              'data-first': true,
              onclick: () => {
                menu.choice.mode = 'trial';
                void play();
              },
            },
            'Accept',
          ),
          el('button', { onclick: () => menu.main() }, 'Menu'),
        ),
      ),
    );
  else if (multiplayer && q.get('room')) join(q.get('room')!.slice(0, 4).toUpperCase());
  else
    menu.title(() => {
      if (!portal.quickStart || career.races) return menu.main();
      stage = ALL_STAGES[0];
      void play().then(() =>
        session.announce(
          device.touch
            ? 'Slide your left thumb to steer. Tap the arrow when edges turn amber.'
            : `${keyName(settings.keys.accelerate)} to go, ${keyName(settings.keys.left)} and ${keyName(settings.keys.right)} to steer. Arrow keys shift gravity when edges turn amber.`,
        ),
      );
    });

  let last = performance.now();
  let board = 0;
  let painted = 0;
  let counted = last;
  let frames = 0;
  const fps = document.getElementById('fps')!;
  const pad = new MenuPad(menuRoot);
  let due = 0;
  let beat = last;
  const beats: number[] = [];
  /** Works out how often the screen can show a new picture, from the shortest waits between them. */
  const listen = (now: number) => {
    beats.push(now - beat);
    beat = now;
    if (beats.length < 90) return;
    const quick = beats.sort((a, b) => a - b)[9];
    beats.length = 0;
    // A slow device says nothing about its screen.
    if (quick < 3 || quick > 21) return;
    const rate = 1000 / quick;
    const near = [60, 75, 90, 120, 144, 165, 240].find((r) => Math.abs(r - rate) < r * 0.06);
    gpu.hz = Math.max(gpu.hz, near ?? Math.round(rate));
  };
  const frame = (now: number) => {
    listen(now);
    const racing = state === 'run' || state === 'load';
    const most = (renderer.cap = rate(racing, renderer.tired));
    // A screen that is no faster than the limit needs no counting, which could only drop pictures.
    if (most && (!gpu.hz || most < gpu.hz * 0.95)) {
      // Leave pictures out evenly. Screens are never quite on time, so a little early counts.
      const gap = 1000 / most;
      if (now < due - gap * 0.1) return void requestAnimationFrame(frame);
      due = now - due > gap ? now + gap : due + gap;
    }
    if (input.enabled || state === 'load' || menu.capturing) pad.reset();
    else pad.poll(now);
    const ms = Math.max(0, now - last);
    last = now;
    if (state === 'load') return void requestAnimationFrame(frame);
    if (state !== 'paused') {
      const read = () => {
        if (state !== 'run') return emptyInput();
        const i = over ? emptyInput() : demo ? demo.think(session.sim, session.me) : input.sample();
        input.touch.setBoost(session.me.car.boostTank);
        i.assist = settings.assist;
        return i;
      };
      session.update(Math.min(0.17, ms / 1000), read, input.aimX, input.aimY);
      if (redraw && now - board > 500) {
        board = now;
        redraw();
      }
    }
    audio.tick();
    // A paused picture does not change, so save the battery.
    if (state === 'paused' && now - painted < 400) return void requestAnimationFrame(frame);
    painted = now;
    if (renderer.tooSlow && state === 'menu') open(true);
    renderer.watching = state === 'run' && !menuShow;
    renderer.speed = session.me.car.speed;
    renderer.warp = session.warp;
    renderer.render(session.scene, chase.camera, ms);
    frames++;
    if (now - counted > 500) {
      const rate = (frames * 1000) / (now - counted);
      counted = now;
      frames = 0;
      fps.hidden = !settings.showFps;
      if (settings.showFps) fps.textContent = renderer.report(rate);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // Hidden pages get no frames. Others may be watching this craft and its bots, so keep them moving.
  let ticked = last;
  setInterval(() => {
    const now = performance.now();
    const gone = Math.min(2, (now - ticked) / 1000);
    ticked = now;
    if (!document.hidden || !race || !net) return;
    for (let t = gone; t > 0; t -= 0.15) session.update(Math.min(t, 0.15), emptyInput, 0, 0);
    last = now;
  }, 200);
  if (import.meta.env.DEV || q.has('demo'))
    Object.assign(window, {
      __gz: {
        get session() {
          return session;
        },
        get state() {
          return state;
        },
        get net() {
          return net;
        },
        renderer,
        menu,
        settings,
        gpu,
      },
    });
}

boot().catch((e: unknown) => {
  console.error(e);
  loading.fail(
    `The game could not start. It needs WebGL 2 and WebAssembly. (${e instanceof Error ? e.message : String(e)})`,
  );
});
