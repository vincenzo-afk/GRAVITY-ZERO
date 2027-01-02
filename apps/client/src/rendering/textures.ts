import type { CraftStyle } from '@gz/config';
import * as THREE from 'three';

/** Everything here is painted at start-up, so the game ships no image files. */
function rng(seed: number) {
  let n = seed;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
}
/** Painted images are kept for the whole visit, so starting a race never repaints the world. */
const kept = new Map<string, unknown>();
function keep<T>(key: string, paint: () => T): T {
  if (!kept.has(key)) kept.set(key, paint());
  return kept.get(key) as T;
}

/** Turns a greyscale height image into a tangent-space normal map. */
function normals(k: HTMLCanvasElement, strength: number): THREE.Texture {
  const { width: w, height: h } = k;
  const src = k.getContext('2d')!.getImageData(0, 0, w, h).data;
  const [out, g] = canvas(w, h);
  const img = g.createImageData(w, h);
  const at = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const n = 127.5 / Math.hypot(nx, ny, 1);
      img.data.set([127.5 + nx * n, 127.5 + ny * n, 127.5 + n, 255], (y * w + x) * 4);
    }
  g.putImageData(img, 0, 0);
  return texture(out, false);
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const k = document.createElement('canvas');
  k.width = w;
  k.height = h;
  return [k, k.getContext('2d')!];
}
function texture(k: HTMLCanvasElement, colour: boolean, repeat = true) {
  const t = new THREE.CanvasTexture(k);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Tileable value noise, several octaves, 0..1. */
function noise(size: number, base: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  const r = rng(seed);
  let total = 0;
  for (let o = 0, cells = base, amp = 1; o < octaves && cells <= size; o++, cells *= 2, amp *= 0.5) {
    const g = Float32Array.from({ length: cells * cells }, r);
    const k = cells / size;
    total += amp;
    for (let y = 0; y < size; y++) {
      const fy = y * k;
      const y0 = Math.floor(fy);
      const ty = (fy - y0) ** 2 * (3 - 2 * (fy - y0));
      for (let x = 0; x < size; x++) {
        const fx = x * k;
        const x0 = Math.floor(fx);
        const tx = (fx - x0) ** 2 * (3 - 2 * (fx - x0));
        const at = (a: number, b: number) => g[(b % cells) * cells + (a % cells)];
        const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
        const low = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
        out[y * size + x] += amp * (top * (1 - ty) + low * ty);
      }
    }
  }
  return out.map((v) => v / total);
}

/** Tileable 3D noise for clouds. Red is billowing mass, green is fine cells that eat into its edges. */
export const cloudNoise = () => keep('clouds', paintCloudNoise);
function paintCloudNoise(): THREE.Data3DTexture {
  const N = 64;
  const r = rng(29);
  const out = new Uint8Array(N * N * N * 2);
  /** Blurred random values on a wrapping grid. */
  const smooth = (cells: number) => {
    const g = Float32Array.from({ length: cells ** 3 }, r);
    const at = (x: number, y: number, z: number) =>
      g[((z % cells) * cells + (y % cells)) * cells + (x % cells)];
    const ease = (t: number) => t * t * (3 - 2 * t);
    return (x: number, y: number, z: number) => {
      const k = cells / N;
      const [x0, y0, z0] = [Math.floor(x * k), Math.floor(y * k), Math.floor(z * k)];
      const [tx, ty, tz] = [ease(x * k - x0), ease(y * k - y0), ease(z * k - z0)];
      const row = (b: number, c: number) => at(x0, b, c) * (1 - tx) + at(x0 + 1, b, c) * tx;
      const face = (c: number) => row(y0, c) * (1 - ty) + row(y0 + 1, c) * ty;
      return face(z0) * (1 - tz) + face(z0 + 1) * tz;
    };
  };
  /** One point per cell; the value is high near a point, which makes round puffs. */
  const puffs = (cells: number) => {
    const pts = Float32Array.from({ length: cells ** 3 * 3 }, r);
    return (x: number, y: number, z: number) => {
      const k = cells / N;
      const [fx, fy, fz] = [x * k, y * k, z * k];
      const [x0, y0, z0] = [Math.floor(fx), Math.floor(fy), Math.floor(fz)];
      let near = 1;
      for (let c = z0 - 1; c <= z0 + 1; c++)
        for (let b = y0 - 1; b <= y0 + 1; b++)
          for (let a = x0 - 1; a <= x0 + 1; a++) {
            const i =
              ((((c + cells) % cells) * cells + ((b + cells) % cells)) * cells + ((a + cells) % cells)) * 3;
            const dx = a + pts[i] - fx;
            const dy = b + pts[i + 1] - fy;
            const dz = c + pts[i + 2] - fz;
            near = Math.min(near, dx * dx + dy * dy + dz * dz);
          }
      return 1 - Math.sqrt(near);
    };
  };
  const [s1, s2, s3] = [4, 8, 16].map(smooth);
  const [p1, p2, p3] = [4, 8, 16].map(puffs);
  let i = 0;
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const mid = p2(x, y, z);
        const fine = p3(x, y, z);
        const soft = s1(x, y, z) * 0.57 + s2(x, y, z) * 0.28 + s3(x, y, z) * 0.15;
        const billow = p1(x, y, z) * 0.6 + mid * 0.27 + fine * 0.13;
        out[i++] = 255 * step(0.12, 0.88, soft * 0.5 + billow * 0.5);
        out[i++] = 255 * Math.min(1, mid * 0.6 + fine * 0.4);
      }
  const t = new THREE.Data3DTexture(out, N, N, N);
  t.format = THREE.RGFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export interface DeckMaps {
  map: THREE.Texture;
  /** Only for tiers that can use them. */
  normal?: THREE.Texture;
  rough?: THREE.Texture;
}

/** Bolted metal decking: plates, seams, scuffs along the driven lines, stains and worn paint. */
export const deckMaps = (size: number, relief: boolean) =>
  keep(`deck${size}${relief}`, () => paintDeck(size, relief));
function paintDeck(size: number, relief: boolean): DeckMaps {
  const [col, g] = canvas(size, size);
  const [hgt, b] = canvas(size, size);
  const [rgh, f] = canvas(size, size);
  const u = size / 512;
  const r = rng(7);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  f.fillStyle = '#9a9a9a';
  f.fillRect(0, 0, size, size);
  const xs = [0, 64, 176, 336, 448, 512];
  for (let i = 0; i < 5; i++) {
    const h = i % 2 ? 256 : 128;
    for (let y = 0; y < 512; y += h) {
      const [px, py, pw, ph] = [xs[i] * u, y * u, (xs[i + 1] - xs[i]) * u, h * u];
      const t = 168 + r() * 34;
      g.fillStyle = `rgb(${t},${t + 2},${t + 4})`;
      g.fillRect(px, py, pw, ph);
      f.fillStyle = `rgba(0,0,0,${r() * 0.18})`;
      f.fillRect(px, py, pw, ph);
      // A dark seam with a lit lip reads as a real gap between plates.
      g.fillStyle = 'rgba(28,32,38,.85)';
      g.fillRect(px, py, pw, 1.6 * u);
      g.fillRect(px, py, 1.6 * u, ph);
      g.fillStyle = 'rgba(255,255,255,.22)';
      g.fillRect(px, py + 1.6 * u, pw, u);
      b.fillStyle = '#202020';
      b.fillRect(px, py, pw, 2.5 * u);
      b.fillRect(px, py, 2.5 * u, ph);
      for (const bx of [9, xs[i + 1] - xs[i] - 9])
        for (const by of [10, h - 10]) {
          g.fillStyle = 'rgba(40,44,50,.7)';
          g.beginPath();
          g.arc(px + bx * u, py + by * u, 1.3 * u, 0, 7);
          g.fill();
          b.fillStyle = '#d0d0d0';
          b.beginPath();
          b.arc(px + bx * u, py + by * u, 1.2 * u, 0, 7);
          b.fill();
        }
    }
  }
  // Long scorch and scuff marks where craft actually run.
  for (let i = 0; i < 90; i++) {
    const x = (256 + (r() + r() + r() - 1.5) * 210) * u;
    const y = r() * size;
    const len = (60 + r() * 320) * u;
    const w = (0.6 + r() * 3.5) * u;
    const a = 0.05 + r() * 0.13;
    for (const wrap of [0, -size]) {
      g.fillStyle = r() > 0.25 ? `rgba(22,24,28,${a})` : `rgba(235,240,245,${a * 0.9})`;
      g.fillRect(x, y + wrap, w, len);
      f.fillStyle = `rgba(0,0,0,${a * 1.4})`;
      f.fillRect(x, y + wrap, w, len);
    }
  }
  // Worn centre dashes.
  g.fillStyle = 'rgba(232,236,238,.8)';
  g.fillRect(253 * u, 90 * u, 6 * u, 190 * u);
  const n = noise(size, 4, 6, 31);
  const px = g.getImageData(0, 0, size, size);
  const rp = f.getImageData(0, 0, size, size);
  for (let i = 0; i < n.length; i++) {
    const grime = Math.max(0, n[i] - 0.5) * 150;
    const grain = (r() - 0.5) * 13;
    for (let k = 0; k < 3; k++) px.data[i * 4 + k] += grain - grime * (k === 2 ? 1.05 : 0.95);
    for (let k = 0; k < 3; k++) rp.data[i * 4 + k] += grime * 1.1 + grain;
  }
  g.putImageData(px, 0, 0);
  f.putImageData(rp, 0, 0);
  if (!relief) return { map: texture(col, true) };
  // Plates are never quite flat, and the surface between seams is pitted.
  const hp = b.getImageData(0, 0, size, size);
  for (let i = 0; i < n.length; i++) hp.data[i * 4] += (n[i] - 0.5) * 70 + (r() - 0.5) * 9;
  b.putImageData(hp, 0, 0);
  return { map: texture(col, true), normal: normals(hgt, 1.5), rough: texture(rgh, false) };
}

/** Dark lava plains and ray-splashed craters. */
export const moonMap = (tones: [string, string, string]) => keep('moon', () => paintMoon(tones));
function paintMoon(tones: [string, string, string]): THREE.Texture {
  const size = 512;
  const [k, g] = canvas(size, size);
  const plains = noise(size, 4, 5, 5);
  const grit = noise(size, 32, 4, 9);
  const c = tones.map((t) => new THREE.Color(t).convertLinearToSRGB());
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const sea = THREE.MathUtils.smoothstep(plains[i], 0.42, 0.58);
    const m = Math.min(1, Math.max(0, 0.15 + sea * 0.6 + (grit[i] - 0.5) * 0.5));
    const tone = m < 0.5 ? c[0].clone().lerp(c[1], m * 2) : c[1].clone().lerp(c[2], m * 2 - 1);
    img.data.set([tone.r * 255, tone.g * 255, tone.b * 255, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  const r = rng(23);
  for (let i = 0; i < 260; i++) {
    const rad = 1.5 + r() ** 5 * 20;
    const y = size * (0.12 + r() * 0.76);
    // The sheet wraps around the sphere at twice its height, so draw craters narrow.
    g.setTransform(0.5, 0, 0, 1, r() * size, y);
    const pit = g.createRadialGradient(0, 0, 0, 0, 0, rad * 1.5);
    pit.addColorStop(0, 'rgba(40,42,52,.3)');
    pit.addColorStop(0.55, 'rgba(40,42,52,.34)');
    pit.addColorStop(0.68, 'rgba(250,250,255,.45)');
    pit.addColorStop(1, 'rgba(250,250,255,0)');
    g.fillStyle = pit;
    g.fillRect(-rad * 1.5, -rad * 1.5, rad * 3, rad * 3);
  }
  g.resetTransform();
  return texture(k, true);
}

/** Cladding and a scatter of lit windows for the towers. */
export interface TowerMaps {
  map: THREE.Texture;
  glow: THREE.Texture;
  surface: THREE.Texture;
  normal: THREE.Texture;
}
export const towerMaps = () => keep('tower', paintTower);
function paintTower(): TowerMaps {
  const [k, g] = canvas(128, 512);
  const [e, l] = canvas(128, 512);
  // Green is roughness and blue is metalness, as in glTF.
  const [w, q] = canvas(128, 512);
  // Windows sit back from the frame, and a ledge runs under each plant floor.
  const [hk, hg] = canvas(128, 512);
  hg.fillStyle = '#b0b0b0';
  hg.fillRect(0, 0, 128, 512);
  q.fillStyle = 'rgb(0,215,20)';
  q.fillRect(0, 0, 128, 512);
  const r = rng(19);
  g.fillStyle = '#8d949c';
  g.fillRect(0, 0, 128, 512);
  l.fillStyle = '#000';
  l.fillRect(0, 0, 128, 512);
  for (let y = 0; y < 512; y += 8) {
    // Plant floors break up the glass, and offices light up in runs rather than one pane at a time.
    if (y % 128 === 64) {
      hg.fillStyle = '#ffffff';
      hg.fillRect(0, y + 2, 128, 4);
      continue;
    }
    let run = 0;
    let lamp = '';
    for (let x = 0; x < 128; x += 8) {
      // Glass picks up a bit of sky, more in some panes than others.
      const t = 62 + r() * 70;
      g.fillStyle = `rgb(${t * 0.85},${t},${t * 1.15})`;
      g.fillRect(x + 1, y + 2, 6, 5);
      q.fillStyle = `rgb(0,${Math.round(24 + r() * 34)},215)`;
      q.fillRect(x + 1, y + 2, 6, 5);
      hg.fillStyle = '#404040';
      hg.fillRect(x + 1, y + 2, 6, 5);
      if (run-- <= 0 && r() > 0.93) {
        run = Math.floor(r() * 5);
        lamp = r() > 0.35 ? '#e8bd80' : '#9cc3d8';
      }
      if (run >= 0 && lamp) {
        l.fillStyle = lamp;
        l.fillRect(x + 1, y + 2, 6, 5);
      }
    }
  }
  return {
    map: texture(k, true),
    glow: texture(e, true),
    surface: texture(w, false),
    normal: normals(hk, 1.1),
  };
}

/** Panel lines, a racing stripe, number and road dirt, in the craft's own paint. */
const PANELS = [70, 150, 228, 330, 356, 452];

/** Panel gaps, rivets and access hatches, shared by every hull. */
export const hullNormal = () =>
  keep('hull', () => {
    const [k, g] = canvas(512, 1024);
    g.fillStyle = '#a0a0a0';
    g.fillRect(0, 0, 512, 1024);
    g.fillStyle = '#303030';
    for (const y of PANELS) g.fillRect(0, y * 2 - 2, 512, 4);
    for (const x of [58, 198]) g.fillRect(x * 2 - 2, 140, 4, 764);
    g.fillStyle = '#e8e8e8';
    for (const y of PANELS)
      for (let x = 12; x < 512; x += 20) {
        g.beginPath();
        g.arc(x, y * 2 + 10, 2, 0, 7);
        g.fill();
      }
    g.strokeStyle = '#383838';
    g.lineWidth = 3;
    for (const [x, y] of [
      [180, 190],
      [300, 190],
      [150, 520],
      [330, 520],
    ])
      g.strokeRect(x, y, 46, 70);
    return normals(k, 1.3);
  });

/** All liveries of one race side by side, so that the grid shares a single material. */
export function liveries(crews: CraftStyle[], slots: number): THREE.Texture {
  return keep(`livery${crews.map((c) => `${c.paint}.${c.trim}.${c.pattern}.${c.number}`).join()}`, () => {
    const [k, g] = canvas(256 * slots, 512);
    crews.forEach((c, i) => g.drawImage(livery(c), i * 256, 0));
    return texture(k, true, false);
  });
}

function livery({ paint, trim, pattern, number }: CraftStyle): HTMLCanvasElement {
  const [k, g] = canvas(256, 512);
  const c = new THREE.Color(paint);
  const css = (m: number) => `#${c.clone().multiplyScalar(m).getHexString()}`;
  const r = rng(number * 97 + 5);
  g.fillStyle = css(1);
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = css(0.35);
  g.fillRect(0, 0, 40, 512);
  g.fillRect(216, 0, 40, 512);
  const accent = new THREE.Color(trim);
  g.fillStyle = `#${accent.getHexString()}`;
  // Columns run round the hull with its top in the middle; rows run from tail to nose.
  if (pattern === 0) {
    g.fillRect(104, 0, 12, 512);
    g.fillRect(140, 0, 12, 512);
  } else if (pattern === 1) g.fillRect(100, 0, 56, 512);
  else if (pattern === 2)
    for (let y = 150; y < 380; y += 62) {
      g.beginPath();
      for (const [x, d] of [
        [44, 0],
        [128, 54],
        [212, 0],
        [212, 26],
        [128, 80],
        [44, 26],
      ])
        g.lineTo(x, y + d);
      g.fill();
    }
  else if (pattern === 3) g.fillRect(128, 0, 88, 512);
  else if (pattern === 4)
    for (let x = -80; x < 256; x += 44) {
      g.beginPath();
      for (const [dx, y] of [
        [0, 130],
        [22, 130],
        [82, 200],
        [60, 200],
      ])
        g.lineTo(x + dx, y);
      g.fill();
    }
  else if (pattern === 6) {
    for (let y = 0; y < 7; y++)
      for (let x = y % 2; x < 7; x += 2) g.fillRect(44 + x * 24, 150 + y * 28, 24, 28);
  } else if (pattern === 7)
    for (const x of [76, 164]) {
      // A bolt down either side, from nose to tail.
      g.beginPath();
      for (const [dx, y] of [
        [14, 500],
        [-16, 300],
        [2, 300],
        [-12, 90],
        [22, 330],
        [4, 330],
      ])
        g.lineTo(x + dx, y);
      g.fill();
    }
  else if (pattern === 8) {
    // Tongues of fire that start at the nose and lick back.
    g.beginPath();
    g.moveTo(40, 512);
    g.lineTo(40, 360);
    for (let i = 0; i < 6; i++) {
      const x = 40 + i * 30;
      g.quadraticCurveTo(x + 2, 300, x + 14, 190 + (i % 2) * 70);
      g.quadraticCurveTo(x + 18, 330, x + 30, 350);
    }
    g.lineTo(216, 512);
    g.fill();
  } else if (pattern === 9)
    for (let i = 0; i < 34; i++) {
      g.fillStyle = i % 3 ? css(0.5 + (i % 4) * 0.15) : `#${accent.getHexString()}`;
      g.beginPath();
      g.ellipse(40 + r() * 176, r() * 512, 14 + r() * 22, 9 + r() * 16, r() * 3, 0, 7);
      g.fill();
    }
  else if (pattern === 10) {
    const fade = g.createLinearGradient(0, 60, 0, 430);
    fade.addColorStop(0, css(1));
    fade.addColorStop(1, `#${accent.getHexString()}`);
    g.fillStyle = fade;
    g.fillRect(40, 0, 176, 512);
  } else if (pattern === 11)
    for (let i = 0; i < 22; i++) {
      const [x, y, size] = [48 + r() * 160, 20 + r() * 470, 5 + r() * 11];
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI) / 5 - Math.PI / 2;
        const far = k % 2 ? size * 0.42 : size;
        g.lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far);
      }
      g.fill();
    }
  g.fillStyle = `#${accent.getHexString()}`;
  g.fillRect(72, 372, 112, 64);
  g.fillStyle = accent.getHSL({ h: 0, s: 0, l: 0 }).l > 0.4 ? '#14181d' : '#f2f4f5';
  g.font = '700 58px "Saira Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(number), 128, 406);
  g.strokeStyle = 'rgba(10,12,16,.55)';
  g.lineWidth = 1.5;
  for (const y of PANELS) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(256, y);
    g.stroke();
  }
  for (const x of [58, 198]) {
    g.beginPath();
    g.moveTo(x, 70);
    g.lineTo(x, 452);
    g.stroke();
  }
  // Heat-stained metal toward the exhausts.
  const soot = g.createLinearGradient(0, 0, 0, 130);
  soot.addColorStop(0, 'rgba(18,15,14,.85)');
  soot.addColorStop(0.5, 'rgba(40,30,26,.35)');
  soot.addColorStop(1, 'rgba(40,30,26,0)');
  g.fillStyle = soot;
  g.fillRect(0, 0, 256, 130);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = r() > 0.3 ? `rgba(14,14,16,${r() * 0.22})` : `rgba(240,240,240,${r() * 0.3})`;
    g.fillRect(r() * 256, r() ** 0.6 * 512, 0.6 + r() * 1.4, 2 + r() * 22);
  }
  return k;
}

