// Outbound approval (#2960, docs/outbound-approval.md): which automated mail an
// organization holds for an operator instead of sending it.
//
// THE ONE RULE. `sendEmail()` (src/services/emailService.ts) asks
// `outboundDecision()` about every prepared mail; a `hold` answer turns the mail
// into an OutboundDraft (src/lib/outboundDrafts.ts) that an operator previews
// and then sends now, schedules or discards. Nothing else decides it, and no
// sender may route around it except through the approval itself, which hands
// the draft straight to the mail queue.
//
// THE SETTING. `outboundApproval`, per org through the settings chain:
//   'lead_mail' — the default: mail to a lead or a customer is held until an
//               operator sends it. There is no way to switch this off for a sales
//               org — a lead only ever gets mail a person approved. An 'off'
//               written before that rule reads as 'lead_mail'.
//   'lead_mail_blocked' — NO mail reaches a non-staff recipient (#3771): never
//               sent, never drafted, never queued; recorded SKIPPED in the
//               EmailLog. Same audience as 'lead_mail' (lead, customer, contact,
//               other) but WITHOUT the exemptions below: in a MARKETING org a
//               lead is a record the reps track, not a person who signs in, so
//               there is no password reset or confirmation of theirs to protect
//               — the decision is "no mail to leads at all". Staff are untouched.
// Only a vertical with the sales surface (pipeline, no mentorship — MARKETING)
// has it: anywhere else the effective mode is 'off' whatever a row says, so an
// internship tenant can never stop its own mail by a stray setting.
//
// WHO IS STAFF. The org's own ADMIN and MENTOR accounts (a MENTOR of a MARKETING
// org is a sales rep, src/lib/salesSurface.ts). Their mail is never held: it is
// the team's own work. Everybody else is a recipient the switch exists for:
//   lead     — a MENTEE row: the person on a funnel record;
//   customer — a COMPANY row: a customer's login;
//   contact  — an address with no account of this org (a company contact, an
//              enquiry's sender, a meeting guest);
//   other    — any other role (SOURCE has no place in a sales org; held, fail safe).
//
// WHICH MAIL. Every category the product sends is listed below with a reason;
// the exempt ones leave without waiting in the outbox:
//   • account access — sign-in, verification, password, invitation, security
//     notices, operator alerts: the person is waiting at a screen, or a staff
//     member pressed the button — but NOT `retention-reminder`, a cron's
//     re-consent ask the person never triggered;
//   • `consent` — the double-opt-in link, sent only to somebody who ticked the
//     box for product news on a form a moment ago. It advertises nothing, and
//     without it that box does nothing;
//   • `mentor-direct` — a mail a staff member wrote and sent by hand to leads
//     they picked. Pressing "send" is the approval.
// The other mails a public form sends by itself, the acknowledgement of an
// application, are held like any other.
// An UNKNOWN or missing category is HELD (fail safe): a new sender nobody
// classified must not reach a lead unseen. The unit test pins that every
// category of src/lib/emailGroups.ts has an entry here, so a new category is a
// decision somebody makes, not a default somebody inherits.
//
// Pure and dependency-free (type import only), so the unit runner loads it.

import type { VerticalCapability } from '@/lib/verticals';

/** What a sales org can choose between (the settings API accepts nothing else). */
export const OUTBOUND_APPROVAL_MODES = ['lead_mail', 'lead_mail_blocked'] as const;
/** The effective mode; 'off' only where approval does not apply (`outboundApprovalApplies`). */
export type OutboundApprovalMode = (typeof OUTBOUND_APPROVAL_MODES)[number] | 'off';

/**
 * The stored setting as a sales org's mode: 'lead_mail_blocked' blocks, and
 * everything else holds — nothing stored, a misspelt value, and an 'off' from
 * before approval became the rule. Ask `outboundApprovalApplies()` first: in
 * any other vertical the mode is 'off' and this is not read.
 */
export function parseOutboundApprovalMode(value: unknown): Exclude<OutboundApprovalMode, 'off'> {
  return String(value ?? '').trim() === 'lead_mail_blocked' ? 'lead_mail_blocked' : 'lead_mail';
}

