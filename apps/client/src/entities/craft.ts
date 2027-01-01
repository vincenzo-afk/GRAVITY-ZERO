import { defaultStyle, type CraftStyle, type VehicleConfig, type Wing } from '@gz/config';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { shaded } from '../rendering/shade';
import { litePbr } from '../rendering/lit';
import { hullNormal, plumeMap, softDot } from '../rendering/textures';
import { Slot, withLivery, type Fleet } from './fleet';

/** z, half width, bottom, top, squareness (2 is an ellipse, higher is boxier) */
type Section = [number, number, number, number, number];

/** Smooth hull through cross-sections, nose at -z. */
function loft(sections: Section[], x = 0, rings = 22, AROUND = 20): THREE.BufferGeometry {
  const curves = [1, 2, 3, 4].map(
    (k) =>
      new THREE.CatmullRomCurve3(
        sections.map((s) => new THREE.Vector3(s[0], s[k], 0)),
        false,
        'centripetal',
      ),
  );
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const [w, b, top, sq] = curves.map((c) => c.getPoint(t, p).y);
    const z = p.x;
    const cy = b + (top - b) * 0.42;
    for (let k = 0; k <= AROUND; k++) {
      // Starts underneath, so the texture seam is out of sight.
      const a = -Math.PI / 2 - (k / AROUND) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const e = 2 / Math.max(1.6, sq);
      const px = Math.sign(c) * Math.abs(c) ** e * Math.max(0.005, w);
      const py = Math.sign(s) * Math.abs(s) ** e;
      pos.push(px + x, cy + py * (py > 0 ? top - cy : cy - b), z);
      uv.push(k / AROUND, t);
      if (i && k < AROUND) {
        const q = i * (AROUND + 1) + k;
        const o = q - AROUND - 1;
        idx.push(o, q, o + 1, o + 1, q, q + 1);
      }
    }
  }
  for (const [ring, flip] of [
    [0, true],
    [rings, false],
  ] as const) {
    const c = pos.length / 3;
    const first = ring * (AROUND + 1);
    let y = 0;
    for (let k = 0; k < AROUND; k++) y += pos[(first + k) * 3 + 1] / AROUND;
    pos.push(x, y, pos[first * 3 + 2]);
    uv.push(0.02, 0.02);
    for (let k = 0; k < AROUND; k++) idx.push(c, first + k + (flip ? 0 : 1), first + k + (flip ? 1 : 0));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A swept aerofoil from root to tip. */
function blade(
  root: [number, number, number],
  tip: [number, number, number],
  chord: number,
  tipChord: number,
  thick: number,
): THREE.BufferGeometry {
  const a = new THREE.Vector3(...root);
  const b = new THREE.Vector3(...tip);
  const span = b.clone().sub(a).normalize();
  const n = new THREE.Vector3(0, 0, 1).cross(span).normalize().multiplyScalar(thick);
  const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 4);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) + 0.5;
    const z = p.getZ(i);
    const c = chord + (tipChord - chord) * t;
    const th = (1 - (Math.abs(z + 0.12) * 1.5) ** 2) * (1 - t * 0.5);
    v.lerpVectors(a, b, t).addScaledVector(n, p.getY(i) * Math.max(0.12, th) * 2);
    v.z += z * c;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.3 + uv.getX(i) * 0.06, 0.48 + uv.getY(i) * 0.05);
  g.computeVertexNormals();
  return g;
}

