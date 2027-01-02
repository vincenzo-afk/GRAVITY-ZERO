import * as THREE from 'three';
import { settings } from '../settings';
import { COPY, GATHER, screen, SMOOTH, SOUND } from './screen';

const QUAD = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }';

/** Nine-tap blur done in five reads, by sampling between pixels. */
const BLUR = `uniform sampler2D src; uniform vec2 dir; varying vec2 u;
  void main(){
    vec3 c=texture2D(src,u).rgb*.227;
    c+=(texture2D(src,u+dir*1.385).rgb+texture2D(src,u-dir*1.385).rgb)*.3162;
    c+=(texture2D(src,u+dir*3.231).rgb+texture2D(src,u-dir*3.231).rgb)*.0703;
    gl_FragColor=vec4(c,1.);
  }`;
const BRIGHT = `uniform sampler2D src; uniform vec2 dir; varying vec2 u;
  ${SOUND}
  void main(){
    vec3 c=sound((texture2D(src,u+dir).rgb+texture2D(src,u-dir).rgb+texture2D(src,u+vec2(dir.x,-dir.y)).rgb+texture2D(src,u+vec2(-dir.x,dir.y)).rgb)*.25);
    float l=dot(c,vec3(.2126,.7152,.0722));
    gl_FragColor=vec4(min(c,vec3(12.))*smoothstep(.92,1.4,l),1.);
  }`;
