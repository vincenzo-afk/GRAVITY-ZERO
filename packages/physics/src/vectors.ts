import { Quaternion, Vector3 } from 'three';

const axis = new Vector3();
const q = new Quaternion();

/**
 * Turn unit vector `v` toward unit `goal` by at most `maxAngle`. When the two
 * are opposed there is no unique path, so `fallback` supplies the axis.
 * Returns the rotation applied.
 */
export function rotateToward(
  v: Vector3,
  goal: Vector3,
  maxAngle: number,
  fallback: Vector3,
  out = q,
): Quaternion {
  const angle = v.angleTo(goal);
  if (angle < 1e-5) return out.identity();
  axis.crossVectors(v, goal);
  if (axis.lengthSq() < 1e-4) axis.copy(fallback).addScaledVector(v, -fallback.dot(v));
  axis.normalize();
  out.setFromAxisAngle(axis, Math.min(angle, maxAngle));
  v.applyQuaternion(out).normalize();
  return out;
}

/** Remove the part of `v` along unit `n`. */
export function flatten(v: Vector3, n: Vector3): Vector3 {
  return v.addScaledVector(n, -v.dot(n));
}
