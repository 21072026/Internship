// An account somebody switched off (#4498) — by hand, by a roster feed, by
// leaving a company team, by erasure. The person cannot sign in, so a scheduled
// reminder or digest only leads to a door that refuses them.
//
// NOT the same as `isActive: false`. That flag also marks an account that has
// not been let in YET: one waiting for an admin (`pendingApproval`) or for its
// owner to confirm the address (`emailVerified: false`). Those people are on
// their way in and keep getting what they are sent.
//
// Dependency-free: scripts/test/switched-off-account.test.mjs runs it as is.

export const SWITCHED_OFF_SELECT = { isActive: true, pendingApproval: true, emailVerified: true } as const;

export interface SwitchedOffInput {
  isActive?: boolean | null;
  pendingApproval?: boolean | null;
  emailVerified?: boolean | null;
}

/** Columns nobody read answer `false`: a missing read must not silence a mail. */
export function accountSwitchedOff(user: SwitchedOffInput | null | undefined): boolean {
  if (!user || user.isActive !== false) return false;
  return user.pendingApproval !== true && user.emailVerified !== false;
}

/**
 * The bulk mails that are FOR people who are no longer active. The
 * re-engagement pool is joined by consent, its "leave the pool" link needs no
 * sign-in, and an archived candidate is exactly who it is about.
 */
const REACHES_SWITCHED_OFF: readonly string[] = ['re-engagement'];

/** Must this automated mail stay unsent because the account is switched off? */
export function switchedOffRefuses(user: SwitchedOffInput | null | undefined, mail: { bulkGroup: boolean; category?: string | null }): boolean {
  return mail.bulkGroup && !REACHES_SWITCHED_OFF.includes(mail.category ?? '') && accountSwitchedOff(user);
}
