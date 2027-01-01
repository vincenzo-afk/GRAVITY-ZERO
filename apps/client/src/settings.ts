import { defaultStyle, sanitizeStyle, VEHICLES, type CraftStyle } from '@gz/config';
import { readCareer, type Cup, type GhostLap } from '@gz/game-core';
import { seedOf, type TrackId } from '@gz/tracks';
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

export type Quality = 'auto' | 'low' | 'medium' | 'high';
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
  /** Always draw every pixel of the screen, up to 4K. */
  fullRes: boolean;
  showFps: boolean;
  bloom: boolean;
  /** Save the craft from falls that are otherwise certain. */
  assist: boolean;
  /** Show what other drivers say. */
  banter: boolean;
  vehicle: string;
  style: CraftStyle;
  /** Shown to other players. */
  name: string;
  keys: Record<Action, string>;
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
  fullRes: false,
  showFps: false,
  bloom: true,
  assist: true,
  banter: true,
  vehicle: 'kestrel',
  style: defaultStyle(),
  name: '',
  keys: Object.fromEntries(ACTIONS.map((a) => [a.id, a.key])) as Record<Action, string>,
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
export const settings: Settings = { ...base, ...saved, keys: { ...base.keys, ...saved?.keys } };
settings.style = sanitizeStyle(settings.style);
if (!VEHICLES.some((v) => v.id === settings.vehicle)) settings.vehicle = base.vehicle;
export const saveSettings = () => write('gz.settings', settings);
export function resetKeys() {
  settings.keys = defaults().keys;
  saveSettings();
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
