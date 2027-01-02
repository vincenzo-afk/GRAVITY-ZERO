import { defaultStyle, sanitizeStyle, VEHICLES, type CraftStyle } from '@gz/config';
import { readCareer, readStars, type Cup, type GhostLap, type RaceLength } from '@gz/game-core';
import { seedOf, type TrackId } from '@gz/tracks';
import { LINES } from './device';
import { defaultTouch, sanitizeTouch } from './input/layout';
import { portal } from './portal';

export type Action =
  | 'accelerate'
  | 'brake'
  | 'left'
  | 'right'
  | 'shift'
  | 'shiftUp'
  | 'shiftLeft'
  | 'shiftRight'
  | 'low'
  | 'high'
  | 'boost'
  | 'drift'
  | 'reset'
  | 'respawn'
  | 'pause';

export const ACTIONS: { id: Action; label: string; key: string }[] = [
  { id: 'accelerate', label: 'Accelerate', key: 'KeyW' },
  { id: 'brake', label: 'Brake / reverse', key: 'KeyS' },
  { id: 'left', label: 'Steer left', key: 'KeyA' },
  { id: 'right', label: 'Steer right', key: 'KeyD' },
  { id: 'shift', label: 'Shift gravity to aim', key: 'Mouse2' },
  { id: 'shiftUp', label: 'Shift to ceiling', key: 'ArrowUp' },
  { id: 'shiftLeft', label: 'Shift to left wall', key: 'ArrowLeft' },
  { id: 'shiftRight', label: 'Shift to right wall', key: 'ArrowRight' },
  { id: 'low', label: 'Low gravity', key: 'KeyQ' },
  { id: 'high', label: 'High gravity', key: 'KeyE' },
  { id: 'boost', label: 'Boost', key: 'ShiftLeft' },
  { id: 'drift', label: 'Drift', key: 'Space' },
  { id: 'reset', label: 'Cancel shift', key: 'KeyR' },
  { id: 'respawn', label: 'Respawn', key: 'Backspace' },
  { id: 'pause', label: 'Pause', key: 'Escape' },
];

/** What each gamepad button does. Sticks always steer and aim. */
export type PadAction = Exclude<Action, 'left' | 'right'> | 'taunt';
export const PAD_ACTIONS: { id: PadAction; label: string; button: number }[] = [
  { id: 'accelerate', label: 'Accelerate', button: 7 },
  { id: 'brake', label: 'Brake / reverse', button: 6 },
  { id: 'shift', label: 'Shift gravity to aim', button: 0 },
  { id: 'shiftUp', label: 'Shift to ceiling', button: -1 },
  { id: 'shiftLeft', label: 'Shift to left wall', button: -1 },
  { id: 'shiftRight', label: 'Shift to right wall', button: -1 },
  { id: 'low', label: 'Low gravity', button: 4 },
  { id: 'high', label: 'High gravity', button: 5 },
  { id: 'boost', label: 'Boost', button: 1 },
  { id: 'drift', label: 'Drift', button: 2 },
  { id: 'reset', label: 'Cancel shift', button: 3 },
  { id: 'respawn', label: 'Respawn', button: 8 },
  { id: 'pause', label: 'Pause', button: 9 },
  { id: 'taunt', label: 'Taunt', button: 12 },
];
const PAD_NAMES =
  'A / ✕,B / ○,X / □,Y / △,Left bumper,Right bumper,Left trigger,Right trigger,View,Menu,Left stick press,Right stick press,Pad up,Pad down,Pad left,Pad right,Guide'.split(
    ',',
  );
export const padName = (n: number) => (n < 0 ? 'Not set' : (PAD_NAMES[n] ?? `Button ${n + 1}`));

