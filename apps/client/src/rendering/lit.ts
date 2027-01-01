import * as THREE from 'three';
import { gpu } from '../device';
import type { Theme } from './palette';
import { gi, GI } from './gi';
import { course, SHADE_VERTEX, shadeFragment } from './shade';

/** One sun and one sky, shared by every lite material. */
const light = {
  litDir: { value: new THREE.Vector3(0, 1, 0) },
  litKey: { value: new THREE.Color() },
  litSky: { value: new THREE.Color() },
  litGround: { value: new THREE.Color() },
  litZenith: { value: new THREE.Color() },
  litHorizon: { value: new THREE.Color() },
  /** What is left of a level surface's light once the sun is blocked. */
  litFloor: { value: new THREE.Vector3() },
};

export function setLight(t: Theme, dir: THREE.Vector3) {
  // Three.js divides diffuse light by pi, so this matches the medium tier.
  light.litDir.value.copy(dir);
  light.litKey.value.set(t.key).multiplyScalar(t.keyPower / Math.PI);
  light.litSky.value.set(t.fill[0]).multiplyScalar(t.fill[2] / Math.PI);
  light.litGround.value.set(t.fill[1]).multiplyScalar(t.fill[2] / Math.PI);
  const sky = light.litSky.value;
  const key = light.litKey.value;
  light.litFloor.value.set(
    sky.r / (sky.r + key.r * dir.y),
    sky.g / (sky.g + key.g * dir.y),
    sky.b / (sky.b + key.b * dir.y),
  );
  light.litZenith.value.set(t.zenith);
  light.litHorizon.value.set(t.horizon);
}

interface Params extends THREE.MeshBasicMaterialParameters {
  roughness?: number;
  metalness?: number;
  normalMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
  emissiveIntensity?: number;
  /** Show course shadows even without a graphics card, where they cost a read per pixel. */
  shade?: boolean;
}

/** GGX sun and a reflected sky gradient, split so that the base colour can be applied afterwards. */
const PBR = /* glsl */ `
  uniform vec3 litDir, litKey, litSky, litGround, litZenith, litHorizon;
  void litSurface(vec3 n, vec3 v, float rough, float open, vec4 around, out vec3 diffuse, out vec3 tinted, out vec3 plain) {
    float nl = max(0.0, dot(n, litDir)) * open;
    float nv = max(0.05, dot(n, v));
    diffuse = around.xyz * 0.3183099 + litKey * nl;
    vec3 h = normalize(v + litDir);
    float a = rough * rough;
    float a2 = a * a;
    float nh = max(0.0, dot(n, h));
    float d = nh * nh * (a2 - 1.0) + 1.0;
    float k = a * 0.5;
    float vis = 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
    vec3 sun = litKey * min(7.0, nl * vis * a2 / (d * d));
    float f5 = exp2(-9.0 * max(0.0, dot(v, h)));
    vec3 r = reflect(-v, n);
    vec3 sharp = r.y > 0.0
      ? mix(litHorizon, litZenith, 1.0 - exp2(-r.y * 6.0))
      : mix(litHorizon, litGround * 0.4, min(1.0, -r.y * 4.0));
    vec3 env = mix(sharp, mix(litGround, litSky, r.y * 0.5 + 0.5) * 0.8, rough) * mix(0.25, 1.0, around.w);
    // Karis' fit of the environment BRDF.
    vec4 q = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
    float g = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y;
    vec2 ab = vec2(-1.04, 1.04) * g + q.zw;
    tinted = env * ab.x + sun * (1.0 - f5);
    plain = env * ab.y + sun * f5;
  }`;

/**
 * The same metal and roughness model as the higher tiers, without their lights and probes.
 * A graphics card works it out per pixel; a processor standing in for one does it per vertex, because
 * there pixels are what cost time.
 */
