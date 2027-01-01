import { seedOf } from '@gz/tracks';
import { settings } from '../settings';

/** Cyan is the track, amber always means "gravity can move here". */
export const palette = () => ({
  track: 0x45cfee,
  signal: settings.colorblind ? 0xffe14d : 0xffb340,
  danger: settings.colorblind ? 0xff7bd5 : 0xff4d3d,
  boost: settings.colorblind ? 0xffffff : 0x6df0d2,
  charge: 0xb9a6ff,
});

/** Time of day and place. Colours are what the eye would see, before exposure. */
export interface Theme {
  zenith: string;
  horizon: string;
  /** Glow spread around the sun or moon. */
  glow: string;
  cloud: [lit: string, shade: string];
  /** 0 clear, 1 overcast. */
  cover: number;
  /** How much rain lies on the deck, 0 to 1. */
  wet?: number;
  weather?: 'rain' | 'dust';
  sun: [number, number, number];
  key: number;
  keyPower: number;
  fill: [sky: number, ground: number, power: number];
  ground: { roof: string; street: string; lights: number };
  towers: number;
  windows: number;
  night: boolean;
  moon?: { tones: [string, string, string]; size: number };
}

export const THEMES: Record<string, Theme> = {
  // Golden hour over a coastal city.
  meridian: {
    zenith: '#3f6a9c',
    horizon: '#dcb594',
    glow: '#ffd59a',
    cloud: ['#ffe3c4', '#8d8698'],
    cover: 0.45,
    sun: [0.62, 0.34, -0.7],
    key: 0xffd2a0,
    keyPower: 3.6,
    fill: [0xa9c4e6, 0x8c7566, 1.7],
    ground: { roof: '#8d7d74', street: '#4c4a50', lights: 0.25 },
    towers: 0xb9aca4,
    windows: 0.14,
    night: false,
  },
  // A foundry district under blown dust.
  helix: {
    zenith: '#7a7f86',
    horizon: '#c9a582',
    glow: '#ffe2b8',
    cloud: ['#d9cdbd', '#7e746c'],
    cover: 0.8,
    weather: 'dust',
    sun: [0.5, 0.62, 0.6],
    key: 0xffe6c8,
    keyPower: 2.9,
    fill: [0xc6c4c0, 0x94765c, 1.9],
    ground: { roof: '#9a7c62', street: '#6b5644', lights: 0.1 },
    towers: 0xa08a78,
    windows: 0.1,
    night: false,
  },
  // Clear, cold night. The moon is the key light.
  cathedral: {
    zenith: '#070b18',
    horizon: '#26324c',
    glow: '#8fa6cc',
    cloud: ['#6d7d9c', '#141a2a'],
    cover: 0.35,
    wet: 0.8,
    sun: [0.19, 0.44, -0.88],
    key: 0xc3d4f5,
    keyPower: 2.2,
    fill: [0x7f95c4, 0x4a5068, 1.9],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 1 },
    towers: 0x3b4558,
    windows: 1.15,
    night: true,
    moon: { tones: ['#5b5f6e', '#a5a9b8', '#eceef4'], size: 120 },
  },
  // Before sunrise: cold blue overhead, a thin pink line below.
  dawn: {
    zenith: '#35507c',
    horizon: '#d9a3a0',
    glow: '#ffc2a8',
    cloud: ['#f6c3c0', '#6a6c8c'],
    cover: 0.55,
    sun: [-0.7, 0.2, -0.6],
    key: 0xffc0a6,
    keyPower: 3,
    fill: [0x93a9dc, 0x8a6c78, 1.8],
    ground: { roof: '#75707c', street: '#3d3e4c', lights: 0.5 },
    towers: 0xa59ca8,
    windows: 0.45,
    night: false,
  },
  // Clean midday light after rain.
  noon: {
    zenith: '#2f6fb4',
    horizon: '#bcd3e2',
    glow: '#ffffff',
    cloud: ['#ffffff', '#9aa9b8'],
    cover: 0.4,
    wet: 0.7,
    sun: [0.35, 0.8, -0.45],
    key: 0xfff6e6,
    keyPower: 3.7,
    fill: [0xb4d2f2, 0x8b8a84, 1.8],
    ground: { roof: '#98a09d', street: '#565c60', lights: 0 },
    towers: 0xb8c2c8,
    windows: 0.04,
    night: false,
  },
  // Slate cloud, hardly a shadow.
  storm: {
    zenith: '#3c464f',
    horizon: '#87939a',
    glow: '#c5d0d2',
    cloud: ['#a3afb5', '#3b444d'],
    cover: 0.95,
    wet: 1,
    weather: 'rain',
    sun: [-0.4, 0.55, 0.7],
    key: 0xd8e4ea,
    keyPower: 1.7,
    fill: [0xa9b8c4, 0x6c7175, 2],
    ground: { roof: '#626b70', street: '#363d42', lights: 0.5 },
    towers: 0x7e8a92,
    windows: 0.5,
    night: false,
  },
};

/** Random maps draw their weather from the same number as their route. */
export function themeFor(id: string): Theme {
  const seed = seedOf(id);
  if (seed === null) return THEMES[id] ?? THEMES.meridian;
  const all = Object.values(THEMES);
  return all[Math.floor(seed / 3) % all.length];
}