/** Exhaust plume: white-hot core cooling to blue, with faint shock diamonds. */
let plume: THREE.Texture | null = null;
export function plumeMap() {
  if (plume) return plume;
  const [k, g] = canvas(64, 256);
  const img = g.createImageData(64, 256);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 64; x++) {
      const t = y / 255;
      const d = Math.abs(x - 31.5) / 32 / (1 - t * 0.55);
      const body = Math.max(0, 1 - d * d) ** 2 * (1 - t) ** 1.5;
      const core = Math.max(0, 1 - d * 2.6) * (1 - t) ** 2.5 * (0.75 + 0.25 * Math.cos(t * 42));
      const i = (y * 64 + x) * 4;
      img.data[i] = Math.min(255, 70 * body + 235 * core);
      img.data[i + 1] = Math.min(255, 135 * body + 225 * core);
      img.data[i + 2] = Math.min(255, 235 * body + 220 * core);
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return (plume = texture(k, true, false));
}

let soft: THREE.Texture | null = null;
/** Soft round falloff, used for contact shadows and glows. */
export function softDot() {
  if (soft) return soft;
  const [k, g] = canvas(64, 64);
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.4, 'rgba(255,255,255,.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return (soft = texture(k, true, false));
}

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface SkyOptions {
  zenith: string;
  horizon: string;
  glow: string;
  cloud: [string, string];
  cover: number;
  sun: THREE.Vector3;
  night: boolean;
  space?: [string, string];
  /** Towers on the horizon. */
  city?: boolean;
}