export function litePbr({
  roughness = 0.8,
  metalness = 0,
  normalMap,
  emissiveMap,
  emissiveIntensity = 0,
  shade = false,
  ...rest
}: Params) {
  const m = new THREE.MeshBasicMaterial(rest);
  m.defines = {
    LIT_ROUGH: Math.max(0.16, roughness).toFixed(3),
    LIT_METAL: metalness.toFixed(3),
    ...(gpu.software ? {} : { LIT_PIXEL: '' }),
    ...(shade || !gpu.software ? { LIT_SHADE: '' } : {}),
    // Per vertex there is nowhere to put fine relief; the textures carry painted shading instead.
    ...(normalMap && !gpu.software ? { LIT_NORMAL: '' } : {}),
    ...(emissiveMap ? { LIT_GLOW: '' } : {}),
    ...(rest.side === THREE.DoubleSide ? { LIT_BOTH: '' } : {}),
  };
  const own = {
    glowMap: { value: emissiveMap ?? null },
    glowPower: { value: emissiveIntensity },
    reliefMap: { value: normalMap ?? null },
  };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, light, course, gi, own);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        #ifdef LIT_PIXEL
          varying vec3 vN, vEye;
          varying vec2 vRelief;
        #else
          varying vec3 vDiffuse, vTinted, vPlain;
          ${GI}
          ${PBR}
        #endif
        #ifdef LIT_SHADE
          ${SHADE_VERTEX}
        #endif`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vec3 ln = normal;
        vec4 lp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          ln = mat3(instanceMatrix) * ln;
          lp = instanceMatrix * lp;
        #endif
        ln = normalize(mat3(modelMatrix) * ln);
        #ifdef LIT_SHADE
          toCourse((modelMatrix * lp).xyz, ln);
        #endif
        vec3 eye = cameraPosition - (modelMatrix * lp).xyz;
        #ifdef LIT_BOTH
          if (dot(ln, eye) < 0.0) ln = -ln;
        #endif
        #ifdef LIT_PIXEL
          vN = ln;
          vEye = eye;
          vRelief = uv;
        #else
          litSurface(ln, normalize(eye), LIT_ROUGH, 1.0, giLight((modelMatrix * lp).xyz, ln), vDiffuse, vTinted, vPlain);
        #endif`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        #ifdef LIT_PIXEL
          varying vec3 vN, vEye;
          varying vec2 vRelief;
          uniform sampler2D reliefMap;
          ${GI}
          ${PBR}
        #else
          varying vec3 vDiffuse, vTinted, vPlain;
          uniform vec3 litFloor;
        #endif
        #ifdef LIT_SHADE
          ${shadeFragment()}
        #endif
        #ifdef LIT_GLOW
          uniform sampler2D glowMap;
          uniform float glowPower;
        #endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 base = outgoingLight;
        #ifdef LIT_PIXEL
          vec3 vDiffuse, vTinted, vPlain;
          // Dark scuffs and seams are rougher than clean plate.
          float worn = clamp(LIT_ROUGH + 0.16 - base.g * 0.4, 0.16, 1.0);
          vec3 n = normalize(vN);
          #ifdef LIT_NORMAL
            // Tangents from screen derivatives, so no extra vertex data is needed.
            vec3 px = dFdx(-vEye), py = dFdy(-vEye);
            vec2 tx = dFdx(vRelief), ty = dFdy(vRelief);
            vec3 cy = cross(py, n), cx = cross(n, px);
            vec3 T = cy * tx.x + cx * ty.x, B = cy * tx.y + cx * ty.y;
            float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
            vec3 relief = texture2D(reliefMap, vRelief).xyz * 2.0 - 1.0;
            n = normalize(mat3(T * inv, B * inv, n) * relief);
          #endif
          litSurface(n, normalize(vEye), worn, courseLight(), giLight(cameraPosition - vEye, n), vDiffuse, vTinted, vPlain);
        #endif
        outgoingLight = base * (1.0 - LIT_METAL) * vDiffuse + mix(vec3(0.04), base, LIT_METAL) * vTinted + vPlain;
        #if defined(LIT_SHADE) && !defined(LIT_PIXEL)
          outgoingLight *= mix(litFloor, vec3(1.0), courseLight());
        #endif
        #ifdef LIT_GLOW
          outgoingLight += texture2D(glowMap, vMapUv).rgb * glowPower;
        #endif
        #include <opaque_fragment>`,
      );
  };
  return m;
}