export type Quality = 'auto' | 'low' | 'medium' | 'high';
/** Automatic follows the frame rate, `screen` draws every pixel there is, and a number is that many lines. */
export type Resolution = 'auto' | 'screen' | 720 | 1080 | 1440 | 2160 | 4320;
/** Automatic saves on phones, and on computers that run on their battery. */
export type Power = 'auto' | 'save' | 'full';
/** Most pictures a second. 0 follows the screen. */
export const RATES = [0, 30, 60, 90, 120] as const;
export interface Settings {
  quality: Quality;
  master: number;
  effects: number;
  music: number;
  lookSensitivity: number;
  shake: number;
  comfort: boolean;
  colorblind: boolean;
  hudScale: number;
  ghost: boolean;
  resolution: Resolution;
  fps: number;
  showFps: boolean;
  bloom: boolean;
  power: Power;
  /** Save the craft from falls that are otherwise certain. */
  assist: boolean;
  /** Show what other drivers say. */
  banter: boolean;
  raceLength: RaceLength;
  vehicle: string;
  style: CraftStyle;
  /** Shown to other players. */
  name: string;
  keys: Record<Action, string>;
  /** A second key for the same action, or nothing. */
  spare: Partial<Record<Action, string>>;
  /** Low and high gravity stay on until pressed again. */
  stickyLevel: boolean;
  pad: Record<PadAction, number>;
  padDead: number;
  padSteer: number;
}

const defaults = (): Settings => ({
  quality: 'auto',
  master: 0.7,
  effects: 0.8,
  music: 0.45,
  lookSensitivity: 0.5,
  shake: 0.6,
  comfort: matchMedia('(prefers-reduced-motion: reduce)').matches,
  colorblind: false,
  hudScale: 1,
  ghost: true,
  resolution: 'auto',
  fps: 0,
  showFps: false,
  bloom: true,
  power: 'auto',
  assist: true,
  banter: true,
  raceLength: 'full',
  vehicle: 'kestrel',
  style: defaultStyle(),
  name: '',
  keys: Object.fromEntries(ACTIONS.map((a) => [a.id, a.key])) as Record<Action, string>,
  spare: {},
  stickyLevel: false,
  pad: Object.fromEntries(PAD_ACTIONS.map((a) => [a.id, a.button])) as Record<PadAction, number>,
  padDead: 0.15,
  padSteer: 1,
});

