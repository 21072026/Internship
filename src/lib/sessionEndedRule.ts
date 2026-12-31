// When a page that is still open has lost its session (#4909). Pure, so the unit
// spec can pin it.

const ACCOUNT_AREAS = [
  '/account', '/admin', '/affiliate', '/announcements', '/company', '/mentor', '/mentors', '/messages',
  '/notifications', '/portal', '/sales', '/security-setup', '/source', '/todos', '/weekly-reports',
];

/** A page that shows nothing without an account. A public page goes on without one. */
export function needsAccount(pathname: string): boolean {
  return ACCOUNT_AREAS.some((area) => pathname === area || pathname.startsWith(`${area}/`));
}

/**
 * What `/api/auth/session` says about this browser. next-auth reads a dropped
 * connection as "signed out", so the page asks again before it says so.
 */
export type SessionAnswer = 'ended' | 'alive' | 'unknown';

export function readSessionAnswer(status: number | null, body: unknown): SessionAnswer {
  if (status !== 200 || !body || typeof body !== 'object') return 'unknown';
  return (body as { user?: unknown }).user ? 'alive' : 'ended';
}
