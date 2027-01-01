import * as THREE from 'three';
import { gpu, isMobile } from '../device';
import { settings } from '../settings';
import { Glow, Post } from './post';

// Haze by true distance rather than depth, so scenery does not clear up toward the sides of the view.
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogDepth = length(mvPosition.xyz);
#endif`;

/**
 * Film response and gamma in one short fraction (Hejl and Burgess-Dawson), scaled to sit close to the ACES
 * curve used elsewhere. Every pixel pays for this, and without a graphics card that adds up.
 */
function cheapTone() {
  THREE.ShaderChunk.tonemapping_fragment = `#ifdef TONE_MAPPING
    vec3 film = max(vec3(0.0), gl_FragColor.rgb * 1.13 - 0.004);
    gl_FragColor.rgb = (film * (6.2 * film + 0.5)) / (film * (6.2 * film + 1.7) + 0.06);
  #endif`;
  THREE.ShaderChunk.colorspace_fragment = `#ifndef TONE_MAPPING
    gl_FragColor = linearToOutputTexel(gl_FragColor);
  #endif`;
}

const UHD = 3840 * 2160;

type Tier = 'low' | 'medium' | 'high';

/** True when WebGL runs on the processor, which needs the lowest resolution. */
function isSoftware(): boolean {
  const g = document.createElement('canvas').getContext('webgl2');
  if (!g) return false;
  const ext = g.getExtension('WEBGL_debug_renderer_info');
  const name = String(g.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : g.RENDERER));
  g.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|basic render|llvmpipe|software/i.test(name);
}

