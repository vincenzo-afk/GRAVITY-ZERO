import '@fontsource/saira-condensed/latin-500.css';
import '@fontsource/saira-condensed/latin-600.css';
import '@fontsource/saira-condensed/latin-700.css';
import './style.css';
import { VEHICLES } from '@gz/config';
import {
  award,
  CUP_RACES,
  cupTable,
  emptyInput,
  grant,
  medalFor,
  PLAYER_SAYINGS,
  type Cup,
} from '@gz/game-core';
import { AiDriver, initPhysics } from '@gz/physics';
import { getTrack, randomId, seedOf, TRACK_IDS, type TrackId } from '@gz/tracks';
import { AudioEngine } from './audio/audio';
import { ChaseCamera } from './camera/chase';
import { device, gpu } from './device';
import { InputManager } from './input/input';
import { multiplayer, Online, type Start } from './net';
import { portal } from './portal';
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
  settings,
} from './settings';
import { arrange } from './ui/arrange';
import { cupScreen } from './ui/career';
import { garage } from './ui/garage';
import { loading } from './ui/loading';
import { Menu } from './ui/menu';
import { MenuPad } from './ui/pad';
import { joinScreen, lobbyScreen, poolScreen, trackOf } from './ui/online';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud')!;
const menuRoot = document.getElementById('menu')!;

async function boot() {
  loading.show();
  loading.step(0.35, 'Starting physics');
  await initPhysics();
  loading.step(0.5, 'Preparing graphics');
  await loading.paint();
  const renderer = new Renderer(canvas);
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
    const choice = race
      ? { ...menu.choice, mode: 'race' as const, track: race.track as TrackId, difficulty: race.difficulty }
      : cup && !attract
        ? { ...menu.choice, mode: 'race' as const, track: cup.tracks[cup.done] as TrackId }
        : menu.choice;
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
      redraw = menu.results(o.title, [...o.lines, ...finished(o, run)], o.rows, after(o));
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
  /** What follows the results, where that is not simply another go. */
  const after = (o: Outcome) => {
    if (race) return { label: 'Back to the lobby', go: lobby, leave: true };
    if (!cup) return undefined;
    return {
      label: 'Cup standings',
      leave: false,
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
    if (race) cup = null;
    else if (menu.choice.mode !== 'cup') cup = null;
    else if (!cup || cup.done >= CUP_RACES) {
      cup = getCup() ?? { done: 0, tracks: [...TRACK_IDS, randomId()], points: {} };
      saveCup(cup);
    }
    const track = (race?.track ?? cup?.tracks[cup.done] ?? menu.choice.track) as TrackId;
    const wait = !standing(track);
    if (wait) {
      loading.show(getTrack(track).name);
      loading.step(0.2, cup ? `Zero Cup, race ${cup.done + 1} of ${CUP_RACES}` : 'Building the course');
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
  const menu = new Menu(menuRoot, {
    onStart: () => void play(),
    onRestart: () => void play(),
    onResume: resume,
    onTrack: () => open(true),
    onGarage: () =>
      garage(
        menu,
        () => open(true),
        () => menu.main(),
      ),
    onOnline: () => join(''),
    onQuit: () => quit(),
    onArrange: (back) => arrange(menu, input.touch, back),
    onSettings: () => {
      input.touch.apply();
      input.touch.startTilt();
      audio.applyVolume();
      renderer.applyQuality();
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
    const fresh = state !== 'menu' || race !== null || menu.choice.track !== trackOf(net);
    state = 'menu';
    over = false;
    input.enabled = false;
    redraw = null;
    menu.choice.track = trackOf(net);
    if (fresh) open(true);
    audio.suspend(false);
    (net.room.open ? poolScreen : lobbyScreen)(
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
  const join = (code: string, problem = '') =>
    joinScreen(
      menu,
      code,
      problem,
      (room, pool = false) => {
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
          void play();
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
          // No server to play on, such as when the game is only a set of files: computer drivers it is.
          if (pool && !link.id) {
            menu.choice.mode = 'race';
            menu.useRandom();
            return void play().then(() => session.announce('Nobody to connect to. Racing computer drivers.'));
          }
          if (playing) open(true);
          join('', why);
        };
      },
      () => {
        menu.main();
      },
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
  else if (multiplayer && q.get('room')) join(q.get('room')!.slice(0, 4).toUpperCase());
  else
    menu.title(() => {
      if (!portal.quickStart || career.races) return menu.main();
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
  const frame = (now: number) => {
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