// Storage can be blocked or full; the game must still run without it.
function read<T>(key: string): T | null {
  try {
    return JSON.parse(portal.store.get(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
function savedKeys(): string[] {
  try {
    return portal.store.keys();
  } catch {
    return [];
  }
}
/** Off while the AI is driving, so a demo cannot set the player's records. */
export const records = { enabled: true };

function write(key: string, value: unknown) {
  try {
    portal.store.set(key, JSON.stringify(value));
  } catch {
    /* Records simply will not persist. */
  }
}

const saved = read<Partial<Settings>>('gz.settings');
const base = defaults();
export const settings: Settings = {
  ...base,
  ...saved,
  keys: { ...base.keys, ...saved?.keys },
  spare: { ...saved?.spare },
  pad: { ...base.pad, ...saved?.pad },
};
settings.style = sanitizeStyle(settings.style);
// Before there was a choice of sizes, a tick box asked for every pixel.
if ((saved as { fullRes?: boolean } | null)?.fullRes && !saved?.resolution) settings.resolution = 'screen';
if (
  settings.resolution !== 'auto' &&
  settings.resolution !== 'screen' &&
  !LINES.includes(settings.resolution)
)
  settings.resolution = 'auto';
if (!(RATES as readonly number[]).includes(settings.fps)) settings.fps = 0;
if (!['auto', 'save', 'full'].includes(settings.power)) settings.power = 'auto';
if (settings.raceLength !== 'sprint') settings.raceLength = 'full';
if (!VEHICLES.some((v) => v.id === settings.vehicle)) settings.vehicle = base.vehicle;
export const saveSettings = () => write('gz.settings', settings);

/**
 * 4K and 8K can be more than a device survives. A note is kept while the first pictures are drawn; if it is still
 * there at the next start, the last one ended badly and the size goes back to automatic.
 */
const TRIAL = 'gz.trial';
if (read(TRIAL)) {
  settings.resolution = 'auto';
  saveSettings();
  write(TRIAL, false);
}
let trial = 0;
export function tryResolution() {
  clearTimeout(trial);
  const big = typeof settings.resolution === 'number' && settings.resolution >= 2160;
  write(TRIAL, big);
  if (big) trial = window.setTimeout(() => write(TRIAL, false), 6000);
}
addEventListener('pagehide', () => write(TRIAL, false));

/** Ready-made key sets. Picking one clears the second keys. */
export function useKeys(set: 'wasd' | 'arrows') {
  const { keys } = defaults();
  if (set === 'arrows')
    Object.assign(keys, {
      accelerate: 'ArrowUp',
      brake: 'ArrowDown',
      left: 'ArrowLeft',
      right: 'ArrowRight',
      shiftUp: 'KeyW',
      shiftLeft: 'KeyA',
      shiftRight: 'KeyD',
    });
  settings.keys = keys;
  settings.spare = {};
  saveSettings();
}
/** Two actions never share a key: the old owner takes the key being replaced. */
export function bindKey(id: Action, slot: 'keys' | 'spare', code: string) {
  const was = settings[slot][id];
  for (const s of ['keys', 'spare'] as const)
    for (const a of ACTIONS) {
      if (settings[s][a.id] !== code || (a.id === id && s === slot)) continue;
      if (s === 'keys' && was) settings.keys[a.id] = was;
      else if (s === 'keys') return false;
      else delete settings.spare[a.id];
    }
  settings[slot][id] = code;
  saveSettings();
  return true;
}
export function bindPad(id: PadAction, button: number) {
  for (const a of PAD_ACTIONS)
    if (a.id !== id && settings.pad[a.id] === button) settings.pad[a.id] = settings.pad[id];
  settings.pad[id] = button;
  saveSettings();
}
export function resetPad() {
  const { pad, padDead, padSteer } = defaults();
  Object.assign(settings, { pad, padDead, padSteer });
  saveSettings();
}

/** On-screen controls have settings of their own, saved apart from the keyboard's. */
export const touch = sanitizeTouch(read('gz.touch'));
export const saveTouch = () => write('gz.touch', touch);
export function resetTouch() {
  Object.assign(touch, defaultTouch());
  saveTouch();
}

export interface Records {
  lap?: number;
  race?: number;
  rush?: number;
}
/** Kept in memory, as the HUD asks for them on every frame. */
const known = new Map<string, Records>();
export function getRecords(track: string): Records {
  let r = known.get(track);
  if (!r) known.set(track, (r = read<Records>(`gz.rec.${track}`) ?? {}));
  return r;
}
/** Stores the time if it beats the record; returns whether it did. */
export function submit(track: string, kind: keyof Records, time: number): boolean {
  const r = { ...getRecords(track) };
  if ((r[kind] ?? Infinity) <= time) return false;
  r[kind] = time;
  if (!records.enabled) return true;
  known.set(track, r);
  write(`gz.rec.${track}`, r);
  return true;
}
/** Random maps with a saved time, the latest few. */
export const raced = () =>
  savedKeys()
    .filter((k) => k.startsWith('gz.rec.random-'))
    .map((k) => k.slice(7) as TrackId)
    .filter((id) => seedOf(id) !== null)
    .slice(-6);

/** Random maps grew longer in this edition of them, so times from the old ones mean nothing now. */
const MAPS = 2;
if (read('gz.maps') !== MAPS) {
  for (const k of savedKeys())
    if (k.startsWith('gz.rec.random-') || k.startsWith('gz.ghost.random-')) portal.store.remove(k);
  write('gz.maps', MAPS);
}

/** Stars won in the stages. */
export const stars = readStars(read('gz.stars'));
export const saveStars = () => records.enabled && write('gz.stars', stars);

export const career = readCareer(read('gz.career'));
export const saveCareer = () => records.enabled && write('gz.career', career);
export function getCup(): Cup | null {
  const c = read<Cup>('gz.cup');
  const ok = c && Array.isArray(c.tracks) && typeof c.done === 'number' && c.tracks[c.done] && c.points;
  return ok ? c : null;
}
export const saveCup = (c: Cup | null) => records.enabled && write('gz.cup', c);

export const getGhost = (track: string) => read<GhostLap>(`gz.ghost.${track}`);
export const saveGhost = (track: string, g: GhostLap) => {
  if (!records.enabled) return;
  // Ghosts are large and random maps endless, so only the latest random one is kept.
  if (track.startsWith('random-'))
    for (const k of savedKeys())
      if (k.startsWith('gz.ghost.random-') && k !== `gz.ghost.${track}`) portal.store.remove(k);
  write(`gz.ghost.${track}`, g);
};

export function keyName(code: string): string {
  const named: Record<string, string> = {
    Mouse0: 'Left mouse',
    Mouse1: 'Middle mouse',
    Mouse2: 'Right mouse',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    ShiftLeft: 'Left Shift',
    ShiftRight: 'Right Shift',
    Escape: 'Esc',
    ControlLeft: 'Left Ctrl',
    ControlRight: 'Right Ctrl',
  };
  return named[code] ?? code.replace(/^Key|^Digit/, '');
}
