/** Where the on-screen controls sit and how they behave. No page access here, so that it can be tested alone. */
export const STEERING = ['slide', 'buttons', 'tilt'] as const;
export type Steering = (typeof STEERING)[number];

export const CONTROLS = {
  steer: { label: 'Steering', w: 2.9, h: 1.25 },
  left: { label: 'Steer left', w: 1.4, h: 1.25 },
  right: { label: 'Steer right', w: 1.4, h: 1.25 },
  low: { label: 'Low G', w: 1.38, h: 0.75 },
  high: { label: 'High G', w: 1.38, h: 0.75 },
  shiftLeft: { label: 'Shift left', w: 1, h: 1 },
  shiftUp: { label: 'Shift up', w: 1, h: 1 },
  shiftRight: { label: 'Shift right', w: 1, h: 1 },
  drift: { label: 'Drift', w: 1, h: 1 },
  brake: { label: 'Brake', w: 1, h: 1 },
  boost: { label: 'Boost', w: 1, h: 1 },
  gas: { label: 'Gas', w: 1, h: 1 },
  respawn: { label: 'Last gate', w: 0.76, h: 0.76 },
  pause: { label: 'Pause', w: 0.76, h: 0.76 },
} as const;
export type ControlId = keyof typeof CONTROLS;
export const CONTROL_IDS = Object.keys(CONTROLS) as ControlId[];

/**
 * The centre of a control, counted in button widths from the nearest edges, so that a layout made on one
 * screen fits any other. Positive is from the left or the bottom, negative from the right or the top.
 */
export interface Spot {
  x: number;
  y: number;
  /** Size of this one control. */
  k: number;
  off?: boolean;
}
export type Layout = Record<ControlId, Spot>;

const at = (x: number, y: number): Spot => ({ x, y, k: 1 });
export const defaultLayout = (): Layout => ({
  steer: at(1.45, 0.63),
  left: at(0.7, 0.63),
  right: at(2.2, 0.63),
  low: at(0.69, 1.76),
  high: at(2.21, 1.76),
  shiftLeft: at(-2.78, 1.64),
  shiftUp: at(-1.64, 1.64),
  shiftRight: at(-0.5, 1.64),
  drift: at(-2.78, 0.5),
  brake: at(-1.64, 0.5),
  boost: at(-0.5, 0.5),
  gas: at(-0.5, 2.78),
  respawn: at(-1.28, -0.38),
  pause: at(-0.38, -0.38),
});

/** The same layout for the other hand. Arrows keep their order, so left stays to the left of right. */
export function mirror(l: Layout): Layout {
  const swap: Partial<Record<ControlId, ControlId>> = {
    left: 'right',
    right: 'left',
    shiftLeft: 'shiftRight',
    shiftRight: 'shiftLeft',
  };
  const out = { ...l };
  for (const id of CONTROL_IDS) {
    const from = l[swap[id] ?? id];
    // The top corner belongs to the page furniture, not to a thumb.
    if (from.y > 0) out[id] = { ...from, x: -from.x };
  }
  return out;
}

export interface Box {
  width: number;
  height: number;
  /** Space kept free at each edge. */
  l: number;
  r: number;
  t: number;
  b: number;
  /** Size of one button. */
  unit: number;
}
/** A point on the screen as a spot, kept far enough in for the whole control to stay visible. */
export function toSpot(px: number, py: number, id: ControlId, k: number, b: Box): Spot {
  const w = (CONTROLS[id].w * k * b.unit) / 2;
  const h = (CONTROLS[id].h * k * b.unit) / 2;
  const x = Math.min(b.width - b.r - w, Math.max(b.l + w, px));
  const y = Math.min(b.height - b.b - h, Math.max(b.t + h, py));
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    x: round(x < b.width / 2 ? (x - b.l) / b.unit : -(b.width - b.r - x) / b.unit),
    y: round(y > b.height / 2 ? (b.height - b.b - y) / b.unit : -(y - b.t) / b.unit),
    k,
  };
}

export interface TouchSettings {
  steering: Steering;
  /** How far the craft turns for a given slide or tilt. */
  sensitivity: number;
  size: number;
  opacity: number;
  /** Accelerate without a button. */
  auto: boolean;
  /** Low and High G work while held, rather than switching on and off. */
  holdLevel: boolean;
  haptics: boolean;
  layout: Layout;
}
export const defaultTouch = (): TouchSettings => ({
  steering: 'slide',
  sensitivity: 1,
  size: 1,
  opacity: 0.66,
  auto: true,
  holdLevel: false,
  haptics: true,
  layout: defaultLayout(),
});

const within = (v: unknown, min: number, max: number, other: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : other;
/** Saved settings can be old or damaged, and a control that cannot be reached would spoil the game. */
export function sanitizeTouch(raw: unknown): TouchSettings {
  const d = defaultTouch();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof TouchSettings, unknown>>;
  const flag = (v: unknown, other: boolean) => (typeof v === 'boolean' ? v : other);
  const saved = (r.layout && typeof r.layout === 'object' ? r.layout : {}) as Record<string, Partial<Spot>>;
  for (const id of CONTROL_IDS) {
    const s = saved[id];
    if (!s || typeof s !== 'object') continue;
    const was = d.layout[id];
    d.layout[id] = {
      x: within(s.x, -40, 40, was.x),
      y: within(s.y, -40, 40, was.y),
      k: within(s.k, 0.6, 2, 1),
      // Without these two there would be no way out of a race.
      ...(s.off === true && id !== 'pause' && id !== 'steer' ? { off: true } : {}),
    };
  }
  return {
    steering: STEERING.find((s) => s === r.steering) ?? d.steering,
    sensitivity: within(r.sensitivity, 0.4, 2, d.sensitivity),
    size: within(r.size, 0.7, 1.5, d.size),
    opacity: within(r.opacity, 0.15, 1, d.opacity),
    auto: flag(r.auto, d.auto),
    holdLevel: flag(r.holdLevel, d.holdLevel),
    haptics: flag(r.haptics, d.haptics),
    layout: d.layout,
  };
}

/** The controls that the chosen way of driving needs. */
export function inUse(id: ControlId, t: TouchSettings): boolean {
  if (id === 'steer') return t.steering === 'slide';
  if (id === 'left' || id === 'right') return t.steering === 'buttons';
  if (id === 'gas') return !t.auto;
  return true;
}

const RAD = Math.PI / 180;
/** How far the top of the screen leans to the right, in radians, from the phone's own sensors. */
export function lean(beta: number, gamma: number, screenAngle: number): number {
  const upX = -Math.cos(beta * RAD) * Math.sin(gamma * RAD);
  const upY = Math.sin(beta * RAD);
  const a = screenAngle * RAD;
  return Math.asin(Math.max(-1, Math.min(1, -(upX * Math.cos(a) - upY * Math.sin(a)))));
}
