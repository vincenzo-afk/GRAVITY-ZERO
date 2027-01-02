import * as THREE from 'three';

/** What the last frame looked like, for materials to reflect and be lit by. Filled in by post.ts. */
export const screen = {
  /** 1 on the high tier, otherwise 0. */
  screenOn: { value: 0 },
  /** Half-size copy of the picture. Alpha is the distance into the view in metres. */
  screenCopy: { value: null as THREE.Texture | null },
  /** Light bounced between things on screen; alpha is how much of the surroundings is left unblocked. */
  screenBounce: { value: null as THREE.Texture | null },
  screenSize: { value: new THREE.Vector2(1, 1) },
  screenLens: { value: new THREE.Vector2(1, 1) },
};

/**
 * Screen-space reflections, marched inside the material so that bumps, roughness and the Fresnel effect all
 * apply. The copy is one frame old and is read as if the camera carried it along. Craft keep pace with the
 * camera, so their reflections stay attached to them.
 */
export const REFLECT = /* glsl */ `
  uniform float screenOn;
  uniform sampler2D screenCopy, screenBounce;
  uniform vec2 screenSize, screenLens;
  vec2 onScreen(vec3 p) { return p.xy * screenLens / -p.z * 0.5 + 0.5; }
  vec4 reflected(vec3 p, vec3 n, float rough) {
    vec3 r = reflect(normalize(p), n);
    // Rays that come back toward the camera meet surfaces it cannot see.
    float sure = (1.0 - smoothstep(0.1, 0.5, r.z)) * (1.0 - smoothstep(0.4, 0.8, rough));
    if (sure < 0.02) return vec4(0.0);
    // The copy is half size, so distant pixels need more room before a surface stops hiding itself.
    float slack = 0.03 - p.z * 0.006;
    p += n * slack;
    float t = slack * 2.0, len = 0.3;
    for (int i = 0; i < 26; i++) {
      float last = t;
      t += len;
      vec3 q = p + r * t;
      vec2 uv = onScreen(q);
      if (q.z > -0.3 || max(abs(uv.x - 0.5), abs(uv.y - 0.5)) > 0.5) break;
      float behind = -q.z - textureLod(screenCopy, uv, 0.0).a;
      if (behind > slack * 0.5 && behind < len * 1.2 + 0.5) {
        float a = last, b = t;
        for (int j = 0; j < 4; j++) {
          t = (a + b) * 0.5;
          q = p + r * t;
          uv = onScreen(q);
          if (-q.z > textureLod(screenCopy, uv, 0.0).a) b = t; else a = t;
        }
        // A true hit closes in on the surface; passing behind something does not.
        float miss = abs(-q.z - textureLod(screenCopy, uv, 0.0).a);
        sure *= 1.0 - smoothstep(0.25, 0.9, miss / (1.0 + len * 0.15));
        vec2 e = smoothstep(vec2(0.5), vec2(0.4), abs(uv - 0.5));
        // Rough surfaces blur a reflection more, the further away the thing is.
        float lod = rough * 6.0 * min(1.0, t / 10.0 + 0.15);
        return vec4(textureLod(screenCopy, uv, lod).rgb, sure * e.x * e.y);
      }
      len *= 1.27;
    }
    return vec4(0.0);
  }`;

/** Black in place of a pixel that is not a number, which would otherwise spread from each picture to the next. */
export const SOUND = 'vec3 sound(vec3 c){ return dot(abs(c),vec3(1.))<1e5?c:vec3(0.); }';

/** Copies the picture at half size and puts distance in alpha. */
export const COPY = `
  #include <packing>
  uniform sampler2D src, depth; uniform vec2 range; varying vec2 u;
  ${SOUND}
  void main(){
    float z=-perspectiveDepthToViewZ(texture2D(depth,u).r,range.x,range.y);
    gl_FragColor=vec4(min(sound(texture2D(src,u).rgb),vec3(16.)),min(z,60000.));
  }`;

const VIEW = `
  uniform sampler2D copy; uniform vec2 lens, px; varying vec2 u;
  vec3 at(vec2 p, float l){ float z=textureLod(copy,p,l).a; return vec3((p*2.-1.)/lens*z,-z); }`;
/** Gathers light, and how much is blocked, from what stands within a few metres on screen. */
export const GATHER = `${VIEW}
  ${SOUND}
  void main(){
    vec3 p=at(u,0.);
    if(-p.z>400.){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
    // The surface's direction from its neighbours, using the nearer one on each side.
    vec3 r=at(u+vec2(px.x,0.),0.)-p, l=p-at(u-vec2(px.x,0.),0.);
    vec3 t=at(u+vec2(0.,px.y),0.)-p, b=p-at(u-vec2(0.,px.y),0.);
    vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b));
    vec2 reach=min(vec2(.22),2.5*lens/-p.z);
    vec2 cell=mod(gl_FragCoord.xy,4.);
    float turn=(cell.x*4.+cell.y)*.3926991;
    vec3 light=vec3(0.); float shut=0.;
    for(int i=0;i<14;i++){
      float k=(float(i)+.5)/14.;
      float a=float(i)*2.3999632+turn;
      vec2 q=u+vec2(cos(a),sin(a))*k*reach;
      if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) continue;
      vec3 v=at(q,1.)-p;
      float d2=dot(v,v);
      float w=max(0.,dot(n,v)/sqrt(d2+1e-4)-.1)/(1.+d2*.16)*(k*2.);
      light+=textureLod(copy,q,2.).rgb*w; shut+=w;
    }
    gl_FragColor=vec4(min(sound(light)*(3.1416*1.3/14.),vec3(3.)),shut<1e5?1.-min(.7,shut*(1.5/14.)):1.);
  }`;
/** Smooths the gathered light without spreading it over edges. */
export const SMOOTH = `${VIEW}
  uniform sampler2D src; uniform vec2 dir;
  void main(){
    float z=textureLod(copy,u,0.).a, sum=1.; vec4 c=texture2D(src,u);
    for(int i=-3;i<=3;i++){
      if(i==0) continue;
      vec2 q=u+dir*float(i);
      float w=exp(-abs(textureLod(copy,q,0.).a-z)/(.3+z*.03));
      c+=texture2D(src,q)*w; sum+=w;
    }
    gl_FragColor=c/sum;
  }`;
