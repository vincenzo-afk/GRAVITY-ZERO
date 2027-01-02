import * as THREE from 'three';
import type { Theme } from './palette';
import { castView, stageOf } from './shade';

/** Shared by every material: the light that reaches each point of space by way of the sky and other surfaces. */
export const gi = {
  giMap: { value: null as THREE.Data3DTexture | null },
  giMin: { value: new THREE.Vector3() },
  giSize: { value: new THREE.Vector3(1, 1, 1) },
  giCells: { value: new THREE.Vector3(1, 1, 1) },
  giSky: { value: new THREE.Color() },
  giGround: { value: new THREE.Color() },
};

/** `xyz` is the light falling on a surface at `p` facing `n`; `w` is how open that spot is, 0 to 1. */
export const GI = /* glsl */ `
  uniform highp sampler3D giMap;
  uniform vec3 giMin, giSize, giCells, giSky, giGround;
  vec4 giLight(vec3 p, vec3 n) {
    vec3 open = mix(giGround, giSky, n.y * 0.5 + 0.5);
    // Read a little in front of the surface, so that a deck is not darkened by what lies beneath it.
    vec3 q = (p + n * giSize / giCells * 0.75 - giMin) / giSize;
    vec3 e = smoothstep(vec3(0.52), vec3(0.47), abs(q - 0.5));
    float inside = e.x * e.y * e.z;
    if (inside <= 0.0) return vec4(open, 1.0);
    // Red, green and blue are stacked in one texture.
    float y = clamp(q.y * giCells.y, 0.5, giCells.y - 0.5);
    vec4 at = vec4(n, 1.0);
    vec3 light = max(vec3(0.0), vec3(
      dot(texture(giMap, vec3(q.xz, y / (giCells.y * 3.0))), at),
      dot(texture(giMap, vec3(q.xz, (y + giCells.y) / (giCells.y * 3.0))), at),
      dot(texture(giMap, vec3(q.xz, (y + giCells.y * 2.0) / (giCells.y * 3.0))), at)));
    light = mix(open, light, inside);
    return vec4(light, min(1.0, dot(light, vec3(0.33)) / dot(open, vec3(0.33))));
  }`;

const QUAD = 'void main(){ gl_Position=vec4(position.xy,0.,1.); }';
/** Each pixel of the working picture is one cell: columns run along x, rows along z and then up. */
const CELL = `
  precision highp float;
  layout(location=0) out vec4 red; layout(location=1) out vec4 green; layout(location=2) out vec4 blue;
  uniform vec3 low, size, cells;
  vec3 place(){
    vec2 c=floor(gl_FragCoord.xy);
    return low+(vec3(c.x,floor(c.y/cells.z),mod(c.y,cells.z))+.5)/cells*size;
  }
  void put(vec3 light, vec3 dir){
    vec4 k=vec4(dir*2.,1.);
    red=k*light.r; green=k*light.g; blue=k*light.b;
  }`;
/** Light from one direction of the sky, where nothing stands in the way. */
const SKY = `${CELL}
  uniform highp sampler2DShadow blockers;
  uniform mat4 view; uniform vec3 dir, sky, blocked; uniform float share;
  void main(){
    vec3 c=(view*vec4(place()+dir*1.5,1.)).xyz;
    vec2 e=abs(c.xy-.5);
    float open=max(e.x,e.y)>.5||c.z>=1.?1.:texture(blockers,c);
    put(mix(blocked,sky,open)*share,dir);
  }`;