/** Does approval exist in this vertical at all? The sales vertical only. */
export function outboundApprovalApplies(caps: readonly VerticalCapability[]): boolean {
  return caps.includes('pipeline') && !caps.includes('mentorship');
}

export type RecipientKind = 'staff' | 'lead' | 'customer' | 'contact' | 'other';

/** Role of a recipient account of THIS org → what the rule calls it. */
export function recipientKindForRole(role: string | null | undefined): RecipientKind {
  if (role === 'ADMIN' || role === 'MENTOR') return 'staff';
  if (role === 'MENTEE') return 'lead';
  if (role === 'COMPANY') return 'customer';
  return 'other';
}

/**
 * What produced a held mail, as a code the outbox renders as a sentence
 * ("Trial or deadline reminder", "Win-back", …). One code per family, not per
 * category: the operator reads a reason, not a taxonomy.
 */
export type OutboundTrigger =
  | 'deadline'
  | 'check_in'
  | 'win_back'
  | 'message'
  | 'meeting'
  | 'pipeline'
  | 'digest'
  | 'content'
  | 'survey'
  | 'request'
  | 'form'
  | 'other';

export const OUTBOUND_TRIGGERS: readonly OutboundTrigger[] = [
  'deadline',
  'check_in',
  'win_back',
  'message',
  'meeting',
  'pipeline',
  'digest',
  'content',
  'survey',
  'request',
  'form',
  'other',
];

type CategoryEntry =
  | { exempt: true; why: string }
  | { exempt: false; trigger: OutboundTrigger; why: string };

const ESSENTIAL = 'account_security group: mail the account cannot function without';

/**
 * Every mail category, explicitly. `exempt: true` leaves without waiting;
 * `exempt: false` is held when its recipient is not staff.
 */