/** Wraps WebGL, picks a detail tier and trades resolution for frame rate. */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  tier: Tier;
  private post: Post | null = null;
  private glow: Glow | null = null;
  private size = new THREE.Vector2();
  private scale = 1;
  private avg = 16;
  private settle = 0;
  /** Speed in m/s, which sets how much the edges of the picture streak. */
  speed = 0;
  /** How strongly the picture bends, 0 to 1. Only the high tier shows it. */
  warp = 0;
  private software = (gpu.software = isSoftware());
  /** Set once "auto" has proved too ambitious for this machine. */
  private demoted = false;
  private calm = 0;
  /** State before the last cut in resolution, to judge whether it helped. */
  private before: { avg: number; scale: number } | null = null;
  private pinned = 0;
  private patience = 4000;

  constructor(canvas: HTMLCanvasElement) {
    if (this.software) cheapTone();
    this.gl = new THREE.WebGLRenderer({
      canvas,
      // Opaque, so the browser can lay it down without blending the page behind it.
      context:
        canvas.getContext('webgl2', {
          alpha: false,
          // The high tier smooths edges in its own buffer, so a second set here would be waste. Without a
          // graphics card, more pixels do more good than smoothed ones for the same time.
          antialias: settings.quality !== 'high' && !this.software,
          stencil: false,
          powerPreference: 'high-performance',
        }) ?? undefined,
    });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.15;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.tier = this.resolveTier();
    this.applyQuality();
    addEventListener('resize', () => this.resize());
  }

  private resolveTier(): Tier {
    if (settings.quality !== 'auto') return settings.quality;
    return this.software || isMobile || this.demoted ? 'low' : 'medium';
  }
  /** True when a simpler scene is due; `settleTier` switches to it. */
  get tooSlow() {
    return this.tier !== this.resolveTier();
  }
  settleTier() {
    if (this.tooSlow) this.applyQuality();
  }
  private get floor() {
    return this.software ? 0.45 : 0.5;
  }
  applyQuality() {
    this.tier = this.resolveTier();
    this.gl.shadowMap.enabled = this.tier !== 'low';
    this.scale = this.software ? 0.55 : this.tier === 'low' && !isMobile ? 0.75 : 1;
    this.avg = 16;
    this.settle = this.calm = this.pinned = 0;
    this.before = null;
    this.post?.dispose();
    this.post = null;
    this.glow?.dispose();
    this.glow = null;
    this.resize();
  }
  resize() {
    const cap = this.tier === 'low' ? (isMobile ? 1.5 : 1) : this.tier === 'medium' ? 1.5 : 2;
    const ratio = settings.fullRes ? devicePixelRatio : Math.min(devicePixelRatio, cap) * this.scale;
    // 4K is the ceiling: an 8K or heavily scaled screen gains nothing visible beyond it.
    this.gl.setPixelRatio(Math.min(ratio, Math.sqrt(UHD / (innerWidth * innerHeight))));
    this.gl.setSize(innerWidth, innerHeight, false);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, frameMs: number) {
    const aspect = innerWidth / innerHeight;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    if (this.tier === 'high') {
      const size = this.gl.getDrawingBufferSize(this.size);
      if (!this.post?.matches(size.x, size.y)) {
        this.post?.dispose();
        this.post = new Post(this.gl, size.x, size.y);
      }
      const blur = settings.comfort ? 0 : Math.min(0.08, Math.max(0, this.speed - 25) * 0.0012);
      this.post.render(scene, camera, blur, settings.comfort ? 0 : this.warp);
    } else {
      this.gl.render(scene, camera);
      if (settings.bloom) {
        const { x, y } = this.gl.getDrawingBufferSize(this.size);
        if (!this.glow?.matches(x, y)) {
          this.glow?.dispose();
          this.glow = new Glow(this.gl, x, y);
        }
        this.glow.render();
      }
    }
    this.adapt(frameMs);
  }

  private adapt(ms: number) {
    // The first timestamp can predate the page's own clock, and browsers slow covered windows to 1 fps.
    if (ms <= 0 || ms > 900) return;
    // Capped, so one loading hitch barely counts but a run of very slow frames still does.
    this.avg += (Math.min(ms, 100) - this.avg) * 0.08;
    if (++this.settle < 24) return;
    if (settings.fullRes) {
      if (this.avg > 30) this.demote();
      return;
    }
    // Sixty frames a second. Without a graphics card some of each frame is spent outside drawing, where
    // resolution cannot help.
    const goal = this.software ? 26 : 18.5;
    const slow = this.avg > goal;
    const { before } = this;
    this.before = null;
    if (before && slow && !this.software && this.avg > before.avg * 0.94) {
      // Fewer pixels changed nothing, so the screen or the processor sets the pace. Put them back.
      this.scale = before.scale;
      this.pinned = performance.now() + 30000;
      this.settle = 0;
      return this.resize();
    }
    if (slow && performance.now() < this.pinned) return;
    this.calm = slow ? 0 : this.calm + ms;
    if (slow && this.scale > this.floor) {
      this.before = { avg: this.avg, scale: this.scale };
      // Having just tried a sharper picture and failed, wait longer before the next try.
      this.patience = Math.min(60000, this.patience * 1.6);
      // Cost follows the number of pixels, so jump close to the right size at once.
      this.scale = Math.max(this.floor, this.scale * Math.max(0.7, Math.sqrt((goal - 4) / this.avg)));
    } else if (slow && this.avg > 30 && this.demote()) {
      return;
    } else if (this.scale < 1 && this.calm > this.patience) {
      // Screens cap the frame rate, so the only way to find spare power is to try.
      this.scale = Math.min(1, this.scale * 1.12);
      this.calm = 0;
    } else return;
    this.settle = 0;
    this.resize();
  }
  private demote() {
    if (settings.quality !== 'auto' || this.tier === 'low') return false;
    return (this.demoted = true);
  }
  /** Text for the frame rate display. `avg` is capped and smoothed, so the caller counts real frames. */
  report(fps: number) {
    const { x, y } = this.gl.getDrawingBufferSize(this.size);
    return `${Math.round(fps)} fps  ${x} x ${y}`;
  }
  get frameMs() {
    return this.avg;
  }
}