/** Sunlight coming off the surfaces around a cell, found in a picture of the course taken from the sun. */
const BOUNCE = `${CELL}
  uniform sampler2D spot, facing, paint;
  uniform mat4 view; uniform vec3 centre, key; uniform vec2 extent;
  const int N=160; const float REACH=80.;
  void main(){
    vec3 p=place();
    vec2 c=(view*vec4(p,1.)).xy;
    red=green=blue=vec4(0.);
    for(int i=0;i<N;i++){
      float r=(float(i)+.5)/float(N), a=float(i)*2.3999632;
      vec2 at=c+vec2(cos(a),sin(a))*r*REACH/extent;
      if(at.x<0.||at.y<0.||at.x>1.||at.y>1.) continue;
      vec3 albedo=textureLod(paint,at,0.).rgb;
      vec3 v=textureLod(spot,at,0.).xyz+centre-p;
      float d2=dot(v,v);
      vec3 w=v/sqrt(max(d2,.01));
      // Samples crowd toward the middle, so each stands for an area that grows with its distance.
      float area=6.2831853*r*REACH*REACH/float(N);
      vec3 l=albedo*key*area*max(0.,-dot(textureLod(facing,at,0.).xyz,w))/(12.566371*(d2+25.));
      vec4 k=vec4(w*2.,1.);
      red+=k*l.r; green+=k*l.g; blue+=k*l.b;
    }
  }`;
const SPOT_VERTEX = `
  varying vec3 at, face;
  uniform vec3 centre;
  void main(){
    mat4 m=modelMatrix;
    #ifdef USE_INSTANCING
      m=m*instanceMatrix;
    #endif
    vec4 w=m*vec4(position,1.);
    at=w.xyz-centre; face=mat3(m)*normal;
    gl_Position=projectionMatrix*viewMatrix*w;
  }`;
const SPOT = `
  precision highp float;
  layout(location=0) out vec4 spot; layout(location=1) out vec4 facing; layout(location=2) out vec4 paint;
  in vec3 at, face; uniform vec3 colour, sun;
  void main(){
    vec3 n=normalize(face);
    spot=vec4(at,1.); facing=vec4(dot(n,sun)<0.?-n:n,1.); paint=vec4(colour,1.);
  }`;

const PLAIN = `uniform highp sampler2D src; layout(location=0) out highp vec4 colour;
  void main(){ colour=texelFetch(src,ivec2(gl_FragCoord.xy),0); }`;

const DIRECTIONS = 32;

export interface Caster {
  mesh: THREE.Mesh;
  /** Average colour, for what the surface gives to the light it bounces. */
  colour: THREE.Color;
}

/**
 * Global illumination for everything that stands still, worked out once per world on the GPU. A grid of cells
 * around the course stores, for each, the light arriving from all sides: open sky and streets where they can
 * be seen, and one bounce of sunlight off towers and decks. Materials then look it up for three reads.
 */
