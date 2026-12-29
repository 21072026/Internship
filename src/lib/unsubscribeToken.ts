import { signToken, openToken } from '@/lib/signedToken';
import { isEmailGroupId, type EmailGroupId } from '@/lib/emailGroups';
import { mailLinkOrigin } from '@/lib/mailLinkOrigin';

// Signed unsubscribe links for the footer of every non-essential e-mail (#1444).
//
// Signed by src/lib/signedToken.ts, like every other mailed link. `~` between
// the fields (an RFC 3986 unreserved character, so it survives a round trip
// through a URL path segment untouched, which `|` did not). The leading `u`
// field namespaces the payload so it can never be confused with an
// emailActionToken `k~`/`r~` payload, and the `unsubscribe:` purpose does the
// same for the signature: a token minted to stop the digest cannot be replayed
// as a mark-as-read or a consent renewal.
//
// THERE IS DELIBERATELY NO EXPIRY. An unsubscribe link has to work when the
// mail is opened two years later, out of an archive, by someone who has finally
// had enough — an opt-out that expires is an opt-out that fails at exactly the
// moment a person is annoyed enough to use it, and "your unsubscribe link has
// expired" is the kind of sentence that ends up in a screenshot. The exposure
// is also strictly smaller than the 90-day emailActionToken we already mint:
// the only thing this token can do is change that one user's own notification
// preferences, and every change it can make is reversible from the same page.
const SEP = '~';
const PURPOSE = 'unsubscribe:';

export type UnsubscribeScope = { userId: string; group: EmailGroupId | 'all' };

/** `group: 'all'` mints the preference-centre link — it identifies the user
 *  without pre-selecting anything to switch off. */
export function makeUnsubscribeToken(userId: string, group: EmailGroupId | 'all'): string {
  const payload = ['u', userId, group].join(SEP);
  return signToken(PURPOSE, payload);
}

/** `null` for anything that does not verify or does not parse — a bad token is
 *  never distinguished from a forged one, because the difference is not the
 *  caller's business and telling them is free reconnaissance. */
export function verifyUnsubscribeToken(token: string): UnsubscribeScope | null {
  const payload = openToken(PURPOSE, token);
  if (payload === null) return null;

  const parts = payload.split(SEP);
  if (parts.length !== 3) return null;
  const [kind, userId, group] = parts;
  if (kind !== 'u') return null;
  if (!userId) return null;
  if (group !== 'all' && !isEmailGroupId(group)) return null;
  return { userId, group: group as EmailGroupId | 'all' };
}

/**
 * The "unsubscribe from this kind of mail" link in a footer. It resolves to a
 * *page*, not an API route: mail clients and corporate link scanners (Outlook
 * Safe Links, antivirus gateways) fetch every URL in a message on arrival, so a
 * mutating GET would unsubscribe people who never clicked. The page does the
 * work from the browser, and scanners do not run scripts.
 */
export function unsubscribeUrl(userId: string, group: EmailGroupId, origin?: string | null): string {
  return `${mailLinkOrigin(origin)}/u/${encodeURIComponent(makeUnsubscribeToken(userId, group))}`;
}

/** The "manage all e-mail preferences" link — same page, but scoped to `all`,
 *  which the page renders as the preference centre without switching anything
 *  off first. */
export function emailPreferencesUrl(userId: string, origin?: string | null): string {
  return `${mailLinkOrigin(origin)}/u/${encodeURIComponent(makeUnsubscribeToken(userId, 'all'))}`;
}

/**
 * The RFC 8058 one-click target advertised in `List-Unsubscribe`. This one IS
 * an API route and it IS allowed to mutate, because RFC 8058 requires the
 * mail client to POST it — and a link scanner does a GET, which that route
 * answers with a redirect to the page above instead of acting.
 */
export function oneClickUnsubscribeUrl(userId: string, group: EmailGroupId, origin?: string | null): string {
  return `${mailLinkOrigin(origin)}/api/unsubscribe/one-click?t=${encodeURIComponent(makeUnsubscribeToken(userId, group))}`;
}
