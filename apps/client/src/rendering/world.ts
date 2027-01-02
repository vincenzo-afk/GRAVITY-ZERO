import { type Frame, type Surface, type Track, sampleMain, makeProjection, seedOf } from '@gz/tracks';
import { obstaclePose } from '@gz/physics';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gpu } from '../device';
import { settings } from '../settings';
import { Clouds, flatSky } from './clouds';
import { setLight, litePbr } from './lit';
import { bakeGi, type Caster } from './gi';
import { bakeCourse, shaded } from './shade';
import { palette, themeFor, type Theme } from './palette';
import { Scenery } from './scenery';
import { BOARD_COUNT, boardMap, deckMaps, groundMap, moonMap, skyMap, softDot, towerMaps } from './textures';

/** Streets sit this far down; the course is an elevated structure above them. */
const GROUND = -230;
const GROUND_TILE = 420;
/** The sharp shadow map: half its width in metres, and its size in texels. */
const NEAR_REACH = 54;
const NEAR_MAP = 1280;

const v = new THREE.Vector3();
const c = new THREE.Color();
const c2 = new THREE.Color();

/** Collects coloured quads so that hundreds of markings cost one draw call. */
class QuadBatch {
  pos: number[] = [];
  col: number[] = [];
  private point(f: Frame, x: number, y: number) {
    v.copy(f.p).addScaledVector(f.r, x).addScaledVector(f.u, y);
    this.pos.push(v.x, v.y, v.z);
  }
  strip(a: Frame, b: Frame, ax: number, ay: number, bx: number, by: number, ca: THREE.Color, cb = ca) {
    this.point(a, ax, ay);
    this.point(a, bx, by);
    this.point(b, bx, by);
    this.point(a, ax, ay);
    this.point(b, bx, by);
    this.point(b, ax, ay);
    for (const k of [ca, ca, cb, ca, cb, cb]) this.col.push(k.r, k.g, k.b);
  }
  /** Corners given as (across, along) offsets from one frame. */
  flat(f: Frame, pts: [number, number][], y: number, k: THREE.Color) {
    const put = ([x, z]: [number, number]) => {
      v.copy(f.p).addScaledVector(f.r, x).addScaledVector(f.f, z).addScaledVector(f.u, y);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(k.r, k.g, k.b);
    };
    for (let i = 1; i < pts.length - 1; i++) {
      put(pts[0]);
      put(pts[i]);
      put(pts[i + 1]);
    }
  }
  mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  }
}

/** Each orientation has its own material tone, blended through corkscrews. */
function deckTone(u: THREE.Vector3, out: THREE.Color) {
  const y = u.y;
  if (y >= 0) out.set(0x8296aa).lerp(c2.set(0x8f9499), y);
  else out.set(0x8296aa).lerp(c2.set(0x958ea6), -y);
}

export class World {
  readonly group = new THREE.Group();
  private obstacles: { mesh: THREE.Mesh; i: number }[] = [];
  private gates: THREE.InstancedMesh;
  private activeGate = -1;
  private shade: ReturnType<typeof bakeCourse>;
  private bounce: ReturnType<typeof bakeGi>;
  private scenery: Scenery | null = null;
  private towers?: { mesh: THREE.InstancedMesh; at: Float32Array; tint: Float32Array; order: number[] };
  private sorted = new THREE.Vector3(Infinity, 0, 0);
  private right = new THREE.Vector3();
  private above = new THREE.Vector3();
  private sky: THREE.Group;
  private clouds: Clouds;
  private flat: THREE.WebGLRenderTarget | null = null;
  private ground: THREE.Mesh | null = null;
  private theme: Theme;
  private sunDir: THREE.Vector3;
  private pads: THREE.Mesh;

  private sun: THREE.DirectionalLight;
  private env: THREE.WebGLRenderTarget | null = null;

  constructor(
    readonly track: Track,
    private detail: boolean,
    gl: THREE.WebGLRenderer,
  ) {
    const theme = (this.theme = themeFor(track.id));
    this.sunDir = new THREE.Vector3(...theme.sun).normalize();
    const pal = palette();
    // Direct sun does most of the work; the fill only keeps undersides readable.
    const hemi = new THREE.HemisphereLight(...theme.fill);
    this.sun = new THREE.DirectionalLight(theme.key, theme.keyPower);
    this.sun.position.copy(this.sunDir);
    if (detail) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(NEAR_MAP, NEAR_MAP);
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -NEAR_REACH;
      cam.right = cam.top = NEAR_REACH;
      cam.near = 10;
      cam.far = 420;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.12;
    }
    if (detail) this.group.add(hemi, this.sun, this.sun.target);

