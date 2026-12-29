// The MARKETING sales surface (#2580).
//
// THE DECISION (maintainer, 2026-09-29, option (b) on #2580): a sales rep is
// invited as a MENTOR — the Role enum stays frozen — and in a vertical without
// the `mentorship` module that MENTOR gets a role-scoped working surface at
// `/sales` instead of being parked on `/account` (#2351's terminal redirect).
//
// WHICH CAPABILITY OPENS IT. Not `mentorship`: MARKETING must never carry that
// module (it would switch on the mentee portal, the mentor shell's mentorship
// pages and every #2352-gated write). The surface is the pipeline seen by its
// owner, so it is opened by `pipeline` — which every vertical carries — and it
// exists only where the mentor shell does NOT (`mentorship` absent). That second
// half is what keeps INTERNSHIP byte-identical: an INTERNSHIP mentor never sees
// `/sales` (the layout sends them back to `/mentor`) and the mentor shell's
// redirect branch that points here never runs for a vertical with mentorship.
//
// WHO. A MENTOR only. The leads of a MARKETING tenant are MENTEE rows (the
// person on the record, not an operator) and land on `/account`. A COMPANY row
// is the customer: no new COMPANY login can be created in such a vertical
// (POST /api/admin/company-users answers 403 `capability_missing`), and one
// that already exists is sent from `/company` — roleHome('COMPANY') — to
// `/account` by the company layout, which checks `placements` (#2348 MKT-2).
// An ADMIN keeps the admin shell as home and reaches this one through the mode
// switch when they also work a book.
//
// Pure and dependency-free (type import only), so the unit runner can load it.

import type { VerticalCapability } from '@/lib/verticals';
import type { AttentionReason } from '@/lib/mentorAttention';

export const SALES_HOME = '/sales';

/**
 * The role-neutral terminal page (#2351). Every authenticated role renders it
 * and it redirects no one, so it breaks any redirect loop.
 */
export const NEUTRAL_HOME = '/account';

/** Whether this role, in a vertical carrying `capabilities`, works on `/sales`. */
export function hasSalesSurface(role: string | null | undefined, capabilities: readonly VerticalCapability[]): boolean {
  // An ADMIN of such a vertical may also sell (maintainer, 2026-09-30): the
  // surface is the same rep's-own-book view, reached through the mode switch —
  // the admin shell stays their home (roleHome is untouched).
  return (role === 'MENTOR' || role === 'ADMIN') && capabilities.includes('pipeline') && !capabilities.includes('mentorship');
}

/**
 * Whether a person lands on `/sales` right after signing in: a sales rep (a
 * MENTOR of a vertical with the sales surface) goes straight there rather than
 * through `/mentor`, which only bounces them on — and whose first-run wizard
 * does not exist in that vertical (#3647). Everyone else keeps `roleHome()`
 * exactly (the sign-in form composes the two); an ADMIN keeps the admin shell.
 */
export function landsOnSalesAfterSignIn(role: string | null | undefined, capabilities: readonly VerticalCapability[]): boolean {
  return role === 'MENTOR' && hasSalesSurface(role, capabilities);
}

/**
 * Where the mentor shell sends a user whose vertical has no `mentorship`
 * module: the sales surface for a MENTOR that has one, the neutral page for
 * everyone else (an ADMIN in mentor mode, a dual-role MENTEE).
 */
export function mentorlessShellTarget(role: string | null | undefined, capabilities: readonly VerticalCapability[]): string {
  return hasSalesSurface(role, capabilities) ? SALES_HOME : NEUTRAL_HOME;
}

/**
 * The attention reasons that mean something on a sales record. The rest of
 * `AttentionReason` is mentorship work — an unanswered mentee question, a
 * meeting request, an open goal, weekly reports — or, for `inactive`, a
 * "no contact in N days" rule that would put most of a sales book in the queue
 * at once. `satisfies` makes a typo a type error.
 */
export const SALES_ATTENTION_REASONS = [
  'overdue',
  'trial_expired',
  'trial_no_end_date',
  'next_action_due',
  // An open deal past the day it was expected to close (#4273).
  'close_date_passed',
  // Product usage (#2449): an account whose usage dropped, a trial nobody uses.
  'usage_drop',
  'trial_inactive',
  // A free-plan account past its monthly quota: an upsell signal (#2846).
  'free_quota_exceeded',
  // A won customer's notice period (#2841).
  'cancellation_pending',
  // An expired trial's decision window closing (#2843).
  'decision_window_closing',
] as const satisfies readonly AttentionReason[];

/** The rep's own record page on the sales surface. */
export function salesLeadHref(relationId: string): string {
  return `${SALES_HOME}/leads/${relationId}`;
}

/**
 * Where a notification about a record sends this recipient, when the sales
 * surface decides it; null when it does not (the recipient is not a sales rep),
 * so the caller keeps its own link. Without this a rep's follow-up, trial and
 * stage-deadline reminders pointed at `/mentor/mentees/<id>`, which the mentor
 * shell bounces to the `/sales` dashboard — losing which record it was about.
 */
export function salesRecordLink(
  role: string | null | undefined,
  capabilities: readonly VerticalCapability[],
  relationId: string | null,
): string | null {
  // A rep only: an ADMIN's reminders keep pointing into the admin shell, their
  // home — the sales view is a switch away, not where their mail should land.
  if (role !== 'MENTOR' || !hasSalesSurface(role, capabilities)) return null;
  return relationId ? salesLeadHref(relationId) : SALES_HOME;
}

/**
 * Whether the daily "no contact in N days" reminder (the mail and the
 * `stale_mentee.noContact` bell) applies to a relation in this vertical. It is
 * mentorship work: the sales queue deliberately leaves the same rule out
 * (`inactive` is not in SALES_ATTENTION_REASONS) because it would put most of a
 * sales book on the list at once — so a vertical without `mentorship` gets
 * neither the queue item nor the mail.
 */
export function interactionReminderApplies(capabilities: readonly VerticalCapability[]): boolean {
  return capabilities.includes('mentorship');
}

/**
 * Whether the dormant first-contact check-in — the "are you still interested?"
 * mail to the MENTEE (`sendDormantCheckIns`, docs/dormant-first-contacts.md) —
 * applies to a relation in this vertical. It is an internship concept: a
 * mentee who never answered their mentor's first message. In a vertical
 * without `mentorship` the MENTEE is a lead, and the product writing to a lead
 * on its own is exactly what a sales org must decide itself (#2970) — so the
 * job neither sends nor drafts it there, and spends none of the person's
 * two-nudge budget.
 */
export function dormantCheckInApplies(capabilities: readonly VerticalCapability[]): boolean {
  return capabilities.includes('mentorship');
}