interface Shape {
  /** How far the wings lean forward (negative) or back, in metres. */
  sweep?: number;
  /** Height of a single fin on the spine. */
  spine?: number;
  /** Span of extra wings outside the pods. */
  winglet?: number;
  hull: Section[];
  pod: Section[];
  podX: number;
  canopy: Section[];
  fin: number;
  nose: number;
}
const SHAPES: Record<string, Shape> = {
  kestrel: {
    hull: [
      [-3, 0.06, -0.12, -0.02, 2],
      [-2, 0.3, -0.24, 0.1, 2.4],
      [-0.6, 0.54, -0.3, 0.32, 2.6],
      [0.6, 0.62, -0.32, 0.46, 2.6],
      [1.7, 0.48, -0.27, 0.4, 2.6],
      [2.25, 0.3, -0.14, 0.26, 2.4],
    ],
    pod: [
      [-1.5, 0.18, -0.24, 0.06, 3],
      [-0.9, 0.31, -0.31, 0.14, 3],
      [0.8, 0.35, -0.32, 0.22, 2.8],
      [1.9, 0.29, -0.28, 0.16, 2.2],
      [2.35, 0.24, -0.23, 0.12, 2],
    ],
    canopy: [
      [-1.15, 0.05, 0.16, 0.24, 2],
      [-0.5, 0.25, 0.14, 0.5, 2],
      [0.25, 0.29, 0.2, 0.68, 2],
      [1.1, 0.16, 0.24, 0.56, 2],
      [1.7, 0.03, 0.3, 0.4, 2],
    ],
    podX: 1.16,
    fin: 0.72,
    nose: 0.9,
  },
  anvil: {
    hull: [
      [-2.7, 0.44, -0.22, -0.04, 4],
      [-1.9, 0.62, -0.32, 0.1, 4],
      [-0.4, 0.78, -0.36, 0.38, 3.6],
      [1, 0.8, -0.37, 0.52, 3.2],
      [2.3, 0.6, -0.3, 0.42, 3],
    ],
    pod: [
      [-2.1, 0.26, -0.3, 0.06, 4],
      [-1.4, 0.4, -0.36, 0.2, 4],
      [0.9, 0.46, -0.37, 0.32, 3.6],
      [2.1, 0.37, -0.32, 0.24, 2.4],
      [2.5, 0.31, -0.27, 0.19, 2],
    ],
    canopy: [
      [-0.9, 0.1, 0.22, 0.32, 2.4],
      [-0.3, 0.33, 0.2, 0.6, 2.4],
      [0.5, 0.36, 0.26, 0.74, 2.4],
      [1.5, 0.2, 0.34, 0.6, 2.2],
    ],
    podX: 1.36,
    fin: 0.46,
    nose: 0.5,
  },
  wisp: {
    hull: [
      [-3.4, 0.03, -0.08, 0, 2],
      [-2, 0.17, -0.16, 0.08, 2],
      [-0.4, 0.34, -0.24, 0.28, 2],
      [0.8, 0.42, -0.26, 0.42, 2],
      [1.9, 0.27, -0.18, 0.28, 2],
      [2.3, 0.16, -0.1, 0.16, 2],
    ],
    pod: [
      [-0.6, 0.13, -0.19, 0.02, 2.4],
      [0, 0.23, -0.25, 0.1, 2.4],
      [1.2, 0.26, -0.26, 0.15, 2.2],
      [2, 0.22, -0.23, 0.12, 2],
      [2.3, 0.19, -0.2, 0.1, 2],
    ],
    canopy: [
      [-1, 0.03, 0.14, 0.2, 2],
      [-0.3, 0.19, 0.12, 0.44, 2],
      [0.4, 0.22, 0.2, 0.6, 2],
      [1.3, 0.09, 0.26, 0.46, 2],
    ],
    podX: 1.3,
    fin: 0.98,
    nose: 1.15,
  },
  mantis: {
    hull: [
      [-2.5, 0.08, -0.14, -0.02, 2.4],
      [-1.7, 0.4, -0.26, 0.12, 2.8],
      [-0.5, 0.66, -0.3, 0.34, 3],
      [0.7, 0.56, -0.3, 0.44, 2.8],
      [1.8, 0.36, -0.22, 0.34, 2.4],
      [2.2, 0.22, -0.12, 0.22, 2],
    ],
    pod: [
      [-2.4, 0.07, -0.16, -0.02, 2],
      [-1.5, 0.22, -0.26, 0.1, 2.4],
      [0.4, 0.3, -0.3, 0.18, 2.6],
      [1.7, 0.27, -0.27, 0.15, 2.2],
      [2.2, 0.22, -0.22, 0.11, 2],
    ],
    canopy: [
      [-1.4, 0.06, 0.12, 0.2, 2],
      [-0.7, 0.3, 0.14, 0.52, 2.2],
      [0, 0.32, 0.2, 0.64, 2.2],
      [0.8, 0.14, 0.28, 0.52, 2],
    ],
    podX: 1.5,
    fin: 0.6,
    nose: 1.3,
    sweep: -0.8,
  },
  comet: {
    hull: [
      [-3.5, 0.05, -0.1, 0, 2],
      [-2.4, 0.26, -0.22, 0.12, 2.2],
      [-0.8, 0.42, -0.28, 0.34, 2.2],
      [0.8, 0.5, -0.3, 0.5, 2.4],
      [2, 0.46, -0.28, 0.44, 2.4],
      [2.7, 0.32, -0.18, 0.28, 2],
    ],
    pod: [
      [-0.9, 0.24, -0.28, 0.08, 2.6],
      [-0.3, 0.38, -0.36, 0.2, 2.6],
      [1.2, 0.44, -0.38, 0.3, 2.4],
      [2.3, 0.38, -0.34, 0.24, 2.1],
      [2.8, 0.34, -0.3, 0.2, 2],
    ],
    canopy: [
      [-1.5, 0.04, 0.18, 0.26, 2],
      [-0.8, 0.22, 0.16, 0.52, 2],
      [0, 0.26, 0.24, 0.68, 2],
      [1, 0.12, 0.36, 0.6, 2],
    ],
    podX: 1.1,
    fin: 0.34,
    nose: 0.8,
    spine: 0.95,
    sweep: 0.5,
  },
  bulwark: {
    hull: [
      [-2.3, 0.6, -0.26, 0, 5],
      [-1.5, 0.78, -0.36, 0.16, 5],
      [0, 0.86, -0.4, 0.42, 4.4],
      [1.3, 0.84, -0.4, 0.5, 4],
      [2.2, 0.7, -0.32, 0.4, 3.6],
    ],
    pod: [
      [-1.9, 0.32, -0.34, 0.12, 5],
      [-1.1, 0.44, -0.4, 0.26, 5],
      [1, 0.48, -0.4, 0.34, 4.4],
      [2, 0.4, -0.34, 0.26, 2.8],
      [2.4, 0.34, -0.3, 0.2, 2],
    ],
    canopy: [
      [-1.1, 0.2, 0.2, 0.34, 3],
      [-0.5, 0.4, 0.2, 0.62, 3],
      [0.3, 0.42, 0.26, 0.7, 3],
      [1, 0.28, 0.34, 0.58, 2.6],
    ],
    podX: 1.42,
    fin: 0.38,
    nose: 0.95,
    winglet: 0.55,
  },
};

