import type { WebGLRenderer } from 'three';

/** Milliseconds between looks, and how alike the samples of a blank picture are, out of 255. */
const EVERY = 1500;
const ALIKE = 7;
const ROWS = [0.3, 0.42, 0.55];
const BLOCKS = 12;

/** Whether pixels from the middle of the picture, where the craft is, are all one colour. */
export function flat(px: Uint8Array): boolean {
  const n = Math.floor(px.length / 4 / BLOCKS);
  if (!n) return false;
  for (let c = 0; c < 3; c++) {
    let low = Infinity;
    let high = -Infinity;
    for (let b = 0; b < BLOCKS; b++) {
      let sum = 0;
      for (let i = b * n; i < (b + 1) * n; i++) sum += px[i * 4 + c];
      low = Math.min(low, sum / n);
      high = Math.max(high, sum / n);
    }
    if (high - low > ALIKE) return false;
  }
  return true;
}

/**
 * Looks now and then at whether there is a picture at all. The pixels are copied on the graphics card and collected
 * a few frames later, so that drawing never waits for them.
 */
export class Watch {
  private buffer: WebGLBuffer | null = null;
  private ready: WebGLSync | null = null;
  private size = 0;
  private next = 0;
  private bad = 0;

  /** Call after drawing. True once two looks in a row found nothing. */
  blank(gl: WebGLRenderer): boolean {
    const g = gl.getContext() as WebGL2RenderingContext;
    const now = performance.now();
    if (this.ready) {
      if (g.getSyncParameter(this.ready, g.SYNC_STATUS) !== g.SIGNALED) return false;
      g.deleteSync(this.ready);
      this.ready = null;
      const px = new Uint8Array(this.size);
      g.bindBuffer(g.PIXEL_PACK_BUFFER, this.buffer);
      g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, px);
      g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
      this.bad = flat(px) ? this.bad + 1 : 0;
      if (this.bad < 2) return false;
      this.bad = 0;
      return true;
    }
    if (now < this.next) return false;
    this.next = now + EVERY;
    const w = g.drawingBufferWidth >> 1;
    const size = w * 4 * ROWS.length;
    if (!w) return false;
    this.buffer ??= g.createBuffer();
    g.bindBuffer(g.PIXEL_PACK_BUFFER, this.buffer);
    if (size !== this.size) g.bufferData(g.PIXEL_PACK_BUFFER, (this.size = size), g.STREAM_READ);
    gl.setRenderTarget(null);
    ROWS.forEach((y, i) =>
      g.readPixels(w >> 1, Math.floor(g.drawingBufferHeight * y), w, 1, g.RGBA, g.UNSIGNED_BYTE, i * w * 4),
    );
    g.bindBuffer(g.PIXEL_PACK_BUFFER, null);
    this.ready = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
    return false;
  }
}