/** A full panorama: air scattering, sun glow, thin high cloud and a hazy far skyline. */
export const skyMap = (o: SkyOptions, width: number) =>
  keep(`sky${width}${o.zenith}${o.horizon}${o.cover}${o.city}`, () => paintSky(o, width));
function paintSky(o: SkyOptions, width: number): THREE.Texture {
  const height = width / 2;
  const [k, g] = canvas(width, height);
  const img = g.createImageData(width, height);
  const N = 256;
  const n = noise(N, 4, 7, 77);
  const sample = (x: number, y: number) => {
    const fx = (((x % 1) + 1) % 1) * N;
    const fy = (((y % 1) + 1) % 1) * N;
    const x0 = Math.floor(fx) % N;
    const y0 = Math.floor(fy) % N;
    const x1 = (x0 + 1) % N;
    const y1 = (y0 + 1) % N;
    const tx = fx % 1;
    const ty = fy % 1;
    return (
      (n[y0 * N + x0] * (1 - tx) + n[y0 * N + x1] * tx) * (1 - ty) +
      (n[y1 * N + x0] * (1 - tx) + n[y1 * N + x1] * tx) * ty
    );
  };
  const [zen, hor, glow, lit, shade] = [o.zenith, o.horizon, o.glow, ...o.cloud].map(rgb);
  const r = rng(41);
  const skyline = new Float32Array(width);
  for (let x = 0; o.city !== false && x < width;) {
    const w = 2 + Math.floor((r() * width) / 180);
    const tall = Math.max(0, sample(x / width, 0.3) - 0.34) * 0.24 * (0.35 + r());
    for (let i = 0; i < w && x < width; i++) skyline[x++] = tall;
  }
  for (let y = 0; y < height; y++) {
    const el = (0.5 - y / height) * Math.PI;
    const up = Math.sin(el);
    const flat = Math.cos(el);
    for (let x = 0; x < width; x++) {
      // Matches how SphereGeometry lays out its texture, seen from inside.
      const az = (x / width) * Math.PI * 2;
      const dx = -Math.cos(az) * flat;
      const dz = Math.sin(az) * flat;
      const s = Math.max(0, dx * o.sun.x + up * o.sun.y + dz * o.sun.z);
      if (o.space) {
        // A band of cloud right round the sky, tilted, with dust lanes through it.
        const band = Math.exp(-((up * 0.8 + dx * 0.5 + dz * 0.2) ** 2) * 9);
        const wisp =
          sample(az / 6.2831853, el * 0.3 + 0.5) * 0.6 + sample((az / 6.2831853) * 3, el + 0.2) * 0.4;
        const k = band * step(0.36, 0.72, wisp);
        let c = mix(zen, rgb(o.space[0]), k * 0.85);
        c = mix(c, rgb(o.space[1]), k * step(0.5, 0.8, sample((az / 6.2831853) * 2 + 0.4, el * 0.7)) * 0.8);
        c = mix(c, glow, s ** 90 * 0.5);
        const i = (y * width + x) * 4;
        const star = r() > 0.9992 ? 120 * r() : 0;
        for (let j = 0; j < 3; j++) img.data[i + j] = c[j] + (r() - 0.5) * 3 + star;
        img.data[i + 3] = 255;
        continue;
      }
      const h = Math.max(0, up);
      let c = mix(hor, zen, 1 - Math.exp(-h * 4.2));
      c = mix(c, glow, Math.min(1, s ** 6 * 0.32 * (1 - h * 0.5) + s ** 60 * 0.55));
      if (up > 0.015) {
        // Project onto a flat layer so clouds bunch up and flatten toward the horizon.
        const px = (dx / (up + 0.1)) * 0.085;
        const pz = (dz / (up + 0.1)) * 0.085;
        const d = sample(px, pz) * 0.68 + sample(px * 3.1 + 0.3, pz * 3.1) * 0.32;
        const edge = 0.66 - o.cover * 0.3;
        const body = step(edge, edge + 0.16, d) * step(0.015, 0.14, up);
        // Thinner toward the light means brighter; thick cores stay in shade.
        const toward = sample(px + o.sun.x * 0.02, pz + o.sun.z * 0.02);
        const bright = Math.min(1, Math.max(0, 0.55 + (d - toward) * 3.2 + s ** 4 * 0.5 - (d - edge) * 1.1));
        // Only a thin high veil: the real clouds are volumetric and drawn by clouds.ts.
        c = mix(c, mix(shade, lit, bright), body * 0.25);
      }
      // Meets the colour of the haze at eye level, so ground and sky have no seam.
      c = mix(hor, c, step(-0.01, 0.1, up));
      if (up > -0.02 && up < skyline[x]) c = mix(hor, shade, o.night ? 0.45 : 0.3);
      const i = (y * width + x) * 4;
      // A little dither hides banding in the long gradients.
      const grain = (r() - 0.5) * 2.5;
      img.data[i] = c[0] + grain;
      img.data[i + 1] = c[1] + grain;
      img.data[i + 2] = c[2] + grain;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return texture(k, true);
}

/** City blocks from above, tileable: roofs with plant rooms, shadows, streets and traffic. */
export const groundMap = (roof: string, street: string, lights: number, size: number) =>
  keep(`ground${roof}${street}${lights}${size}`, () => paintGround(roof, street, lights, size));
function paintGround(roof: string, street: string, lights: number, size: number): THREE.Texture {
  const [k, g] = canvas(size, size);
  const u = size / 512;
  const r = rng(63);
  const [rc, sc] = [rgb(roof), rgb(street)];
  const css = (c: RGB, m = 1) => `rgb(${c.map((v) => Math.min(255, v * m) | 0).join()})`;
  g.fillStyle = css(sc);
  g.fillRect(0, 0, size, size);
  for (let by = 0; by < 512; by += 64)
    for (let bx = 0; bx < 512; bx += 64) {
      if (r() > 0.9) {
        g.fillStyle = `rgba(70,92,62,${0.75 - lights * 0.55})`;
        g.fillRect((bx + 7) * u, (by + 7) * u, 50 * u, 50 * u);
        continue;
      }
      const cut = 18 + r() * 24;
      for (const [x, y, w, h] of [
        [7, 7, cut, 50],
        [9 + cut, 7, 48 - cut, 22 + r() * 8],
        [9 + cut, 40, 48 - cut, 17],
      ]) {
        g.fillStyle = 'rgba(0,0,0,.45)';
        g.fillRect((bx + x + 3) * u, (by + y + 3) * u, w * u, h * u);
        g.fillStyle = css(rc, 0.65 + r() * 0.6);
        g.fillRect((bx + x) * u, (by + y) * u, w * u, h * u);
        for (let i = 0; i < 4; i++) {
          g.fillStyle = css(rc, 0.45 + r() * 0.9);
          g.fillRect(
            (bx + x + r() * (w - 6)) * u,
            (by + y + r() * (h - 6)) * u,
            (2 + r() * 4) * u,
            (2 + r() * 4) * u,
          );
        }
      }
    }
  const dot = (x: number, y: number, s: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x * u, y * u, s * u, s * u);
  };
  for (let i = 0; i < 900; i++) {
    if (r() > lights * 0.9 + 0.1) continue;
    const lane = Math.floor(r() * 8) * 64 + (r() > 0.5 ? 1 : 4);
    const at = r() * 512;
    const c = r() > 0.45 ? 'rgba(255,226,176,.95)' : 'rgba(255,92,64,.9)';
    if (r() > 0.5) dot(lane, at, 1.6, c);
    else dot(at, lane, 1.6, c);
  }
  return texture(k, true);
}

const BRANDS: [string, string, string][] = [
  ['CALDER FREIGHT', '#d8e0e6', '#17324a'],
  ['OSEI OPTICS', '#16191d', '#f2c14b'],
  ['RENN HYDRAULICS', '#a92f26', '#f4efe8'],
  ['HALDEN TYRE & LIFT', '#f0f0ec', '#1d1f22'],
  ['VANCE AERO', '#1b5b57', '#eaf5f2'],
];
export const BOARD_COUNT = BRANDS.length;
/** Invented trackside sponsors, one per row. */
export const boardMap = () => keep('board', paintBoards);
function paintBoards(): THREE.Texture {
  const [k, g] = canvas(512, 64 * BRANDS.length);
  const r = rng(8);
  BRANDS.forEach(([name, back, ink], i) => {
    g.fillStyle = back;
    g.fillRect(0, i * 64, 512, 64);
    g.fillStyle = ink;
    g.fillRect(0, i * 64 + 56, 512, 4);
    g.font = '700 44px "Saira Condensed", "Arial Narrow", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 256, i * 64 + 31, 480);
    for (let j = 0; j < 60; j++) {
      g.fillStyle = `rgba(30,26,22,${r() * 0.16})`;
      g.fillRect(r() * 512, i * 64 + r() * 40, 1 + r() * 3, 6 + r() * 30);
    }
  });
  return texture(k, true, false);
}

/** A player's name, to float above their craft. The caller owns it. */
export function nameTag(name: string): THREE.Sprite {
  const [k, g] = canvas(256, 48);
  g.font = '600 34px "Saira Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(6,9,14,.8)';
  g.strokeText(name, 128, 26, 240);
  g.fillStyle = '#fff';
  g.fillText(name, 128, 26, 240);
  const tag = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture(k, true, false),
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  tag.scale.set(5.4, 1, 1);
  tag.renderOrder = 21;
  return tag;
}

/** Tileable grey noise for anything that flows. Stored as plain numbers, not as a colour. */
export const wavesMap = () =>
  keep('waves', () => {
    const N = 256;
    const n = noise(N, 6, 5, 19);
    const [k, g] = canvas(N, N);
    const img = g.createImageData(N, N);
    n.forEach((v, i) => {
      const c = Math.min(255, Math.max(0, (v - 0.5) * 1.7 + 0.5) * 255);
      img.data.set([c, c, c, 255], i * 4);
    });
    g.putImageData(img, 0, 0);
    return texture(k, false);
  });

const WORLDS: Record<string, string[]> = {
  mercury: ['#5d5650', '#8d847a', '#b3a99c'],
  venus: ['#b8803e', '#e0b56c', '#f6e0ac'],
  mars: ['#7d3419', '#b9562c', '#dc8a56'],
  jupiter: ['#8f5f40', '#d8b48c', '#f3e6d0', '#b57450', '#ecd3b0'],
  saturn: ['#b3935f', '#dcc48c', '#f2e2b8', '#c9ac72'],
  uranus: ['#7fd0d4', '#a4e6e6', '#c4f4f0'],
  neptune: ['#2340a8', '#3a66dc', '#6e97f2'],
};
/** The face of a planet, wrapped round a ball. Giants have bands, small ones have craters. */
export const planetMap = (kind: string) =>
  keep(`planet${kind}`, () => {
    const [W, H] = kind === 'rings' ? [256, 4] : [512, 256];
    const [k, g] = canvas(W, H);
    const img = g.createImageData(W, H);
    const N = 256;
    const n = noise(N, 4, 6, kind.length * 31 + kind.charCodeAt(0));
    const at = (x: number, y: number) => n[((((y | 0) % N) + N) % N) * N + ((((x | 0) % N) + N) % N)];
    const tones = (WORLDS[kind] ?? ['#000000']).map(rgb);
    const banded = ['jupiter', 'saturn', 'uranus', 'neptune'].includes(kind);
    const pick = (v: number): RGB => {
      const t = Math.min(0.9999, Math.max(0, v)) * (tones.length - 1);
      return mix(tones[Math.floor(t)], tones[Math.floor(t) + 1] ?? tones[0], t % 1);
    };
    const [sea, deep, land, sand, white]: RGB[] = [
      [22, 74, 132],
      [10, 38, 88],
      [58, 104, 52],
      [150, 128, 84],
      [240, 246, 250],
    ];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = at(x / 2, y);
        const lat = Math.abs(y / H - 0.5) * 2;
        let c: RGB;
        let a = 255;
        if (kind === 'rings') {
          const t = x / W;
          const gap = Math.abs(t - 0.62) < 0.035 ? 0 : 1;
          c = mix([150, 126, 92], [236, 220, 184], at(x * 1.5, 9));
          a = 235 * gap * step(0, 0.06, t) * step(1, 0.94, t) * (0.35 + at(x * 2.3, 40) * 0.9);
        } else if (kind === 'earth') {
          c = v > 0.53 ? mix(land, sand, step(0.56, 0.7, v)) : mix(deep, sea, step(0.3, 0.53, v));
          if (lat + (v - 0.5) * 0.4 > 0.84) c = white;
          c = mix(c, white, step(0.52, 0.7, at(x / 2 + 70, y * 2 + 30)) * 0.85);
        } else if (banded) {
          const wob = (v - 0.5) * (kind === 'jupiter' ? 0.16 : 0.05);
          const f = (y / H + wob) * (kind === 'neptune' || kind === 'uranus' ? 2.2 : 7);
          c = pick(0.5 + 0.5 * Math.sin(f * Math.PI * 2 + Math.sin(f * 5)));
          const spot = Math.hypot((x - W * 0.3) / 34, (y - H * 0.64) / 17);
          if (kind === 'jupiter' && spot < 1) c = mix([178, 74, 42], c, spot ** 3);
        } else {
          c = pick(step(0.25, 0.75, v));
          if (kind === 'mars' && lat > 0.9) c = white;
        }
        img.data.set([c[0], c[1], c[2], a], (y * W + x) * 4);
      }
    g.putImageData(img, 0, 0);
    if (kind === 'mercury') {
      const r = rng(5);
      for (let i = 0; i < 90; i++) {
        const [x, y, s] = [r() * W, 20 + r() * (H - 40), 2 + r() ** 3 * 16];
        g.fillStyle = 'rgba(30,26,24,.35)';
        g.beginPath();
        g.arc(x, y, s, 0, 7);
        g.fill();
        g.strokeStyle = 'rgba(230,222,210,.3)';
        g.stroke();
      }
    }
    return texture(k, true);
  });
