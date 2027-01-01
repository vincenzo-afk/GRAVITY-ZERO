import * as THREE from 'three';
import type { Theme } from './palette';
import { cloudNoise } from './textures';

/** Metres. The planet is made small so that the cloud deck curves down to the horizon. */
const BASE = 1300;
const THICK = 1000;
const PLANET = 220000;
/** Frames taken to redraw the whole sky, one upright slice per frame. */
const SLICES = 64;
/** Clouds pass overhead at half the true speed: at 400 km/h the full amount is distracting. */
const PARALLAX = 0.5;
const WIND = new THREE.Vector2(16, 7);

const num = (n: number) => n.toFixed(1);
const SHELL = `
  // Distance along a ray to a given height above the curved ground.
  float shell(float up, float h){ float b=${num(PLANET)}*up; return sqrt(b*b+2.*${num(PLANET)}*h+h*h)-b; }`;

/**
 * Marches through a layer of 3D noise. Each texel is one direction in the upper half of the sky, laid out
 * like the sky panorama but with more rows near the horizon, where most of the picture is.
 */
const march = (steps: number) => `
  precision highp sampler3D;
  uniform sampler3D noise;
  uniform vec3 sun, lit, shade, haze, city;
  uniform vec2 origin;
  uniform float cover, seed;
  varying vec2 u;
  ${SHELL}
  float remap(float v, float a, float b){ return clamp((v-a)/(b-a),0.,1.); }
  float density(vec3 p, float h, bool fine){
    if(h<=0.||h>=1.) return 0.;
    float weather=texture(noise,vec3(p.xz/17000.,.37)).r;
    float amount=clamp(cover*.72+(weather-.5)*.9,0.,1.);
    // Flat bases and rounded tops; heavier weather builds taller.
    float shape=smoothstep(0.,.12,h)*(1.-smoothstep(.3+amount*.4,1.,h));
    vec2 n=texture(noise,p/vec3(4300.,3600.,4300.)).rg;
    float d=remap(n.r*shape,1.-amount*.78,1.);
    if(d<=0.||!fine) return d;
    float wisps=texture(noise,p/870.).g;
    return remap(d,(1.-wisps)*.42*(1.-d*.6),1.);
  }
  float height(vec3 p){ return (p.y+dot(p.xz,p.xz)/${num(2 * PLANET)}-${num(BASE)})/${num(THICK)}; }
  float lobe(float c, float g){ return (1.-g*g)/pow(1.+g*g-2.*g*c,1.5); }
  void main(){
    float az=u.x*6.2831853, up=u.y*u.y, flat_=sqrt(max(0.,1.-up*up));
    vec3 dir=vec3(-cos(az)*flat_,up,sin(az)*flat_);
    float near=shell(up,${num(BASE)}), far=min(shell(up,${num(BASE + THICK)}),near+7000.);
    float dt=(far-near)/${num(steps)};
    float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+seed);
    float c=dot(dir,sun);
    // Strong forward scattering gives thin edges near the sun their bright lining.
    float phase=.72+min(1.9,lobe(c,.72)*.11)+lobe(c,-.25)*.1;
    vec3 wind=vec3(origin.x,0.,origin.y);
    vec3 sum=vec3(0.); float through=1., depth=0., weight=0.;
    for(int i=0;i<${steps};i++){
      float t=near+(float(i)+jitter)*dt;
      vec3 p=dir*t;
      float h=height(p);
      float d=density(p+wind,h,true);
      if(d<=.002) continue;
      // How much cloud stands between here and the sun.
      float shadow=0., s=45.;
      for(int j=0;j<4;j++){
        vec3 q=p+sun*s;
        shadow+=density(q+wind,height(q),j<2)*s*.75;
        s*=2.1;
      }
      float tau=shadow*.011;
      // Light bounces around inside, so deep cloud fades slower than a single path would.
      float light=exp(-tau)*.72+exp(-tau*.22)*.3;
      light*=mix(1.,1.-exp(-d*9.),.45*(1.-max(0.,c)));
      vec3 colour=lit*light*phase+shade*mix(.42,.95,h)+city*(1.-h)*(1.-h);
      float a=1.-exp(-d*dt*.0105);
      sum+=through*a*colour;
      depth+=through*a*t; weight+=through*a;
      through*=1.-a;
      if(through<.015) break;
    }
    float alpha=1.-through;
    if(weight>0.){
      // Distant cloud takes on the colour of the air in front of it.
      float air=1.-exp(-max(0.,depth/weight-2500.)/13000.);
      sum=mix(sum,haze*alpha,air);
    }
    float edge=smoothstep(.02,.13,up);
    gl_FragColor=vec4(sum,alpha)*edge;
  }`;

