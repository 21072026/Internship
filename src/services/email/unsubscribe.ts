import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { getDictionary } from '@/i18n/dictionaries';
import { groupForCategory, type EmailGroupId, isBulkGroup, isEssentialGroup } from '@/lib/emailGroups';
import { unsubscribeUrl, emailPreferencesUrl, oneClickUnsubscribeUrl } from '@/lib/unsubscribeToken';
import { worldForHostHeader } from '@/lib/hostWorld';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { escapeHtml as esc } from '@/lib/escapeHtml';
import { transportFor } from './transport';
import { resolveLocale } from './layout';
import { appUrlForWorld, appUrlForUser } from './links';

/**
 * The audit row of an honoured opt-out, for a bulk job that decided — from the
 * preference row it ALREADY holds — not to mail someone (#2054). It is the same
 * row `sendEmail()`'s central enforcement writes (`SKIPPED`, `Unsubscribed:
 * <group>`), so Admin → Email shows a suppression the same way whichever path
 * made it, and a DPO's "show me this person's opt-out was honoured on this
 * send" has an answer on every bulk path, not only the ones without a guard.
 *
 * Why not route these recipients through `sendEmail()` with `prefs` instead:
 * the decision is the job's own guard (the legacy in-app category AND the
 * group, which the central check would not repeat exactly), and reaching
 * `sendEmail()` would mean rendering a digest nobody will receive — several
 * queries per suppressed recipient, the very cost #2054 set out to avoid. This
 * writes one row and reads nothing; a batch is one `createMany`.
 *
 * A recipient with no address leaves no row: there is nothing to look it up by.
 */
export async function recordOptOuts(
  rows: { to: string | null | undefined; category: string; subject: string; orgId?: string | null }[],
): Promise<number> {
  const data = rows
    .filter((r): r is { to: string; category: string; subject: string; orgId?: string | null } => typeof r.to === 'string' && r.to !== '')
    .map((r) => ({
      // The recipient's tenant when the job holds it (#1556); explicit null
      // otherwise, never the request scope's.
      orgId: r.orgId ?? null,
      to: r.to.slice(0, 320),
      subject: r.subject.slice(0, 512),
      category: r.category.slice(0, 64),
      transport: transportFor(r.category),
      status: 'SKIPPED' as const,
      error: `Unsubscribed: ${groupForCategory(r.category) ?? r.category}`,
    }));
  let written = 0;
  for (let i = 0; i < data.length; i += 500) {
    try {
      written += (await prisma.emailLog.createMany({ data: data.slice(i, i + 500) })).count;
    } catch (e) {
      logger.error('Failed to write opt-out EmailLog rows', { count: data.length, error: String(e) });
    }
  }
  return written;
}

/** One recipient's opt-out row — see recordOptOuts. */
export async function recordOptOut(to: string | null | undefined, category: string, subject: string, orgId?: string | null): Promise<void> {
  await recordOptOuts([{ to, category, subject, orgId }]);
}

// ── Per-group unsubscribe: footer + List-* headers (#1444) ──────────────────
//
// Everything below is a pure string builder on purpose. Nothing in this repo
// can inspect a rendered e-mail end to end (Playwright blanks SMTP_USER, so
// sendEmail short-circuits to a SKIPPED EmailLog row, and EmailLog stores no
// body), so the footer and the headers are unit-tested against these functions
// directly — see e2e/email-groups-footer.unit.spec.ts. They are exported through
// `__testable` at the bottom of this block rather than individually, to keep the
// module's public surface honest about what is API and what is test seam.

export const UNSUB_FOOTER_MARKER = 'data-unsub-footer="1"';

// ONE LINE, no internal newlines — and that is load-bearing twice over:
//   • Gmail wants the visible opt-out in BOTH MIME parts, and one line is the
//     shape every HTML → text conversion keeps whole, ours (mailHtml.ts) and
//     the one a forwarding client runs.
//   • src/lib/outcomeComms.server.ts renders its body inside a
//     `white-space:pre-wrap` div, and this footer is injected *inside* that
//     wrapper — newlines in the markup would render as blank lines there. The
//     footer's own `white-space:normal` defuses the inherited pre-wrap.
//
// `origin` (#2590): the host these two links open on — the product the RECIPIENT'S
// account lives in, resolved by sendEmail. Optional and trailing so the unit
// specs (and any caller that only holds a user id) keep the internship origin
// they always got.
export function unsubscribeFooterHtml(userId: string, group: EmailGroupId, locale?: string | null, origin?: string): string {
  const dict = getDictionary(resolveLocale(locale));
  const U = dict.unsubscribe;
  const name = dict.emailGroups[group].name;
  const unsub = unsubscribeUrl(userId, group, origin);
  const prefs = emailPreferencesUrl(userId, origin);
  const line = esc(U.footerLine.replace('{group}', name));
  const off = esc(U.footerUnsubscribe.replace('{group}', name));
  const all = esc(U.footerManage);
  return `<div ${UNSUB_FOOTER_MARKER} style="margin-top:24px;padding-top:12px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:12px;line-height:1.6;white-space:normal;"><div style="margin-bottom:4px;">${line}</div><div><a href="${unsub}" style="color:#9ca3af;text-decoration:underline;">${off}</a> · <a href="${prefs}" style="color:#9ca3af;text-decoration:underline;">${all}</a></div></div>`;
}