export const OUTBOUND_CATEGORIES: Readonly<Record<string, CategoryEntry>> = {
  // ── account_security (essential) ──────────────────────────────────────────
  verification: { exempt: true, why: `${ESSENTIAL} — the person asked to verify their address` },
  'password-reset': { exempt: true, why: `${ESSENTIAL} — the person asked for it` },
  invitation: { exempt: true, why: `${ESSENTIAL} — an invitation is how an account starts` },
  account: { exempt: true, why: `${ESSENTIAL} — sign-in links and account changes` },
  security: { exempt: true, why: `${ESSENTIAL} — security notices may never be silenced` },
  'ops-alert': { exempt: true, why: `${ESSENTIAL} — operator alerts go to staff addresses` },
  test: { exempt: true, why: `${ESSENTIAL} — the admin's own test mail` },
  consent: { exempt: true, why: `${ESSENTIAL} — the double-opt-in confirmation, asked for by the person who ticked the box` },
  'sso-certificate': { exempt: true, why: `${ESSENTIAL} — the IdP certificate-expiry warning, addressed to the org's admins and support address` },
  // ── written and sent by a staff member ────────────────────────────────────
  // The composer (POST /api/mentor/email): their words, the leads they picked,
  // their click. A second approval by the same person would add nothing.
  'mentor-direct': { exempt: true, why: 'a mail a staff member wrote and sent by hand' },
  // ── held: a public form's own answer ──────────────────────────────────────
  // Nobody of the team has seen the person yet when these are built.
  'mentor-application-received': { exempt: false, trigger: 'form', why: 'the automatic acknowledgement of an application' },
  'affiliate-application-received': { exempt: false, trigger: 'form', why: 'the automatic acknowledgement of a partner application (#3361)' },
  // #3132: the answer to the person's own bug report, sent only when an admin
  // chooses to AND the person allowed contact. Held like `message` (a human's
  // words to a lead are still the product writing to a lead).
  'support-report-update': { exempt: false, trigger: 'message', why: 'a support-team answer to the person\'s own report' },
  // #3132: a new bug report, to the org's admins — staff mail, never held anyway.
  'support-report': { exempt: false, trigger: 'request', why: 'a new in-app bug report, addressed to the org\'s admins' },
  // ── held although essential-grouped ───────────────────────────────────────
  // The re-consent ask ("keep your data with us?") is a cron the person never
  // triggered, sent to every lead past the retention limit — neither the
  // person's own action nor mail to staff, so in a sales org it waits for an
  // operator like any other automated mail to a lead. Staff still get it at
  // once (the rule never holds mail to staff).
  'retention-reminder': { exempt: false, trigger: 'other', why: 'a cron-driven data-protection re-consent ask, not triggered by the person' },
  // ── held: automated mail about the funnel ─────────────────────────────────
  'stage-deadline': { exempt: false, trigger: 'deadline', why: 'trial and stage deadline reminders' },
  'affiliate-window-ending': { exempt: false, trigger: 'deadline', why: 'a partner told that a customer\'s commission window ends soon (#3556)' },
  'interaction-reminder': { exempt: false, trigger: 'deadline', why: 'an automated nudge' },
  'weekly-report': { exempt: false, trigger: 'deadline', why: 'an automated nudge' },
  'document-reminder': { exempt: false, trigger: 'deadline', why: 'an automated nudge' },
  // #1859: the account-less reviewer's link, sent when the programme names them.
  'document-review': { exempt: false, trigger: 'request', why: 'a review request to a named external reviewer' },
  'meeting-feedback': { exempt: false, trigger: 'meeting', why: 'the automated "how was it?" ask' },
  'dormant-check-in': { exempt: false, trigger: 'check_in', why: 'the "are you still interested?" mail' },
  nudge: { exempt: false, trigger: 'check_in', why: 'an admin-authored nudge (#1684)' },
  're-engagement': { exempt: false, trigger: 'win_back', why: 'a win-back / re-engagement mail' },
  announcement: { exempt: false, trigger: 'content', why: 'a broadcast' },
  newsletter: { exempt: false, trigger: 'content', why: 'published content' },
  'survey-invite': { exempt: false, trigger: 'survey', why: 'a survey campaign' },
  'unread-digest': { exempt: false, trigger: 'digest', why: 'an automated round-up' },
  'activity-digest': { exempt: false, trigger: 'digest', why: 'an automated round-up' },
  'mentor-digest': { exempt: false, trigger: 'digest', why: 'an automated round-up' },
  'analytics-report': { exempt: false, trigger: 'digest', why: 'an automated report' },
  'program-health': { exempt: false, trigger: 'digest', why: 'an automated report' },
  'company-need-alert': { exempt: false, trigger: 'digest', why: 'an automated match alert' },
  // The mail copy of something a person did in the app. The in-app side is
  // delivered as always; only the e-mail waits, because it is still the product
  // writing to a lead on its own.
  message: { exempt: false, trigger: 'message', why: 'the e-mail copy of an in-app message' },
  'meeting-invite': { exempt: false, trigger: 'meeting', why: 'a meeting invitation' },
  'meeting-guest-invite': { exempt: false, trigger: 'meeting', why: 'a meeting invitation to a guest' },
  'meeting-request': { exempt: false, trigger: 'meeting', why: 'a meeting request' },
  'meeting-request-decision': { exempt: false, trigger: 'meeting', why: 'the answer to a meeting request' },
  'meeting-reminder': { exempt: false, trigger: 'meeting', why: 'an automated meeting reminder' },
  'meeting-guest-reminder': { exempt: false, trigger: 'meeting', why: 'an automated meeting reminder' },
  'meeting-series-reminder': { exempt: false, trigger: 'meeting', why: 'an automated meeting reminder' },
  'stage-update': { exempt: false, trigger: 'pipeline', why: 'a stage-change notice' },
  offer: { exempt: false, trigger: 'pipeline', why: 'an offer notice' },
  outcome: { exempt: false, trigger: 'pipeline', why: 'an outcome notice' },
  'mentorship-request': { exempt: false, trigger: 'pipeline', why: 'a relationship notice' },
  'mentorship-decision': { exempt: false, trigger: 'pipeline', why: 'a relationship notice' },
  'mentor-assigned': { exempt: false, trigger: 'pipeline', why: 'an owner-assigned notice' },
  'mentee-assigned': { exempt: false, trigger: 'pipeline', why: 'an owner-assigned notice' },
  'lead-note': { exempt: false, trigger: 'pipeline', why: 'a colleague\'s note on a lead the recipient owns (#3978); staff only, so never held' },
  'mentor-application': { exempt: false, trigger: 'pipeline', why: 'an application decision' },
  'affiliate-application-decision': { exempt: false, trigger: 'pipeline', why: 'the answer to a declined partner application (#3362)' },
  'affiliate-payout': { exempt: false, trigger: 'pipeline', why: 'a partner told that its commissions were paid out' },
  'affiliate-repayment': { exempt: false, trigger: 'pipeline', why: 'a partner asked to transfer refunded commission back' },
  'mentor-offer': { exempt: false, trigger: 'pipeline', why: 'a mentor offering mentorship (#1809), sent only to an opted-in mentee' },
  'goals-evaluation': { exempt: false, trigger: 'pipeline', why: 'an automated evaluation notice' },
  'relation-ending': { exempt: false, trigger: 'pipeline', why: 'the one ending-soon nudge per agreed end date (#1786)' },
  // Inbound requests are addressed to staff in practice (and staff is never
  // held); listed so a copy that does reach a lead waits like everything else.
  'public-contact': { exempt: false, trigger: 'request', why: 'a profile enquiry forwarded by mail' },
  // INTERNSHIP only (src/lib/inquiryReceipt.ts). Not exempt like the other
  // acknowledgements, so a sales org could not send it by itself either.
  'company-inquiry-received': { exempt: false, trigger: 'request', why: 'the receipt of a public enquiry, which a sales org leaves to an operator' },
  // A sweep, not a staff member's act like the invitation itself. INTERNSHIP only.
  'invitation-reminder': { exempt: false, trigger: 'other', why: 'the automatic reminder of an open invitation' },
  'verification-reminder': { exempt: false, trigger: 'other', why: 'the automatic reminder of an unconfirmed sign-up' },
  'company-inquiry': { exempt: false, trigger: 'request', why: 'a demo / company enquiry forwarded by mail' },
  'project-join-request': { exempt: false, trigger: 'request', why: 'a join request forwarded by mail' },
};

