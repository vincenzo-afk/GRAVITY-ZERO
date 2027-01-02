import type { GravityTarget } from '@gz/physics';
import * as THREE from 'three';
import { gpu, isMobile } from '../device';
import { palette, type Falling } from './palette';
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
  /** How hot each ribbon burns: 0 cruising, 1 under boost. */
  private heat: number[];
  private glow: THREE.BufferAttribute;

  constructor(private colors: number[]) {
    const n = colors.length;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * LINKS * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.links = colors.map(() => new Float32Array(LINKS * 6));
    this.count = colors.map(() => 0);
    this.heat = colors.map(() => 0);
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
    this.glow = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('color', this.glow);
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

  update(t: number, pos: THREE.Vector3, rot: THREE.Quaternion, hot: boolean, dt: number) {
    const l = this.links[t];
    if (!l) return;
    this.warm(t, hot ? 1 : 0, dt);
    const wide = 0.3 + this.heat[t] * 0.35;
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
      const w = wide * (1 - (i / LINKS) * 0.8);
      const at = (t * LINKS + i) * 6;
      for (let k = 0; k < 3; k++) {
        out[at + k] = l[q + k] - l[q + 3 + k] * w;
        out[at + 3 + k] = l[q + k] + l[q + 3 + k] * w;
      }
    }
    this.pos.needsUpdate = true;
  }

  /** Lights up at once and cools slowly, so that a boost leaves a streak behind it. */
  private warm(t: number, to: number, dt: number) {
    const was = this.heat[t];
    if (was === to) return;
    const now = was + (to - was) * Math.min(1, dt * (to ? 9 : 2.2));
    this.heat[t] = Math.abs(now - to) < 0.01 ? to : now;
    c.set(this.colors[t]).multiplyScalar(1 + this.heat[t] * 0.4);
    const col = this.glow.array;
    for (let i = 0; i < LINKS * 2; i++) {
      const at = (t * LINKS * 2 + i) * 4;
      col[at] = c.r;
      col[at + 1] = c.g;
      col[at + 2] = c.b;
      col[at + 3] = (0.09 + this.heat[t] * 0.09) * (1 - (i >> 1) / LINKS) ** 1.6;
    }
    this.glow.needsUpdate = true;
  }
}

const STREAKS = 70;
const RINGS = 10;

export interface Wave {
  colour: number;
  /** Width in metres at birth and how fast it grows, m/s. */
  size: number;
  grow: number;
  life: number;
  power: number;
  /** Seconds to wait before it shows. */
  wait?: number;
  /** Stands across the road instead of lying on it. */
  upright?: boolean;
  velocity?: THREE.Vector3;
}

/** Expanding rings of light, all in one draw call. */
class Waves {
  readonly mesh: THREE.InstancedMesh;
  private list = Array.from({ length: RINGS }, () => ({
    age: 9,
    at: new THREE.Vector3(),
    move: new THREE.Vector3(),
    turn: new THREE.Quaternion(),
    w: null as Wave | null,
  }));
  private next = 0;
  private m = new THREE.Matrix4();
  private static flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