const QUAD = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }';

/** Blends over the finished sky, so stars, moon and sun all pass behind the clouds. */
const LAYER = `
  uniform sampler2D older, newer;
  uniform vec2 olderShift, newerShift;
  uniform float fade;
  varying vec3 at;
  ${SHELL}
  // Slides a stored picture to where its clouds are now, so they move on every frame.
  vec4 look(sampler2D map, vec3 dir, vec2 shift){
    vec3 p=dir*shell(dir.y,${num(BASE + THICK * 0.35)});
    p.xz+=shift;
    p=normalize(p);
    return texture2D(map,vec2(atan(p.z,-p.x)*.15915494,sqrt(max(0.,p.y))));
  }
  void main(){
    vec3 dir=normalize(at);
    if(dir.y<.02) discard;
    vec4 c=mix(look(older,dir,olderShift),look(newer,dir,newerShift),fade);
    if(c.a<.004) discard;
    gl_FragColor=vec4(c.rgb/c.a,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor=vec4(gl_FragColor.rgb*c.a,c.a);
  }`;

interface Picture {
  target: THREE.WebGLRenderTarget;
  /** Where the viewer was over the cloud layer when this picture was begun. */
  origin: THREE.Vector2;
}

/**
 * Volumetric clouds at a cost that does not depend on screen size. They are drawn into a small panorama,
 * a slice per frame, and the screen only reads the two latest pictures. Without a graphics card the
 * panorama is made once.
 */
export class Clouds {
  private pictures: Picture[];
  private material: THREE.ShaderMaterial;
  private layer: THREE.ShaderMaterial | null = null;
  private stage = new THREE.Scene();
  private cam = new THREE.Camera();
  private quad: THREE.Mesh;
  private here = new THREE.Vector2();
  private eye: THREE.Vector3 | null = null;
  private slice = 0;
  private round = 0;
  private time = 0;