export function bakeGi(
  gl: THREE.WebGLRenderer,
  casters: Caster[],
  theme: Theme,
  sun: THREE.Vector3,
  reach: THREE.Box3,
) {
  const size = reach.getSize(new THREE.Vector3());
  const centre = reach.getCenter(new THREE.Vector3());
  const count = (length: number, step: number, max: number) =>
    Math.min(max, Math.max(8, Math.ceil(length / step)));
  const cells = new THREE.Vector3(count(size.x, 11, 64), count(size.y, 8, 24), count(size.z, 11, 64));
  const sky = new THREE.Color(theme.fill[0]).multiplyScalar(theme.fill[2]);
  const ground = new THREE.Color(theme.fill[1]).multiplyScalar(theme.fill[2]);

  const half = (w: number, h: number) =>
    new THREE.WebGLRenderTarget(w, h, {
      count: 3,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
  const rows = cells.z * cells.y;
  const sum = half(cells.x, rows);
  const grid = { low: { value: reach.min }, size: { value: size }, cells: { value: cells } };
  const adding = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: QUAD,
      fragmentShader,
      uniforms: { ...grid, ...uniforms },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const page = new THREE.Scene().add(quad);
  const eye = new THREE.Camera();
  const before = gl.getRenderTarget();
  const { autoClear } = gl;
  gl.autoClear = false;
  gl.setRenderTarget(sum);
  gl.clear();

  const meshes = casters.map((c) => c.mesh);
  const flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  const solid = stageOf(meshes, () => flat);
  const depth = new THREE.DepthTexture(384, 384, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const shot = new THREE.WebGLRenderTarget(384, 384, { depthTexture: depth, format: THREE.RedFormat });
  const fromSky = adding(SKY, {
    blockers: { value: depth },
    view: { value: new THREE.Matrix4() },
    dir: { value: new THREE.Vector3() },
    sky: { value: new THREE.Color() },
    // What blocks the sky is itself lit a little.
    blocked: { value: sky.clone().add(ground).multiplyScalar(0.11) },
    share: { value: 1 / DIRECTIONS },
  });
  for (let i = 0; i < DIRECTIONS; i++) {
    const y = 1 - (2 * i + 1) / DIRECTIONS;
    const flatness = Math.sqrt(1 - y * y);
    const dir = new THREE.Vector3(Math.cos(i * 2.3999632) * flatness, y, Math.sin(i * 2.3999632) * flatness);
    const { cam, matrix } = castView(dir, reach);
    gl.setRenderTarget(shot);
    gl.clear();
    gl.render(solid, cam);
    const u = fromSky.uniforms;
    u.view.value.copy(matrix);
    u.dir.value.copy(dir);
    u.sky.value.lerpColors(ground, sky, THREE.MathUtils.smoothstep(y, -0.2, 0.2));
    quad.material = fromSky;
    gl.setRenderTarget(sum);
    gl.render(page, eye);
  }

  const seen = half(512, 512);
  const { cam, matrix, extent } = castView(sun, reach);
  const spots = casters.map(
    ({ colour }) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: SPOT_VERTEX,
        fragmentShader: SPOT,
        side: THREE.DoubleSide,
        uniforms: { centre: { value: centre }, colour: { value: colour }, sun: { value: sun } },
      }),
  );
  gl.setRenderTarget(seen);
  gl.clear();
  gl.render(
    stageOf(meshes, (i) => spots[i]),
    cam,
  );
  const fromSun = adding(BOUNCE, {
    spot: { value: seen.textures[0] },
    facing: { value: seen.textures[1] },
    paint: { value: seen.textures[2] },
    view: { value: matrix },
    extent: { value: extent },
    centre: { value: centre },
    key: { value: new THREE.Color(theme.key).multiplyScalar(theme.keyPower) },
  });
  quad.material = fromSun;
  gl.setRenderTarget(sum);
  gl.render(page, eye);

  // Rows were laid out so that the picture is already in the order of a 3D texture.
  const one = cells.x * rows * 4;
  const data = new Uint16Array(one * 3);
  // Read by way of a target with a single picture: some Android drivers mix up the three otherwise.
  const single = new THREE.WebGLRenderTarget(cells.x, rows, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  const plain = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: QUAD,
    fragmentShader: PLAIN,
    uniforms: { src: { value: null } },
    depthTest: false,
    depthWrite: false,
  });
  quad.material = plain;
  for (let i = 0; i < 3; i++) {
    plain.uniforms.src.value = sum.textures[i];
    gl.setRenderTarget(single);
    gl.render(page, eye);
    gl.readRenderTargetPixels(single, 0, 0, cells.x, rows, data.subarray(i * one, (i + 1) * one));
  }
  const map = new THREE.Data3DTexture(data, cells.x, cells.z, cells.y * 3);
  map.type = THREE.HalfFloatType;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  gl.setRenderTarget(before);
  gl.autoClear = autoClear;
  for (const t of [single, plain, sum, shot, depth, seen, flat, fromSky, fromSun, ...spots, quad.geometry])
    t.dispose();

  return {
    use() {
      gi.giMap.value = map;
      gi.giMin.value.copy(reach.min);
      gi.giSize.value.copy(size);
      gi.giCells.value.copy(cells);
      gi.giSky.value.copy(sky);
      gi.giGround.value.copy(ground);
    },
    dispose: () => map.dispose(),
  };
}
