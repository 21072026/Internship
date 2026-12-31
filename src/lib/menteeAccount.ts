/**
 * Mentee records that are not (yet) accounts.
 *
 * A mentee a mentor types into the CRM is a *record* first: it is created with
 * a sentinel in the password column — never a bcrypt hash, so `bcrypt.compare`
 * can never match it — and, when the mentor doesn't know an address yet, a
 * generated stand-in e-mail on a domain that doesn't exist.
 *
 * Such a row can never sign in, and every recovery path is a dead end: both
 * `/api/auth/forgot` and `/api/admin/users/[id]/reset-password` only *mail* a
 * link, and that mail goes to the stand-in address. Registering with the real
 * address later creates a second, unrelated user, orphaning the interaction log
 * and stage history the mentor built up (#1123).
 *
 * The public application link (`POST /api/apply`) mints the same kind of row:
 * the account exists before the mentor has accepted or declined, so there is
 * something for the applicant to set a password on. It is the largest source of
 * these records by far — and #1780 found it was the one source the list below
 * did not know about.
 *
 * `isPendingActivation` marks exactly the rows that a mentor/admin may still
 * correct and turn into a real login via `PATCH /api/mentor/mentees/[id]`.
 */

// Written by POST /api/mentor/mentees when a mentor adds a mentee by hand.
export const NO_LOGIN_PASSWORD = '!created-no-login';
// Written by every import that brings mentees in: the file import, the roster
// feed, the API, the programme migration, a source partner's submission and
// scripts/import-csv.mjs. A random hash instead reads as "has a password", and
// then nobody can send the person a link any more.
export const IMPORTED_NO_LOGIN_PASSWORD = '!imported-no-login';
// Written by POST /api/apply for a public application (#1188): the account
// exists before the mentor has decided, so the applicant has something to set a
// password on. It was missing from the list below (#1780) — which meant the one
// helper whose whole job is "this account has never had a password" did not
// recognise the LARGEST source of exactly that, and the relation detail page
// never offered to correct the address of an apply-link mentee.
export const APPLY_NO_LOGIN_PASSWORD = '!apply-no-login';

// Written by `anonymizeUser`. Deliberately NOT in the list below: those are
// records somebody may still turn into a login, and an erased one never is.
export const ERASED_NO_LOGIN_PASSWORD = '!erased-no-login';

// An account that signs in without a password (single sign-on, a linked social
// identity). Not in the list below: it is somebody's account, so nobody may
// re-point its address.
export const SIGNS_IN_ELSEWHERE_PASSWORD = '!sso-no-login';

export const NO_LOGIN_PASSWORDS: readonly string[] = [
  NO_LOGIN_PASSWORD,
  IMPORTED_NO_LOGIN_PASSWORD,
  APPLY_NO_LOGIN_PASSWORD,
];

// Generated stand-in addresses (mentor form + CSV import) live on this domain.
export const PLACEHOLDER_EMAIL_DOMAIN = 'import.local';

/** The starter pack's sample people (src/lib/orgSampleProgram.ts): a reserved TLD (RFC 2606), nobody's mailbox. */
export const SAMPLE_EMAIL_DOMAIN = 'sample.invalid';
// What `anonymizeUser` rewrites an erased account's address to.
export const ERASED_EMAIL_DOMAIN = 'erased.local';

const REJECTED_EMAIL_DOMAINS: readonly string[] = [PLACEHOLDER_EMAIL_DOMAIN, ERASED_EMAIL_DOMAIN];

function domainOf(email: string) {
  return email.split('@')[1]?.toLowerCase() ?? '';
}

/** The account has never had a password set, so nobody can sign in as it. */
export function isPendingActivation(user: { password: string }) {
  return NO_LOGIN_PASSWORDS.includes(user.password);
}

/**
 * For a Prisma `where`: accounts somebody can sign in to. A record typed in or
 * imported (every marketing lead) carries a sentinel instead of a password hash.
 */
export const HAS_LOGIN_WHERE = { password: { notIn: [...NO_LOGIN_PASSWORDS, ERASED_NO_LOGIN_PASSWORD] } };

/**
 * For a Prisma `where`: people somebody on our side entered (typed in or
 * imported) who have never had a password, and whose address a link can reach.
 * An applicant (APPLY_NO_LOGIN_PASSWORD) is not one of them: the application
 * mails its own link, and a declined one must not be written to again.
 */
export const WITHOUT_ACCESS_WHERE = {
  isActive: true,
  sampleData: false,
  password: { in: [NO_LOGIN_PASSWORD, IMPORTED_NO_LOGIN_PASSWORD] },
  NOT: REJECTED_EMAIL_DOMAINS.map((domain) => ({ email: { endsWith: `@${domain}` } })),
};

/** A generated stand-in address rather than a mailbox someone actually reads. */
export function isPlaceholderEmail(email: string) {
  return domainOf(email) === PLACEHOLDER_EMAIL_DOMAIN;
}

/**
 * Addresses that must never be *typed in* as the real one: the stand-in domain
 * (that's the state we're fixing) and the erasure domain (accepting it would
 * let someone re-address a record straight into the anonymised namespace).
 */
export function isUnusableEmail(email: string) {
  return REJECTED_EMAIL_DOMAINS.includes(domainOf(email));
}

/** An erased/anonymised record — activating it would resurrect it. */
export function isErasedAccount(user: { email: string }) {
  return domainOf(user.email) === ERASED_EMAIL_DOMAIN;
}
