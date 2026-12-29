import { sameOriginPath } from '@/lib/safeRedirect';

// Where to go after a sign-in that leaves the sign-in page: company sign-on, a
// social account, or a mailed link (which opens in another tab, so
// localStorage and not sessionStorage). Kept in the browser and not handed to
// the identity provider: an address can name a record. The link in the mail
// opened on another device simply ends on the person's home page.
const KEY = 'signin-target';
const MAX_AGE_MS = 30 * 60 * 1000;

/** Called by the sign-in page. Without a target it forgets an earlier one. */
export function rememberSignInTarget(target: string | null, now = Date.now()): void {
  try {
    if (target) localStorage.setItem(KEY, JSON.stringify({ target, at: now }));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage disabled: the sign-in ends on the home page.
  }
}

/** Read once, then gone. The value goes through sameOriginPath like every ?callbackUrl. */
export function takeSignInTarget(fallback: string, now = Date.now()): string {
  try {
    const raw = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { target?: unknown; at?: unknown }) : null;
    if (typeof saved?.target !== 'string' || typeof saved.at !== 'number' || now - saved.at > MAX_AGE_MS) return fallback;
    return sameOriginPath(saved.target, fallback);
  } catch {
    return fallback;
  }
}
