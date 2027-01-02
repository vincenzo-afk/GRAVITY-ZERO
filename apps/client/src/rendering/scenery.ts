import type { Frame, Track } from '@gz/tracks';
import { seedOf } from '@gz/tracks';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gpu } from '../device';
import type { Place, Theme } from './palette';
import { planetMap, softDot, wavesMap } from './textures';

type Solid = (p: THREE.MeshStandardMaterialParameters) => THREE.Material;
type Move = (time: number, eye: THREE.Vector3) => void;
/** Brighter than white, so that bloom picks it up. */
const light = (colour: THREE.ColorRepresentation, power = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power) });

/** A part of a model with its own colour. Flat faces suit things seen for half a second. */
function part(g: THREE.BufferGeometry, colour: THREE.ColorRepresentation) {
  const out = g.index ? g.toNonIndexed() : g;
  out.computeVertexNormals();
  const k = new THREE.Color(colour);
  const n = out.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) k.toArray(col, i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const model = (...parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;

/**
 * Ground that moves: water, lava, sand, snow or a grid of light. One texture of noise read twice, which even a
 * processor can draw.
 */
function flowing(
  kind: 'water' | 'lava' | 'dune' | 'grid' | 'mist',
  t: Theme,
  sun: THREE.Vector3,
  low: string,
  high: string,
  hot = '#ffffff',
) {
  return new THREE.ShaderMaterial({
    defines: { [kind.toUpperCase()]: '' },
    uniforms: {
      map: { value: wavesMap() },
      time: { value: 0 },
      low: { value: new THREE.Color(low) },
      high: { value: new THREE.Color(high) },
      hot: { value: new THREE.Color(hot) },
      haze: { value: new THREE.Color(t.horizon) },
      glow: { value: new THREE.Color(t.key) },
      sun: { value: sun },
    },
    vertexShader:
      'varying vec3 at; void main(){ vec4 w=modelMatrix*vec4(position,1.); at=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `
      uniform sampler2D map; uniform float time; uniform vec3 low,high,hot,haze,glow,sun; varying vec3 at;
      void main(){
        vec2 p=at.xz; vec3 to=cameraPosition-at; float far=length(to); to/=far;
        vec3 c;
        #ifdef GRID
          // Lines of light with a slow pulse running out along them.
          vec2 g=abs(fract(p/24.)-.5)*24.; float w=.22+far*.0022;
          float line=max(smoothstep(w,0.,12.-g.x),smoothstep(w,0.,12.-g.y));
          float pulse=.55+.45*sin(p.y*.012-time*1.6)*sin(p.x*.009+time*.7);
          c=low+mix(high,hot,pulse)*line*(1.2+pulse);
        #else
          float a=texture2D(map,p*.0031+time*vec2(.006,.0035)).r;
          float b=texture2D(map,p*.0083-time*vec2(.004,.009)).r;
          #ifdef WATER
            vec2 slope=vec2(a-texture2D(map,(p+vec2(5.,0.))*.0031+time*vec2(.006,.0035)).r,b-.5)*.55;
            vec3 n=normalize(vec3(slope.x,1.,slope.y));
            float edge=pow(1.-max(0.,dot(n,to)),3.);
            c=mix(low,high,clamp(a*b*1.5,0.,1.));
            c=mix(c,haze,edge*.7);
            c+=glow*pow(max(0.,dot(reflect(-to,n),sun)),70.)*2.;
            c+=vec3(.5)*smoothstep(.66,.8,b)*smoothstep(.5,.7,a);
          #endif
          #ifdef LAVA
            float crack=smoothstep(.11,0.,abs(a-b)), breath=.7+.3*sin(time*.8+a*12.);
            c=mix(low,high,b)+hot*(crack*crack*1.9*breath+smoothstep(.6,.8,a)*smoothstep(.52,.72,b)*1.7);
          #endif
          #ifdef DUNE
            float d=texture2D(map,p*.0009).r, e=texture2D(map,(p+sun.xz*26.)*.0009).r;
            c=mix(low,high,clamp(.5+(d-e)*7.,0.,1.))*(.86+.28*texture2D(map,p*.021).r);
          #endif
          #ifdef MIST
            c=mix(low,high,smoothstep(.28,.72,a*.6+b*.4));
          #endif
        #endif
        gl_FragColor=vec4(mix(c,haze,smoothstep(260.,1250.,far)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Sparks thrown up from points and falling back, for ever. All of it is worked out on the graphics card. */
class Fountain {
  readonly mesh: THREE.Points;
  private clock = { value: 0 };
  constructor(
    spots: THREE.Vector3[],
    o: {
      each: number;
      colour: string;
      size: number;
      speed: number;
      spread: number;
      life: number;
      fall: number;
      /** A ball that bursts at once, rather than a jet. */
      burst?: boolean;
      smoke?: boolean;
    },
  ) {
    const each = Math.max(8, Math.round(o.each * (gpu.software ? 0.35 : 1)));
    const n = spots.length * each;
    const pos = new Float32Array(n * 3);
    const go = new Float32Array(n * 4);
    const hue = new Float32Array(n);
    const d = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const s = Math.floor(i / each);
      spots[s].toArray(pos, i * 3);
      if (o.burst) d.randomDirection().multiplyScalar(o.speed * (0.75 + Math.random() * 0.25));
      else {
        const a = Math.random() * 7;
        const r = Math.random() * o.spread;
        d.set(Math.cos(a) * r, 1, Math.sin(a) * r).multiplyScalar(o.speed * (0.6 + Math.random() * 0.5));
      }
      go.set([d.x, d.y, d.z, o.burst ? (s * 0.37) % 1 : Math.random()], i * 4);
      hue[i] = (s * 0.29) % 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('go', new THREE.BufferAttribute(go, 4));
    g.setAttribute('hue', new THREE.BufferAttribute(hue, 1));
    this.mesh = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        defines: { ...(o.burst && { BURST: '' }), ...(o.smoke && { SMOKE: '' }) },
        uniforms: {
          clock: this.clock,
          map: { value: softDot() },
          tint: { value: new THREE.Color(o.colour) },
          size: { value: o.size },
          life: { value: o.life },
          fall: { value: o.fall },
        },
        vertexShader: `attribute vec4 go; attribute float hue; uniform float clock,size,life,fall; varying float a; varying vec3 k;
          void main(){
            float t=fract(clock/life+go.w), s=t*life;
            #ifdef BURST
              vec3 p=position+go.xyz*(1.-exp(-s*1.6))-vec3(0.,fall*s*s,0.);
            #else
              vec3 p=position+go.xyz*s-vec3(0.,fall*s*s,0.);
            #endif
            k=.55+.45*cos(6.283*(hue+floor(clock/life+go.w)*.31+vec3(0.,.33,.67)));
            #ifdef SMOKE
              a=smoothstep(0.,.12,t)*(1.-t)*.6; float grow=.35+t*1.4;
            #else
              a=(1.-t)*(1.-t); float grow=1.;
            #endif
            vec4 v=viewMatrix*vec4(p,1.);
            gl_PointSize=min(220.,size*grow*projectionMatrix[1][1]*300./max(1.,-v.z));
            gl_Position=projectionMatrix*v;
          }`,
        fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying float a; varying vec3 k;
          void main(){
            float d=texture2D(map,gl_PointCoord).a*a;
            #ifdef BURST
              gl_FragColor=vec4(k*2.5*d,d);
            #else
              gl_FragColor=vec4(tint,d);
            #endif
          }`,
        transparent: true,
        depthWrite: false,
        blending: o.smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 17;
  }
  update(t: number) {
    this.clock.value = t + 100;
  }
}

const PLANETS: { kind: string; r: number; spin: number; rings?: boolean }[] = [
  { kind: 'mercury', r: 46, spin: 0.01 },
  { kind: 'venus', r: 84, spin: 0.008 },
  { kind: 'earth', r: 92, spin: 0.03 },
  { kind: 'mars', r: 62, spin: 0.03 },
  { kind: 'jupiter', r: 230, spin: 0.06 },
  { kind: 'saturn', r: 185, spin: 0.055, rings: true },
  { kind: 'uranus', r: 125, spin: 0.04 },
  { kind: 'neptune', r: 120, spin: 0.04 },
];
/** A ball lit from one side, with air glowing along its rim. */
function planet(kind: string, r: number, sun: THREE.Vector3 | null, rim: string) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(r, 48, 32),
    new THREE.ShaderMaterial({
      uniforms: {
        map: { value: planetMap(kind) },
        // With no fixed direction, the light comes from the middle of the world.
        sun: { value: sun ?? new THREE.Vector3() },
        rim: { value: new THREE.Color(rim) },
      },
      defines: sun ? { FAR: '' } : {},
      vertexShader: `varying vec3 n,at; varying vec2 u; void main(){ u=uv; n=normalize(mat3(modelMatrix)*normal);
        vec4 w=modelMatrix*vec4(position,1.); at=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 sun,rim; varying vec3 n,at; varying vec2 u;
        void main(){
          #ifdef FAR
            vec3 l=sun;
          #else
            vec3 l=normalize(sun-at);
          #endif
          vec3 m=normalize(n); float day=smoothstep(-.18,.55,dot(m,l));
          float e=pow(1.-max(0.,dot(m,normalize(cameraPosition-at))),3.);
          gl_FragColor=vec4(texture2D(map,u).rgb*(.05+1.5*day)+rim*e*(.12+day),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  return m;
}

/** What stands round a course, apart from the city. Each place builds its own ground, landmarks and motion. */
export class Scenery {
  readonly group = new THREE.Group();
  private moves: Move[] = [];
  private seed: number;
  private low = Infinity;
  private high = -Infinity;
  private box = new THREE.Box3();
  private route: Frame[];

  constructor(
    private track: Track,
    private theme: Theme,
    private sun: THREE.Vector3,
    private detail: boolean,
    private solid: Solid,
  ) {
    this.seed = 29 + (seedOf(track.id) ?? track.id.length * 7);
    for (const s of track.surfaces) this.box.expandByPoint(s.min).expandByPoint(s.max);
    this.low = this.box.min.y;
    this.high = this.box.max.y;
    this.route = track.surfaces.flatMap((s) => s.frames.filter((_, i) => i % 3 === 0));
    this[theme.place as Exclude<Place, 'city'>]();
  }

  update(time: number, eye: THREE.Vector3) {
    for (const m of this.moves) m(time, eye);
  }

  private rnd = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;
  private range = (a: number, b: number) => a + this.rnd() * (b - a);
  /** Metres from a point on the map to the nearest road above or below it. */
  private beside(x: number, z: number) {
    let d = Infinity;
    for (const f of this.route) d = Math.min(d, (f.p.x - x) ** 2 + (f.p.z - z) ** 2);
    return Math.sqrt(d);
  }
  private apart(p: THREE.Vector3) {
    let d = Infinity;
    for (const f of this.route) d = Math.min(d, f.p.distanceToSquared(p));
    return Math.sqrt(d);
  }
  private many(count: number) {
    return Math.round(count * (this.detail ? 1 : gpu.software ? 0.45 : 0.7));
  }
  /** Places on the map at least `clear` metres from the road and no more than `reach` outside the course. */
  private spots(count: number, clear: number, reach = 320) {
    const out: [number, number][] = [];
    const { min, max } = this.box;
    for (let i = 0; i < count * 12 && out.length < count; i++) {
      const x = this.range(min.x - reach, max.x + reach);
      const z = this.range(min.z - reach, max.z + reach);
      if (this.beside(x, z) > clear) out.push([x, z]);
    }
    return out;
  }
  private scatter(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    at: { p: THREE.Vector3; s: THREE.Vector3; q?: THREE.Quaternion; c?: THREE.Color }[],
  ) {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, at.length));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    at.forEach((o, i) => {
      mesh.setMatrixAt(
        i,
        m.compose(o.p, o.q ?? q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.4), o.s),
      );
      if (o.c) mesh.setColorAt(i, o.c);
    });
    mesh.count = at.length;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }
  private painted(extra: THREE.MeshStandardMaterialParameters = {}) {
    return this.solid({ vertexColors: true, roughness: 0.85, metalness: 0, ...extra });
  }
  /** A lump of rock: a ball with its corners pushed about. */
  private rock(detail = 1, rough = 0.35, flat = 1) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    const seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const key = v
        .toArray()
        .map((x) => x.toFixed(2))
        .join();
      let k = seen.get(key);
      if (!k) seen.set(key, (k = 1 - rough / 2 + this.rnd() * rough));
      v.multiplyScalar(k);
      p.setXYZ(i, v.x, v.y * flat, v.z);
    }
    g.computeVertexNormals();
    return g;
  }
  private ground(material: THREE.ShaderMaterial, y: number, speed = 1) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3800, 3800).rotateX(-Math.PI / 2), material);
    mesh.position.y = y;
    mesh.renderOrder = 8;
    this.group.add(mesh);
    this.moves.push((t, eye) => {
      material.uniforms.time.value = t * speed;
      mesh.position.x = eye.x;
      mesh.position.z = eye.z;
    });
  }
  /** Turns a mesh about one axis. */
  private turn(o: THREE.Object3D, axis: 'x' | 'y' | 'z', speed: number, from = 0) {
    this.moves.push((t) => (o.rotation[axis] = from + t * speed));
  }
  private peaks(y: number, count: number, rock: string, cap: string, size: [number, number]) {
    const g = part(this.rock(2, 0.5), rock);
    const pos = g.attributes.position;
    const col = g.attributes.color;
    const white = new THREE.Color(cap);
    for (let i = 0; i < pos.count; i += 3) {
      const top = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      if (top > 0.42) for (let k = 0; k < 3; k++) col.setXYZ(i + k, white.r, white.g, white.b);
    }
    this.scatter(
      g,
      this.painted(),
      this.spots(this.many(count), size[1] * 0.75 + 20, 520).map(([x, z]) => {
        const r = this.range(...size);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r * this.range(0.9, 1.5), r) };
      }),
    );
  }

  private ocean() {
    const y = this.low - 16;
    this.ground(flowing('water', this.theme, this.sun, '#0d5a78', '#2fa3b0'), y);
    const island = model(
      part(new THREE.CylinderGeometry(0.72, 1, 0.16, 11), '#e9d8a6'),
      part(new THREE.ConeGeometry(0.62, 0.55, 9).translate(0.05, 0.34, 0), '#4f8a4a'),
      part(new THREE.ConeGeometry(0.34, 0.5, 7).translate(-0.28, 0.3, 0.2), '#6aa257'),
      part(this.rock(0, 0.5).scale(0.16, 0.14, 0.16).translate(0.6, 0.1, 0.35), '#8d8478'),
    );
    this.scatter(
      island,
      this.painted(),
      this.spots(this.many(46), 75).map(([x, z]) => {
        const r = this.range(24, 62);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r * 0.8, r) };
      }),
    );
    const palm = model(
      part(new THREE.CylinderGeometry(0.16, 0.3, 9, 5).translate(0, 4.5, 0), '#8a6a48'),
      ...[0, 1, 2, 3, 4, 5].map((i) =>
        part(
          new THREE.ConeGeometry(0.8, 5, 3)
            .rotateZ(-Math.PI / 2 - 0.35)
            .translate(2.3, 8.6, 0)
            .rotateY((i * Math.PI) / 3),
          '#3f8f4d',
        ),
      ),
    );
    this.scatter(
      palm,
      this.painted({ side: THREE.DoubleSide }),
      this.spots(this.many(60), 34).map(([x, z]) => ({
        p: new THREE.Vector3(x, y, z),
        s: new THREE.Vector3().setScalar(this.range(1, 1.8)),
      })),
    );
    // Sailing boats that ride the swell.
    const boat = model(
      part(new THREE.ConeGeometry(2, 11, 4).rotateX(Math.PI / 2).scale(1, 0.5, 1), '#f3f3ee'),
      part(new THREE.CylinderGeometry(0.14, 0.14, 13, 4).translate(0, 7, 0), '#c9b79a'),
      part(new THREE.ConeGeometry(4, 12, 3).scale(0.05, 1, 1).translate(0, 8, 1.6), '#ff7a59'),
    );
    const paint = this.painted({ side: THREE.DoubleSide });
    this.spots(9, 30, 120).forEach(([x, z], i) => {
      const b = new THREE.Mesh(boat, paint);
      this.group.add(b);
      const [a, r] = [this.rnd() * 7, this.range(12, 26)];
      this.moves.push((t) => {
        const k = a + t * 0.07;
        b.position.set(x + Math.cos(k) * r, y + 0.6 + Math.sin(t * 1.1 + i) * 0.5, z + Math.sin(k) * r);
        b.rotation.set(Math.sin(t * 0.9 + i) * 0.07, -k, Math.sin(t * 1.3 + i) * 0.09);
      });
    });
  }

  private isles() {
    const y = this.low - 95;
    this.ground(flowing('mist', this.theme, this.sun, '#b9a3bd', '#ffeade'), y, 1.6);
    const isle = model(
      part(new THREE.CylinderGeometry(1, 0.9, 0.18, 9), '#6fae5d'),
      part(new THREE.ConeGeometry(0.9, 1.3, 8).rotateX(Math.PI).translate(0, -0.72, 0), '#8f7564'),
      part(new THREE.ConeGeometry(0.34, 0.7, 6).rotateX(Math.PI).translate(0.5, -0.5, 0.3), '#a3887a'),
      ...[
        [0.3, 0.2],
        [-0.4, 0.3],
        [0.1, -0.5],
        [-0.2, -0.1],
      ].map(([x, z]) => part(new THREE.ConeGeometry(0.16, 0.5, 6).translate(x, 0.32, z), '#3f7f4f')),
    );
    const paint = this.painted();
    const at = [];
    for (let i = 0; i < 900 && at.length < this.many(90); i++) {
      const p = new THREE.Vector3(
        this.range(this.box.min.x - 300, this.box.max.x + 300),
        this.range(this.low - 70, this.high + 90),
        this.range(this.box.min.z - 300, this.box.max.z + 300),
      );
      const r = this.range(12, 52);
      if (this.apart(p) > r * 1.5 + 22) at.push({ p, s: new THREE.Vector3(r, r * this.range(0.7, 1.1), r) });
    }
    this.scatter(isle, paint, at);
    // Water falling off the edges, into nothing.
    const falls = new THREE.Mesh(
      mergeGeometries(
        at
          .filter((_, i) => i % 3 === 0)
          .map(({ p, s }, i) =>
            new THREE.PlaneGeometry(s.x * 0.28, 70)
              .translate(0, -33, s.x * 0.96)
              .rotateY(i * 2.1)
              .translate(p.x, p.y, p.z),
          ),
      )!,
      new THREE.ShaderMaterial({
        uniforms: { map: { value: wavesMap() }, time: { value: 0 } },
        vertexShader:
          'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform sampler2D map; uniform float time; varying vec2 u; void main(){
          float a=texture2D(map,vec2(u.x*.4,u.y*.5+time*.35)).r; float e=smoothstep(0.,.25,u.x)*smoothstep(1.,.75,u.x);
          gl_FragColor=vec4(.86,.95,1.,smoothstep(.3,.7,a)*e*u.y*.8); }`,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    falls.frustumCulled = false;
    this.group.add(falls);
    this.moves.push((t) => ((falls.material as THREE.ShaderMaterial).uniforms.time.value = t));
    this.balloons(14, this.low - 20, this.high + 60);
  }

  /** Hot-air balloons, drifting up and down well clear of the road. */
  private balloons(count: number, from: number, to: number) {
    const stripes = ['#e8503a', '#f6c244', '#3aa7c9', '#f4f1ea', '#8a5fe0'];
    const paint = this.painted({ side: THREE.DoubleSide });
    for (let i = 0, tries = 0; i < count && tries < 400; tries++) {
      const p = new THREE.Vector3(
        this.range(this.box.min.x - 120, this.box.max.x + 120),
        this.range(from, to),
        this.range(this.box.min.z - 120, this.box.max.z + 120),
      );
      if (this.apart(p) < 48) continue;
      const wedge = (k: number) =>
        part(
          new THREE.SphereGeometry(9, 3, 10, (k * Math.PI) / 4, Math.PI / 4).scale(1, 1.15, 1),
          stripes[(k % 2 ? i : i + 2) % stripes.length],
        );
      const b = new THREE.Mesh(
        model(
          ...[0, 1, 2, 3, 4, 5, 6, 7].map(wedge),
          part(new THREE.BoxGeometry(2.6, 2.2, 2.6).translate(0, -15, 0), '#8a5a35'),
          part(new THREE.CylinderGeometry(3.4, 1.4, 4, 8, 1, true).translate(0, -11.4, 0), '#d8cbb5'),
        ),
        paint,
      );
      b.position.copy(p);
      this.group.add(b);
      const k = i++;
      this.moves.push((t) => {
        b.position.y = p.y + Math.sin(t * 0.25 + k) * 7;
        b.rotation.y = t * 0.06 + k;
      });
    }
  }

  private station() {
    // The Earth fills half the view one way, its edge just over the horizon.
    const earth = planet('earth', 1050, this.sun, '#6fb4ff');
    this.group.add(earth);
    this.turn(earth, 'y', 0.004);
    this.moves.push((_, eye) => earth.position.set(eye.x * 0.86 + 420, this.low - 930, eye.z * 0.86 - 1180));
    this.asteroids(this.many(70), 4, 15);
    // Modules and solar wings of a station the road runs round.
    const wing = (x: number) => [
      part(new THREE.BoxGeometry(34, 0.5, 13).translate(x, 0, 9), '#2b4f9c'),
      part(new THREE.BoxGeometry(34, 0.5, 13).translate(x, 0, -9), '#2b4f9c'),
      part(new THREE.BoxGeometry(38, 1, 1).translate(x, 0, 0), '#c9ced2'),
    ];
    const module = model(
      part(new THREE.CylinderGeometry(6, 6, 34, 14).rotateX(Math.PI / 2), '#dfe3e6'),
      part(new THREE.CylinderGeometry(6.4, 6.4, 3, 14).rotateX(Math.PI / 2).translate(0, 0, 9), '#e0a13a'),
      part(new THREE.SphereGeometry(6, 12, 8).translate(0, 0, 17), '#b9c0c6'),
      ...wing(27),
      ...wing(-27),
    );
    const paint = this.painted({ roughness: 0.4, metalness: 0.5 });
    for (let i = 0, tries = 0; i < 13 && tries < 500; tries++) {
      const p = new THREE.Vector3(
        this.range(this.box.min.x - 60, this.box.max.x + 60),
        this.range(this.low - 70, this.high + 80),
        this.range(this.box.min.z - 60, this.box.max.z + 60),
      );
      if (this.apart(p) < 74) continue;
      const m = new THREE.Mesh(module, paint);
      m.position.copy(p);
      m.rotation.set(this.range(-0.4, 0.4), this.rnd() * 6, this.range(-0.5, 0.5));
      this.turn(m, 'z', i % 2 ? 0.05 : -0.04, this.rnd() * 6);
      this.group.add(m);
      i++;
    }
    // The hub: a turning wheel with lit windows.
    const c = this.hollow();
    const hub = new THREE.Group();
    hub.add(
      new THREE.Mesh(
        model(
          part(new THREE.TorusGeometry(58, 7, 10, 44), '#cfd5da'),
          part(new THREE.CylinderGeometry(12, 12, 50, 18).rotateX(Math.PI / 2), '#e4e7e9'),
          ...[0, 1, 2, 3].map((k) =>
            part(new THREE.BoxGeometry(5, 106, 5).rotateZ((k * Math.PI) / 4), '#aab2b9'),
          ),
        ),
        paint,
      ),
      new THREE.Mesh(new THREE.TorusGeometry(58, 7.15, 4, 88).scale(1, 1, 0.16), light('#9fdcff', 1.6)),
    );
    hub.position.copy(c.p);
    hub.scale.setScalar(Math.min(1.5, (c.room - 20) / 70));
    hub.rotation.x = 0.5;
    this.turn(hub, 'z', 0.12);
    this.group.add(hub);
  }
  /** The emptiest place inside the course, for a landmark to stand. */
  private hollow(y = (this.low + this.high) / 2) {
    let best = { p: new THREE.Vector3(), room: 0 };
    for (let i = 0; i < 160; i++) {
      const x = this.range(this.box.min.x, this.box.max.x);
      const z = this.range(this.box.min.z, this.box.max.z);
      const room = this.beside(x, z);
      if (room > best.room && room < 260) best = { p: new THREE.Vector3(x, y, z), room };
    }
    return best;
  }

  /** Boulders that tumble past each other. Each turn is a whole layer turning, so they cost nothing to move. */
  private asteroids(count: number, from: number, to: number, ring?: THREE.Vector3) {
    const mat = this.solid({ color: 0x8d8379, roughness: 0.95, metalness: 0 });
    const shapes = [this.rock(1, 0.55), this.rock(1, 0.7, 0.7)];
    for (const g of shapes) {
      const at = [];
      for (let i = 0; i < count * 8 && at.length < count / 2; i++) {
        const p = new THREE.Vector3(
          this.range(this.box.min.x - 250, this.box.max.x + 250),
          this.range(this.low - 110, this.high + 130),
          this.range(this.box.min.z - 250, this.box.max.z + 250),
        );
        if (ring) {
          const a = this.rnd() * 7;
          p.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(this.range(300, 380)).add(ring);
          p.y += this.range(-45, 45);
        }
        const r = this.range(from, to);
        if (this.apart(p) < r + 24) continue;
        at.push({
          p,
          s: new THREE.Vector3(r, r * this.range(0.7, 1), r * this.range(0.8, 1.2)),
          q: new THREE.Quaternion().random(),
          c: new THREE.Color().setScalar(this.range(0.6, 1.15)),
        });
      }
      this.scatter(g, mat, at);
    }
    // A few close ones that visibly tumble.
    for (let i = 0, tries = 0; i < 10 && tries < 300; tries++) {
      const f = this.route[Math.floor(this.rnd() * this.route.length)];
      const p = f.p
        .clone()
        .addScaledVector(f.r, this.range(30, 60) * (this.rnd() > 0.5 ? 1 : -1))
        .addScaledVector(f.u, this.range(-16, 34));
      if (this.apart(p) < 26) continue;
      const m = new THREE.Mesh(shapes[i % 2], mat);
      m.position.copy(p);
      m.scale.setScalar(this.range(4, 9));
      this.turn(m, 'x', this.range(0.2, 0.6), i);
      this.turn(m, 'z', this.range(0.1, 0.4), i);
      this.group.add(m);
      i++;
    }
  }

  private solar() {
    // The sun hangs in the middle of the course and the planets stand round it in their true order.
    const c = this.hollow();
    const size = Math.min(110, c.room - 45);
    const star = new THREE.Mesh(
      new THREE.SphereGeometry(size, 40, 28),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: wavesMap() }, time: { value: 0 } },
        vertexShader: `varying vec3 n,at; varying vec2 u; void main(){ u=uv; n=normalize(mat3(modelMatrix)*normal);
          vec4 w=modelMatrix*vec4(position,1.); at=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
        fragmentShader: `uniform sampler2D map; uniform float time; varying vec3 n,at; varying vec2 u; void main(){
          float a=texture2D(map,u*vec2(4.,2.)+time*.011).r, b=texture2D(map,u*vec2(8.,4.)-time*.017).r;
          float e=max(0.,dot(normalize(n),normalize(cameraPosition-at)));
          gl_FragColor=vec4(mix(vec3(3.,.7,.08),vec3(5.,3.4,1.3),smoothstep(.3,.75,a*.5+b*.5)*(.4+e)),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    star.position.copy(c.p);
    this.group.add(star);
    this.moves.push((t) => ((star.material as THREE.ShaderMaterial).uniforms.time.value = t));
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softDot(),
        color: new THREE.Color(1, 0.55, 0.2),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.copy(c.p);
    halo.scale.setScalar(size * 5.5);
    this.moves.push((t) => halo.scale.setScalar(size * (5.4 + Math.sin(t * 1.3) * 0.2)));
    this.group.add(halo);

    const { main, length } = this.track;
    PLANETS.forEach((d, i) => {
      const s = ((i + 0.55) / PLANETS.length) * length;
      const f = main.find((m) => m.s >= s) ?? main[0];
      const out = f.p.clone().sub(c.p).setY(0).normalize();
      const p = new THREE.Vector3();
      // Step outward until the road is clear, so that each one looms as it goes by.
      let gap = d.r + 45;
      do
        p.copy(f.p)
          .addScaledVector(out, (gap += 12))
          .setY(f.p.y + ((i % 3) - 1) * d.r * 0.45);
      while (this.apart(p) < d.r + 42 && gap < 1100);
      const rim = { earth: '#6fb4ff', venus: '#ffe0a0', neptune: '#5f8cff', uranus: '#b0fff4' }[d.kind];
      const m = planet(d.kind, d.r, null, rim ?? '#5a4a40');
      (m.material as THREE.ShaderMaterial).uniforms.sun.value.copy(c.p);
      m.position.copy(p);
      this.turn(m, 'y', d.spin);
      this.group.add(m);
      if (d.rings) {
        const g = new THREE.RingGeometry(d.r * 1.3, d.r * 2.15, 90, 1);
        const pos = g.attributes.position;
        const uv = g.attributes.uv;
        for (let k = 0; k < pos.count; k++)
          uv.setXY(k, (Math.hypot(pos.getX(k), pos.getY(k)) / d.r - 1.3) / 0.85, 0.5);
        const rings = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({
            map: planetMap('rings'),
            transparent: true,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        rings.position.copy(p);
        rings.rotation.set(-1.25, 0.25, 0);
        this.group.add(rings);
      }
      if (d.kind !== 'earth') return;
      const moon = planet('mercury', 20, null, '#3a3a40');
      (moon.material as THREE.ShaderMaterial).uniforms.sun.value.copy(c.p);
      this.group.add(moon);
      this.moves.push((t) =>
        moon.position.set(p.x + Math.cos(t * 0.1) * 130, p.y + 24, p.z + Math.sin(t * 0.1) * 130),
      );
    });
    this.asteroids(this.many(90), 3, 11);
    this.comet(c.p);
  }
  private comet(round: THREE.Vector3) {
    const head = new THREE.Mesh(new THREE.SphereGeometry(7, 12, 8), light('#d8f3ff', 3));
    const tail = new THREE.Mesh(
      new THREE.ConeGeometry(8, 190, 12, 1, true).translate(0, 95, 0).rotateX(Math.PI / 2),
      new THREE.ShaderMaterial({
        vertexShader:
          'varying float k; void main(){ k=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'varying float k; void main(){ gl_FragColor=vec4(.45,.8,1.,(1.-k)*(1.-k)*.5); }',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    head.add(tail);
    this.group.add(head);
    const r = Math.max(this.box.max.x - this.box.min.x, this.box.max.z - this.box.min.z) * 0.55;
    this.moves.push((t) => {
      const a = t * 0.045;
      head.position.set(
        round.x + Math.cos(a) * r,
        this.high + 130 + Math.sin(a * 2) * 50,
        round.z + Math.sin(a) * r,
      );
      head.rotation.y = -a + Math.PI;
    });
  }

  private volcano() {
    const y = this.low - 24;
    this.ground(flowing('lava', this.theme, this.sun, '#0d0808', '#2b1a17', '#ff4a0c'), y, 1.3);
    const cone = () => {
      const pts = [
        [1, 0],
        [0.72, 0.22],
        [0.5, 0.52],
        [0.34, 0.86],
        [0.28, 1],
        [0.2, 0.9],
      ].map(([x, h]) => new THREE.Vector2(x, h));
      const g = new THREE.LatheGeometry(pts, 16);
      return part(g, '#3a2521');
    };
    const big = this.hollow(y);
    const mains = [{ x: big.p.x, z: big.p.z, r: Math.max(60, big.room - 24) }];
    for (const [x, z] of this.spots(6, 190, 480)) mains.push({ x, z, r: this.range(130, 180) });
    const mouths: THREE.Vector3[] = [];
    this.scatter(
      cone(),
      this.painted({ side: THREE.DoubleSide }),
      mains.map(({ x, z, r }) => {
        const h = Math.min(260, r * 1.15);
        mouths.push(new THREE.Vector3(x, y + h * 0.93, z));
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, h, r) };
      }),
    );
    const pools = new THREE.Mesh(
      mergeGeometries(
        mains.map(({ r }, i) =>
          new THREE.CircleGeometry(r * 0.23, 14)
            .rotateX(-Math.PI / 2)
            .translate(mouths[i].x, mouths[i].y, mouths[i].z),
        ),
      )!,
      light('#ff5a14', 4),
    );
    this.group.add(pools);
    this.moves.push((t) =>
      (pools.material as THREE.MeshBasicMaterial).color.setRGB(4 + Math.sin(t * 2.1), 1.1, 0.16),
    );
    const sparks = new Fountain(mouths, {
      each: 130,
      colour: '#ff7a24',
      size: 5,
      speed: 78,
      spread: 0.32,
      life: 4.6,
      fall: 15,
    });
    const smoke = new Fountain(mouths, {
      each: 34,
      colour: '#1c1517',
      size: 105,
      speed: 20,
      spread: 0.3,
      life: 17,
      fall: -0.3,
      smoke: true,
    });
    // Small vents that spit beside the road.
    const vents = new Fountain(
      this.spots(this.many(26), 24, 40).map(([x, z]) => new THREE.Vector3(x, y, z)),
      { each: 34, colour: '#ffa040', size: 2.6, speed: 32, spread: 0.3, life: 2.6, fall: 12 },
    );
    this.group.add(sparks.mesh, smoke.mesh, vents.mesh);
    this.moves.push((t) => {
      for (const f of [sparks, smoke, vents]) f.update(t);
    });
    this.scatter(
      this.rock(1, 0.7, 1.5),
      this.solid({ color: 0x3a2a28, roughness: 0.95, metalness: 0 }),
      this.spots(this.many(150), 26).map(([x, z]) => {
        const r = this.range(5, 24);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r * this.range(0.8, 2), r) };
      }),
    );
  }

  private park() {
    const y = this.low - 26;
    this.ground(flowing('dune', this.theme, this.sun, '#1d4a35', '#3c7a4a'), y, 0);
    // Columns carry the road, painted in turn.
    const tones = ['#f5f2ea', '#ff4f6d', '#ffd23e', '#35c3e8'].map((c) => new THREE.Color(c));
    const legs: { p: THREE.Vector3; s: THREE.Vector3; c: THREE.Color }[] = [];
    this.track.main.forEach((f, i) => {
      if (i % 9 || f.gap || Math.abs(f.u.y) < 0.35) return;
      for (const side of [-1, 1]) {
        const top = f.p
          .clone()
          .addScaledVector(f.r, side * 10)
          .addScaledVector(f.u, -1.6);
        // Not through another stretch of road on the way down.
        const blocked = this.route.some(
          (o) => o.p.y < top.y - 6 && Math.hypot(o.p.x - top.x, o.p.z - top.z) < 13,
        );
        if (blocked || top.y - y < 3) continue;
        legs.push({
          p: new THREE.Vector3(top.x, (top.y + y) / 2, top.z),
          s: new THREE.Vector3(1, top.y - y, 1),
          c: tones[Math.floor(i / 9) % 4],
        });
      }
    });
    this.scatter(new THREE.CylinderGeometry(0.7, 0.9, 1, 7), this.solid({ roughness: 0.5 }), legs);
    const tent = model(
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) =>
        part(
          new THREE.ConeGeometry(1, 0.7, 2, 1, true, (k * Math.PI) / 4, Math.PI / 4).translate(0, 0.85, 0),
          k % 2 ? '#f7f2e6' : '#e83e57',
        ),
      ),
      part(new THREE.CylinderGeometry(0.92, 0.92, 0.5, 8).translate(0, 0.25, 0), '#f7e3c0'),
    );
    this.scatter(
      tent,
      this.painted({ side: THREE.DoubleSide }),
      this.spots(this.many(64), 30, 150).map(([x, z]) => {
        const r = this.range(9, 20);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r, r) };
      }),
    );
    const bulbs = ['#ff5a7a', '#ffd23e', '#5ad1ff', '#8dff7a'];
    this.spots(7, 78, 130).forEach(([x, z], i) => this.wheel(x, y, z, this.range(36, 54), bulbs[i % 4], i));
    // Strings of lamps along the paths.
    const lamps = this.spots(this.many(320), 20, 160).map(([x, z], i) => ({
      p: new THREE.Vector3(x, y + this.range(5, 12), z),
      s: new THREE.Vector3(1, 1, 1),
      c: new THREE.Color(bulbs[i % 4]).multiplyScalar(2.4),
    }));
    this.scatter(new THREE.IcosahedronGeometry(0.8, 0), new THREE.MeshBasicMaterial(), lamps);
    this.balloons(12, y + 60, this.high + 60);
    const shells = new Fountain(
      this.spots(12, 90, 260).map(([x, z]) => new THREE.Vector3(x, this.high + this.range(40, 130), z)),
      { each: 110, colour: '#ffffff', size: 5, speed: 46, spread: 1, life: 3.2, fall: 3, burst: true },
    );
    this.group.add(shells.mesh);
    this.moves.push((t) => shells.update(t));
  }
  private wheel(x: number, y: number, z: number, r: number, colour: string, i: number) {
    const spin = new THREE.Group();
    const spokes = [];
    for (let k = 0; k < 8; k++)
      spokes.push(new THREE.BoxGeometry(0.7, r * 2, 0.7).rotateZ((k * Math.PI) / 8));
    const steel = this.solid({ color: 0xf0ede6, roughness: 0.5, metalness: 0.2 });
    spin.add(
      new THREE.Mesh(mergeGeometries(spokes)!, steel),
      new THREE.Mesh(new THREE.TorusGeometry(r, 0.9, 5, 40), light(colour, 2)),
      new THREE.Mesh(new THREE.TorusGeometry(r * 0.72, 0.4, 4, 40), light('#fff2cf', 1.6)),
    );
    const cabins = Array.from({ length: 16 }, (_, k) => {
      const a = (k * Math.PI) / 8;
      return part(
        new THREE.SphereGeometry(2.4, 7, 5).translate(Math.cos(a) * r, Math.sin(a) * r, 0),
        ['#ff4f6d', '#ffd23e', '#35c3e8', '#8a5fe0'][k % 4],
      );
    });
    spin.add(new THREE.Mesh(model(...cabins), this.painted()));
    spin.position.set(0, r + 6, 0);
    this.turn(spin, 'z', i % 2 ? 0.22 : -0.18);
    const frame = new THREE.Group();
    const leg = (a: number, dz: number) =>
      new THREE.BoxGeometry(1.6, r + 14, 1.6).translate(0, (r + 6) / 2, dz).rotateZ(a);
    frame.add(
      spin,
      new THREE.Mesh(
        mergeGeometries([leg(0.28, 4), leg(-0.28, 4), leg(0.28, -4), leg(-0.28, -4)])!.translate(0, 0, 0),
        steel,
      ),
    );
    frame.position.set(x, y, z);
    frame.rotation.y = this.rnd() * 3;
    this.group.add(frame);
  }

  private storm() {
    const y = this.low - 20;
    this.ground(flowing('water', this.theme, this.sun, '#16272f', '#3f5d66'), y, 2.6);
    // Wind turbines, working hard.
    const tower = this.solid({ color: 0xc9d1d4, roughness: 0.6, metalness: 0.2 });
    const post = new THREE.CylinderGeometry(1.3, 2.6, 110, 8).translate(0, 55, 0);
    const spots = this.spots(this.many(34), 62, 260);
    this.scatter(
      post,
      tower,
      spots.map(([x, z]) => ({
        p: new THREE.Vector3(x, y, z),
        s: new THREE.Vector3(1, 1, 1),
        q: new THREE.Quaternion(),
      })),
    );
    const blade = mergeGeometries(
      [0, 1, 2].map((k) =>
        new THREE.BoxGeometry(2.4, 46, 0.5).translate(0, 24, 0).rotateZ((k * Math.PI * 2) / 3),
      ),
    )!;
    for (const [x, z] of spots) {
      const b = new THREE.Mesh(blade, tower);
      b.position.set(x, y + 110, z + 3);
      this.turn(b, 'z', this.range(1.2, 1.9), this.rnd() * 6);
      this.group.add(b);
    }
    // Rigs with a flare at the top.
    const rig = model(
      ...[-1, 1].flatMap((a) =>
        [-1, 1].map((b) =>
          part(new THREE.CylinderGeometry(2, 2.6, 40, 7).translate(a * 15, 10, b * 15), '#b5502f'),
        ),
      ),
      part(new THREE.BoxGeometry(44, 6, 44).translate(0, 32, 0), '#55636b'),
      part(new THREE.BoxGeometry(18, 13, 16).translate(-9, 41, 7), '#c8b04a'),
      part(new THREE.CylinderGeometry(1, 5, 46, 4).translate(10, 58, -8), '#b5502f'),
    );
    const rigs = this.spots(9, 72, 200);
    this.scatter(
      rig,
      this.painted(),
      rigs.map(([x, z]) => ({
        p: new THREE.Vector3(x, y, z),
        s: new THREE.Vector3(1, 1, 1),
        q: new THREE.Quaternion(),
      })),
    );
    const flares = new Fountain(
      rigs.map(([x, z]) => new THREE.Vector3(x + 10, y + 82, z - 8)),
      { each: 30, colour: '#ff9a3c', size: 9, speed: 15, spread: 0.3, life: 1.1, fall: 0 },
    );
    this.group.add(flares.mesh);
    this.moves.push((t) => flares.update(t));
    this.lightning();
  }
  /** Forked bolts a long way off. They fade rather than flicker, which is easier on the eyes. */
  private lightning() {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    const bolts = [0, 1, 2].map(() => {
      const pos: number[] = [];
      const fork = (x: number, h: number, w: number, stop: number) => {
        while (h > stop) {
          const [nx, nh] = [x + this.range(-26, 26), h - this.range(22, 46)];
          pos.push(x - w, h, 0, x + w, h, 0, nx + w, nh, 0, x - w, h, 0, nx + w, nh, 0, nx - w, nh, 0);
          if (w > 1.5 && this.rnd() > 0.72) fork(nx, nh, w * 0.5, nh - 130);
          [x, h] = [nx, nh];
        }
      };
      fork(0, 560, 2.4, -60);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = new THREE.Mesh(g, mat.clone());
      m.renderOrder = 16;
      m.visible = false;
      this.group.add(m);
      return m;
    });
    this.moves.push((t, eye) =>
      bolts.forEach((b, i) => {
        const beat = t / 5.3 + i * 0.41;
        const age = (beat - Math.floor(beat)) * 5.3;
        b.visible = age < 0.7;
        if (!b.visible) return;
        const a = Math.floor(beat) * 2.4 + i * 2;
        b.position.set(eye.x + Math.cos(a) * 820, this.low, eye.z + Math.sin(a) * 820);
        b.rotation.y = -a + Math.PI / 2;
        (b.material as THREE.MeshBasicMaterial).color.setRGB(2.4, 2.8, 3.6);
        (b.material as THREE.MeshBasicMaterial).opacity = (1 - age / 0.7) ** 1.5;
      }),
    );
  }

  private neon() {
    const y = this.low - 18;
    this.ground(flowing('grid', this.theme, this.sun, '#07030f', '#ff2fd0', '#30e0ff'), y);
    const edges = ['#ff3df2', '#35e6ff', '#8a5cff', '#ffe14d'];
    const shapes: [THREE.BufferGeometry, number][] = [
      [new THREE.ConeGeometry(1, 1.3, 4).translate(0, 0.65, 0), 34],
      [new THREE.BoxGeometry(1, 3.4, 1).translate(0, 1.7, 0), 46],
      [new THREE.CylinderGeometry(0.7, 0.7, 2.4, 6).translate(0, 1.2, 0), 26],
    ];
    const dark = this.solid({ color: 0x120a24, roughness: 0.35, metalness: 0.6 });
    for (const [g, n] of shapes) {
      const at = this.spots(this.many(n), 52).map(([x, z]) => {
        const r = this.range(15, 32);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r * this.range(0.8, 1.8), r) };
      });
      this.scatter(g, dark, at);
      // Every edge is a thin lit bar, drawn in one go.
      const e = new THREE.EdgesGeometry(g).attributes.position;
      const pos: number[] = [];
      const col: number[] = [];
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const a = new THREE.Vector3();
      at.forEach(({ p, s }, i) => {
        m.compose(p, q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.4), s);
        const k = new THREE.Color(edges[i % 4]).multiplyScalar(2.2);
        for (let v = 0; v < e.count; v++) {
          a.fromBufferAttribute(e, v).applyMatrix4(m);
          pos.push(a.x, a.y, a.z);
          col.push(k.r, k.g, k.b);
        }
      });
      const lines = new THREE.BufferGeometry();
      lines.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      lines.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const mesh = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ vertexColors: true }));
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    // A setting sun cut into bars.
    const sun = new THREE.Mesh(
      new THREE.CircleGeometry(430, 48),
      new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 } },
        vertexShader:
          'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform float time; varying vec2 u; void main(){
          if(u.y<.55&&fract(u.y*17.+time*.06)<(.55-u.y)*1.5) discard;
          gl_FragColor=vec4(mix(vec3(2.4,.12,1.1),vec3(2.6,1.7,.25),smoothstep(.15,.95,u.y)),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
        side: THREE.DoubleSide,
      }),
    );
    sun.renderOrder = 9;
    this.group.add(sun);
    this.moves.push((t, eye) => {
      sun.position
        .copy(this.sun)
        .setY(0)
        .setLength(1900)
        .add(eye)
        .setY(y + 250);
      sun.lookAt(eye.x, y + 250, eye.z);
      (sun.material as THREE.ShaderMaterial).uniforms.time.value = t;
    });
  }

  private canyon() {
    const y = this.low - 30;
    this.ground(flowing('dune', this.theme, this.sun, '#8f4526', '#e08a50'), y, 0);
    const bands = ['#b5552f', '#d97b47', '#a84a2a', '#e39a63', '#bb5b33'];
    const mesa = (wob: number) => {
      const parts = bands.map((c, i) =>
        part(
          new THREE.CylinderGeometry(
            0.9 - i * 0.07 + (i % 2) * wob,
            0.98 - i * 0.07 + (i % 2) * wob,
            0.22,
            9,
          ).translate(0, 0.11 + i * 0.22, 0),
          c,
        ),
      );
      return model(
        ...parts,
        part(new THREE.CylinderGeometry(0.95, 1.5, 0.12, 9).translate(0, 0.02, 0), '#c46a3d'),
      );
    };
    for (const [n, wob] of [
      [34, 0.06],
      [34, -0.05],
    ])
      this.scatter(
        mesa(wob),
        this.painted(),
        this.spots(this.many(n), 74).map(([x, z]) => {
          const r = this.range(22, 46);
          return {
            p: new THREE.Vector3(x, y, z),
            s: new THREE.Vector3(r, this.range(45, 150), r * this.range(0.8, 1.4)),
          };
        }),
      );
    // Needles of rock close to the road.
    this.scatter(
      part(this.rock(1, 0.5), '#c0633a'),
      this.painted(),
      this.spots(this.many(120), 25, 90).map(([x, z]) => {
        const r = this.range(4, 9);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r * this.range(2, 6), r) };
      }),
    );
    // Arches standing over the road.
    const arch = part(new THREE.TorusGeometry(38, 7, 6, 14, Math.PI).scale(1, 1.15, 1), '#cf7443');
    const stone = this.painted();
    for (let i = 1; i < 7; i++) {
      const f = this.track.main[Math.floor((i / 7) * this.track.main.length)];
      if (f.u.y < 0.9 || f.gap || this.route.filter((o) => o.p.distanceTo(f.p) < 70).length > 20) continue;
      const a = new THREE.Mesh(arch, stone);
      a.position.copy(f.p).setY(f.p.y - 14);
      a.lookAt(a.position.clone().add(f.f.clone().setY(0)));
      this.group.add(a);
    }
    const cactus = model(
      part(new THREE.CylinderGeometry(0.7, 0.8, 8, 7).translate(0, 4, 0), '#4f7f45'),
      part(new THREE.BoxGeometry(3, 0.9, 0.9).translate(1.6, 4, 0), '#4f7f45'),
      part(new THREE.CylinderGeometry(0.45, 0.45, 3, 6).translate(2.9, 5.4, 0), '#4f7f45'),
      part(new THREE.BoxGeometry(2.6, 0.9, 0.9).translate(-1.4, 2.9, 0), '#4f7f45'),
      part(new THREE.CylinderGeometry(0.45, 0.45, 2.4, 6).translate(-2.5, 4, 0), '#4f7f45'),
    );
    this.scatter(
      cactus,
      this.painted(),
      this.spots(this.many(130), 18, 60).map(([x, z]) => ({
        p: new THREE.Vector3(x, y, z),
        s: new THREE.Vector3().setScalar(this.range(0.8, 1.9)),
      })),
    );
  }

  private ice() {
    const y = this.low - 34;
    this.ground(flowing('dune', this.theme, this.sun, '#4d6a8c', '#cfe2f2'), y, 0);
    this.peaks(y, 46, '#56697f', '#eef6ff', [60, 130]);
    const spike = model(
      part(new THREE.ConeGeometry(0.3, 2, 5).translate(0, 1, 0), '#9fe3ff'),
      part(new THREE.ConeGeometry(0.2, 1.3, 5).rotateZ(-0.4).translate(0.35, 0.6, 0.1), '#c6f1ff'),
      part(new THREE.ConeGeometry(0.2, 1.1, 5).rotateZ(0.45).translate(-0.35, 0.5, -0.1), '#7fcdf2'),
    );
    this.scatter(
      spike,
      this.painted({ roughness: 0.15, metalness: 0.1 }),
      this.spots(this.many(140), 24).map(([x, z]) => {
        const r = this.range(7, 22);
        return { p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(r, r * 1.2, r) };
      }),
    );
    const pine = model(
      part(new THREE.ConeGeometry(3, 5, 7).translate(0, 4, 0), '#2f5a55'),
      part(new THREE.ConeGeometry(2.3, 4, 7).translate(0, 6.6, 0), '#e6f1f7'),
      part(new THREE.ConeGeometry(1.5, 3, 7).translate(0, 8.8, 0), '#2f5a55'),
    );
    this.scatter(
      pine,
      this.painted(),
      this.spots(this.many(240), 20, 160).map(([x, z]) => ({
        p: new THREE.Vector3(x, y, z),
        s: new THREE.Vector3().setScalar(this.range(1, 2.4)),
      })),
    );
    this.curtains();
  }
  /** Northern lights: folds of light that sway and run. */
  private curtains() {
    const time = { value: 0 };
    const g = mergeGeometries(
      [0, 1, 2].map((i) => {
        const p = new THREE.PlaneGeometry(2600, 420, 90, 1);
        p.setAttribute(
          'k',
          new THREE.Float32BufferAttribute(new Float32Array(p.attributes.position.count).fill(i), 1),
        );
        return p.translate(0, 620 + i * 90, -900 - i * 260).rotateY(i * 1.15 - 0.6);
      }),
    )!;
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { time, map: { value: wavesMap() } },
        vertexShader: `attribute float k; uniform float time; varying vec2 u; varying float which;
          void main(){ u=uv; which=k; vec3 p=position; float a=uv.x*18.+k*2.+time*.16;
            p.x+=sin(a)*46.; p.z+=cos(a*.7)*90.; p.y+=sin(a*.5)*36.;
            gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
        fragmentShader: `uniform sampler2D map; uniform float time; varying vec2 u; varying float which; void main(){
          float ray=texture2D(map,vec2(u.x*5.+which*.3+time*.012,.2+time*.004)).r;
          float fold=texture2D(map,vec2(u.x*1.3-time*.006,.7+which*.21)).r;
          float a=(.25+.75*smoothstep(.2,.9,ray))*smoothstep(.25,.7,fold)*smoothstep(0.,.3,u.y)*pow(1.-u.y,1.3)*smoothstep(0.,.25,u.x)*smoothstep(1.,.75,u.x);
          vec3 c=mix(vec3(.12,1.3,.62),vec3(.75,.25,1.2),smoothstep(.15,.8,u.y+which*.12));
          gl_FragColor=vec4(c*a*.9,a); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    m.renderOrder = 14;
    m.frustumCulled = false;
    this.group.add(m);
    this.moves.push((t, eye) => {
      time.value = t;
      m.position.copy(eye);
    });
  }

  private cavern() {
    const y = this.low - 30;
    const roof = this.high + 42;
    this.ground(flowing('water', this.theme, this.sun, '#0a1230', '#23306e'), y, 0.5);
    // The same rock overhead as on the walls of the pool.
    const stone = this.solid({ color: 0x3c3557, roughness: 0.95, metalness: 0 });
    const spire = this.rock(1, 0.6);
    const hang = this.spots(this.many(190), 20, 260).map(([x, z]) => {
      const r = this.range(9, 30);
      return { p: new THREE.Vector3(x, roof + 12, z), s: new THREE.Vector3(r, this.range(20, 85), r) };
    });
    const stand = this.spots(this.many(150), 30, 260).map(([x, z]) => {
      const r = this.range(8, 24);
      return { p: new THREE.Vector3(x, y - 4, z), s: new THREE.Vector3(r, this.range(12, 64), r) };
    });
    // Pillars from floor to roof, well away from the road.
    const pillars = this.spots(this.many(46), 52, 300).map(([x, z]) => {
      const r = this.range(14, 30);
      return { p: new THREE.Vector3(x, (y + roof) / 2, z), s: new THREE.Vector3(r, (roof - y) * 0.7, r) };
    });
    this.scatter(spire, stone, [...hang, ...stand, ...pillars]);
    const lid = new THREE.Mesh(
      new THREE.PlaneGeometry(3800, 3800).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x0c0a1c }),
    );
    lid.position.y = roof + 10;
    lid.renderOrder = 8;
    this.group.add(lid);
    this.moves.push((_, eye) => lid.position.set(eye.x, roof + 10, eye.z));
    const shard = mergeGeometries(
      [
        [0, 0, 1],
        [0.5, 0.35, 0.7],
        [-0.5, -0.3, 0.8],
        [0.2, -0.6, 0.55],
        [-0.3, 0.55, 0.6],
      ].map(([x, z, h]) =>
        new THREE.ConeGeometry(0.26, h * 2.4, 5)
          .translate(0, h, 0)
          .rotateZ(-x * 0.7)
          .rotateX(z * 0.7)
          .translate(x * 0.5, 0, z * 0.5),
      ),
    )!;
    const tones = ['#7a5cff', '#36e0ff', '#ff5ad0', '#62ffb8'];
    const mats = tones.map((c) => light(c, 1.5));
    mats.forEach((m, i) => {
      const at = this.spots(this.many(46), 23, 140).map(([x, z], k) => {
        const r = this.range(6, 19);
        const up = k % 3 === 0;
        return {
          p: new THREE.Vector3(x, up ? roof + 4 : y - 2, z),
          s: new THREE.Vector3(r, up ? -r * 1.3 : r * 1.3, r),
        };
      });
      m.side = THREE.DoubleSide;
      this.scatter(shard, m, at);
      const base = m.color.clone();
      this.moves.push((t) => m.color.copy(base).multiplyScalar(0.8 + 0.35 * Math.sin(t * 1.1 + i * 1.6)));
    });
  }
}
