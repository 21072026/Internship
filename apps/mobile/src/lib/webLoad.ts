// What the in-app web view does with each address it is about to load (#2775).
// Dependency-free so `npm test` pins it.

import { nativeRouteFor, type NativeRoute } from './nativeRoutes.ts';
import { isSameOrigin } from './products.ts';

export type LoadDecision =
  | { kind: 'load' }
  /** Open this native screen instead. */
  | { kind: 'native'; route: NativeRoute }
  /** Hand it to the phone: the browser, the mail app, the dialler, a meeting app. */
  | { kind: 'external' }
  | { kind: 'block' };

/**
 * Schemes a page may hand to the phone. A list of what is allowed, because a
 * page shows text other people wrote: `intent:`, `file:` or an unknown app's
 * scheme in a link must do nothing.
 */
const EXTERNAL_SCHEMES = new Set([
  'http', 'https', 'mailto', 'tel', 'sms', 'geo', 'webcal', 'zoommtg', 'zoomus', 'msteams', 'whatsapp',
]);

function schemeOf(url: string): string {
  return /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1].toLowerCase() ?? '';
}

/**
 * `isTopFrame` is false for a frame INSIDE the page (iOS reports those; Android
 * asks about http(s) only for the page itself). A frame is part of the page that
 * embeds it: the video call (JaaS) and an e-mail preview (`about:srcdoc`) are
 * other origins by design, and must neither open in the browser nor be refused.
 */
export function decideLoad(url: string, isTopFrame: boolean | undefined, origin: string): LoadDecision {
  const scheme = schemeOf(url);
  if (isTopFrame === false) {
    return ['http', 'https', 'about', 'blob', 'data'].includes(scheme) ? { kind: 'load' } : { kind: 'block' };
  }
  if (scheme === 'about' || url.startsWith(`blob:${origin}/`)) return { kind: 'load' };
  if ((scheme === 'http' || scheme === 'https') && isSameOrigin(url, origin)) {
    const u = new URL(url);
    const route = nativeRouteFor(u.pathname + u.search);
    return route ? { kind: 'native', route } : { kind: 'load' };
  }
  return { kind: EXTERNAL_SCHEMES.has(scheme) ? 'external' : 'block' };
}

/**
 * The page to come back to after the web view had to be rebuilt (its process
 * was killed, the load failed): where the person was, unless that is a page the
 * app never shows — the sign-in pages or a native screen's address.
 */
export function resumableUrl(url: string | null | undefined, origin: string): string | null {
  if (!url || decideLoad(url, true, origin).kind !== 'load' || !isSameOrigin(url, origin)) return null;
  return new URL(url).pathname.startsWith('/auth/') ? null : url;
}

/** The path of a file the page answered with, or null for anything the app may not fetch with its session. */
export function downloadPath(url: string, origin: string): string | null {
  if (!/^https?:/i.test(url) || !isSameOrigin(url, origin)) return null;
  const u = new URL(url);
  return u.pathname + u.search;
}

/** A gateway answer: the server is restarting or overloaded, and the body is not a page of ours. */
export function isGatewayError(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** A page whose process dies again this soon after a rebuild is what kills it. */
export const CRASH_LOOP_MS = 10_000;

export function afterCrash(lastRestart: number | null, now: number): 'rebuild' | 'give-up' {
  return lastRestart !== null && now - lastRestart < CRASH_LOOP_MS ? 'give-up' : 'rebuild';
}
