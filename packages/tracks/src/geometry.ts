import { Vector3 } from 'three';

/** A point on a driveable ribbon. right = forward x up. */
export interface Frame {
  p: Vector3;
  f: Vector3;
  u: Vector3;
  r: Vector3;
  /** Distance along the race route. Parallel surfaces share the same value. */
  s: number;
}

export type Orientation = 'floor' | 'wall' | 'ceiling';

export interface Surface {
  id: number;
  name: string;
  width: number;
  frames: Frame[];
  /** Where edge rails are missing so vehicles can leave sideways: [from, to, side]. */
  openings: { from: number; to: number; side: -1 | 1 }[];
  /** Optional routes are not part of the racing line. */
  optional: boolean;
  min: Vector3;
  max: Vector3;
}

export type ZoneKind = 'boost' | 'charge' | 'lowG' | 'highG' | 'lock';
export interface Zone {
  kind: ZoneKind;
  surface: number;
  from: number;
  to: number;
  lat: number;
  halfWidth: number;
}

export interface Obstacle {
  surface: number;
  s: number;
  lat: number;
  /** Half extents: across, up, along. */
  half: [number, number, number];
  /** Sideways travel for moving barriers. */
  sweep: number;
  period: number;
}

export type ShiftKind = 'left' | 'right' | 'ceiling';
export interface ShiftNote {
  kind: ShiftKind;
  from: number;
  to: number;
  fromSurface: number;
  toSurface: number;
}
export interface GapNote {
  from: number;
  to: number;
}

export interface MainSample extends Frame {
  surface: number;
  gap: boolean;
  /** Signed turn rate about the surface normal, 1/m. Positive is right. */
  curve: number;
}

export interface Track {
  id: string;
  name: string;
  blurb: string;
  difficulty: string;
  length: number;
  surfaces: Surface[];
  main: MainSample[];
  checkpoints: number[];
  zones: Zone[];
  obstacles: Obstacle[];
  shifts: ShiftNote[];
  gaps: GapNote[];
}

export interface Projection {
  frame: Frame;
  lat: number;
  h: number;
  /** How far past either end of the ribbon the point lies, 0 when alongside it. */
  beyond: number;
}

export function makeProjection(): Projection {
  return {
    frame: { p: new Vector3(), f: new Vector3(), u: new Vector3(), r: new Vector3(), s: 0 },
    lat: 0,
    h: 0,
    beyond: 0,
  };
}

const d = new Vector3();

function nearestIndex(frames: Frame[], pos: Vector3): number {
  const stride = 8;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < frames.length; i += stride) {
    const q = frames[i].p.distanceToSquared(pos);
    if (q < bd) {
      bd = q;
      best = i;
    }
  }
  const lo = Math.max(0, best - stride);
  const hi = Math.min(frames.length - 1, best + stride);
  for (let i = lo; i <= hi; i++) {
    const q = frames[i].p.distanceToSquared(pos);
    if (q < bd) {
      bd = q;
      best = i;
    }
  }
  return best;
}

/** Interpolate between two frames; `t` may fall slightly outside 0..1. */
export function lerpFrame(a: Frame, b: Frame, t: number, out: Frame): Frame {
  out.p.lerpVectors(a.p, b.p, t);
  out.f.lerpVectors(a.f, b.f, t).normalize();
  out.u.lerpVectors(a.u, b.u, t).normalize();
  out.r.crossVectors(out.f, out.u).normalize();
  out.u.crossVectors(out.r, out.f);
  out.s = a.s + (b.s - a.s) * t;
  return out;
}

export function projectFrames(frames: Frame[], pos: Vector3, out: Projection): Projection {
  let i = nearestIndex(frames, pos);
  d.subVectors(pos, frames[i].p);
  if ((d.dot(frames[i].f) < 0 && i > 0) || i === frames.length - 1) i--;
  const a = frames[i];
  const b = frames[i + 1];
  d.subVectors(b.p, a.p);
  const len2 = d.lengthSq() || 1;
  const len = Math.sqrt(len2);
  const t = ((pos.x - a.p.x) * d.x + (pos.y - a.p.y) * d.y + (pos.z - a.p.z) * d.z) / len2;
  const c = Math.min(1, Math.max(0, t));
  lerpFrame(a, b, c, out.frame);
  out.beyond = Math.abs(t - c) * len;
  d.subVectors(pos, out.frame.p);
  out.lat = d.dot(out.frame.r);
  out.h = d.dot(out.frame.u);
  return out;
}

export function nearSurface(s: Surface, pos: Vector3, margin: number): boolean {
  return (
    pos.x > s.min.x - margin &&
    pos.x < s.max.x + margin &&
    pos.y > s.min.y - margin &&
    pos.y < s.max.y + margin &&
    pos.z > s.min.z - margin &&
    pos.z < s.max.z + margin
  );
}

/** Main-line frame at route distance s (wraps). */
export function sampleMain(track: Track, s: number, out: Frame): MainSample {
  const L = track.length;
  s = ((s % L) + L) % L;
  const m = track.main;
  let lo = 0;
  let hi = m.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (m[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = m[lo];
  const b = m[hi];
  // Never blend across a change of surface: that would average two gravities.
  if (a.surface !== b.surface && !a.gap && !b.gap) {
    out.p.copy(a.p).addScaledVector(a.f, s - a.s);
    out.f.copy(a.f);
    out.u.copy(a.u);
    out.r.copy(a.r);
    out.s = s;
  } else lerpFrame(a, b, (s - a.s) / Math.max(1e-6, b.s - a.s), out);
  return a;
}

/** Route distance nearest to pos, searched only around a previous value. */
export function locate(track: Track, pos: Vector3, near: number, window = 70): number {
  const m = track.main;
  const L = track.length;
  let best = near;
  let bd = Infinity;
  const n = m.length;
  let start = Math.floor((((near - window + L) % L) / L) * n);
  const steps = Math.ceil(((window * 2) / L) * n) + 2;
  start = ((start % n) + n) % n;
  for (let k = 0; k < steps; k++) {
    const q = m[(start + k) % n];
    d.subVectors(pos, q.p);
    const along = d.dot(q.f);
    const dist = d.lengthSq();
    if (dist < bd) {
      bd = dist;
      best = q.s + Math.min(4, Math.max(-4, along));
    }
  }
  return ((best % L) + L) % L;
}

export function orientationOf(u: Vector3): Orientation {
  return u.y > 0.6 ? 'floor' : u.y < -0.6 ? 'ceiling' : 'wall';
}
