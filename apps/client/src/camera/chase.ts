import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { settings } from '../settings';

const off = new Vector3();
const look = new Vector3();
const up = new Vector3();
const q = new Quaternion();

/** Follows the craft's own frame, so "down" on screen is always the current pull. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(70, 1, 0.3, 2600);
  private rot = new Quaternion();
  private shake = 0;
  private fov = 70;
  private lag = 0;

  snap(rot: Quaternion) {
    this.rot.copy(rot);
  }
  kick(amount: number) {
    if (!settings.comfort) this.shake = Math.min(1, this.shake + amount * settings.shake);
  }

  update(
    pos: Vector3,
    rot: Quaternion,
    speed: number,
    boosting: boolean,
    aimX: number,
    aimY: number,
    dt: number,
    accel: number,
  ) {
    this.rot.slerp(rot, 1 - Math.exp(-(settings.comfort ? 4.2 : 7.5) * dt));
    const fast = Math.min(1, speed / 90);
    const sway = settings.lookSensitivity * (settings.comfort ? 0 : 1);
    // The camera has mass too: it falls back under thrust and closes up under braking.
    this.lag +=
      ((settings.comfort ? 0 : Math.max(-1.3, Math.min(1.6, accel * 0.035))) - this.lag) *
      Math.min(1, dt * 4);
    q.copy(this.rot);
    off.set(-aimX * 1.6 * sway, 2.9 + aimY * 0.5 * sway, 7.6 + fast * 1.4 + this.lag).applyQuaternion(q);
    this.camera.position.copy(pos).add(off);
    up.set(0, 1, 0).applyQuaternion(q);
    look
      .set(aimX * 1.2 * sway, 1.3, -12)
      .applyQuaternion(q)
      .add(pos);
    this.shake = Math.max(0, this.shake - dt * 2.4);
    if (this.shake > 0) {
      const a = this.shake ** 2 * 0.5;
      const t = performance.now() * 0.05;
      look.x += Math.sin(t * 1.7) * a;
      look.y += Math.sin(t * 2.3) * a;
      look.z += Math.sin(t * 1.1) * a;
    }
    if (!settings.comfort) {
      // Airflow buffets the camera: barely there, and only at speed.
      const b = fast * fast * 0.055 * settings.shake;
      const t = performance.now() * 0.001;
      this.camera.position.addScaledVector(up, (Math.sin(t * 23) + Math.sin(t * 37.3)) * b * 0.5);
      look.addScaledVector(up, Math.sin(t * 17.1) * b);
    }
    this.camera.up.copy(up);
    this.camera.lookAt(look);
    const want = settings.comfort ? 72 : 66 + fast * 17 + (boosting ? 7 : 0);
    this.fov += (want - this.fov) * Math.min(1, dt * 4);
    // Upright phones would see a slit of road, so widen until the sides are visible.
    const narrow = Math.max(1, 1.15 / this.camera.aspect);
    this.camera.fov = Math.min(
      100,
      (Math.atan(Math.tan((this.fov * Math.PI) / 360) * narrow) * 360) / Math.PI,
    );
    this.camera.updateProjectionMatrix();
  }
}
