import { isMobile } from './device';
import { settings } from './settings';

/** Pictures a second in menus, and the most while saving. */
const MENU = 30;
const SAVING = 60;

let onBattery = false;
interface Battery extends EventTarget {
  charging: boolean;
}
/** Only some browsers tell. The others count as plugged in, unless they run on a phone. */
void (navigator as { getBattery?: () => Promise<Battery> })
  .getBattery?.()
  .then((b) => {
    const look = () => (onBattery = !b.charging);
    b.addEventListener('chargingchange', look);
    look();
  })
  .catch(() => {});

/** Whether to go easy on the battery and keep the device cool. */
export const saving = () =>
  settings.power === 'save' || (settings.power === 'auto' && (isMobile || onBattery));

/**
 * Most pictures a second right now, or 0 to follow the screen. Many phones show 90 or 120, which takes up to twice
 * the energy of 60. `tired` is a device that cannot hold that, where an even 30 is cooler and looks steadier.
 */
export function rate(racing: boolean, tired: boolean): number {
  const most = (a: number, b: number) => (a ? Math.min(a, b) : b);
  if (!racing) return most(settings.fps, MENU);
  if (!saving()) return settings.fps;
  return most(settings.fps, tired ? 30 : SAVING);
}
