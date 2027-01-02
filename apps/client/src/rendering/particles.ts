import * as THREE from 'three';
import type { Falling } from './palette';

const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
const PASTE = `
    #include <tonemapping_fragment>
    #include <colorspace_fragment>`;

/** A flat square drawn many times over, each copy with its own numbers. */
function many(count: number, lists: Record<string, THREE.InstancedBufferAttribute>) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, a] of Object.entries(lists)) g.setAttribute(k, a);
  g.instanceCount = count;
  return g;
}

export interface Spray {
  at: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Random speed added in every direction, m/s. */
  spread: number;
  colour: number;
  life: number;
  /** Size in metres at birth and at death. */
  size: [number, number];
  /** 1 glows like fire, 0 covers like smoke. */
  glow: number;
  /** How strongly air slows it, 1/s. */
  drag: number;
  /** Seconds of travel drawn as a streak. */
  streak?: number;
  opacity?: number;
}

const dir = new THREE.Vector3();
const tint = new THREE.Color();

/**
 * Every loose particle in the game, in one draw call. A particle is written once, when it is born, and the
 * graphics card works out the rest of its life from the clock. Sparks and smoke share the draw because alpha
 * is premultiplied: glowing ones simply cover nothing.
 */
export class Particles {
  readonly mesh: THREE.Mesh;
  private next = 0;
  private time = 0;
  private alive = 0;
  private lists: THREE.InstancedBufferAttribute[];
  private clock = { value: 0 };