export function triggerFor(category: string | null | undefined): OutboundTrigger {
  const entry = category ? OUTBOUND_CATEGORIES[category] : undefined;
  return entry && !entry.exempt ? entry.trigger : 'other';
}

export type OutboundDecisionCode =
  | 'approval_off'
  | 'no_org'
  | 'exempt_category'
  | 'staff_recipient'
  | 'held_lead'
  | 'held_customer'
  | 'held_contact'
  | 'held_other'
  | 'blocked_lead'
  | 'blocked_customer'
  | 'blocked_contact'
  | 'blocked_other';

export interface OutboundDecision {
  /** Wait in the outbox as a draft ('lead_mail'). */
  hold: boolean;
  /** Never leave at all ('lead_mail_blocked'). Never true together with `hold`. */
  block: boolean;
  code: OutboundDecisionCode;
}

export interface OutboundDecisionInput {
  /** The recipient org's mode, already read through `parseOutboundApprovalMode()`. */
  mode: OutboundApprovalMode;
  /** Whether the recipient org's vertical can hold mail at all (`outboundApprovalApplies`). */
  applies: boolean;
  /** Whether the mail belongs to an organization at all. */
  hasOrg: boolean;
  category: string | null | undefined;
  recipient: RecipientKind;
}

const PASS = (code: OutboundDecisionCode): OutboundDecision => ({ hold: false, block: false, code });

/**
 * The whole decision. `lead_mail`: switch, org, category, recipient — an exempt
 * category leaves, staff mail leaves, everything else (an unknown category
 * included) is held. `lead_mail_blocked`: switch, org, recipient — staff mail
 * leaves, EVERY other mail is blocked, whatever its category (#3771: no
 * exemption, the security group and the DOI confirmation included).
 */
