import * as THREE from 'three';
import { gpu, isMobile } from '../device';
import { gi, GI } from './gi';
import { REFLECT, screen } from './screen';

/**
 * Shadows of the towers and the course itself. None of it moves, so the whole map is drawn once when a world
 * is built and then only read. The moving shadows near the player are the sun's own map, in world.ts.
 */
export const course = {
  courseMap: { value: null as THREE.Texture | null },
  courseMatrix: { value: new THREE.Matrix4() },
  courseSun: { value: new THREE.Vector3(0, 1, 0) },
};

/** Needs the world position `p` and world normal `n`. Both are nudged to keep a surface from shading itself. */
export const SHADE_VERTEX = /* glsl */ `
  uniform mat4 courseMatrix;
  uniform vec3 courseSun;
  varying vec3 vCourse;
  void toCourse(vec3 p, vec3 n) { vCourse = (courseMatrix * vec4(p + n * 0.7 + courseSun * 0.9, 1.0)).xyz; }`;

/** 1 in the sun, 0 in shade. */
export const shadeFragment = () => /* glsl */ `
  uniform highp sampler2DShadow courseMap;
  varying vec3 vCourse;
  float courseLight() {
    vec3 c = vCourse;
    // Past the edge of the map everything counts as lit, blended so that no line shows.
    vec2 e = smoothstep(vec2(0.5), vec2(0.47), abs(c.xy - 0.5));
    float inside = e.x * e.y;
    if (inside <= 0.0 || c.z >= 1.0) return 1.0;
    ${
      gpu.software || isMobile
        ? 'float s = texture(courseMap, c);'
        : `vec2 t = 0.8 / vec2(textureSize(courseMap, 0));
    float s = 0.25 * (texture(courseMap, c + vec3(t.x, t.y * 0.4, 0.0)) + texture(courseMap, c + vec3(-t.x, -t.y * 0.4, 0.0))
      + texture(courseMap, c + vec3(-t.x * 0.4, t.y, 0.0)) + texture(courseMap, c + vec3(t.x * 0.4, -t.y, 0.0)));`
    }
    return mix(1.0, s, inside);
  }`;

const SUN = 'getDirectionalLightInfo( directionalLight, directLight );';

/** Gives a full Three.js material the course's shadows, bounced light and, on the high tier, reflections. */
export function shaded<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, course, gi, screen);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSpot;\n${SHADE_VERTEX}`)
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vec3 sn = objectNormal;
        vec4 sp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          sn = mat3(instanceMatrix) * sn;
          sp = instanceMatrix * sp;
        #endif
        vSpot = (modelMatrix * sp).xyz;
        toCourse(vSpot, normalize(mat3(modelMatrix) * sn));`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vSpot;\n${shadeFragment()}\n${GI}\n${REFLECT}`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(SUN, `${SUN}\n directLight.color *= courseLight();`),
      )
      .replace(
        '#include <lights_fragment_maps>',
        `vec4 around = giLight(vSpot, inverseTransformDirection(geometryNormal, viewMatrix));
        // The reflection probe stands in open air, so dim it wherever the sky is hidden.
        irradiance = vec3(0.0);
        #include <lights_fragment_maps>
        irradiance = irradiance * around.w + around.xyz;
        float shut = mix(0.25, 1.0, around.w);
        radiance *= shut;
        #ifdef USE_CLEARCOAT
          clearcoatRadiance *= shut;
        #endif
        if (screenOn > 0.0) {
          vec4 near = texture2D(screenBounce, gl_FragCoord.xy / screenSize);
          irradiance = irradiance * near.a + near.rgb;
          vec4 seen = reflected(-vViewPosition, normal, material.roughness);
          radiance = mix(radiance, seen.rgb, seen.a);
        }`,
      );
  };
  return m;
}

/** A camera far out along `dir` that takes in the whole of `reach`, and the matrix into its picture. */
export function castView(dir: THREE.Vector3, reach: THREE.Box3) {
  const centre = reach.getCenter(new THREE.Vector3());
  const cam = new THREE.OrthographicCamera();
  cam.position.copy(centre).addScaledVector(dir, 2000);
  cam.lookAt(centre);
  cam.updateMatrixWorld();
  const seen = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    p.set(
      i & 1 ? reach.max.x : reach.min.x,
      i & 2 ? reach.max.y : reach.min.y,
      i & 4 ? reach.max.z : reach.min.z,
    );
    seen.expandByPoint(p.applyMatrix4(cam.matrixWorldInverse));
  }
  [cam.left, cam.right, cam.bottom, cam.top] = [seen.min.x, seen.max.x, seen.min.y, seen.max.y];
  cam.near = 1;
  cam.far = 1 - seen.min.z + 50;
  cam.updateProjectionMatrix();
  const matrix = new THREE.Matrix4()
    .makeTranslation(0.5, 0.5, 0.5)
    .scale(new THREE.Vector3(0.5, 0.5, 0.5))
    .multiply(cam.projectionMatrix)
    .multiply(cam.matrixWorldInverse);
  return { cam, matrix, extent: new THREE.Vector2(cam.right - cam.left, cam.top - cam.bottom) };
}

/** A scene holding copies of some meshes in other materials. The copies share the originals' buffers. */
export function stageOf(meshes: THREE.Mesh[], material: (i: number) => THREE.Material) {
  const stage = new THREE.Scene();
  meshes.forEach((m, i) => {
    let copy: THREE.Mesh;
    if (m instanceof THREE.InstancedMesh) {
      const many = new THREE.InstancedMesh(m.geometry, material(i), 0);
      many.instanceMatrix = m.instanceMatrix;
      many.count = m.count;
      copy = many;
    } else copy = new THREE.Mesh(m.geometry, material(i));
    copy.frustumCulled = false;
    stage.add(copy);
  });
  return stage;
}

/** Draws `casters` once from the sun. `reach` is the area that should receive shadows. */
export function bakeCourse(
  gl: THREE.WebGLRenderer,
  casters: THREE.Mesh[],
  sun: THREE.Vector3,
  reach: THREE.Box3,
  size: number,
) {
  const { cam, matrix } = castView(sun, reach);
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const target = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, format: THREE.RedFormat });
  const flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  const before = gl.getRenderTarget();
  gl.setRenderTarget(target);
  gl.clear();
  gl.render(
    stageOf(casters, () => flat),
    cam,
  );
  gl.setRenderTarget(before);
  flat.dispose();
  return {
    /** Point every material at this map. */
    use() {
      course.courseMap.value = depth;
      course.courseMatrix.value.copy(matrix);
      course.courseSun.value.copy(sun);
    },
    dispose() {
      target.dispose();
      depth.dispose();
    },
  };
}
