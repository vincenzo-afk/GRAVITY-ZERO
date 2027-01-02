import { Quaternion, Vector3 } from 'three';
import {
  lerpFrame,
  type Frame,
  type MainSample,
  type Obstacle,
  type ShiftKind,
  type Surface,
  type Track,
  type Zone,
  type ZoneKind,
} from './geometry';

const STEP = 4;
const DEG = Math.PI / 180;
export const WALL_GAP = 2.5;
export const WALL_SINK = 4;
export const CEILING_HEIGHT = 17;

const copy = (f: Frame): Frame => ({
  p: f.p.clone(),
  f: f.f.clone(),
  u: f.u.clone(),
  r: f.r.clone(),
  s: f.s,
});

/** The frame of a surface standing beside or above `b`, sharing its route distance. */
export function offsetFrame(b: Frame, kind: ShiftKind, width: number): Frame {
  const o = copy(b);
  if (kind === 'ceiling') {
    o.p.addScaledVector(b.u, CEILING_HEIGHT);
    o.u.copy(b.u).negate();
  } else {
    const side = kind === 'left' ? -1 : 1;
    o.p.addScaledVector(b.r, side * (width / 2 + WALL_GAP)).addScaledVector(b.u, width / 2 - WALL_SINK);
    o.u.copy(b.r).multiplyScalar(-side);
  }
  o.r.crossVectors(o.f, o.u);
  return o;
}

/**
 * Lays a closed course like a turtle: every command extends the route from the
 * current frame. All turns are relative to the surface being driven on.
 */
export class TrackBuilder {
  private surfaces: Surface[] = [];
  private main: MainSample[] = [];
  private zones: Zone[] = [];
  private obstacles: Obstacle[] = [];
  private shifts: Track['shifts'] = [];
  private gaps: Track['gaps'] = [];
  private gates: number[] = [0];
  private cur: Frame;
  private surf: Surface;
  private start: Frame;

  constructor(
    private meta: Pick<Track, 'id' | 'name' | 'blurb' | 'difficulty'>,
    private width = 18,
  ) {
    this.cur = {
      p: new Vector3(),
      f: new Vector3(0, 0, -1),
      u: new Vector3(0, 1, 0),
      r: new Vector3(1, 0, 0),
      s: 0,
    };
    this.start = copy(this.cur);
    this.surf = this.newSurface('Start');
    this.push();
  }

  get s() {
    return this.cur.s;
  }
  get cursor(): Readonly<Frame> {
    return this.cur;
  }

  private newSurface(name: string, optional = false): Surface {
    const s: Surface = {
      id: this.surfaces.length,
      name,
      width: this.width,
      frames: [],
      openings: [],
      optional,
      min: new Vector3(Infinity, Infinity, Infinity),
      max: new Vector3(-Infinity, -Infinity, -Infinity),
    };
    this.surfaces.push(s);
    return s;
  }
  private push() {
    const f = copy(this.cur);
    this.surf.frames.push(f);
    this.main.push({ ...copy(f), surface: this.surf.id, gap: false, curve: 0 });
  }
  private advance(length: number, turn: (k: number) => void) {
    const n = Math.max(1, Math.round(length / STEP));
    const ds = length / n;
    for (let i = 0; i < n; i++) {
      // Half the rotation before and half after moving keeps arcs exact.
      turn(0.5 / n);
      this.cur.p.addScaledVector(this.cur.f, ds);
      turn(0.5 / n);
      this.cur.s += ds;
      this.push();
    }
  }
  private rotate(axis: Vector3, angle: number) {
    const q = new Quaternion().setFromAxisAngle(axis, angle);
    this.cur.f.applyQuaternion(q).normalize();
    this.cur.u.applyQuaternion(q).normalize();
    this.cur.r.crossVectors(this.cur.f, this.cur.u).normalize();
  }