const hot = new THREE.Color();

interface Parts {
  paint: THREE.BufferGeometry;
  bare: THREE.BufferGeometry;
  pilot: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
  nozzles: THREE.BufferGeometry;
  lamps: THREE.BufferGeometry;
}
const built = new Map<string, Parts>();
/** Each hull is shaped once and its buffers are shared by every craft of that kind, for good. */
function partsOf(id: string, pbr: boolean, wing: Wing): Parts {
  const key = `${id}:${pbr}:${wing}`;
  const had = built.get(key);
  if (had) return had;
  const s = SHAPES[id];
  const X = s.podX;
  // Small GPUs get half the triangles; the outline barely changes.
  const k = pbr ? 1 : 0.6;
  const hull = (list: Section[], x: number, rings: number) =>
    loft(list, x, Math.round(rings * k), pbr ? 20 : 14);
  const painted = [hull(s.hull, 0, 22)];
  const bare: THREE.BufferGeometry[] = [];
  const nozzles: THREE.BufferGeometry[] = [];
  const end = s.pod[s.pod.length - 1];
  const ry = (end[3] - end[2]) / 2;
  const cy = (end[3] + end[2]) / 2;
  for (const d of [-1, 1]) {
    painted.push(hull(s.pod, d * X, 16));
    // Dark intake lip and exhaust nozzle give the pods an inside.
    const front = s.pod[0];
    bare.push(
      new THREE.TorusGeometry(1, 0.13, 6, 18)
        .scale(front[1] * 0.95, (front[3] - front[2]) * 0.48, 0.5)
        .translate(d * X, (front[3] + front[2]) / 2, front[0]),
      new THREE.CylinderGeometry(1, 1.12, 0.36, 18, 1, true)
        .rotateX(Math.PI / 2)
        .scale(end[1] * 1.02, ry * 1.02, 1)
        .translate(d * X, cy, end[0] + 0.1),
    );
    nozzles.push(
      new THREE.CircleGeometry(1, 16).scale(end[1] * 0.86, ry * 0.86, 1).translate(d * X, cy, end[0] + 0.02),
    );
    painted.push(
      blade([d * 0.3, 0.02, 0.7], [d * X, -0.03, 0.9 + (s.sweep ?? 0)], 1.35, 0.95, 0.06),
      blade([d * X, 0.1, 1.6], [d * (X + 0.2), 0.1 + s.fin, 2.05], 0.95, 0.45, 0.035),
      blade([d * 0.16, -0.08, -2.1], [d * s.nose, -0.17, -1.75], 0.55, 0.28, 0.03),
    );
    if (s.winglet)
      painted.push(blade([d * (X + 0.3), 0, 0.6], [d * (X + 0.3 + s.winglet), 0.1, 1.1], 1.1, 0.6, 0.05));
    bare.push(
      blade([d * 0.3, -0.12, -0.3], [d * X, -0.14, -0.2], 0.16, 0.16, 0.05),
      new THREE.BoxGeometry(0.3, 0.05, 2.4).translate(d * 0.34, -0.34, 0.4),
    );
  }
  // A pilot: shoulders, helmet and headrest, seen through the canopy.
  const seat = s.canopy[Math.floor(s.canopy.length / 2)];
  const sy = seat[3];
  const pilot = [
    new THREE.SphereGeometry(0.13, 14, 10).scale(1, 1.1, 1.15).translate(0, sy - 0.2, seat[0]),
    new THREE.SphereGeometry(0.19, 12, 8).scale(1.1, 0.6, 0.8).translate(0, sy - 0.4, seat[0] + 0.05),
  ];
  bare.push(new THREE.BoxGeometry(0.24, 0.34, 0.1).translate(0, sy - 0.27, seat[0] + 0.26));
  if (wing !== 'none') {
    const y = wing === 'high' ? 0.92 : 0.56;
    bare.push(
      new THREE.BoxGeometry(X * (wing === 'high' ? 2 : 1.5), 0.05, 0.34).rotateX(-0.12).translate(0, y, 2.05),
    );
    for (const d of [-1, 1])
      bare.push(new THREE.BoxGeometry(0.05, y - 0.26, 0.26).translate(d * 0.24, (y + 0.26) / 2, 2));
  }
  if (s.spine) painted.push(blade([0, 0.4, 1.3], [0, 0.4 + s.spine, 2.2], 1.3, 0.5, 0.04));
  const lamps = [-1, 1].map((d) =>
    new THREE.BoxGeometry(0.26, 0.05, 0.05).translate(d * X, cy + ry + 0.1, end[0] + 0.02),
  );
  const merge = (list: THREE.BufferGeometry[]) => {
    const g = mergeVertices(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)))!);
    list.forEach((g) => g.dispose());
    return g;
  };
  const parts: Parts = {
    paint: merge(painted),
    bare: merge(bare),
    pilot: merge(pilot),
    canopy: merge([hull(s.canopy, 0, 16)]),
    nozzles: merge(nozzles),
    lamps: merge(lamps),
  };
  built.set(key, parts);
  return parts;
}

