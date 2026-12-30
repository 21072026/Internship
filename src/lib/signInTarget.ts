import { sameOriginPath } from '@/lib/safeRedirect';

// Where to go after a sign-in that leaves the sign-in page: company sign-on, a
// social account, or a mailed link (which opens in another tab, so
// localStorage and not sessionStorage). Kept in the browser and not handed to
// the identity provider: an address can name a record. The link in the mail
// opened on another device simply ends on the person's home page.
const KEY = 'signin-target';
const MAX_AGE_MS = 30 * 60 * 1000;

/** Called by the sign-in and the registration page. Without a target it forgets an earlier one. */
export function rememberSignInTarget(target: string | null, now = Date.now()): void {
  try {
    if (target) localStorage.setItem(KEY, JSON.stringify({ target, at: now }));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage disabled: the sign-in ends on the home page.
  }
}

/** `/auth/signin` or `/auth/register`, carrying the page that was asked for, if any. */
export function withTarget(door: string, target: string | null): string {
  if (!target) return door;
  return `${door}${door.includes('?') ? '&' : '?'}callbackUrl=${encodeURIComponent(target)}`;
}

/** Read once, then gone. The value goes through sameOriginPath like every ?callbackUrl. */
export function takeSignInTarget(fallback: string, now = Date.now()): string {
  const target = peekSignInTarget(now);
  try {
    localStorage.removeItem(KEY);
  } catch {
    // As above.
  }
  return target ?? fallback;
}

/** The kept target, left in place: a confirmed address still has to sign in. */
export function peekSignInTarget(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { target?: unknown; at?: unknown }) : null;
    if (typeof saved?.target !== 'string' || typeof saved.at !== 'number' || now - saved.at > MAX_AGE_MS) return null;
    return sameOriginPath(saved.target, '') || null;
  } catch {
    return null;
  }
}
