/** A phone or tablet: fingers are the main pointer. `?touch` forces it for testing. */
export const isMobile =
  new URLSearchParams(location.search).has('touch') ||
  matchMedia('(pointer: coarse) and (hover: none)').matches;

/** Changes when the player first uses a finger, or goes back to keys. */
export const device = { touch: isMobile };

/** Whether WebGL runs on the processor. Filled in by the renderer before any scene is built. */
export const gpu = { software: false };
