/** The entry file of the CrazyGames build: connects their SDK (v3), then starts the game with or without it. */
import { portal } from './portal';

/** The parts of the SDK used here. In full: https://sdk.crazygames.com/crazygames-sdk-v3.d.ts */
interface Sdk {
  init(): Promise<void>;
  environment: 'crazygames' | 'local' | 'disabled' | 'uninitialized';
  game: {
    settings: { muteAudio: boolean };
    addSettingsChangeListener(f: (s: { muteAudio: boolean }) => void): void;
    gameplayStart(): void;
    gameplayStop(): void;
    loadingStart(): void;
    loadingStop(): void;
    happytime(): void;
  };
  ad: {
    requestAd(
      type: 'midgame',
      on: { adStarted(): void; adFinished(): void; adError(e: unknown): void },
    ): void;
  };
  user: { addAuthListener(f: (user?: unknown) => void): void };
  data: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
}
const sdk = () => (window as unknown as { CrazyGames?: { SDK?: Sdk } }).CrazyGames?.SDK;
const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/** The SDK once it is ready, or null if it is blocked, broken, slow or on another site. */
async function connect(): Promise<Sdk | null> {
  const script = document.getElementById('crazygames-sdk');
  let failed = !script;
  script?.addEventListener('error', () => (failed = true));
  for (const start = performance.now(); !sdk() && !failed && performance.now() - start < 4000;)
    await wait(50);
  const s = sdk();
  if (!s) return null;
  await Promise.race([s.init(), wait(5000)]);
  return s.environment === 'crazygames' || s.environment === 'local' ? s : null;
}

/** No trouble in the SDK may ever stop the game. */
const safely = (f: () => void) => {
  try {
    f();
  } catch (e) {
    console.warn('CrazyGames SDK:', e);
  }
};

/** The SDK cannot list its keys, so they are kept under one more. */
const LIST = 'gz.keys';
function useStore(data: Sdk['data']) {
  const own = portal.store;
  const keys = (): string[] => JSON.parse(data.getItem(LIST) ?? '[]') as string[];
  try {
    data.getItem(LIST);
  } catch {
    // Saving to the account was not switched on when the game was submitted.
    return;
  }
  const list = (k: string[]) => data.setItem(LIST, JSON.stringify(k));
  portal.store = {
    keys,
    get: (key) => data.getItem(key),
    set(key, value) {
      data.setItem(key, value);
      const k = keys();
      if (!k.includes(key)) list([...k, key]);
    },
    remove(key) {
      data.removeItem(key);
      list(keys().filter((k) => k !== key));
    },
  };
  // Progress from before, made while the SDK could not be reached, must not get lost.
  safely(() => {
    if (keys().length) return;
    for (const key of own.keys())
      if (key.startsWith('gz.') && key !== LIST) portal.store.set(key, own.get(key)!);
  });
}

function attach(s: Sdk) {
  safely(() => useStore(s.data));
  // Signing in swaps the saved progress for the account's, so start again from that rather than write over it.
  safely(() => s.user.addAuthListener((user) => user && location.reload()));
  let quiet = false;
  let ad = false;
  const mute = () => {
    portal.muted = quiet || ad;
    portal.onMute();
  };
  safely(() => {
    quiet = s.game.settings.muteAudio;
    s.game.addSettingsChangeListener((now) => {
      quiet = now.muteAudio;
      mute();
    });
  });
  mute();

  const told = { loading: false, playing: false };
  const tell = (what: keyof typeof told, on: boolean, f: () => void) => {
    if (told[what] === on) return;
    told[what] = on;
    safely(f);
  };
  portal.loading = (on) => tell('loading', on, () => (on ? s.game.loadingStart() : s.game.loadingStop()));
  portal.playing = (on) => tell('playing', on, () => (on ? s.game.gameplayStart() : s.game.gameplayStop()));
  portal.celebrate = () => safely(() => s.game.happytime());

  // CrazyGames decides whether an ad is due. Most requests end at once in `adError`, and the next race starts.
  portal.interval = () =>
    new Promise<void>((ok) => {
      const patience = setTimeout(() => done(), 8000);
      const done = () => {
        clearTimeout(patience);
        ad = false;
        mute();
        ok();
      };
      try {
        s.ad.requestAd('midgame', {
          adStarted() {
            clearTimeout(patience);
            ad = true;
            mute();
          },
          adFinished: done,
          adError: done,
        });
      } catch (e) {
        console.warn('CrazyGames SDK:', e);
        done();
      }
    });
}

portal.ownFullScreen = true;
portal.quickStart = true;
try {
  const s = await connect();
  if (s) attach(s);
} catch (e) {
  console.warn('CrazyGames SDK:', e);
}
await import('./main');