  straight(length: number) {
    this.advance(length, () => {});
    return this;
  }
  /** Positive turns right. */
  turn(degrees: number, radius: number) {
    const a = degrees * DEG;
    this.advance(Math.abs(a) * radius, (k) => this.rotate(this.cur.u.clone(), -a * k));
    return this;
  }
  /** Bends by compass heading, whatever surface the route is on. Positive turns right. */
  corner(degrees: number, radius: number) {
    const { f, u } = this.cur;
    if (Math.abs(u.y) > 0.7) return this.turn(degrees * Math.sign(u.y), radius);
    // On a wall the surface itself curls, so steering left or right becomes pitch.
    const right = new Vector3(-f.z, 0, f.x);
    return this.pitch(degrees * (u.dot(right) >= 0 ? 1 : -1), Math.max(95, radius));
  }
  /** Positive lifts the nose: a climb on the floor, a sweeping bowl on a wall. */
  pitch(degrees: number, radius: number) {
    const a = degrees * DEG;
    this.advance(Math.abs(a) * radius, (k) => this.rotate(this.cur.r.clone(), a * k));
    return this;
  }
  /** Corkscrew about the direction of travel. */
  roll(degrees: number, length: number) {
    const a = degrees * DEG;
    this.advance(length, (k) => this.rotate(this.cur.f.clone(), a * k));
    return this;
  }
  /**
   * All the way over and back to level. The road leans `aside` degrees as it goes round, so that it comes down
   * beside where it went up rather than through it.
   */
  loop(radius: number, aside = 7) {
    this.turn(aside, 115);
    const axis = this.cur.r.clone().applyAxisAngle(this.cur.u, aside * DEG);
    const a = Math.PI * 2;
    this.advance((a * radius) / Math.cos(aside * DEG), (k) => this.rotate(axis, a * k));
    return this.turn(-aside, 115);
  }
  /** Rise or fall by roughly `height` and level out again. */
  hill(degrees: number, radius: number, straight: number) {
    return this.pitch(degrees, radius).straight(straight).pitch(-degrees, radius);
  }

  checkpoint() {
    this.gates.push(this.cur.s);
    return this;
  }

  /**
   * The current surface ends after `overlap` metres while a new one runs
   * alongside it. Drivers must move their gravity across before the end.
   */
  shift(kind: ShiftKind, overlap = 130) {
    const from = this.cur.s;
    const old = this.surf;
    const next = this.newSurface(kind === 'ceiling' ? 'Ceiling' : 'Wall');
    const begin = offsetFrame(this.cur, kind, this.width);
    const half = overlap / 2;
    this.straight(half);
    const n = Math.round(half / STEP);
    for (let i = 1; i <= n; i++) {
      const f = copy(this.cur);
      f.p.addScaledVector(f.f, (half * i) / n);
      f.s += (half * i) / n;
      old.frames.push(f);
    }
    if (kind !== 'ceiling')
      old.openings.push({ from: from - 6, to: from + overlap + 6, side: kind === 'left' ? -1 : 1 });
    const mid = this.cur.s;
    this.cur = begin;
    this.surf = next;
    for (let i = 0; i < n; i++) {
      const f = copy(begin);
      f.p.addScaledVector(f.f, (half * i) / n);
      f.s += (half * i) / n;
      next.frames.push(f);
    }
    this.cur.p.addScaledVector(begin.f, half);
    this.cur.s = mid;
    next.frames.push(copy(this.cur));
    this.straight(half);
    this.shifts.push({
      kind,
      from,
      to: from + overlap,
      fromSurface: old.id,
      toSurface: next.id,
    });
    return this;
  }

  /** A break in the surface. The far side sits `drop` metres lower. */
  jump(gap: number, drop: number) {
    const from = this.cur.s;
    const a = copy(this.cur);
    this.cur.p.addScaledVector(this.cur.f, gap).addScaledVector(this.cur.u, -drop);
    this.cur.s += gap;
    const n = Math.max(2, Math.round(gap / STEP));
    this.main[this.main.length - 1].gap = true;
    for (let i = 1; i < n; i++) {
      const out = copy(a);
      lerpFrame(a, this.cur, i / n, out);
      this.main.push({ ...out, surface: this.surf.id, gap: true, curve: 0 });
    }
    this.surf = this.newSurface('Platform');
    this.push();
    this.gaps.push({ from, to: this.cur.s });
    return this;
  }

