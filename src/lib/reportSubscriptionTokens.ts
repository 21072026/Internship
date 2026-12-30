import { signToken, openToken } from '@/lib/signedToken';
import { mailLinkOrigin } from '@/lib/mailLinkOrigin';

/**
 * Server-only half of report subscriptions (#1905): the signed unsubscribe
 * token and the link that carries it. Split from src/lib/reportSubscriptions.ts
 * for the reason the newsletter split is (docs/newsletter.md): the rules module
 * is imported by client components, and `crypto` plus the server secret have
 * no business in a page bundle.
 *
 * The recipient may have no account at all — a dean, a funder — so the token
 * IS the authorisation, exactly like the newsletter's: it names one
 * subscription and honouring it can do exactly one thing, switch that
 * subscription off. No expiry: a report read in six months must still have a
 * working way out.
 */

const PURPOSE = 'report-sub-unsub:';

export function makeReportUnsubscribeToken(subscriptionId: string): string {
  return signToken(PURPOSE, subscriptionId);
}

export function verifyReportUnsubscribeToken(token: string): string | null {
  return openToken(PURPOSE, token);
}

/**
 * The link in the mail. A PAGE, not the API: link scanners prefetch every URL
 * in a message, and a mutating GET would unsubscribe people who never clicked.
 * The page POSTs.
 */
export function reportUnsubscribeUrl(subscriptionId: string, origin?: string | null): string {
  return `${mailLinkOrigin(origin)}/reports/unsubscribe?token=${encodeURIComponent(makeReportUnsubscribeToken(subscriptionId))}`;
}