    const relief = detail || !gpu.software;
    const maps = deckMaps(detail ? 1024 : relief ? 512 : 256, relief);
    maps.map.anisotropy = detail ? 8 : relief ? 2 : 1;
    const deck = this.solid({
      map: maps.map,
      normalMap: maps.normal ?? null,
      roughnessMap: maps.rough ?? null,
      // Rain leaves the deck glossier, which is what gives it reflections.
      roughness: detail ? 1 - 0.6 * (theme.wet ?? 0.35) : 0.62,
      metalness: detail ? 0.35 : 0.15,
      vertexColors: true,
      shade: true,
    });
    const steel = (color: number) =>
      this.solid({ color, roughness: 0.5, metalness: 0.7, side: THREE.DoubleSide });
    const under = steel(0x39424c);
    const rail = steel(0x8b959e);
    const glow = new QuadBatch();
    const casters: Caster[] = [];
    for (const s of track.surfaces) {
      for (const m of [
        new THREE.Mesh(this.deckGeometry(s), deck),
        new THREE.Mesh(this.underGeometry(s), under),
        new THREE.Mesh(this.railGeometry(s), rail),
      ]) {
        m.receiveShadow = detail;
        // Before the towers, as the road hides many of them and hidden pixels need no colour.
        m.renderOrder = -2;
        this.group.add(m);
        // Decks and undersides cast through the course map instead, which is drawn only once.
        if (m.material === rail) m.castShadow = detail;
        else casters.push({ mesh: m, colour: new THREE.Color(m.material === deck ? 0x8f9399 : 0x39424c) });
      }
      this.edges(s, glow, pal);
    }
    this.markings(glow, pal);
    this.group.add(glow.mesh());
    this.pads = this.zonePads(pal);
    this.group.add(this.pads);
    this.gates = this.buildGates();
    this.group.add(this.gates);
    this.buildObstacles(pal);
    this.clouds = new Clouds(gl, theme, this.sunDir, detail, !gpu.software);
    this.sky = this.buildSky(detail ? 2048 : 1024, gl);
    const city = (theme.place ?? 'city') === 'city';
    if (city) this.ground = this.buildGround();
    else {
      this.scenery = new Scenery(track, theme, this.sunDir, detail, (p) => this.solid(p));
      this.group.add(this.scenery.group);
    }
    this.furniture();
    this.ribs(under);
    if (city)
      casters.push({
        mesh: this.structures(detail ? 300 : 120),
        // Windows are darker than the walls around them.
        colour: new THREE.Color(theme.towers).multiplyScalar(0.7),
      });
    const reach = new THREE.Box3();
    for (const s of track.surfaces) reach.expandByPoint(s.min).expandByPoint(s.max);
    reach.expandByScalar(40);
    this.shade = bakeCourse(
      gl,
      casters.map((k) => k.mesh),
      this.sunDir,
      reach,
      gpu.software ? 1024 : 2048,
    );
    this.bounce = bakeGi(gl, casters, theme, this.sunDir, reach);
    // Axes of the sun's view, for moving its map by whole texels.
    this.right.crossVectors(new THREE.Vector3(0, 1, 0), this.sunDir).normalize();
    this.above.crossVectors(this.sunDir, this.right);
    if (detail) this.reflections(gl);
    // Nothing here moves except what update() touches, so skip the per-frame matrix work.
    const moving = new Set<THREE.Object3D>([this.sky, this.sun, this.sun.target]);
    if (this.ground) moving.add(this.ground);
    for (const o of this.obstacles) moving.add(o.mesh);
    for (const o of this.group.children) {
      if (moving.has(o)) continue;
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    }
  }

  /** Put this world into a race's scene. A world outlives the race, so "Go again" is instant. */
  enter(scene: THREE.Scene) {
    // Nothing to fade into where there is no air.
    scene.fog = this.theme.space
      ? new THREE.Fog(this.theme.horizon, 500, 6000)
      : new THREE.Fog(this.theme.horizon, 120, 1250);
    scene.background = new THREE.Color(this.theme.horizon);
    if (this.env) {
      scene.environment = this.env.texture;
      scene.environmentIntensity = this.theme.night ? 1.3 : 0.8;
    }
    this.shade.use();
    this.bounce.use();
    if (!this.detail) setLight(this.theme, this.sunDir);
    scene.add(this.group);
  }
  leave() {
    this.group.removeFromParent();
  }

  /** Solid surfaces by metal and roughness, in whichever form this tier can afford. */
  private solid({ shade, ...p }: THREE.MeshStandardMaterialParameters & { shade?: boolean }): THREE.Material {
    if (this.detail)
      return shaded(new THREE.MeshStandardMaterial({ ...p, emissive: p.emissiveMap ? 0xffffff : 0 }));
    const {
      color,
      map,
      side,
      emissiveMap,
      emissiveIntensity,
      roughness,
      metalness,
      normalMap,
      vertexColors,
    } = p;
    return litePbr({
      ...(shade && { shade }),
      roughness,
      metalness,
      ...(color !== undefined && { color }),
      ...(map && { map }),
      ...(normalMap && { normalMap }),
      ...(vertexColors && { vertexColors }),
      ...(side !== undefined && { side }),
      ...(emissiveMap && { emissiveMap, emissiveIntensity }),
    });
  }

  private deckGeometry(s: Surface) {
    const pos: number[] = [],
      nor: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      idx: number[] = [];
    const w = s.width / 2;
    s.frames.forEach((f, i) => {
      deckTone(f.u, c);
      for (const x of [-w, w]) {
        v.copy(f.p).addScaledVector(f.r, x);
        pos.push(v.x, v.y, v.z);
        nor.push(f.u.x, f.u.y, f.u.z);
        uv.push(x < 0 ? 0 : 1, f.s / 18);
        col.push(c.r, c.g, c.b);
      }
      if (i) {
        const a = i * 2;
        idx.push(a - 2, a - 1, a + 1, a - 2, a + 1, a);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  private underGeometry(s: Surface) {
    const pos: number[] = [],
      idx: number[] = [];
    const w = s.width / 2;
    s.frames.forEach((f, i) => {
      for (const [x, y] of [
        [-w, 0],
        [-w * 0.6, -1.6],
        [w * 0.6, -1.6],
        [w, 0],
      ]) {
        v.copy(f.p)
          .addScaledVector(f.r, x)
          .addScaledVector(f.u, y - 0.05);
        pos.push(v.x, v.y, v.z);
      }
      if (i)
        for (let k = 0; k < 3; k++) {
          const a = i * 4 + k;
          idx.push(a - 4, a, a - 3, a - 3, a, a + 1);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  private edges(s: Surface, out: QuadBatch, pal: ReturnType<typeof palette>) {
    const w = s.width / 2;
    const shift = this.track.shifts.find((n) => n.fromSurface === s.id);
    const tone = (f: Frame, k: THREE.Color) => {
      k.set(this.theme.edge ?? pal.track);
      if (s.optional) k.set(pal.signal).multiplyScalar(0.8);
      if (shift && f.s > shift.from) {
        // The edge lights themselves count down the surface that is running out.
        const t = (f.s - shift.from) / (shift.to - shift.from);
        k.set(pal.signal).lerp(c2.set(pal.danger), Math.max(0, t * 1.6 - 0.6));
      }
    };
    const ka = new THREE.Color();
    const kb = new THREE.Color();
    for (let i = 1; i < s.frames.length; i++) {
      const a = s.frames[i - 1];
      const b = s.frames[i];
      tone(a, ka);
      tone(b, kb);
      for (const side of [-1, 1] as const) {
        const open = s.openings.some((o) => o.side === side && a.s >= o.from && b.s <= o.to);
        if (open && i % 2) continue;
        // Painted edge line on the deck, and a slim lamp along the rail cap.
        out.strip(a, b, side * (w - 0.3), 0.05, side * (w - 0.08), 0.05, ka, kb);
        if (!open) out.strip(a, b, side * (w + 0.02), 0.98, side * (w + 0.02), 1.1, ka, kb);
      }
    }
  }

  private frameAt(surface: number, s: number): Frame {
    const fr = this.track.surfaces[surface].frames;
    let best = fr[0];
    for (const f of fr) if (Math.abs(f.s - s) < Math.abs(best.s - s)) best = f;
    return best;
  }

  private markings(out: QuadBatch, pal: ReturnType<typeof palette>) {
    const sig = new THREE.Color(pal.signal);
    const arrow = (f: Frame, side: number, x: number, k: THREE.Color) =>
      out.flat(
        f,
        [
          [x, -1.6],
          [x + side * 1.6, 0],
          [x, 1.6],
          [x + side * 1.1, 1.6],
          [x + side * 2.7, 0],
          [x + side * 1.1, -1.6],
        ],
        0.07,
        k,
      );
    for (const n of this.track.shifts) {
      for (let s = n.from + 4; s < n.to - 26; s += 12) {
        const f = this.frameAt(n.fromSurface, s);
        const k = sig.clone().multiplyScalar(1 - ((s - n.from) / (n.to - n.from)) * 0.5);
        if (n.kind === 'ceiling') {
          // Bars that climb toward the middle read as "up and over".
          for (const x of [-4, 4])
            out.flat(
              f,
              [
                [x - 2, -0.5],
                [x + 2, -0.5],
                [x + 2, 0.5],
                [x - 2, 0.5],
              ],
              0.07,
              k,
            );
          arrow(f, 1, -1.4, k);
          arrow(f, -1, 1.4, k);
        } else for (const x of [-5, 0, 5]) arrow(f, n.kind === 'left' ? -1 : 1, x, k);
      }
    }
    // Hazard bars across the last metres of every surface that simply stops.
    const ends = [
      ...this.track.shifts.map((n) => [n.fromSurface, n.to] as const),
      ...this.track.gaps.map(
        (g) => [sampleMain(this.track, g.from - 3, makeProjection().frame).surface, g.from] as const,
      ),
    ];
    const bad = new THREE.Color(pal.danger);
    for (const [surf, end] of ends)
      for (let i = 0; i < 2; i++) {
        const f = this.frameAt(surf, end - 2 - i * 4);
        const w = this.track.surfaces[surf].width / 2 - 0.8;
        for (let x = -w; x < w - 1; x += 2.4)
          out.flat(
            f,
            [
              [x, -0.7],
              [x + 1.4, -0.7],
              [x + 2, 0.7],
              [x + 0.6, 0.7],
            ],
            0.08,
            bad,
          );
      }
    // Start line.
    const start = this.frameAt(0, 0);
    const white = new THREE.Color(0xc9d0d6);
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 2; j++)
        if ((i + j) % 2)
          out.flat(
            start,
            [
              [-9 + i * 1.5, j * 1.5],
              [-7.5 + i * 1.5, j * 1.5],
              [-7.5 + i * 1.5, j * 1.5 + 1.5],
              [-9 + i * 1.5, j * 1.5 + 1.5],
            ],
            0.08,
            white,
          );
  }

  private zonePads(pal: ReturnType<typeof palette>) {
    const b = new QuadBatch();
    for (const z of this.track.zones) {
      const k = new THREE.Color(
        z.kind === 'boost' ? pal.boost : z.kind === 'charge' ? pal.charge : pal.signal,
      );
      const w = z.halfWidth;
      for (let s = z.from + 2; s <= z.to; s += z.kind === 'boost' ? 4 : 5) {
        const f = this.frameAt(z.surface, s);
        if (z.kind === 'boost')
          b.flat(
            f,
            [
              [z.lat - w, -1.4],
              [z.lat, 1.4],
              [z.lat + w, -1.4],
              [z.lat + w, 0],
              [z.lat, 2.8],
              [z.lat - w, 0],
            ],
            0.09,
            k,
          );
        else
          for (let x = -w + 1; x < w - 0.5; x += 3)
            b.flat(
              f,
              [
                [z.lat + x, 0],
                [z.lat + x + 0.7, 0.7],
                [z.lat + x + 1.4, 0],
                [z.lat + x + 0.7, -0.7],
              ],
              0.09,
              k,
            );
      }
    }
    return b.mesh();
  }

  private buildGates() {
    const cps = this.track.checkpoints;
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      cps.length * 3,
    );
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const p = new THREE.Vector3();
    cps.forEach((s, i) => {
      const f = makeProjection().frame;
      sampleMain(this.track, s, f);
      const w = this.track.surfaces[0].width / 2 + 0.7;
      const rot = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(f.r, f.u, f.f.clone().negate()),
      );
      const parts: [number, number, number, number][] = [
        [-w, 4, 0.5, 8],
        [w, 4, 0.5, 8],
        [0, 8.2, w * 2 + 0.5, 0.5],
      ];
      parts.forEach(([x, y, sx, sy], k) => {
        p.copy(f.p).addScaledVector(f.r, x).addScaledVector(f.u, y);
        mesh.setMatrixAt(i * 3 + k, m.compose(p, rot, scale.set(sx, sy, 0.5)));
        mesh.setColorAt(i * 3 + k, c.set(0x33414f));
      });
    });
    mesh.frustumCulled = false;
    return mesh;
  }

  setActiveGate(i: number) {
    if (i === this.activeGate) return;
    this.activeGate = i;
    for (let k = 0; k < this.track.checkpoints.length * 3; k++)
      this.gates.setColorAt(k, c.set(Math.floor(k / 3) === i ? 0xe9f8ff : 0x33414f));
    if (this.gates.instanceColor) this.gates.instanceColor.needsUpdate = true;
  }

  private buildObstacles(pal: ReturnType<typeof palette>) {
    const body = this.solid({ color: 0x7c2f27, roughness: 0.45, metalness: 0.2 });
    const band = new THREE.MeshBasicMaterial({ color: pal.danger });
    this.track.obstacles.forEach((o, i) => {
      const [x, y, z] = o.half;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x * 2, y * 2, z * 2), body);
      for (const h of [0.45, -0.25]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(x * 2.04, 0.35, z * 2.08), band);
        s.position.y = h * y;
        mesh.add(s);
      }
      mesh.castShadow = mesh.receiveShadow = this.detail;
      this.obstacles.push({ mesh, i });
      this.group.add(mesh);
    });
  }

  private buildSky(width: number, gl: THREE.WebGLRenderer): THREE.Group {
    const t = this.theme;
    const group = new THREE.Group();
    // Drawn after the course, so hidden sky costs nothing.
    const map = skyMap({ ...t, sun: this.sunDir, city: (t.place ?? 'city') === 'city' }, width);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2300, 32, 24),
      gpu.software
        ? new THREE.ShaderMaterial({
            uniforms: { sky: { value: (this.flat = flatSky(gl, map, this.clouds.map)).texture } },
            vertexShader:
              'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
            fragmentShader:
              'uniform sampler2D sky; varying vec2 u; void main(){ gl_FragColor=texture2D(sky,u); }',
            side: THREE.BackSide,
            depthWrite: false,
          })
        : new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    dome.renderOrder = 10;
    group.add(dome);
    const halo = (size: number, strength: number) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softDot(),
          color: new THREE.Color(t.key).multiplyScalar(strength),
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      s.position.copy(this.sunDir).multiplyScalar(2000);
      s.scale.setScalar(size);
      s.renderOrder = 12;
      group.add(s);
    };
    // The baked sky already glows, so small GPUs skip this screen-wide layer.
    if (this.detail) halo(1100, t.night ? 0.13 : 0.3);
    if (!t.night) halo(150, gpu.software ? 5 * this.clouds.clear(this.sunDir) : 5);
    if (!gpu.software && !t.space) {
      // Nearer than the moon, and drawn after everything else in the sky.
      const layer = this.clouds.mesh(1750);
      layer.renderOrder = 13;
      group.add(layer);
    }
    if (t.night && t.place !== 'cavern') {
      const pts: number[] = [];
      for (let i = 0; i < (this.detail ? 1400 : 350); i++) {
        v.randomDirection();
        if (!t.space) v.y = Math.abs(v.y) + 0.03;
        pts.push(v.x * 2100, v.y * 2100, v.z * 2100);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const stars = new THREE.Points(
        g,
        new THREE.PointsMaterial({
          color: 0xcfdcf0,
          size: 1.5,
          sizeAttenuation: false,
          fog: false,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
        }),
      );
      stars.renderOrder = 11;
      group.add(stars);
    }
    if (t.moon) {
      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(t.moon.size, 40, 28),
        new THREE.ShaderMaterial({
          uniforms: { map: { value: moonMap(t.moon.tones) } },
          vertexShader:
            'varying vec3 n; varying vec2 u; void main(){ n=normalize(mat3(modelMatrix)*position); u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
          fragmentShader: `uniform sampler2D map; varying vec3 n; varying vec2 u;
            void main(){ float l=smoothstep(-.2,.7,dot(n,normalize(vec3(.75,.25,.62)))); gl_FragColor=vec4(texture2D(map,u).rgb*(.02+l*1.1),1.);
              #include <colorspace_fragment>
            }`,
        }),
      );
      moon.position.copy(this.sunDir).multiplyScalar(1900);
      moon.rotation.set(0.25, 0, 0.35);
      moon.renderOrder = 9;
      group.add(moon);
    }
    this.group.add(group);
    return group;
  }

  private buildGround(): THREE.Mesh {
    const { roof, street, lights } = this.theme.ground;
    const map = groundMap(roof, street, lights, this.detail ? 1024 : 512);
    map.anisotropy = this.detail ? 8 : 1;
    const size = GROUND_TILE * 9;
    map.repeat.setScalar(9);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size, 27, 27).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, color: this.theme.night ? 0xffffff : 0xd8d0c8 }),
    );
    mesh.position.y = GROUND;
    mesh.renderOrder = 8;
    this.group.add(mesh);
    return mesh;
  }

  /** Towers that stand on the streets, stepped in toward the top, kept clear of the course. */
  private structures(count: number): THREE.Mesh {
    const t = towerMaps();
    const tier = (w: number, h: number, y: number) =>
      new THREE.BoxGeometry(w, h, w).translate(0, y + h / 2, 0);
    const shape = mergeGeometries([
      tier(1, 0.7, 0),
      tier(0.8, 0.2, 0.7),
      tier(0.5, 0.06, 0.9),
      tier(0.03, 0.14, 0.96),
    ])!;
    const mesh = new THREE.InstancedMesh(
      shape,
      this.solid({
        color: this.theme.towers,
        map: t.map,
        // Glass mirrors the sky; the cladding around it does not.
        normalMap: t.normal,
        roughnessMap: t.surface,
        metalnessMap: t.surface,
        roughness: this.detail ? 1 : 0.5,
        metalness: this.detail ? 1 : 0.3,
        emissiveMap: t.glow,
        emissiveIntensity: this.theme.windows,
      }),
      count,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const box = new THREE.Box3();
    for (const s of this.track.surfaces) box.expandByPoint(s.min).expandByPoint(s.max);
    let seed = 11 + (seedOf(this.track.id) ?? 0);
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 20; tries++) {
      const x = box.min.x - 420 + rnd() * (box.max.x - box.min.x + 840);
      const z = box.min.z - 420 + rnd() * (box.max.z - box.min.z + 840);
      const w = 22 + rnd() * 34;
      const d = 22 + rnd() * 34;
      let near = Infinity;
      for (const f of this.track.main) near = Math.min(near, Math.hypot(f.p.x - x, f.p.z - z));
      // Close in, only roofs well under the deck; further out, towers that rise past it.
      const wide = Math.hypot(w, d) / 2;
      const clear = near - wide;
      const h = clear < 34 ? 70 + rnd() * 90 : 120 + rnd() ** 2 * 330;
      mesh.setMatrixAt(placed, m.compose(v.set(x, GROUND, z), q, new THREE.Vector3(w, h, d)));
      mesh.setColorAt(placed++, c.setScalar(0.72 + rnd() * 0.5));
    }
    mesh.count = placed;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.towers = {
      mesh,
      at: mesh.instanceMatrix.array.slice() as Float32Array,
      tint: mesh.instanceColor!.array.slice() as Float32Array,
      order: Array.from({ length: placed }, (_, i) => i),
    };
    return mesh;
  }

  /** Lamp posts and sponsor boards, fixed to the rails wherever there is one. */
  private furniture() {
    const lamps: { f: Frame; side: number; w: number }[] = [];
    const board: number[] = [];
    const boardUv: number[] = [];
    let n = 0;
    for (const s of this.track.surfaces) {
      const closed = (i: number, side: number) => {
        const f = s.frames[i];
        return f && !s.openings.some((o) => o.side === side && f.s >= o.from - 14 && f.s <= o.to + 14);
      };
      for (let i = 4; i < s.frames.length - 5; i += 10) {
        const side = n % 2 ? 1 : -1;
        n++;
        if (!this.theme.space && closed(i, side)) lamps.push({ f: s.frames[i], side, w: s.width / 2 });
        if (!closed(i + 2, -side) || !closed(i + 5, -side)) continue;
        const row = n % BOARD_COUNT;
        const x = -side * (s.width / 2 + 0.3);
        for (let k = 0; k < 3; k++) {
          const a = s.frames[i + 2 + k];
          const b = s.frames[i + 3 + k];
          for (const [f, t, y] of [
            [a, k, 1.15],
            [b, k + 1, 1.15],
            [b, k + 1, 2.75],
            [a, k, 1.15],
            [b, k + 1, 2.75],
            [a, k, 2.75],
          ] as [Frame, number, number][]) {
            v.copy(f.p).addScaledVector(f.r, x).addScaledVector(f.u, y);
            board.push(v.x, v.y, v.z);
            // Lettering must read left to right from the driving side.
            boardUv.push(x < 0 ? t / 3 : 1 - t / 3, 1 - (row + (y > 2 ? 0 : 1)) / BOARD_COUNT);
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(board, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(boardUv, 2));
    g.computeVertexNormals();
    const print = boardMap();
    this.group.add(
      new THREE.Mesh(
        g,
        this.solid({
          map: print,
          roughness: 0.55,
          metalness: 0,
          side: THREE.DoubleSide,
          // Boards are lit from within after dark.
          emissiveMap: print,
          emissiveIntensity: this.theme.night ? 0.45 : 0.08,
        }),
      ),
    );

    const mast = mergeGeometries([
      new THREE.BoxGeometry(0.16, 7.5, 0.16).translate(0, 3.75, 0),
      new THREE.BoxGeometry(2.6, 0.12, 0.14).translate(-1.3, 7.5, 0),
    ])!;
    const head = new THREE.BoxGeometry(1.3, 0.1, 0.34).translate(-2.2, 7.4, 0);
    const posts = new THREE.InstancedMesh(
      mast,
      this.solid({ color: 0x59626b, roughness: 0.5, metalness: 0.6 }),
      lamps.length,
    );
    const heads = new THREE.InstancedMesh(
      head,
      new THREE.MeshBasicMaterial({ color: this.theme.night ? 0xfff0d0 : 0xd9dde0 }),
      lamps.length,
    );
    const m = new THREE.Matrix4();
    const x = new THREE.Vector3();
    const z = new THREE.Vector3();
    const pool: THREE.BufferGeometry[] = [];
    lamps.forEach(({ f, side, w }, i) => {
      x.copy(f.r).multiplyScalar(side);
      z.crossVectors(x, f.u);
      m.makeBasis(x, f.u, z).setPosition(v.copy(f.p).addScaledVector(f.r, side * (w + 0.45)));
      posts.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      if (!this.theme.night) return;
      const p = new THREE.PlaneGeometry(13, 17).rotateX(-Math.PI / 2);
      m.setPosition(
        v
          .copy(f.p)
          .addScaledVector(f.r, side * (w - 4))
          .addScaledVector(f.u, 0.06),
      );
      pool.push(p.applyMatrix4(m));
    });
    posts.castShadow = this.detail;
    posts.frustumCulled = heads.frustumCulled = false;
    this.group.add(posts, heads);
    if (pool.length) {
      const light = new THREE.Mesh(
        mergeGeometries(pool)!,
        new THREE.MeshBasicMaterial({
          map: softDot(),
          color: 0x6b5a3c,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      pool.forEach((p) => p.dispose());
      this.group.add(light);
    }
  }

  /** Metal guard beams on posts, left out wherever a surface is open to a shift. */
  private railGeometry(s: Surface) {
    const pos: number[] = [];
    const w = s.width / 2;
    const quad = (a: Frame, b: Frame, p: [number, number], q: [number, number]) => {
      for (const [f, [x, y]] of [
        [a, p],
        [b, p],
        [b, q],
        [a, p],
        [b, q],
        [a, q],
      ] as [Frame, [number, number]][]) {
        v.copy(f.p).addScaledVector(f.r, x).addScaledVector(f.u, y);
        pos.push(v.x, v.y, v.z);
      }
    };
    for (let i = 1; i < s.frames.length; i++) {
      const a = s.frames[i - 1];
      const b = s.frames[i];
      for (const side of [-1, 1] as const) {
        if (s.openings.some((o) => o.side === side && a.s >= o.from && b.s <= o.to)) continue;
        const x = side * w;
        quad(a, b, [x, 0.45], [x + side * 0.1, 0.68]);
        quad(a, b, [x + side * 0.1, 0.68], [x, 0.95]);
        quad(a, b, [x, 0.95], [x + side * 0.22, 1]);
        if (i % 2) {
          // A post: a short wedge from deck to beam.
          const c = { ...a, p: a.p.clone().addScaledVector(a.f, 0.25) };
          quad(a, c, [x, 0], [x + side * 0.12, 0.95]);
          quad(a, c, [x + side * 0.3, 0], [x + side * 0.12, 0.95]);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  /** Cross-beams under the deck, so the course looks carried rather than drawn. */
  private ribs(mat: THREE.Material) {
    const every = this.detail ? 2 : 4;
    const at = this.track.surfaces.flatMap((s) =>
      s.frames.filter((_, i) => i % every === 0).map((f) => ({ f, w: s.width })),
    );
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, at.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    at.forEach(({ f, w }, i) => {
      q.setFromRotationMatrix(m.makeBasis(f.r, f.u, f.f.clone().negate()));
      mesh.setMatrixAt(
        i,
        m.compose(v.copy(f.p).addScaledVector(f.u, -1.5), q, new THREE.Vector3(w * 0.96, 0.9, 0.5)),
      );
    });
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  /** Capture the sky once so that paint, glass and steel have something to reflect. */
  private reflections(gl: THREE.WebGLRenderer) {
    const pm = new THREE.PMREMGenerator(gl);
    const probe = new THREE.Scene();
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(190, 16, 12),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(this.theme.key).multiplyScalar(this.theme.night ? 5 : 16),
        fog: false,
      }),
    );
    lamp.position.copy(this.sunDir).setLength(1700);
    probe.add(this.sky, lamp);
    this.env = pm.fromScene(probe, 0.01, 1, 3000);
    this.group.add(this.sky);
    lamp.geometry.dispose();
    lamp.material.dispose();
    pm.dispose();
  }

  /** Draw near towers first, so the ones they hide are skipped before any pixel work. */
  private sortTowers(eye: THREE.Vector3) {
    if (!this.towers || this.sorted.distanceToSquared(eye) < 900) return;
    this.sorted.copy(eye);
    const { mesh, at, tint, order } = this.towers;
    const far = (i: number) => (at[i * 16 + 12] - eye.x) ** 2 + (at[i * 16 + 14] - eye.z) ** 2;
    order.sort((a, b) => far(a) - far(b));
    order.forEach((from, to) => {
      (mesh.instanceMatrix.array as Float32Array).set(at.subarray(from * 16, from * 16 + 16), to * 16);
      (mesh.instanceColor!.array as Float32Array).set(tint.subarray(from * 3, from * 3 + 3), to * 3);
    });
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
  }

  update(time: number, camera: THREE.Camera, focus: THREE.Vector3) {
    this.sortTowers(camera.position);
    if (this.detail) {
      // The sharp map sits ahead of the player, where it is seen. It moves by whole texels, so edges do not
      // shimmer.
      const at = this.sun.target.position;
      at.subVectors(focus, camera.position)
        .setLength(NEAR_REACH * 0.68)
        .add(focus);
      const texel = (NEAR_REACH * 2) / NEAR_MAP;
      for (const axis of [this.right, this.above]) {
        const d = at.dot(axis);
        at.addScaledVector(axis, Math.round(d / texel) * texel - d);
      }
      this.sun.position.copy(this.sunDir).setLength(200).add(this.sun.target.position);
    }
    this.clouds.update(time, camera.position);
    this.sky.position.copy(camera.position);
    // The street plane follows in whole tiles, so the pattern never appears to slide.
    if (this.ground) {
      this.ground.position.x = Math.round(camera.position.x / GROUND_TILE) * GROUND_TILE;
      this.ground.position.z = Math.round(camera.position.z / GROUND_TILE) * GROUND_TILE;
    }
    this.scenery?.update(time, camera.position);
    for (const o of this.obstacles)
      obstaclePose(this.track, this.track.obstacles[o.i], time, o.mesh.position, o.mesh.quaternion);
    (this.pads.material as THREE.MeshBasicMaterial).color.setScalar(0.78 + 0.22 * Math.sin(time * 9));
  }

  dispose() {
    this.env?.dispose();
    this.clouds.dispose();
    this.flat?.dispose();
    this.shade.dispose();
    this.bounce.dispose();
    this.sun.dispose();
    this.leave();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
        // Sprites share one geometry inside three.js, so leave that alone.
        if (!(o instanceof THREE.Sprite)) o.geometry.dispose();
        // Textures belong to textures.ts, which keeps them.
        for (const mat of [o.material].flat() as THREE.MeshBasicMaterial[]) {
          mat.dispose();
        }
      }
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }
}

let last: { key: string; world: World } | null = null;
/** The world for a track: the one already standing if it fits, otherwise a new one in its place. */
export function worldFor(track: Track, detail: boolean, gl: THREE.WebGLRenderer): World {
  const key = [track.id, detail, settings.colorblind, gpu.software].join();
  if (last?.key === key && last.world.track === track) return last.world;
  last?.world.dispose();
  last = { key, world: new World(track, detail, gl) };
  return last.world;
}
/** Whether a track's world is already built, so that it can be entered at once. */
export const standing = (id: string) => last?.world.track.id === id;
