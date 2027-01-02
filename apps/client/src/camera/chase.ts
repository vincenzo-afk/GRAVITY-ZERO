import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { settings } from '../settings';

const off = new Vector3();
const look = new Vector3();
const up = new Vector3();
const q = new Quaternion();
const turn = new Quaternion();
const Y = new Vector3(0, 1, 0);
/** Seconds before the start at which the camera is back behind the craft. */
const SETTLED = 0.7;

/** Follows the craft's own frame, so "down" on screen is always the current pull. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(70, 1, 0.3, 2600);
  private rot = new Quaternion();
  private shake = 0;
  private fov = 70;
  private lag = 0;
  private bank = 0;
  private punch = 0;
  private orbit = 0;

  snap(rot: Quaternion) {
    this.rot.copy(rot);
  }
  kick(amount: number) {
    if (!settings.comfort) this.shake = Math.min(1, this.shake + amount * settings.shake);
  }

  /** The view jumps wider for a moment, as when a boost lights. */
  surge() {
    if (!settings.comfort) this.punch = 1;
  }

  /**
   * `time` is the race clock, negative before the start, when the camera swings round from the craft's nose.
   * Once the race is `over` it drifts round the craft instead.
   */
  update(
    pos: Vector3,
    rot: Quaternion,
    speed: number,
    boosting: boolean,
    aimX: number,
    aimY: number,
    dt: number,
    accel: number,
    steer = 0,
    time = 0,
    over = false,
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
    this.orbit = over && !settings.comfort ? this.orbit + dt : 0;
    const open = settings.comfort ? 0 : Math.min(1, Math.max(0, (-time - SETTLED) / 2.5));
    // How far round the craft the camera stands, and how much it looks at the craft instead of the road.
    const yaw = open * open * (3 - 2 * open) * 2.5 + Math.sin(Math.min(this.orbit * 0.3, 1.2)) * 0.9;
    const near = Math.min(1, Math.abs(yaw) / 0.8);
    if (yaw) {
      turn.setFromAxisAngle(Y, yaw);
      off
        .set(0, 2.9 - open * 1.3, 7.6 - open * 1.2)
        .applyQuaternion(turn)
        .applyQuaternion(q);
      this.camera.position.copy(pos).add(off);
    }
    look
      .set(aimX * 1.2 * sway, 1.3 - near * 0.9, -12 * (1 - near))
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
    // Leans into a corner with the craft.
    this.bank +=
      ((settings.comfort || near > 0 ? 0 : -steer * fast * 0.055) - this.bank) * Math.min(1, dt * 5);
    this.camera.rotateZ(this.bank);
    this.punch *= Math.exp(-dt * 5);
    const want = settings.comfort ? 72 : 66 + fast * 17 + (boosting ? 7 : 0);
    this.fov += (want - this.fov) * Math.min(1, dt * 4);
    // Upright phones would see a slit of road, so widen until the sides are visible.
    const narrow = Math.max(1, 1.15 / this.camera.aspect);
    this.camera.fov = Math.min(
      100,
      (Math.atan(Math.tan(((this.fov + this.punch * 7) * Math.PI) / 360) * narrow) * 360) / Math.PI,
    );
    this.camera.updateProjectionMatrix();
    this.mend();
  }
  /** One number gone wrong would stay wrong for ever, as each of these builds on its last value. */
  private mend() {
    if (Number.isFinite(this.camera.position.x + this.camera.quaternion.w + this.camera.fov)) return;
    this.lag = this.bank = this.punch = this.shake = this.orbit = 0;
    this.fov = 70;
    this.rot.identity();
    this.camera.position.set(0, 0, 0);
    this.camera.quaternion.identity();
  }
}
