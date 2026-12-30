// Whose pushes may this browser receive? Dependency-free, pinned by
// scripts/test/push-session.test.mjs; src/components/PushSession.tsx acts on it.
//
// A push subscription belongs to a browser profile, not to a session, so it has
// to be tied to one by hand: signing out removes it (src/lib/signOutClient.ts),
// and the next sign-in of THE SAME person brings it back. Two facts are kept in
// localStorage for that: the account the subscription was made for (the owner),
// and whether a sign-out has happened since (pending).
//
// Only a sign-in restores it, never a plain page load: a browser revoked from the
// device list on /account stays revoked until its owner signs in there again,
// which is also how the native app behaves (POST /api/push/native, `refresh`).

export interface PushSessionFacts {
  /** NextAuth's session status, without `loading`. */
  signedIn: boolean;
  userId: string | null;
  /** An admin looking through somebody else's account. */
  impersonating: boolean;
  /** The browser switch on /account is on and permission is granted. */
  wanted: boolean;
  owner: string | null;
  pending: boolean;
}

/**
 * - `hold`: nobody is signed in; the next sign-in may restore.
 * - `adopt`: a subscription from before the owner was recorded; ask the server whose it is.
 * - `restore`: the owner is back; subscribe again.
 */
export type PushSessionStep = 'none' | 'hold' | 'adopt' | 'restore';

export function pushSessionStep(f: PushSessionFacts): PushSessionStep {
  if (!f.wanted) return 'none';
  if (!f.signedIn) return f.owner && !f.pending ? 'hold' : 'none';
  if (f.impersonating || !f.userId) return 'none';
  if (!f.owner) return 'adopt';
  return f.pending && f.owner === f.userId ? 'restore' : 'none';
}

/** Refusals of one endpoint in a row before its row is dropped. */
export const MAX_REFUSALS = 5;
/** The same for a push service that could not be reached: an outage says nothing about the device. */
export const MAX_UNREACHABLE = 50;

/** How many consecutive failures drop a browser subscription, given how the last one failed. */
export function failureCeiling(status: number | undefined): number {
  const refused = status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
  return refused ? MAX_REFUSALS : MAX_UNREACHABLE;
}
