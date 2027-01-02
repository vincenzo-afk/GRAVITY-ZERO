/** A phone or tablet: fingers are the main pointer. `?touch` forces it for testing. */
export const isMobile =
  new URLSearchParams(location.search).has('touch') ||
  matchMedia('(pointer: coarse) and (hover: none)').matches;

/** Changes when the player first uses a finger, or goes back to keys. */
export const device = { touch: isMobile };

/** Whether WebGL runs on the processor. Filled in by the renderer before any scene is built. */
export const gpu = {
  software: false,
  /** Longest side of a picture it can draw. */
  limit: 4096,
  /** Pictures a second the screen can show, or 0 while unknown. */
  hz: 0,
};

/** The picture sizes on offer, by lines. All are 16 to 9, and other shapes get as many pixels. */
export const LINES = [720, 1080, 1440, 2160, 4320] as const;
export const pixelsOf = (lines: number) => (lines * lines * 16) / 9;
/** Whether this device can draw that many lines at all. It says nothing about how fast. */
export const canDraw = (lines: number) =>
  // A processor would take seconds over each picture, and phones run out of memory beyond 4K.
  (lines * 16) / 9 <= gpu.limit && lines <= (gpu.software ? 1080 : isMobile ? 2160 : 4320);