  constructor(
    private gl: THREE.WebGLRenderer,
    theme: Theme,
    sun: THREE.Vector3,
    detail: boolean,
    private live: boolean,
  ) {
    const [w, h, steps] = detail && live ? [2048, 512, 48] : live ? [1024, 256, 32] : [768, 192, 24];
    this.pictures = Array.from({ length: live ? 3 : 1 }, () => ({
      target: new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        wrapS: THREE.RepeatWrapping,
      }),
      origin: new THREE.Vector2(),
    }));
    this.material = new THREE.ShaderMaterial({
      vertexShader: QUAD,
      fragmentShader: march(steps),
      depthTest: false,
      depthWrite: false,
      uniforms: {
        noise: { value: cloudNoise() },
        sun: { value: sun },
        lit: { value: new THREE.Color(theme.cloud[0]) },
        shade: { value: new THREE.Color(theme.cloud[1]) },
        haze: { value: new THREE.Color(theme.horizon) },
        // Street light caught by the undersides at night.
        city: {
          value: new THREE.Color(0xffa860).multiplyScalar(theme.night ? 0.035 * theme.ground.lights : 0),
        },
        origin: { value: new THREE.Vector2() },
        cover: { value: theme.cover },
        seed: { value: 0 },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
    for (let i = 0; i < SLICES; i++) this.draw(this.pictures[0], i);
    if (live) {
      // Both pictures on show start out the same.
      const [a, b] = this.pictures;
      gl.initRenderTarget(b.target);
      gl.copyTextureToTexture(a.target.texture, b.target.texture);
    }
  }

  /** The finished panorama: colour already multiplied by alpha, rows spaced by the root of height. */
  get map() {
    return this.pictures[0].target.texture;
  }

  /** How much light gets through from a direction, 0..1. Reads back from the GPU, so only for loading time. */
  clear(dir: THREE.Vector3): number {
    const { target } = this.pictures[0];
    const u = (Math.atan2(dir.z, -dir.x) / (Math.PI * 2) + 1) % 1;
    const px = new Uint16Array(4);
    const x = Math.floor(u * (target.width - 1));
    const y = Math.floor(Math.sqrt(Math.max(0, dir.y)) * (target.height - 1));
    this.gl.readRenderTargetPixels(target, x, y, 1, 1, px);
    return 1 - THREE.DataUtils.fromHalfFloat(px[3]);
  }

  /** A dome to draw over the sky. */
  mesh(radius: number): THREE.Mesh {
    this.layer = new THREE.ShaderMaterial({
      vertexShader:
        'varying vec3 at; void main(){ at=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: LAYER,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        older: { value: null },
        newer: { value: null },
        olderShift: { value: new THREE.Vector2() },
        newerShift: { value: new THREE.Vector2() },
        fade: { value: 0 },
      },
    });
    this.show();
    return new THREE.Mesh(
      new THREE.SphereGeometry(radius, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      this.layer,
    );
  }

  private show() {
    if (!this.layer) return;
    const [a, b] = this.pictures;
    const u = this.layer.uniforms;
    u.older.value = a.target.texture;
    u.newer.value = b.target.texture;
    u.olderShift.value.subVectors(this.here, a.origin);
    u.newerShift.value.subVectors(this.here, b.origin);
    u.fade.value = this.slice / SLICES;
  }

  private draw(p: Picture, slice: number) {
    const { target } = p;
    const w = target.width / SLICES;
    target.scissorTest = true;
    target.scissor.set(slice * w, 0, w, target.height);
    this.material.uniforms.origin.value.copy(p.origin);
    this.material.uniforms.seed.value = (this.round * 0.618) % 1;
    const { autoClear } = this.gl;
    const before = this.gl.getRenderTarget();
    this.gl.autoClear = false;
    this.gl.setRenderTarget(target);
    this.gl.render(this.stage, this.cam);
    this.gl.setRenderTarget(before);
    this.gl.autoClear = autoClear;
  }

  /** Once per frame. `time` is the race clock in seconds. */
  update(time: number, eye: THREE.Vector3) {
    if (!this.live) return;
    const dt = Math.min(0.2, Math.max(0, time - this.time));
    this.time = time;
    this.here.addScaledVector(WIND, dt);
    this.eye ??= eye.clone();
    const dx = eye.x - this.eye.x;
    const dz = eye.z - this.eye.z;
    // A respawn or a new race moves the camera at once; the sky should not jump with it.
    if (dx * dx + dz * dz < 1600) {
      this.here.x += dx * PARALLAX;
      this.here.y += dz * PARALLAX;
    }
    this.eye.copy(eye);

    const next = this.pictures[2];
    if (this.slice === 0) {
      next.origin.copy(this.here);
      this.round++;
    }
    this.draw(next, this.slice);
    if (++this.slice === SLICES) {
      this.slice = 0;
      this.pictures.push(this.pictures.shift()!);
    }
    this.show();
  }

  dispose() {
    for (const p of this.pictures) p.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

/**
 * Sky and clouds as one finished picture, film response included, for computers without a graphics card.
 * There the sky covers most of the screen, so a single plain read per pixel is the point.
 */
export function flatSky(gl: THREE.WebGLRenderer, sky: THREE.Texture, clouds: THREE.Texture) {
  const target = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false });
  const material = new THREE.ShaderMaterial({
    vertexShader: QUAD,
    fragmentShader: `uniform sampler2D sky, clouds; uniform float exposure; varying vec2 u;
      vec3 film(vec3 c){
        c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*(c*exposure/.6);
        c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.432951)+.238081);
        return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
      }
      void main(){
        vec3 c=texture2D(sky,u).rgb;
        float up=sin((u.y-.5)*3.14159265);
        if(up>.02){ vec4 k=texture2D(clouds,vec2(u.x,sqrt(up))); c=c*(1.-k.a)+k.rgb; }
        gl_FragColor=sRGBTransferOETF(vec4(film(c),1.));
      }`,
    uniforms: {
      sky: { value: sky },
      clouds: { value: clouds },
      exposure: { value: gl.toneMappingExposure },
    },
    depthTest: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const before = gl.getRenderTarget();
  gl.setRenderTarget(target);
  gl.render(new THREE.Scene().add(quad), new THREE.Camera());
  gl.setRenderTarget(before);
  material.dispose();
  quad.geometry.dispose();
  return target;
}