let quads: { jet: THREE.BufferGeometry; shadow: THREE.BufferGeometry; glow: THREE.BufferGeometry } | null =
  null;
/** The flat parts that every craft has. */
function flat() {
  const sheet = () => new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0).rotateX(-Math.PI / 2);
  return (quads ??= {
    jet: mergeGeometries([sheet(), sheet().rotateZ(Math.PI / 2)])!,
    shadow: new THREE.PlaneGeometry(4.4, 7).rotateX(-Math.PI / 2),
    glow: new THREE.PlaneGeometry(4.2, 4.6).rotateX(-Math.PI / 2).translate(0, 0, 2.9),
  });
}

export class Craft {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private jets: THREE.Object3D[] = [];
  /** Small parts nobody can make out from far away. */
  private trim: THREE.Object3D[];
  private paint: THREE.Object3D;
  private nozzle: THREE.Object3D;
  private glow: Slot | null = null;
  private shadow: Slot | null = null;
  private bank = 0;
  private pitch = 0;
  private heave = 0;
  private heaveVel = 0;
  private lastHeight = 1.1;
  /** 0 pristine, 1 wrecked. Looks only: it never changes how the craft drives. */
  damage = 0;
  private phase = Math.random() * 9;

  constructor(
    cfg: VehicleConfig,
    /** Draws the solid craft. Without one this is a ghost: see-through, with meshes of its own. */
    private fleet?: { fleet: Fleet; liveries: THREE.Texture; slot: number; pbr: boolean },
    private style: CraftStyle = defaultStyle(cfg.color),
  ) {
    const id = SHAPES[cfg.id] ? cfg.id : 'kestrel';
    const s = SHAPES[id];
    const parts = partsOf(id, !!fleet?.pbr, style.wing);
    const end = s.pod[s.pod.length - 1];
    const cy = (end[3] + end[2]) / 2;
    const haze = (opacity: number) =>
      new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity, depthWrite: false });

    const part = (name: keyof Parts, material: () => THREE.Material): THREE.Object3D => {
      let o: THREE.Object3D;
      if (fleet) {
        const key = `${id}:${name}${name === 'bare' ? style.wing : ''}`;
        const slot = fleet.fleet.slot(key, () => ({ geometry: parts[name], material: material() }));
        slot.livery = fleet.slot;
        const mesh = fleet.fleet.mesh(key);
        const solid = name !== 'nozzles' && name !== 'lamps';
        mesh.castShadow = solid;
        mesh.receiveShadow = fleet.pbr && solid;
        if (name === 'canopy') mesh.renderOrder = 1;
        o = slot;
      } else o = new THREE.Mesh(parts[name], haze(name === 'nozzles' || name === 'lamps' ? 0.5 : 0.28));
      this.body.add(o);
      return o;
    };
    const mat = (p: THREE.MeshPhysicalMaterialParameters): THREE.Material => {
      if (fleet!.pbr) return shaded(new THREE.MeshPhysicalMaterial(p));
      const { color, map, normalMap, roughness, metalness } = p;
      return litePbr({
        color,
        roughness,
        metalness,
        ...(map && { map }),
        ...(normalMap && { normalMap }),
      });
    };
    this.paint = part('paint', () =>
      withLivery(
        mat({
          map: fleet!.liveries,
          normalMap: hullNormal(),
          normalScale: new THREE.Vector2(0.7, 0.7),
          color: 0xffffff,
          roughness: 0.38,
          metalness: 0.25,
          clearcoat: 0.8,
          clearcoatRoughness: 0.18,
        }),
      ),
    );
    this.trim = [
      part('bare', () => mat({ color: 0x3c434b, roughness: 0.48, metalness: 0.85 })),
      part('canopy', () =>
        mat({
          color: 0x0a0f14,
          roughness: 0.06,
          metalness: 0.4,
          clearcoat: 1,
          transparent: true,
          opacity: 0.62,
        }),
      ),
    ];
    // Solid canopies hide the pilot, so the low tier does without.
    if (fleet?.pbr) this.trim.push(part('pilot', () => mat({ color: 0xe4e0d6, roughness: 0.7 })));
    this.nozzle = part('nozzles', () => new THREE.MeshBasicMaterial());
    const lamps = part('lamps', () => new THREE.MeshBasicMaterial({ color: 0xff4632 }));
    this.trim.push(lamps);

    const fire = () =>
      new THREE.MeshBasicMaterial({
        map: plumeMap(),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        opacity: fleet ? 1 : 0.25,
      });
    const shared = fleet ? null : fire();
    for (const d of [-1, 1]) {
      const j = fleet
        ? fleet.fleet.slot('jet', () => ({ geometry: flat().jet, material: fire() }))
        : new THREE.Mesh(flat().jet, shared!);
      if (j instanceof Slot) j.tint.set(style.flame);
      j.position.set(d * s.podX, cy, end[0] + 0.2);
      this.jets.push(j);
      this.body.add(j);
    }
    this.root.add(this.body);
    if (!fleet) return;
    const decal = (additive: boolean) =>
      new THREE.MeshBasicMaterial({
        map: softDot(),
        color: additive ? 0xffffff : 0x000000,
        transparent: true,
        depthWrite: false,
        ...(additive ? { blending: THREE.AdditiveBlending } : { opacity: 0.85 }),
      });
    this.shadow = fleet.fleet.slot('shadow', () => ({ geometry: flat().shadow, material: decal(false) }));
    this.glow = fleet.fleet.slot('glow', () => ({ geometry: flat().glow, material: decal(true) }));
    fleet.fleet.mesh('shadow').renderOrder = 1;
    fleet.fleet.mesh('glow').renderOrder = 2;
    this.root.add(this.shadow, this.glow);
  }

  /** `accel` is forward acceleration and `slip` sideways speed, both in SI units. */
  update(
    s: {
      steer: number;
      thrust: number;
      height: number;
      grounded: boolean;
      accel: number;
      slip: number;
      speed: number;
    },
    dt: number,
    /** Metres from the camera. */
    away = 0,
  ) {
    for (const m of this.trim) m.visible = away < 75;
    this.phase += dt;
    if (this.paint instanceof Slot) this.paint.tint.setScalar(1 - this.damage * 0.62);
    const ease = (k: number) => 1 - Math.exp(-dt * k);
    // The body leans on its own springs, so it lags what the physics does.
    this.bank += (-s.steer * 0.34 - s.slip * 0.012 - this.bank) * ease(6);
    this.pitch += (THREE.MathUtils.clamp(s.accel * 0.0022, -0.13, 0.1) - this.pitch) * ease(7);
    const drop = THREE.MathUtils.clamp((s.height - this.lastHeight) / Math.max(dt, 1e-3), -30, 30);
    this.lastHeight = s.height;
    this.heaveVel +=
      (-this.heave * 130 - this.heaveVel * 11 + (s.grounded ? drop * 2.2 : 0)) * Math.min(dt, 0.03);
    this.heave = THREE.MathUtils.clamp(this.heave + this.heaveVel * Math.min(dt, 0.03), -0.35, 0.35);
    const buzz = Math.min(1, s.speed / 80) * 0.012;
    this.body.position.y = this.heave + Math.sin(this.phase * 2.1) * 0.025 + Math.sin(this.phase * 61) * buzz;
    this.body.rotation.set(this.pitch, -s.steer * 0.06, this.bank);
    for (const j of this.jets) {
      const f = 0.9 + Math.random() * 0.2;
      j.scale.set(0.5 + s.thrust * 0.28, 0.5 + s.thrust * 0.28, (0.7 + s.thrust * 2.9) * f);
    }
    if (this.nozzle instanceof Slot)
      this.nozzle.tint.setRGB(1, 0.5 + s.thrust * 0.45, 0.25 + s.thrust * 0.65);
    if (!this.shadow || !this.glow) return;
    this.shadow.position.y = -s.height + 0.13;
    this.glow.position.y = -s.height + 0.15;
    this.glow.tint
      .setRGB(0.2, 0.42, 0.62)
      .multiply(hot.set(this.style.flame))
      .multiplyScalar(s.thrust * 0.9);
    this.shadow.visible = this.glow.visible = s.grounded;
  }

  dispose() {
    this.root.removeFromParent();
    if (this.fleet) return;
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
    });
  }
}