/** What a real camera adds: glow, blur away from the centre at speed, darker corners, fringing and grain. */
const LENS = `uniform sampler2D src,near,far; uniform float blur,time,bloom,warp; varying vec2 u;
  float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453); }
  void main(){
    vec2 d=u-vec2(.5,.47); float r=length(d);
    // Gravity changing sides bends the picture for a moment, most of all at the edges.
    vec2 w=vec2(.5,.47)+d*(1.-warp*.09*r*r*(1.5-r)); d=w-vec2(.5,.47);
    float j=hash(gl_FragCoord.xy);
    // The craft and the road ahead stay sharp, and cost one read instead of six.
    float amount=blur*smoothstep(.2,.75,r);
    vec3 c=texture2D(src,w).rgb;
    if(amount>.002){
      for(int i=1;i<6;i++) c+=texture2D(src,vec2(.5,.47)+d*(1.-amount*(float(i)+j)/6.)).rgb;
      c/=6.;
    }
    // Only where the picture is not streaked: two sharp colours over a blurred third would tear apart.
    float fringe=.6*(1.-smoothstep(0.,.008,amount));
    if(r>.3&&fringe>0.){
      float f=(.0016+.006*warp)*smoothstep(.3,.8,r);
      c.r=mix(c.r,texture2D(src,w+d*f).r,fringe);
      c.b=mix(c.b,texture2D(src,w-d*f).b,fringe);
    }
    if(bloom>0.) c+=(texture2D(near,w).rgb*.16+texture2D(far,w).rgb*.2)*bloom;
    c*=1.-.38*smoothstep(.35,.95,r);
    c*=1.+(j-.5)*.07;
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * The high tier's camera effects. The picture is drawn once at full size with antialiasing, and read once
 * to put it on screen. All blurring happens at a quarter and a sixteenth of the width, so 4K stays affordable.
 */
export class Post {
  private scene: THREE.WebGLRenderTarget;
  private small: THREE.WebGLRenderTarget[] = [];
  /** Pixels between the reads that feed the glow. */
  private step = 1;
  /** The picture at half size with distance in alpha, and the light gathered from it. */
  private copied: THREE.WebGLRenderTarget;
  private light: THREE.WebGLRenderTarget[];
  private quad: THREE.Mesh;
  private stage = new THREE.Scene();
  private cam = new THREE.Camera();
  private pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      vertexShader: QUAD,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
  private bright = this.pass(BRIGHT, { src: { value: null }, dir: { value: new THREE.Vector2() } });
  private soften = this.pass(BLUR, { src: { value: null }, dir: { value: new THREE.Vector2() } });
  private copy = this.pass(COPY, {
    src: { value: null },
    depth: { value: null },
    range: { value: new THREE.Vector2() },
  });
  private view = { copy: { value: null as THREE.Texture | null }, lens: screen.screenLens };
  private gather = this.pass(GATHER, { ...this.view, px: { value: new THREE.Vector2() } });
  private smooth = this.pass(SMOOTH, {
    ...this.view,
    src: { value: null },
    dir: { value: new THREE.Vector2() },
  });
  private lens = this.pass(LENS, {
    src: { value: null },
    near: { value: null },
    far: { value: null },
    blur: { value: 0 },
    time: { value: 0 },
    bloom: { value: 1 },
    warp: { value: 0 },
  });

  constructor(
    private gl: THREE.WebGLRenderer,
    w: number,
    h: number,
  ) {
    this.scene = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      // The smaller the pixels, the fewer samples each needs. At 8K memory would run out long before the eye
      // could tell.
      samples: w * h > 12e6 ? 0 : w * h > 4.5e6 ? 2 : 4,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
    // Reflections and bounced light are soft, so their size stops growing well short of 4K.
    const k = Math.min(0.5, 1280 / w);
    const [cw, ch] = [Math.max(2, Math.ceil(w * k)), Math.max(2, Math.ceil(h * k))];
    this.copied = new THREE.WebGLRenderTarget(cw, ch, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.light = [0, 1].map(
      () =>
        new THREE.WebGLRenderTarget(Math.ceil(cw / 2), Math.ceil(ch / 2), {
          type: THREE.HalfFloatType,
          depthBuffer: false,
        }),
    );
    this.step = Math.max(1, w / 3840);
    for (const n of [4, 4, 16, 16]) {
      // Glow is soft too: past 4K it keeps the size it has there.
      const k = n * this.step;
      this.small.push(
        new THREE.WebGLRenderTarget(Math.max(1, Math.ceil(w / k)), Math.max(1, Math.ceil(h / k)), {
          type: THREE.HalfFloatType,
          depthBuffer: false,
        }),
      );
    }
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lens);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  matches(w: number, h: number) {
    return this.scene.width === w && this.scene.height === h;
  }

  private run(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(to);
    this.gl.render(this.stage, this.cam);
  }
  private blurInto(from: THREE.WebGLRenderTarget, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget) {
    const u = this.soften.uniforms;
    u.src.value = from.texture;
    u.dir.value.set(1 / a.width, 0);
    this.run(this.soften, a);
    u.src.value = a.texture;
    u.dir.value.set(0, 1 / a.height);
    this.run(this.soften, b);
  }

  /** Prepares what the next frame's materials reflect and are lit by. */
  private remember(camera: THREE.PerspectiveCamera) {
    const [a, b] = this.light;
    const e = camera.projectionMatrix.elements;
    screen.screenLens.value.set(e[0], e[5]);
    screen.screenSize.value.set(this.scene.width, this.scene.height);
    const c = this.copy.uniforms;
    c.src.value = this.scene.texture;
    c.depth.value = this.scene.depthTexture;
    c.range.value.set(camera.near, camera.far);
    this.run(this.copy, this.copied);
    this.view.copy.value = this.copied.texture;
    this.gather.uniforms.px.value.set(1 / this.copied.width, 1 / this.copied.height);
    this.run(this.gather, a);
    const s = this.smooth.uniforms;
    s.src.value = a.texture;
    s.dir.value.set(1 / a.width, 0);
    this.run(this.smooth, b);
    s.src.value = b.texture;
    s.dir.value.set(0, 1 / a.height);
    this.run(this.smooth, a);
    screen.screenCopy.value = this.copied.texture;
    screen.screenBounce.value = a.texture;
    screen.screenOn.value = 1;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, blur: number, warp: number) {
    const [a, b, c, d] = this.small;
    this.gl.setRenderTarget(this.scene);
    this.gl.render(scene, camera);
    this.remember(camera);
    if (settings.bloom) {
      this.bright.uniforms.src.value = this.scene.texture;
      this.bright.uniforms.dir.value.set(this.step / this.scene.width, this.step / this.scene.height);
      this.run(this.bright, b);
      this.blurInto(b, a, b);
      this.blurInto(b, c, d);
    }
    const u = this.lens.uniforms;
    u.src.value = this.scene.texture;
    u.near.value = b.texture;
    u.far.value = d.texture;
    u.blur.value = blur;
    u.warp.value = warp;
    u.bloom.value = settings.bloom ? 1 : 0;
    u.time.value = (performance.now() * 0.001) % 7;
    this.run(this.lens, null);
  }

  dispose() {
    screen.screenOn.value = 0;
    screen.screenCopy.value = screen.screenBounce.value = null;
    this.scene.depthTexture?.dispose();
    for (const t of [this.scene, this.copied, ...this.light, ...this.small]) t.dispose();
    for (const m of [this.bright, this.soften, this.copy, this.gather, this.smooth, this.lens]) m.dispose();
    this.quad.geometry.dispose();
  }
}

/** Keeps what is bright on a finished picture, counting saturated lights as bright too. */
const PICK = `uniform sampler2D src; uniform vec2 dir; varying vec2 u;
  void main(){
    vec3 c=(texture2D(src,u+dir).rgb+texture2D(src,u-dir).rgb+texture2D(src,u+vec2(dir.x,-dir.y)).rgb+texture2D(src,u+vec2(-dir.x,dir.y)).rgb)*.25;
    float top=max(c.r,max(c.g,c.b)), low=min(c.r,min(c.g,c.b));
    gl_FragColor=vec4(c*c*smoothstep(.72,1.,top)*(.35+.65*smoothstep(.1,.6,top-low)+.5*smoothstep(.9,1.,low)),1.);
  }`;
const MIX = `uniform sampler2D near,far; varying vec2 u;
  void main(){ gl_FragColor=vec4(texture2D(near,u).rgb*.38+texture2D(far,u).rgb*.42,1.); }`;
const LAY = `uniform sampler2D src; varying vec2 u; void main(){ gl_FragColor=vec4(texture2D(src,u).rgb,1.); }`;

/**
 * Bloom for the tiers that draw straight to the screen. The finished picture is copied back, its lights are
 * spread out on small copies, and the result is added on top in a single pass with a single read.
 */
export class Glow {
  /** The whole picture, where smoothed edges rule out shrinking it on the way. */
  private copy: THREE.FramebufferTexture | null = null;
  private half: THREE.WebGLRenderTarget | null = null;
  private small: THREE.WebGLRenderTarget[];
  private stage = new THREE.Scene();
  private cam = new THREE.Camera();
  private quad: THREE.Mesh;
  private pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, add = false) =>
    new THREE.ShaderMaterial({
      vertexShader: QUAD,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      ...(add && {
        transparent: true,
        blending: THREE.CustomBlending,
        blendDst: THREE.OneFactor,
        blendSrc: THREE.OneFactor,
      }),
    });
  private pick = this.pass(PICK, { src: { value: null }, dir: { value: new THREE.Vector2() } });
  private soften = this.pass(BLUR, { src: { value: null }, dir: { value: new THREE.Vector2() } });
  private mix = this.pass(MIX, { near: { value: null }, far: { value: null } });
  private lay = this.pass(LAY, { src: { value: null } }, true);

  constructor(
    private gl: THREE.WebGLRenderer,
    readonly w: number,
    readonly h: number,
  ) {
    if (gl.getContext().getContextAttributes()?.antialias) {
      this.copy = new THREE.FramebufferTexture(w, h);
      // The canvas has no alpha, and some drivers refuse to copy it into a picture that does.
      this.copy.format = THREE.RGBFormat;
      this.copy.internalFormat = 'RGB8';
      this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter;
      this.copy.generateMipmaps = false;
    } else {
      const k = Math.min(0.5, 1920 / w);
      this.half = new THREE.WebGLRenderTarget(Math.ceil(w * k), Math.ceil(h * k), { depthBuffer: false });
      gl.initRenderTarget(this.half);
    }
    const s = Math.max(1, w / 3840);
    this.small = [4 * s, 4 * s, 12 * s, 12 * s].map(
      (k) =>
        new THREE.WebGLRenderTarget(Math.max(2, Math.ceil(w / k)), Math.max(2, Math.ceil(h / k)), {
          depthBuffer: false,
        }),
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.pick);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }
  matches(w: number, h: number) {
    return this.w === w && this.h === h;
  }
  private run(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.gl.setRenderTarget(to);
    this.gl.render(this.stage, this.cam);
  }
  private blur(from: THREE.Texture, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget) {
    const u = this.soften.uniforms;
    u.src.value = from;
    u.dir.value.set(1 / a.width, 0);
    this.run(this.soften, a);
    u.src.value = a.texture;
    u.dir.value.set(0, 1 / a.height);
    this.run(this.soften, b);
  }
  render() {
    const { gl } = this;
    const [a, b, c, d] = this.small;
    if (this.copy) gl.copyFramebufferToTexture(this.copy);
    else this.shrink();
    const auto = gl.autoClear;
    gl.autoClear = false;
    this.pick.uniforms.src.value = this.copy ?? this.half!.texture;
    if (this.half) this.pick.uniforms.dir.value.set(1 / this.half.width, 1 / this.half.height);
    else this.pick.uniforms.dir.value.set(1 / this.w, 1 / this.h);
    this.run(this.pick, b);
    this.blur(b.texture, a, b);
    this.blur(b.texture, c, d);
    this.mix.uniforms.near.value = b.texture;
    this.mix.uniforms.far.value = d.texture;
    this.run(this.mix, a);
    this.lay.uniforms.src.value = a.texture;
    this.run(this.lay, null);
    gl.autoClear = auto;
  }
  /** Copies the screen at half size in one go, which moves a quarter of the data. */
  private shrink() {
    const g = this.gl.getContext() as WebGL2RenderingContext;
    const { state, properties } = this.gl;
    const { half } = this;
    const to = (properties.get(half) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer;
    state.bindFramebuffer(g.READ_FRAMEBUFFER, null);
    state.bindFramebuffer(g.DRAW_FRAMEBUFFER, to);
    const { width, height } = half!;
    g.blitFramebuffer(0, 0, this.w, this.h, 0, 0, width, height, g.COLOR_BUFFER_BIT, g.LINEAR);
  }
  dispose() {
    for (const t of [this.copy, this.half, ...this.small, this.pick, this.soften, this.mix, this.lay])
      t?.dispose();
    this.quad.geometry.dispose();
  }
}
