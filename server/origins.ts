/** Sites that carry the game. Only pages from these may use a race server that runs somewhere else. */
const SITES = [
  'vincenzo-afk.github.io',
  'itch.zone',
  'itch.io',
  'gamejolt.net',
  'gamejolt.com',
  'crazygames.com',
  'y8.com',
  // The Android app, and builds tried out on a developer's computer.
  'appassets.androidplatform.net',
  'localhost',
  '127.0.0.1',
];

/** Whether a page may connect: one from this same address, or from a site that carries the game. */
export function welcome(origin: string | null | undefined, host: string | null | undefined) {
  if (!origin) return true;
  try {
    const from = new URL(origin);
    return from.host === host || SITES.some((s) => from.hostname === s || from.hostname.endsWith(`.${s}`));
  } catch {
    return false;
  }
}