  constructor() {
    // Brightest in the middle of the band and gone at both edges, so it reads as light and not as a hoop.
    const g = new THREE.RingGeometry(0.74, 1.04, 48, 3);
    const p = g.attributes.position;
    const glow = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i));
      glow.fill(r > 0.9 && r < 1 ? 1 : r > 0.8 && r < 0.9 ? 0.16 : 0, i * 3, i * 3 + 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(glow, 3));
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
      }),
      RINGS,
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Made now, as adding colours later would mean building the shader again mid-race.
    for (let i = 0; i < RINGS; i++) this.mesh.setColorAt(i, c.set(0));
  }

  add(at: THREE.Vector3, rot: THREE.Quaternion, w: Wave) {
    const r = this.list[this.next];
    this.next = (this.next + 1) % RINGS;
    r.age = -(w.wait ?? 0);
    r.at.copy(at);
    r.move.copy(w.velocity ?? v.set(0, 0, 0));
    r.turn.copy(rot);
    if (!w.upright) r.turn.multiply(Waves.flat);
    r.w = w;
  }

  update(dt: number) {
    let lit = 0;
    for (const r of this.list) {
      if (!r.w) continue;
      r.age += dt;
      r.at.addScaledVector(r.move, dt);
      if (r.age >= r.w.life) r.w = null;
      if (!r.w || r.age < 0) continue;
      const k = r.age / r.w.life;
      // Fast at first, then easing out as the energy spreads.
      const size = r.w.size + r.w.grow * r.w.life * (1 - (1 - k) ** 2) * 0.5;
      this.mesh.setMatrixAt(lit, this.m.compose(r.at, r.turn, spot.setScalar(size)));
      this.mesh.setColorAt(lit++, c.set(r.w.colour).multiplyScalar(r.w.power * (1 - k) ** 2));
    }
    this.mesh.count = lit;
    this.mesh.visible = lit > 0;
    if (!lit) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

export class Effects {
  readonly group = new THREE.Group();
  private trails: Trails;
  private particles: Particles;
  private weather: Weather | null = null;
  private streaks: THREE.LineSegments;
  private flow = { value: new THREE.Vector2() };
  private waves = new Waves();
  private marker: THREE.Group;
  private tether: THREE.Line;

  constructor(scene: THREE.Scene, colors: number[], weather?: Falling) {
    const pal = palette();
    this.trails = new Trails(colors);
    this.group.add(this.trails.mesh);
    const lg = new THREE.BufferGeometry();
    const lp = new Float32Array(STREAKS * 6);
    for (let i = 0; i < STREAKS; i++) {
      const a = Math.random() * 7;
      const r = 9 + Math.random() * 16;
      const z = -Math.random() * 90;
      // The far end sits a hair beyond a whole number, which is how the shader tells the two apart.
      lp.set([Math.cos(a) * r, Math.sin(a) * r, z, Math.cos(a) * r, Math.sin(a) * r, z - 1000], i * 6);
    }
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    const air = new THREE.LineBasicMaterial({
      color: 0xa9d8e8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    // The graphics card moves the lines, so nothing is sent to it each frame but how far the air has gone.
    air.onBeforeCompile = (s) => {
      s.uniforms.flow = this.flow;
      s.vertexShader = s.vertexShader.replace('void main() {', 'uniform vec2 flow;\nvoid main() {').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float tail = step(position.z, -500.);
        transformed.z = mod(position.z + tail * 1000. + flow.x, 90.) - 90. - tail * flow.y;`,
      );
    };
    this.streaks = new THREE.LineSegments(lg, air);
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
    this.particles = new Particles(gpu.software ? 400 : 1400);
    if (weather) {
      this.weather = new Weather(weather, gpu.software ? 110 : isMobile ? 350 : 900);
      this.group.add(this.weather.mesh);
    }
    this.group.add(this.particles.mesh, this.streaks, this.marker, this.tether, this.waves.mesh);
    scene.add(this.group);
  }

  trail(i: number, p: THREE.Vector3, q: THREE.Quaternion, hot: boolean, dt: number) {
    this.trails.update(i, p, q, hot, dt);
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
  wave(at: THREE.Vector3, rot: THREE.Quaternion, w: Wave) {
    this.waves.add(at, rot, w);
  }
  /** Gravity lets go: two rings, one chasing the other. */
  shock(p: THREE.Vector3, q: THREE.Quaternion, velocity: THREE.Vector3) {
    const colour = palette().signal;
    const drift = v.copy(velocity).multiplyScalar(0.6).clone();
    this.waves.add(p, q, { colour, size: 2, grow: 46, life: 0.55, power: 1, velocity: drift });
    this.waves.add(p, q, { colour, size: 1, grow: 34, life: 0.5, power: 0.6, wait: 0.09, velocity: drift });
  }
  /** A boost lights: a ring blown off the exhausts and a spray of fire. */
  ignite(p: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, colour: number) {
    const at = new THREE.Vector3(0, 0, 3).applyQuaternion(rot).add(p);
    this.waves.add(at, rot, {
      colour,
      size: 0.8,
      grow: 20,
      life: 0.4,
      power: 0.9,
      upright: true,
      velocity: v.copy(vel).multiplyScalar(0.82),
    });
    this.particles.emit(18, {
      at,
      velocity: v.copy(vel).multiplyScalar(0.7),
      spread: 8,
      colour,
      life: 0.4,
      size: [0.09, 0.01],
      glow: 1,
      drag: 1.2,
      streak: 0.02,
    });
  }
  /** The cushion slams down: air and grit pushed out along the deck. */
  slam(p: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, hard: number, wet: boolean) {
    const at = new THREE.Vector3(0, -0.8, 0).applyQuaternion(rot).add(p);
    const colour = wet ? 0xb8c8d2 : 0xa89a88;
    this.waves.add(at, rot, {
      colour,
      size: 1.5,
      grow: 20 + hard,
      life: 0.4,
      power: Math.min(0.5, hard * 0.02),
      velocity: v.copy(vel).multiplyScalar(0.85),
    });
    this.particles.emit(Math.min(22, Math.round(hard)), {
      at,
      velocity: v.copy(vel).multiplyScalar(0.6),
      spread: 9,
      colour,
      life: 0.7,
      size: [0.25, 1.6],
      glow: 0,
      drag: 2.2,
      opacity: 0.16,
    });
  }
  /** A gate taken: a ring of light that opens around the craft and stays with it. */
  gate(p: THREE.Vector3, rot: THREE.Quaternion, vel: THREE.Vector3, colour: number) {
    this.waves.add(p, rot, {
      colour,
      size: 2.5,
      grow: 30,
      life: 0.5,
      power: 0.55,
      upright: true,
      velocity: v.copy(vel).multiplyScalar(1.1),
    });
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
      this.flow.value.set((this.flow.value.x + speed * dt) % 90, 2 + speed * 0.06);
    }
    this.waves.update(dt);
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
