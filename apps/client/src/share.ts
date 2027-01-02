import { challengeLink } from '@gz/game-core';
import { device } from './device';
import { settings } from './settings';
import { el } from './ui/dom';

export const REPO = 'https://github.com/vincenzo-afk/GRAVITY-ZERO';
/** Where anyone can play without installing anything, so links always lead there. */
const SITE = 'https://vincenzo-afk.github.io/GRAVITY-ZERO/';
/** Game portals do not allow links to other sites. */
export const linksOut = !['portal', 'crazygames'].includes(import.meta.env.MODE);

/** A link to a track, and to a lap to beat if one is given. */
export const inviteTo = (track: string, lap?: number) =>
  challengeLink(SITE, { track, lap, by: settings.name });

/** A link into a private race. */
export const inviteToRoom = (code: string) => `${SITE}?room=${code}`;

/** Hands a link to the phone's share sheet, or copies it and says so on the button. */
export async function share(text: string, url: string, button: HTMLElement) {
  if (device.touch && 'share' in navigator) {
    try {
      return await navigator.share({ title: 'GRAVITY ZERO', text, url });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    const was = [...button.childNodes];
    button.replaceChildren('Link copied');
    setTimeout(() => button.replaceChildren(...was), 1800);
  } catch {
    // Copying can be forbidden. The player can still select the link by hand.
    const field = el('input', { class: 'field link', readonly: true, value: url, 'aria-label': 'Link' });
    button.replaceWith(field);
    field.select();
  }
}