  constructor(private max: number) {
    const list = () =>
      new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(
        THREE.DynamicDrawUsage,
      ) as THREE.InstancedBufferAttribute;
    this.lists = [list(), list(), list(), list()];
    (this.lists[1].array as Float32Array).fill(0);
    const [born, going, look, form] = this.lists;
    this.mesh = new THREE.Mesh(
      many(max, { born, going, look, form }),
      new THREE.ShaderMaterial({
        uniforms: { clock: this.clock },
        vertexShader: `attribute vec4 born, going, look, form; uniform float clock;
          varying vec2 u; varying vec4 c; varying float glow;
          void main(){
            float t=clock-born.w, k=t/max(going.w,.001);
            if(going.w<=0.||t<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
            float slow=exp(-form.z*t);
            vec4 p=viewMatrix*vec4(born.xyz+going.xyz*(1.-slow)/form.z,1.);
            vec3 v=mat3(viewMatrix)*going.xyz*slow*form.w;
            float size=mix(form.x,form.y,sqrt(k));
            vec2 along=length(v.xy)>.001?normalize(v.xy):vec2(0.,1.);
            vec2 side=vec2(along.y,-along.x);
            p.xy+=side*position.x*size+along*position.y*(size+length(v.xy)*.5);
            gl_Position=projectionMatrix*p;
            u=position.xy; glow=step(1.5,look.w);
            c=vec4(look.rgb,look.w-glow*2.);
            c.a*=(1.-k)*(1.-k)*smoothstep(.2,1.5,-p.z);
          }`,
        fragmentShader: `varying vec2 u; varying vec4 c; varying float glow;
          void main(){
            float d=1.-dot(u,u);
            if(d<=0.) discard;
            float a=c.a*d*d;
            gl_FragColor=vec4(c.rgb*(1.+glow*1.5),1.);${PASTE}
            gl_FragColor=vec4(gl_FragColor.rgb*a,a*(1.-glow));
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  emit(n: number, s: Spray) {
    tint.set(s.colour);
    const [born, going, look, form] = this.lists.map((l) => l.array as Float32Array);
    for (let i = 0; i < n; i++) {
      const k = this.next;
      this.next = (this.next + 1) % this.max;
      dir
        .randomDirection()
        .multiplyScalar(s.spread * Math.random())
        .add(s.velocity);
      const life = s.life * (0.6 + Math.random() * 0.8);
      born.set([s.at.x, s.at.y, s.at.z, this.time], k * 4);
      going.set([dir.x, dir.y, dir.z, life], k * 4);
      // Opacity stays below one; two added on top marks a glowing particle.
      look.set([tint.r, tint.g, tint.b, Math.min(0.99, s.opacity ?? 0.9) + (s.glow ? 2 : 0)], k * 4);
      form.set([s.size[0], s.size[1], s.drag, s.streak ?? 0], k * 4);
      for (const l of this.lists) l.addUpdateRange(k * 4, 4);
      this.alive = Math.max(this.alive, this.time + life);
    }
    for (const l of this.lists) l.needsUpdate = true;
  }

  update(dt: number) {
    this.clock.value = this.time += dt;
    this.mesh.visible = this.alive > this.time;
  }
}

const num = (n: number) => n.toFixed(3);
interface Kind {
  fall: [number, number, number];
  box: [number, number, number];
  /** How far a drop smears along its path, its size, and how much sizes differ. */
  smear: number;
  size: number;
  vary: number;
  /** Side to side, in metres. */
  sway: number;
  colour: [number, number, number];
  alpha: number;
}
const KINDS: Record<Falling, Kind> = {
  rain: {
    fall: [5, -38, 3],
    box: [46, 34, 46],
    smear: 0.016,
    size: 0.012,
    vary: 0,
    sway: 0,
    colour: [0.72, 0.8, 0.86],
    alpha: 0.42,
  },
  dust: {
    fall: [9, -0.6, 4],
    box: [60, 30, 60],
    smear: 0.008,
    size: 0.03,
    vary: 0.05,
    sway: 0,
    colour: [0.86, 0.72, 0.55],
    alpha: 0.5,
  },
  snow: {
    fall: [2.5, -5, 1.5],
    box: [56, 34, 56],
    smear: 0.005,
    size: 0.05,
    vary: 0.07,
    sway: 1.1,
    colour: [0.93, 0.97, 1],
    alpha: 0.85,
  },
  // Sparks off the lava, going up.
  embers: {
    fall: [3, 5.5, 1],
    box: [60, 40, 60],
    smear: 0.008,
    size: 0.035,
    vary: 0.06,
    sway: 1.6,
    colour: [3.4, 1.1, 0.25],
    alpha: 0.9,
  },
  motes: {
    fall: [0.4, 0.5, 0.2],
    box: [64, 36, 64],
    smear: 0.004,
    size: 0.05,
    vary: 0.09,
    sway: 2.4,
    colour: [0.9, 1.3, 2.6],
    alpha: 0.75,
  },
};

/** Whatever hangs in the air, in a box that travels with the camera. Nothing is stored or updated per drop. */
export class Weather {
  readonly mesh: THREE.Mesh;
  private uniforms = {
    clock: { value: 0 },
    eye: { value: new THREE.Vector3() },
    drift: { value: new THREE.Vector3() },
    fall: { value: new THREE.Vector3() },
  };
  private last = new THREE.Vector3(Infinity, 0, 0);

  constructor(kind: Falling, count: number) {
    const k = KINDS[kind];
    const seed = new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, Math.random), 4);
    this.uniforms.fall.value.set(...k.fall);
    this.mesh = new THREE.Mesh(
      many(count, { seed }),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `attribute vec4 seed; uniform vec3 eye,drift,fall; uniform float clock; varying vec2 u; varying float a;
          void main(){
            vec3 box=vec3(${k.box.map(num).join()});
            vec3 sway=${num(k.sway)}*vec3(sin(clock*.9+seed.w*40.),0.,cos(clock*.7+seed.x*40.));
            vec3 w=mod(seed.xyz*box+fall*(.8+seed.w*.4)*clock+sway-eye,box)-box*.5;
            vec4 p=viewMatrix*vec4(w+eye,1.);
            vec3 v=mat3(viewMatrix)*(fall-drift)*${num(k.smear)};
            vec2 along=length(v.xy)>.0001?normalize(v.xy):vec2(0.,1.);
            float size=${num(k.size)}+${num(k.vary)}*seed.w;
            p.xy+=vec2(along.y,-along.x)*position.x*size;
            p.xyz+=v*position.y+vec3(along,0.)*position.y*size;
            gl_Position=projectionMatrix*p; u=position.xy;
            a=smoothstep(1.,4.,-p.z)*(1.-smoothstep(.35,.5,length(w)/box.x));
          }`,
        fragmentShader: `varying vec2 u; varying float a;
          // Smoothed edges are sampled just outside the square, where the fade would turn negative.
          void main(){ gl_FragColor=vec4(${k.colour.map(num).join()},a*max(0.,1.-u.x*u.x)*max(0.,1.-u.y*u.y)*${num(k.alpha)}); }`,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 19;
  }

  update(dt: number, eye: THREE.Vector3) {
    const u = this.uniforms;
    // Kept short, so the numbers inside the shader stay exact on phones.
    u.clock.value = (u.clock.value + dt) % 600;
    if (dt > 0 && this.last.distanceToSquared(eye) < 400)
      u.drift.value.subVectors(eye, this.last).divideScalar(dt);
    else u.drift.value.set(0, 0, 0);
    this.last.copy(eye);
    u.eye.value.copy(eye);
  }
}
