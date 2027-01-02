import type { VehicleConfig } from './index';

export type Setup = 'grip' | 'balanced' | 'speed';
export type Wing = 'none' | 'low' | 'high';
export const SETUPS: Setup[] = ['grip', 'balanced', 'speed'];
export const WINGS: Wing[] = ['none', 'low', 'high'];
export const PATTERNS = [
  'Twin stripes',
  'Single band',
  'Chevrons',
  'Split',
  'Hazard',
  'Plain',
  'Checker',
  'Lightning',
  'Flames',
  'Camo',
  'Fade',
  'Stars',
];

/** How a player has made a craft their own. Small enough to send to other players. */
export interface CraftStyle {
  paint: number;
  trim: number;
  /** Index into PATTERNS. */
  pattern: number;
  number: number;
  flame: number;
  /** Colour of the ribbon of light behind, or white to match the paint. */
  trail: number;
  wing: Wing;
  setup: Setup;
}

export const defaultStyle = (paint = 0x2fc4e8): CraftStyle => ({
  paint,
  trim: 0xe8ebed,
  pattern: 0,
  number: 7,
  flame: 0xffffff,
  trail: 0xffffff,
  wing: 'low',
  setup: 'balanced',
});

/** Turns anything, such as old settings or another player's message, into a legal style. */
export function sanitizeStyle(raw: unknown, base = defaultStyle()): CraftStyle {
  const r = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, max: number, or: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : or;
  return {
    paint: int(r.paint, 0xffffff, base.paint),
    trim: int(r.trim, 0xffffff, base.trim),
    pattern: int(r.pattern, PATTERNS.length - 1, base.pattern),
    number: int(r.number, 99, base.number),
    flame: int(r.flame, 0xffffff, base.flame),
    trail: int(r.trail, 0xffffff, base.trail),
    wing: WINGS.find((w) => w === r.wing) ?? base.wing,
    setup: SETUPS.find((s) => s === r.setup) ?? base.setup,
  };
}

/** A setup trades top speed against grip; neither is better everywhere. */
export function tuned(v: VehicleConfig, setup: Setup): VehicleConfig {
  if (setup === 'balanced') return v;
  const k = setup === 'speed' ? 1 : -1;
  return {
    ...v,
    maxSpeed: v.maxSpeed + k * 2,
    grip: v.grip * (1 - k * 0.1),
    steeringResponse: v.steeringResponse * (1 - k * 0.05),
  };
}