  /** Add an optional parallel surface covering route distances from..to. */
  alternate(kind: ShiftKind, from: number, to: number, pads = 0) {
    const src = this.surf;
    const frames = src.frames.filter((f) => f.s >= from && f.s <= to);
    if (frames.length < 3) throw new Error(`alternate ${from}-${to} is not on the current surface`);
    const alt = this.newSurface(kind === 'ceiling' ? 'High line' : 'Wall line', true);
    alt.frames = frames.map((f) => offsetFrame(f, kind, this.width));
    if (kind !== 'ceiling') {
      const side = kind === 'left' ? -1 : 1;
      src.openings.push({ from, to, side });
    }
    for (let i = 0; i < pads; i++) {
      const at = from + ((to - from) * (i + 1)) / (pads + 1);
      this.zones.push({ kind: 'boost', surface: alt.id, from: at - 6, to: at + 6, lat: 0, halfWidth: 4 });
    }
    return this;
  }

  /** Place a zone ending `back` metres behind the cursor. */
  zone(kind: ZoneKind, length: number, lat = 0, halfWidth = 3.2, back = 0) {
    const to = this.cur.s - back;
    this.zones.push({ kind, surface: this.surf.id, from: to - length, to, lat, halfWidth });
    return this;
  }
  barrier(lat: number, halfWidth = 2, back = 0, sweep = 0, period = 4) {
    this.obstacles.push({
      surface: this.surf.id,
      s: this.cur.s - back,
      lat,
      half: [halfWidth, 1.6, 0.8],
      sweep,
      period,
    });
    return this;
  }

  /** Curve back to the start line, easing out any height, heading and roll error. */
  close(tension = 1): Track {
    const a = copy(this.cur);
    const b = this.start;
    const reach = a.p.distanceTo(b.p) * tension;
    const at = (t: number, o: Vector3) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return o
        .copy(a.p)
        .multiplyScalar(2 * t3 - 3 * t2 + 1)
        .addScaledVector(a.f, (t3 - 2 * t2 + t) * reach)
        .addScaledVector(b.p, -2 * t3 + 3 * t2)
        .addScaledVector(b.f, (t3 - t2) * reach);
    };
    // Resample evenly by arc length.
    const fine: Vector3[] = [];
    const cum = [0];
    for (let i = 0; i <= 400; i++) {
      fine.push(at(i / 400, new Vector3()));
      if (i) cum.push(cum[i - 1] + fine[i].distanceTo(fine[i - 1]));
    }
    const total = cum[400];
    const n = Math.max(4, Math.round(total / STEP));
    const pts: Vector3[] = [];
    for (let i = 0, j = 0; i <= n; i++) {
      const want = (total * i) / n;
      while (j < 399 && cum[j + 1] < want) j++;
      const t = (want - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      pts.push(fine[j].clone().lerp(fine[j + 1], Math.min(1, t)));
    }
    const frames: Frame[] = [];
    const up = a.u.clone();
    for (let i = 1; i <= n; i++) {
      const f =
        i === n
          ? b.f.clone()
          : pts[i + 1]
              .clone()
              .sub(pts[i - 1])
              .normalize();
      up.addScaledVector(f, -up.dot(f)).normalize();
      frames.push({ p: pts[i], f, u: up.clone(), r: new Vector3(), s: a.s + (total * i) / n });
    }
    const end = frames[n - 1];
    const twist = Math.atan2(new Vector3().crossVectors(end.u, b.u).dot(end.f), end.u.dot(b.u));
    frames.forEach((f, i) => {
      const k = (i + 1) / n;
      f.u.applyAxisAngle(f.f, twist * k * k * (3 - 2 * k));
      f.r.crossVectors(f.f, f.u).normalize();
      this.cur = f;
      this.push();
    });
    return this.finish();
  }

  private finish(): Track {
    const length = this.cur.s;
    const main = this.main;
    for (let i = 0; i < main.length; i++) {
      const a = main[Math.max(0, i - 1)];
      const b = main[Math.min(main.length - 1, i + 1)];
      if (a.surface === b.surface && !a.gap && b.s > a.s)
        main[i].curve = b.f.clone().sub(a.f).dot(main[i].r) / (b.s - a.s);
    }
    for (const s of this.surfaces)
      for (const f of s.frames) {
        s.min.min(f.p);
        s.max.max(f.p);
      }
    // Frames run down the centreline; the box has to cover the edges too.
    for (const s of this.surfaces) {
      s.min.subScalar(s.width / 2);
      s.max.addScalar(s.width / 2);
    }
    return {
      ...this.meta,
      length,
      surfaces: this.surfaces,
      main,
      checkpoints: this.gates,
      zones: this.zones,
      obstacles: this.obstacles,
      shifts: this.shifts,
      gaps: this.gaps,
    };
  }
}