export function outboundDecision(input: OutboundDecisionInput): OutboundDecision {
  if (!input.applies || input.mode === 'off') return PASS('approval_off');
  // A mail no organization owns (an operator alert to the server's alert
  // address) has no outbox to wait in, and no lead behind it.
  if (!input.hasOrg) return PASS('no_org');
  const who = input.recipient === 'lead' || input.recipient === 'customer' || input.recipient === 'contact' ? input.recipient : 'other';
  if (input.mode === 'lead_mail_blocked') {
    if (input.recipient === 'staff') return PASS('staff_recipient');
    return { hold: false, block: true, code: `blocked_${who}` };
  }
  const entry = input.category ? OUTBOUND_CATEGORIES[input.category] : undefined;
  if (entry?.exempt) return PASS('exempt_category');
  if (input.recipient === 'staff') return PASS('staff_recipient');
  // An unknown category falls through to here on purpose: held.
  return { hold: true, block: false, code: `held_${who}` };
}

/** The EmailLog reason a blocked mail is recorded with (status SKIPPED). */
export function outboundBlockedReason(code: OutboundDecisionCode): string {
  return `Blocked: outbound_blocked (${code})`;
}

// ── Draft lifecycle (pure parts) ────────────────────────────────────────────

export const OUTBOUND_DRAFT_STATUSES = ['DRAFT', 'SCHEDULED', 'SENT', 'DISCARDED', 'EXPIRED'] as const;
export type OutboundDraftStatus = (typeof OUTBOUND_DRAFT_STATUSES)[number];

/** A held mail with no deadline of its own waits this long before it expires. */
export const DRAFT_MAX_AGE_DAYS = 14;
/** How far ahead an operator may schedule a draft. */
export const MAX_SCHEDULE_AHEAD_DAYS = 30;
/** Bulk actions take at most this many drafts per request. */
export const OUTBOUND_BULK_MAX = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a held mail expires: the sender's own deadline, capped at the default age. */
export function draftNotAfter(heldAt: Date, senderDeadline?: Date | null): Date {
  const cap = heldAt.getTime() + DRAFT_MAX_AGE_DAYS * DAY_MS;
  const own = senderDeadline instanceof Date && Number.isFinite(senderDeadline.getTime()) ? senderDeadline.getTime() : Infinity;
  return new Date(Math.min(cap, own));
}

export type OutboundAction = 'send' | 'schedule' | 'discard';

export type ActionRefusal = 'not_pending' | 'expired' | 'schedule_in_past' | 'schedule_too_far' | 'schedule_after_expiry';

/**
 * May this action run on a draft in this state? A draft is decided once: only
 * DRAFT moves (a SCHEDULED one is already on the queue, where the mail queue's
 * own cancel withdraws it). `scheduledFor` is checked for schedule only.
 */
export function actionAllowed(
  action: OutboundAction,
  draft: { status: OutboundDraftStatus; notAfter: Date },
  now: Date,
  scheduledFor?: Date | null,
): true | ActionRefusal {
  if (draft.status !== 'DRAFT') return 'not_pending';
  if (action === 'discard') return true;
  if (draft.notAfter.getTime() <= now.getTime()) return 'expired';
  if (action === 'schedule') {
    const at = scheduledFor?.getTime();
    if (at === undefined || !Number.isFinite(at) || at <= now.getTime()) return 'schedule_in_past';
    if (at > now.getTime() + MAX_SCHEDULE_AHEAD_DAYS * DAY_MS) return 'schedule_too_far';
    if (at >= draft.notAfter.getTime()) return 'schedule_after_expiry';
  }
  return true;
}

/** The status an allowed action writes. */
export function statusAfter(action: OutboundAction): OutboundDraftStatus {
  return action === 'send' ? 'SENT' : action === 'schedule' ? 'SCHEDULED' : 'DISCARDED';
}

/**
 * The address as the list shows it: the first letter of the local part and the
 * domain — enough to tell two drafts apart, not enough to copy an address out of
 * a screenshot. The preview shows the full one, to whoever may open it.
 */
export function maskAddress(address: string): string {
  const at = address.lastIndexOf('@');
  if (at <= 0) return '***';
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  return `${local[0]}***@${domain}`;
}
