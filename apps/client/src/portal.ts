/**
 * What a game portal may want to know or take over. By default nothing: each portal that needs more has its own
 * entry file, which fills this in before the game starts, so other builds contain none of its code.
 */
export interface Portal {
  /** Where progress is saved. May throw, like the browser's own storage. */
  store: {
    keys(): string[];
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
  };
  loading(on: boolean): void;
  /** The player starts driving, or stops. */
  playing(on: boolean): void;
  /** A rare moment worth a celebration. */
  celebrate(): void;
  /** Between two races. Settles when the next may begin. `null` where there is nothing to wait for. */
  interval: (() => Promise<void>) | null;
  /** The portal wants silence, whatever the player's own settings are. */
  muted: boolean;
  onMute(): void;
  /** The portal has its own full-screen button and allows no other. */
  ownFullScreen: boolean;
  /** New players go straight from the title into a race. */
  quickStart: boolean;
}

export const portal: Portal = {
  store: {
    keys: () => Object.keys(localStorage),
    get: (key) => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value),
    remove: (key) => localStorage.removeItem(key),
  },
  loading() {},
  playing() {},
  celebrate() {},
  interval: null,
  muted: false,
  onMute() {},
  ownFullScreen: false,
  quickStart: false,
};
