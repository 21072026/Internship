import type { Prisma } from '@prisma/client';

/**
 * What switching an account on or off writes, besides `isActive`. One rule for
 * the account page (`PATCH /api/users/[id]`) and the list's bulk action: the
 * bulk one used to write the flag alone, so the people it closed stayed signed in.
 * After a deactivation the caller also runs `revokeAllTrustedDevices()`.
 */
export function activationColumns(
  active: boolean,
  { actorId, emailVerified, now = new Date() }: { actorId: string; emailVerified: boolean; now?: Date },
) {
  if (active) {
    return {
      isActive: true,
      // An admin decision outranks the self-service door, so activating always
      // clears the "waiting for an admin" flag.
      pendingApproval: false,
      // A human switching an account back on clears who switched it off
      // and restarts any roster-feed grace period from the next run
      // (#1966, docs/roster-feeds.md).
      deactivatedBy: null,
      rosterAbsentSince: null,
    } satisfies Prisma.UserUpdateManyMutationInput;
  }
  return {
    isActive: false,
    // Recorded so a roster feed can tell its own deactivation from a
    // human's: a feed reactivates only what a feed switched off (#1966).
    deactivatedBy: actorId,
    // A dispatcher who leaves stops being one (#3656): a later reactivation
    // must not silently bring the whole sales book back.
    salesDispatcher: false,
    // Set only for an account that never got in. An unverified sign-up still
    // holds a verification link, and clicking it would otherwise re-admit the
    // account it was just rejected from (src/app/api/auth/verify-email/route.ts).
    // A verified account is already barred there by its own `emailVerified`, so
    // parking it too buys no safety and costs it an honest sign-in message:
    // pendingApproval is exactly what lets /auth/signin tell "waiting for a
    // review" apart from "an admin switched you off" (#1085).
    pendingApproval: !emailVerified,
    // Switching an account off must also end the sessions it already has.
    // `isActive` is only ever read at sign-in, so on its own it leaves a
    // deactivated user signed in until their 12-hour JWT expires. The cutoff
    // makes lib/auth.ts reject every token minted before now. Deactivation
    // only: activating must not sign out sessions that do not exist.
    sessionsValidFrom: now,
  } satisfies Prisma.UserUpdateManyMutationInput;
}
