import type { GravityLevel } from '@gz/config';

/** One tick of player intent. This is all a client would ever need to send a server. */
export interface VehicleInput {
  throttle: number;
  brake: number;
  /** -1 left, +1 right */
  steer: number;
  drift: boolean;
  boost: boolean;
  level: GravityLevel;
  /** Direction of interest in the vehicle's cross-section: +x right, +y up. */
  aimX: number;
  aimY: number;
  /** Edge-triggered. */
  shift: boolean;
  resetTarget: boolean;
  respawn: boolean;
  /** Let the craft save itself from falls: late shifts, short jumps and missed surfaces. */
  assist: boolean;
}

export function emptyInput(): VehicleInput {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
    boost: false,
    level: 'normal',
    aimX: 0,
    aimY: 1,
    shift: false,
    resetTarget: false,
    respawn: false,
    assist: false,
  };
}

const unit = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0;

/** Clamp anything untrusted (gamepad noise, network payloads) into a legal input. */
export function sanitizeInput(raw: Partial<Record<keyof VehicleInput, unknown>>): VehicleInput {
  const level = raw.level === 'low' || raw.level === 'high' ? raw.level : 'normal';
  return {
    throttle: unit(raw.throttle, 0, 1),
    brake: unit(raw.brake, 0, 1),
    steer: unit(raw.steer, -1, 1),
    drift: raw.drift === true,
    boost: raw.boost === true,
    level,
    aimX: unit(raw.aimX, -1, 1),
    aimY: unit(raw.aimY, -1, 1),
    shift: raw.shift === true,
    resetTarget: raw.resetTarget === true,
    respawn: raw.respawn === true,
    assist: raw.assist === true,
  };
}
