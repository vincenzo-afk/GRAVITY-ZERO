import type { GravityTarget } from '@gz/physics';
import * as THREE from 'three';
import { gpu, isMobile } from '../device';
import { palette } from './palette';
import { Particles, Weather } from './particles';

const v = new THREE.Vector3();
const c = new THREE.Color();
const spot = new THREE.Vector3();

const LINKS = 26;

/** Tapering light ribbons behind every craft, in one buffer and one draw call. */
class Trails {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  /** Per craft: the centre and sideways direction of each link, newest first, reused in place. */
  private links: Float32Array[];
  private count: number[];

  constructor(colors: number[]) {
    const n = colors.length;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * LINKS * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.links = colors.map(() => new Float32Array(LINKS * 6));
    this.count = colors.map(() => 0);
    const col = new Float32Array(n * LINKS * 8);
    const idx: number[] = [];
    colors.forEach((k, t) => {
      c.set(k);
      for (let i = 0; i < LINKS; i++) {
        const at = (t * LINKS + i) * 2;
        for (let e = 0; e < 2; e++) col.set([c.r, c.g, c.b, 0.09 * (1 - i / LINKS) ** 1.6], (at + e) * 4);
        if (i) idx.push(at - 2, at - 1, at, at - 1, at + 1, at);
      }
    });
    g.setAttribute('position', this.pos);
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  update(t: number, pos: THREE.Vector3, rot: THREE.Quaternion) {
    const l = this.links[t];
    if (!l) return;
    v.set(0, -0.05, 2.3).applyQuaternion(rot).add(pos);
    const far = (i: number) => (l[i] - v.x) ** 2 + (l[i + 1] - v.y) ** 2 + (l[i + 2] - v.z) ** 2;
    if (this.count[t] && far(0) > 900) this.count[t] = 0;
    if (this.count[t] < 2 || far(6) > 2.2) {
      l.copyWithin(6, 0, (LINKS - 1) * 6);
      this.count[t] = Math.min(LINKS, this.count[t] + 1);
    }
    v.toArray(l, 0);
    v.set(1, 0, 0).applyQuaternion(rot).toArray(l, 3);
    const out = this.pos.array;
    for (let i = 0; i < LINKS; i++) {
      const q = Math.min(i, this.count[t] - 1) * 6;
      const w = 0.3 * (1 - (i / LINKS) * 0.8);
      const at = (t * LINKS + i) * 6;
      for (let k = 0; k < 3; k++) {
        out[at + k] = l[q + k] - l[q + 3 + k] * w;
        out[at + 3 + k] = l[q + k] + l[q + 3 + k] * w;
      }
    }
    this.pos.needsUpdate = true;
  }
}

const STREAKS = 70;

export class Effects {
  readonly group = new THREE.Group();
  private trails: Trails;
  private particles: Particles;
  private weather: Weather | null = null;
  private streaks: THREE.LineSegments;
  private marker: THREE.Group;
  private tether: THREE.Line;
  private ring: THREE.Mesh;
  private ringAge = 9;

