import { GRAVITY } from '@gz/config';
import { makeProjection, nearSurface, projectFrames, type Surface, type Track } from '@gz/tracks';
import { Vector3 } from 'three';

export interface GravityTarget {
  surface: Surface;
  /** Predicted landing point and normal. */
  point: Vector3;
  up: Vector3;
  /** Direction of pull in the vehicle's cross-section: +x right, +y up. */
  dirX: number;
  dirY: number;
  distance: number;
  score: number;
}

const proj = makeProjection();
const lead = new Vector3();

export interface TargetQuery {
  pos: Vector3;
  vel: Vector3;
  up: Vector3;
  right: Vector3;
  surface: number;
  /** The surface the route wants next, used when the player gives no aim. */
  preferred: number;
}

/**
 * Every surface the vehicle could land on if it shifted now, best first.
 * Selection works by rough direction rather than by pointing at pixels, and
 * surfaces that would run out before touchdown are not offered.
 */
export function findTargets(track: Track, v: TargetQuery, aimX: number, aimY: number): GravityTarget[] {
  const out: GravityTarget[] = [];
  const mag = Math.hypot(aimX, aimY);
  for (const surface of track.surfaces) {
    if (surface.id === v.surface || !nearSurface(surface, v.pos, GRAVITY.targetRange)) continue;
    projectFrames(surface.frames, v.pos, proj);
    if (proj.h < 1.5 || proj.h > GRAVITY.targetRange) continue;
    const t = Math.sqrt((2 * proj.h) / GRAVITY.shiftStrength) + 0.12;
    lead.copy(v.pos).addScaledVector(v.vel, t);
    projectFrames(surface.frames, lead, proj);
    const { frame } = proj;
    if (proj.beyond > 1 || Math.abs(proj.lat) > surface.width / 2 - 0.4 || proj.h < -4) continue;
    if (v.surface >= 0 && frame.u.dot(v.up) > 0.75) continue;
    const dirX = -frame.u.dot(v.right);
    const dirY = -frame.u.dot(v.up);
    const n = Math.hypot(dirX, dirY) || 1;
    const score =
      mag < 0.2 ? (surface.id === v.preferred ? 1 : 0.2) : (aimX * dirX + aimY * dirY) / (mag * n);
    out.push({
      surface,
      up: frame.u.clone(),
      point: frame.p.clone().addScaledVector(frame.r, proj.lat),
      dirX: dirX / n,
      dirY: dirY / n,
      distance: proj.h,
      score: score - proj.h * 0.002,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** The target a shift would use, or null if the aim points at nothing. */
export function pickTarget(list: GravityTarget[]): GravityTarget | null {
  return list.length && list[0].score > 0.3 ? list[0] : null;
}