// Injected *inside* the template's own 600px wrapper div where there is one, so
// the footer sits in the same column as the body instead of full-bleed under it.
// The marker check makes it idempotent: a template that already carries a footer
// (or a body that was passed through twice) never gets a second one.
export function withUnsubscribeFooter(html: string, footer: string): string {
  if (html.includes(UNSUB_FOOTER_MARKER)) return html;
  const trimmed = html.trimEnd();
  const CLOSE = '</div>';
  return trimmed.endsWith(CLOSE)
    ? `${trimmed.slice(0, -CLOSE.length)}${footer}${CLOSE}`
    : `${html}${footer}`;
}

// RFC 2919 wants a globally unique id in a namespace we own. The app host is
// stable, ASCII and always present; a group id is already a dot-atom.
//
// The namespace is the recipient's WORLD host, not their tenant's own host.
// Mail clients show it as the list's name ("via digests.<host>"), so a fixed
// internship host named the other product in every marketing digest; a tenant's
// own public host (#2495) would split one list into one per tenant. So the
// origin is reduced to its world (hostWorld's host rule) and that world's host.
function listIdHost(origin?: string): string {
  try {
    const world = origin ? worldForHostHeader(new URL(origin).host) : DEFAULT_VERTICAL;
    return new URL(appUrlForWorld(world)).host;
  } catch {
    return 'localhost';
  }
}

export function unsubscribeHeaders(userId: string, group: EmailGroupId, origin?: string): Record<string, string> {
  // `origin` (#2590) — see unsubscribeFooterHtml: the recipient's own product.
  const one = oneClickUnsubscribeUrl(userId, group, origin);
  // The mailto: form is advertised ONLY when a mailbox is configured, because
  // src/services/inboundMailBridge.ts + routeInboundEmail understand
  // `reply+<token>@` and nothing else — they would black-hole an unsubscribe
  // message. An opt-out address nobody processes is a compliance failure, not a
  // courtesy, so the header entry is omitted rather than emitted empty.
  const mailto = process.env.UNSUBSCRIBE_MAILTO;
  const h: Record<string, string> = {
    // https FIRST: RFC 8058 one-click keys off the https URI, and RFC 2369
    // ordering is preference order, so browser-capable clients pick it.
    'List-Unsubscribe': mailto ? `<${one}>, <mailto:${mailto}?subject=unsubscribe>` : `<${one}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
  return { ...h, ...bulkListHeaders(group, origin) };
}

// Shared list markers for both account-backed and public interest recipients.
export function bulkListHeaders(group: EmailGroupId, origin?: string): Record<string, string> {
  const h: Record<string, string> = {};
  // Only automated volume gets the list markers. A 1:1 notification is not a
  // list, and `Precedence: bulk` on the primary channel is a negative signal on
  // exactly the reputation the two-transport split exists to protect — plus
  // these mails often expect a reply through the `reply+` address, which an
  // auto-response suppression header would interfere with.
  if (isBulkGroup(group)) {
    h['List-Id'] = `<${group}.${listIdHost(origin)}>`;
    h['Precedence'] = 'bulk';
    h['Auto-Submitted'] = 'auto-generated';
    h['X-Auto-Response-Suppress'] = 'OOF, AutoReply';
  }
  return h;
}

/**
 * Does this mail get the consent machinery — the preference check, the footer
 * and the List-* headers? All three ride together, and all three answer the
 * same question, so the answer is computed once, here, rather than restated at
 * each of the three use sites in sendEmail() below.
 *
 * Three ways to be exempt, each for its own reason:
 *   • No group. An uncategorised or unmapped category fails OPEN, the same
 *     fail-safe reasoning transportFor() uses — a taxonomy gap must never
 *     swallow mail somebody is waiting for.
 *   • No userId. The recipient is not a User row (an invitee who has not
 *     registered yet, a mentor applicant, ALERT_EMAIL_TO, an operator-typed
 *     test address): there is no preference to read and no token to mint.
 *   • An essential group. Sign-in, security and legally required notices ignore
 *     every switch, and advertising an opt-out on a password reset invites
 *     people to switch off the mail they cannot function without.
 *
 * A named predicate rather than an inline expression because it is the one line
 * that decides whether a mail is unsubscribable at all, and it is the property
 * e2e/email-groups-footer.unit.spec.ts has to be able to ask about directly.
 */
export function unsubscribable(groupId: EmailGroupId | null, userId?: string | null): boolean {
  return !!groupId && !!userId && !isEssentialGroup(groupId);
}

// The footer + List-Unsubscribe pair of one gated send (#2495), split out of
// sendEmail() so the IMPLICIT origin path — a caller that passes only `userId`,
// which most gated mails are — is testable without SMTP (the Playwright config
// blanks SMTP_USER, so sendEmail() itself returns before it gets here).
// `origin` is sendEmail()'s already-resolved answer (from `orgId`, or the world
// its preference read learned, #2590); undefined means "not told", and the
// account behind `userId` is asked — degrading to the default origin on a
// failed lookup rather than losing the mail over its footer.
export async function optOutParts(
  html: string,
  userId: string,
  groupId: EmailGroupId,
  locale?: string | null,
  origin?: string,
): Promise<{ body: string; headers: Record<string, string> }> {
  origin ??= await appUrlForUser(userId);
  return {
    body: withUnsubscribeFooter(html, unsubscribeFooterHtml(userId, groupId, locale, origin)),
    headers: unsubscribeHeaders(userId, groupId, origin),
  };
}