  constructor(scene: THREE.Scene, colors: number[], weather?: 'rain' | 'dust') {
    const pal = palette();
    this.trails = new Trails(colors);
    this.group.add(this.trails.mesh);
    const lg = new THREE.BufferGeometry();
    const lp = new Float32Array(STREAKS * 6);
    for (let i = 0; i < STREAKS; i++) {
      const a = Math.random() * 7;
      const r = 9 + Math.random() * 16;
      const z = -Math.random() * 90;
      lp.set([Math.cos(a) * r, Math.sin(a) * r, z, Math.cos(a) * r, Math.sin(a) * r, z - 3], i * 6);
    }
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    this.streaks = new THREE.LineSegments(
      lg,
      new THREE.LineBasicMaterial({
        color: 0xa9d8e8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      }),
    );
    this.streaks.frustumCulled = false;

    const sig = new THREE.MeshBasicMaterial({
      color: pal.signal,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.marker = new THREE.Group();
    this.marker.add(new THREE.Mesh(new THREE.RingGeometry(2.5, 2.95, 32).rotateX(-Math.PI / 2), sig));
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(
        new THREE.PlaneGeometry(0.35, 1.6)
          .rotateX(-Math.PI / 2)
          .translate(0, 0, -3.7)
          .rotateY((i * Math.PI) / 2),
        sig,
      );
      this.marker.add(t);
    }
    this.tether = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: pal.signal, transparent: true, opacity: 0.4 }),
    );
    this.tether.frustumCulled = false;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1, 40),
      new THREE.MeshBasicMaterial({
        color: pal.signal,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.particles = new Particles(gpu.software ? 400 : 1400);
    if (weather) {
      this.weather = new Weather(weather, gpu.software ? 110 : isMobile ? 350 : 900);
      this.group.add(this.weather.mesh);
    }
    this.group.add(this.particles.mesh, this.streaks, this.marker, this.tether, this.ring);
    scene.add(this.group);
  }

  trail(i: number, p: THREE.Vector3, q: THREE.Quaternion) {
    this.trails.update(i, p, q);
  }

  /** Hot fragments thrown from an impact. */
  burst(p: THREE.Vector3, vel: THREE.Vector3, n: number, color: number, spread = 9) {
    this.particles.emit(n, {
      at: p,
      velocity: v.copy(vel).multiplyScalar(0.55),
      spread,
      colour: color,
      life: 0.5,
      size: [0.05, 0.02],
      glow: 1,
      drag: 1.6,
      streak: 0.035,
    });
  }
  /** One puff from a damaged craft. */
  smoke(p: THREE.Vector3, vel: THREE.Vector3) {
    this.particles.emit(1, {
      at: p,
      velocity: v.copy(vel).multiplyScalar(0.3),
      spread: 1.6,
      colour: 0x24221f,
      life: 1,
      size: [0.3, 2],
      glow: 0,
      drag: 1.5,
      opacity: 0.4,
    });
  }
  /** Embers off a hot exhaust. `rot` turns craft space into the world's. */
  embers(p: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, colour: number) {
    spot
      .set(Math.random() < 0.5 ? -1.2 : 1.2, 0, 2.6)
      .applyQuaternion(rot)
      .add(p);
    this.particles.emit(1, {
      at: spot,
      velocity: v.copy(vel).multiplyScalar(0.72),
      spread: 5,
      colour,
      life: 0.45,
      size: [0.07, 0.01],
      glow: 1,
      drag: 0.8,
      streak: 0.015,
    });
  }
  /** Spray or grit lifted from the deck by the craft's cushion. `down` is the hover height. */
  wake(p: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, down: number, wet: boolean) {
    spot
      .set((Math.random() - 0.5) * 3, 0.15 - down, 2.4)
      .applyQuaternion(rot)
      .add(p);
    this.particles.emit(1, {
      at: spot,
      velocity: v.copy(vel).multiplyScalar(wet ? 0.5 : 0.25),
      spread: wet ? 3.5 : 2,
      colour: wet ? 0xb8c8d2 : 0xa89a88,
      life: wet ? 0.6 : 0.8,
      size: [0.12, wet ? 0.9 : 1.3],
      glow: 0,
      drag: 1.8,
      opacity: wet ? 0.22 : 0.13,
    });
  }
  /** Coloured paper over the line. */
  confetti(p: THREE.Vector3, vel: THREE.Vector3, up: THREE.Vector3) {
    for (const colour of [0x45cfee, 0xffb340, 0xff6b5e, 0x7ed957, 0xffffff])
      this.particles.emit(14, {
        at: spot.copy(p).addScaledVector(vel, 0.35).addScaledVector(up, 3),
        velocity: v.copy(vel).multiplyScalar(0.8).addScaledVector(up, 3),
        spread: 14,
        colour,
        life: 1.8,
        size: [0.1, 0.08],
        glow: 0,
        drag: 1.1,
        opacity: 0.99,
      });
  }
  shock(p: THREE.Vector3, q: THREE.Quaternion) {
    this.ring.position.copy(p);
    this.ring.quaternion.copy(q);
    this.ringAge = 0;
  }

  target(t: GravityTarget | null, from: THREE.Vector3, ready: boolean) {
    this.marker.visible = this.tether.visible = !!t;
    if (!t) return;
    this.marker.position.lerp(
      v.copy(t.point).addScaledVector(t.up, 0.25),
      this.marker.position.distanceToSquared(t.point) > 2500 ? 1 : 0.5,
    );
    this.marker.quaternion.setFromUnitVectors(v.set(0, 1, 0), t.up);
    this.marker.scale.setScalar(ready ? 1 + Math.sin(performance.now() * 0.01) * 0.06 : 0.6);
    const a = this.tether.geometry.attributes.position as THREE.BufferAttribute;
    a.setXYZ(0, from.x, from.y, from.z);
    a.setXYZ(1, this.marker.position.x, this.marker.position.y, this.marker.position.z);
    a.needsUpdate = true;
  }

  update(dt: number, camera: THREE.Camera, speed: number, comfort: boolean) {
    this.particles.update(dt);
    this.weather?.update(dt, camera.position);
    const m = this.streaks.material as THREE.LineBasicMaterial;
    m.opacity = comfort ? 0 : Math.max(0, (speed - 60) / 420);
    this.streaks.visible = m.opacity > 0.01;
    if (this.streaks.visible) {
      this.streaks.position.copy(camera.position);
      this.streaks.quaternion.copy(camera.quaternion);
      const p = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < STREAKS; i++) {
        let z = p.getZ(i * 2) + speed * dt;
        if (z > 0) z -= 90;
        p.setZ(i * 2, z);
        p.setZ(i * 2 + 1, z - 2 - speed * 0.06);
      }
      p.needsUpdate = true;
    }
    this.ringAge += dt;
    this.ring.visible = this.ringAge < 0.45;
    this.ring.scale.setScalar(2 + this.ringAge * 26);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.7 - this.ringAge * 1.6);
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
