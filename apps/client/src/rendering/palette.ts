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

/** What stands round the course. Everything but the city is built by scenery.ts. */
export type Place =
  | 'city'
  | 'ocean'
  | 'isles'
  | 'station'
  | 'solar'
  | 'volcano'
  | 'park'
  | 'storm'
  | 'neon'
  | 'canyon'
  | 'ice'
  | 'cavern';
export type Falling = 'rain' | 'dust' | 'snow' | 'embers' | 'motes';

/** Time of day and place. Colours are what the eye would see, before exposure. */
export interface Theme {
  /** The city, unless it says otherwise. */
  place?: Place;
  /** No air: black all round, with two colours of nebula. */
  space?: [string, string];
  /** Colour of the lights along the road, where cyan would not suit. */
  edge?: number;
  zenith: string;
  horizon: string;
  /** Glow spread around the sun or moon. */
  glow: string;
  cloud: [lit: string, shade: string];
  /** 0 clear, 1 overcast. */
  cover: number;
  /** How much rain lies on the deck, 0 to 1. */
  wet?: number;
  weather?: Falling;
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
  // A bright morning over shallow water.
  tidewater: {
    place: 'ocean',
    zenith: '#175fae',
    horizon: '#9fcfe2',
    glow: '#fff4d8',
    cloud: ['#ffffff', '#9db4c4'],
    cover: 0.38,
    sun: [0.45, 0.62, -0.64],
    key: 0xfff3dc,
    keyPower: 2.7,
    fill: [0xb4daf2, 0x6fa6a8, 1.45],
    ground: { roof: '#98a09d', street: '#565c60', lights: 0 },
    towers: 0xb8c2c8,
    windows: 0,
    night: false,
  },
  // First light above the clouds.
  vertigo: {
    place: 'isles',
    zenith: '#4a5f9e',
    horizon: '#f0c0b0',
    glow: '#ffd9b0',
    cloud: ['#ffe0d2', '#8b7fa6'],
    cover: 0.4,
    sun: [-0.7, 0.3, -0.6],
    key: 0xffcfae,
    keyPower: 3.4,
    fill: [0xb6b9ea, 0xc39aa2, 1.9],
    ground: { roof: '#75707c', street: '#3d3e4c', lights: 0 },
    towers: 0xa59ca8,
    windows: 0,
    night: false,
  },
  // Hard sunlight and no air.
  orbit: {
    place: 'station',
    space: ['#16305c', '#3a1f5e'],
    zenith: '#02040a',
    horizon: '#060a16',
    glow: '#dfe9ff',
    cloud: ['#202838', '#05070c'],
    cover: -1,
    wet: 0.5,
    sun: [0.6, 0.5, -0.62],
    key: 0xfff6ea,
    keyPower: 4.2,
    fill: [0x5f7cae, 0x4f78b0, 1.5],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 0 },
    towers: 0x3b4558,
    windows: 0,
    night: true,
  },
  // Among the planets, with the Milky Way behind.
  solar: {
    place: 'solar',
    space: ['#4a2a6a', '#8a4a30'],
    zenith: '#04030c',
    horizon: '#0b0716',
    glow: '#ffdca8',
    cloud: ['#202838', '#05070c'],
    cover: -1,
    sun: [0.5, 0.55, 0.67],
    key: 0xffe7c4,
    keyPower: 3.6,
    fill: [0x8a7fb8, 0x8a6a58, 1.9],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 0 },
    towers: 0x3b4558,
    windows: 0,
    night: true,
  },
  // Ash overhead, fire underneath.
  caldera: {
    place: 'volcano',
    zenith: '#1a1216',
    horizon: '#5a2a1e',
    glow: '#ff8a4a',
    cloud: ['#7a3a2a', '#1d1416'],
    cover: 0.9,
    weather: 'embers',
    sun: [-0.5, 0.4, -0.76],
    key: 0xffa070,
    keyPower: 2.4,
    fill: [0x8a5a58, 0xff6a30, 1.9],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 0 },
    towers: 0x3b3030,
    windows: 0,
    night: false,
  },
  // Dusk at the fair, every bulb lit.
  coaster: {
    place: 'park',
    zenith: '#2a2466',
    horizon: '#ff9a86',
    glow: '#ffc890',
    cloud: ['#ffb0a0', '#5b4680'],
    cover: 0.35,
    sun: [0.75, 0.2, -0.63],
    key: 0xffc49a,
    keyPower: 2.9,
    fill: [0x9a8ae0, 0xb07a86, 2],
    ground: { roof: '#75707c', street: '#3d3e4c', lights: 0 },
    towers: 0xa59ca8,
    windows: 0,
    night: false,
    edge: 0xff6ad5,
  },
  // Open sea in a gale.
  tempest: {
    place: 'storm',
    zenith: '#27323c',
    horizon: '#6f7f88',
    glow: '#b8c8cc',
    cloud: ['#8c9aa2', '#2a333b'],
    cover: 0.98,
    wet: 1,
    weather: 'rain',
    sun: [-0.4, 0.55, 0.7],
    key: 0xd0e0ea,
    keyPower: 1.6,
    fill: [0x9fb0be, 0x566068, 2],
    ground: { roof: '#626b70', street: '#363d42', lights: 0 },
    towers: 0x7e8a92,
    windows: 0,
    night: false,
  },
  // A sunset that only ever existed on posters.
  neon: {
    place: 'neon',
    zenith: '#0a0420',
    horizon: '#5a1670',
    glow: '#ff5ab0',
    cloud: ['#5a2a80', '#120828'],
    cover: 0.1,
    wet: 0.9,
    sun: [0.2, 0.3, -0.93],
    key: 0xff9ad8,
    keyPower: 2,
    fill: [0x8a6ae0, 0xb040a0, 1.9],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 0 },
    towers: 0x3b4558,
    windows: 0,
    night: true,
    edge: 0xff3df2,
  },
  // Late sun on red rock.
  ember: {
    place: 'canyon',
    zenith: '#4f7fb0',
    horizon: '#f0b888',
    glow: '#ffdca0',
    cloud: ['#ffe6cc', '#a8806c'],
    cover: 0.25,
    weather: 'dust',
    sun: [-0.62, 0.42, 0.66],
    key: 0xffd0a0,
    keyPower: 3.8,
    fill: [0xb6c4dc, 0xc8703c, 1.8],
    ground: { roof: '#9a7c62', street: '#6b5644', lights: 0 },
    towers: 0xa08a78,
    windows: 0,
    night: false,
  },
  // Polar night.
  aurora: {
    place: 'ice',
    zenith: '#050a20',
    horizon: '#22406a',
    glow: '#9fd0e8',
    cloud: ['#5f7fa0', '#101a30'],
    cover: 0.1,
    wet: 0.85,
    weather: 'snow',
    sun: [0.3, 0.5, 0.81],
    key: 0xc8e0ff,
    keyPower: 2.3,
    fill: [0x7ab0d8, 0x8aa6c8, 2],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 0 },
    towers: 0x3b4558,
    windows: 0,
    night: true,
    edge: 0x5dffb0,
  },
  // No sky at all.
  crystal: {
    place: 'cavern',
    space: ['#15103a', '#0d1c3c'],
    zenith: '#05040f',
    horizon: '#15113a',
    glow: '#3a2a80',
    cloud: ['#202838', '#05070c'],
    cover: -1,
    wet: 0.9,
    weather: 'motes',
    sun: [0.25, 0.9, -0.35],
    key: 0x9a8aff,
    keyPower: 1.7,
    fill: [0x6a78d8, 0x8a50c0, 2.1],
    ground: { roof: '#151a26', street: '#0a0d14', lights: 0 },
    towers: 0x3b4558,
    windows: 0,
    night: true,
    edge: 0x9a7bff,
  },
};

/** Random maps draw their weather from the same number as their route. */
export function themeFor(id: string): Theme {
  const seed = seedOf(id);
  if (seed === null) return THEMES[id] ?? THEMES.meridian;
  const all = Object.values(THEMES);
  return all[Math.floor(seed / 3) % all.length];
}

/** The sky of a place as a background for its card. */
export function backdrop(id: string): string {
  const t = themeFor(id);
  const [top, low] = t.space ? [t.zenith, t.space[0]] : [t.zenith, t.horizon];
  return `--sky:linear-gradient(${top},${low})`;
}
