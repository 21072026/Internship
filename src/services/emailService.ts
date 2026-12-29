import { sweepFailures } from '@/lib/jobs/sweepFailures';
import { subscriberDeliveryAllowed } from '@/lib/subscriberDelivery';
import nodemailer from 'nodemailer';
import type { PrerenderedEmail } from '@/lib/notifications/adapters/types';
import type { Transporter } from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import addressparser from 'nodemailer/lib/addressparser';
import { suppressedAmong } from '@/lib/emailSuppression';
import { suppressedLogReason } from '@/lib/emailSuppressionRule';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isOrgArchived } from '@/lib/orgArchive';
import { directKeyFor } from '@/lib/conversations';
import { orgIdsEntitledTo } from '@/lib/subscription';
import { logger } from '@/lib/logger';
import { getEmailHealth, type EmailHealth } from '@/lib/emailHealth';
import { logActivity } from '@/lib/activity';
import { notify } from '@/lib/notify';
import { notificationLink, type NotificationRole } from '@/lib/notificationLink';
import { capabilitiesMemo, shellCapabilities } from '@/lib/shellCapabilities';
import { dormantCheckInApplies, interactionReminderApplies } from '@/lib/salesSurface';
import { extendRelationUrl, markReadUrl } from '@/lib/emailActionToken';
import { notBenched } from '@/lib/participantState';
import { intlLocaleFor } from '@/lib/interviewRequests';
import { settingByOrg, settingsOrgOfRow } from '@/lib/settingsOrg';
import { resolveSettingRaw, withSettingsCache } from '@/lib/settingsResolver';
import {
  LEGACY_MEETING_LEADS,
  LEGACY_SERIES_LEADS,
  MAX_LEAD_MINUTES,
  dueLead,
  isDayAheadLead,
  leadsFor,
  legacyLeadEnum,
  lookaheadMinutes,
  parseLeadList,
  readRemindedLeads,
  writeRemindedLeads,
} from '@/lib/meetingReminderLeads';
import { emailAllowed, notificationCategoryAllowed } from '@/lib/notificationPrefs';
import { makeConsentRenewToken } from '@/lib/consentRenew';
import { dueForReminder, makeLeaveToken } from '@/lib/reEngagement';
import { RETENTION_GRACE_DAYS } from '@/lib/retention';
// The batched-sweep helper only; `retentionPrune` holds no Prisma import and
// imports nothing of ours, so this stays a leaf dependency and cannot cycle.
import { pruneInBatches } from '@/lib/retentionPrune';
import { getMentorMenteeActivity, getSystemMenteeActivity, type MenteeActivity } from '@/lib/activityReport';
import { programGrantsFor } from '@/lib/authzScope';
import { programPeopleWhere, programRelationWhere } from '@/lib/programScopeRule';
import { orgWhere } from '@/lib/tenantFilter';
import { runUnscoped } from '@/lib/tenantAmbient';
import { activeAdminsByOrg, tenantAdminIds } from '@/lib/tenantAdmins';
import { defaultOrgId } from '@/lib/defaultOrg';
import { findDormantFirstContacts } from '@/lib/dormantFirstContact';
import { getLastContacts } from '@/lib/lastContact';
import { overdueBefore } from '@/lib/taskDue';
import { visibleToViewer } from '@/lib/todoVisibility';
import { formatDate } from '@/lib/relativeTime';
import { getOrgBranding } from '@/lib/orgBranding';
import { mailAccentFor } from '@/lib/accent';
import { formatInTimeZone, readingsByZone, resolveTimeZone, sameWallClock, zoneLabel, type ZonedPerson } from '@/lib/timezone';
import { ruleOccurrences, SERIES_RULE_SELECT, type SeriesRule } from '@/lib/meetingSeriesOccurrences';
import { buildMeetingIcs } from '@/lib/ics';
import { meetingEnd } from '@/lib/meetingDuration';
import { loadProjectTeam } from '@/lib/projectTeam';
import { getDictionary, type Dictionary } from '@/i18n/dictionaries';
import { emailDictionary, emailDictionaryMemo } from '@/i18n/emailDictionary';
import { mailHtml } from '@/lib/mailText';
import { interpolate } from '@/lib/interpolate';
import { loadSkillEdges, skillLabels } from '@/lib/skillsResolve';
import { CONSENTING_POOL_WHERE, matchCandidate, type RequisitionMatch } from '@/lib/requisitionMatchRule';
import { stageProgressOf } from '@/lib/matching/requisitionFit';
import { recordRequisitionFits } from '@/lib/requisitionFitStore';
import { isNextActionReminderDue, nextActionDueBefore } from '@/lib/nextActionRule';
import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { bulkMissingRequirements } from '@/lib/documentRequirements';
import { utcWeekStart } from '@/lib/week';
import { SUBMITTED_WEEKLY_REPORT_STATUSES } from '@/lib/weeklyReports';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { RESET_TOKEN_TTL_MS } from '@/lib/passwordReset';
import {
  budgetConfig,
  budgetNameFor,
  classifySmtpError,
  dedupeKeyFor,
  effectiveLane,
  opsAlertWindow,
  recipientHash,
  unmailableRecipient,
  utcDayKey,
  type MailLane,
} from '@/lib/mailDeliveryRule';
import { htmlToText, mailDocument } from '@/lib/mailHtml';
import { createMeterObserver, type MeterObserver } from '@/lib/mailMeterObserver';
import { decayPause, readBudgetState, spendToken } from '@/lib/mailBudgetStore';
import { INLINE_FALLBACK_DELAY_MS, INLINE_PACE_MAX_WAIT_MS, breakerOpen, fallbackRef, firstQueuedRunAt, mailPolicy } from '@/lib/mailWorkerRule';
import { canQueue, cancelQueuedMail, enqueueMail, type DrainDeps, type EnqueueMailOptions } from '@/lib/mailOutbox';
import { mailRouteFor, parseRecipientAllowlist, type MailRoute, type RecipientAllowlist } from '@/lib/mailSinkRule';
import { isAuthRejection, smtpReplyCodeOf } from '@/lib/mailOpsRule';
import { noteRelayAuthRejected } from '@/lib/mailOpsSignal';
import {
  BULK_GROUP_CATEGORIES,
  emailGroupAllowed,
  emailGroupAllowedForCategory,
  groupForCategory,
  isBulkGroup,
  isEssentialGroup,
  type EmailGroupId,
  type EmailPrefUser,
} from '@/lib/emailGroups';
import { emailPreferencesUrl, oneClickUnsubscribeUrl, unsubscribeUrl } from '@/lib/unsubscribeToken';
// WORLDS (#2590): a link in a mail must open the product the RECIPIENT'S account
// lives in. The pure host/world rule and the org → world read are the two
// foundation modules; this file only ever asks them, it keeps no second copy.
import { originForWorld, worldForHostHeader, type World } from '@/lib/hostWorld';
import { DEFAULT_VERTICAL, toVerticalKey } from '@/lib/verticals';
import { productNameForOrg } from '@/lib/orgBrand';
import { appOriginForOrg, appOriginsForOrgs } from '@/lib/orgLinkOrigin';
import { resolvePipelineStages, type ResolvedStage } from '@/lib/pipelineStages';
import { isStageOverdue } from '@/lib/stageClock';
import { resolveSlaDayRule, resolveStageEscalations } from '@/lib/stageSla';
import { claimEscalation, escalationRecipients, openBreach, resolveBreaches } from '@/lib/slaBreach';
import { SLA_LEVEL_MENTOR, daysOverdue, escalationDue, mentorAlreadyTold } from '@/lib/slaLadderRule';
import { notifyEvent } from '@/lib/notifications/router';
import { deliverCheckInOnChat } from '@/lib/chat/dormantInChat';
import { meetingChatCard } from '@/lib/meetingChatCard';
import { sameTenant } from '@/lib/orgScope';
import { brandAssetPath } from '@/lib/brandRule';
import { holdIfRequired } from '@/lib/outboundDrafts';
import { outboundBlockedReason } from '@/lib/outboundApprovalRule';
import { customerMailLocked } from '@/lib/customerMailLock';
import { CUSTOMER_MAIL_LOCK_REASON } from '@/lib/customerMailLockRule';
import { PAUSED, activeRelationWhere } from '@/lib/relationLifecycle';
import { PORTAL_LINKS } from '@/lib/portalLinks';
import { escapeHtml as esc } from '@/lib/escapeHtml';

// The security notices (#1717) build their body from the same escape and button.
export { esc };

// Resolved branding for a transactional email (#546). When no orgId is given
// (single-tenant, or a caller without tenant context) this returns the product
// defaults, so behavior is unchanged. An unset accent falls back to the
// world default (mailAccentFor — the product blue in every world).
//
// Exported for the routes that assemble their own mail body (announcements, the
// deliverability probe): one brand rule, not a second lookup per route.
export async function emailBrand(orgId?: string | null) {
  const b = await getOrgBranding(orgId ?? null);
  // The origin every link in this org's mail points at (#2495): its own
  // product host when one is mapped and served, else NEXT_PUBLIC_APP_URL.
  // Carried on the brand because the brand is already "who is this mail
  // from" — the same org decides the logo and the host its links open.
  const appUrl = await appOriginForOrg(orgId);
  return {
    name: b.name,
    accent: b.color || mailAccentFor(b.vertical),
    // An uploaded mark (#2922) stands in for a logo URL the tenant never set:
    // absolute, on the org's own host, so a mail client can load it.
    logoUrl: b.logoUrl ?? (b.markVersion ? `${appUrl}${brandAssetPath(b.markVersion, 'mark-128')}` : null),
    supportEmail: b.supportEmail,
    vertical: b.vertical,
    appUrl,
  };
}

// A small brand header (logo if the tenant set one, otherwise the heading text).
// Every value here is tenant-supplied (Organization.brandName / brandLogoUrl /
// brandColor), so all three are attribute-escaped: unescaped, a `"` in a brand
// name or logo URL closes the attribute and the rest of the string becomes
// markup in every transactional email that org sends. `brandLogoUrl` is also
// scheme-checked on write (isSafeBrandLogoUrl) and `brandColor` must be a hex
// value; escaping here is the second layer, for rows written before those
// checks existed.
export function brandHeader(brand: { name: string; accent: string; logoUrl: string | null }, heading: string): string {
  const logo = brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.name)}" style="max-height:40px;margin-bottom:12px;" />`
    : '';
  return `${logo}<h2 style="color: ${esc(brand.accent)};">${heading}</h2>`;
}

// Bounded waits so an unreachable or wedged SMTP host fails fast instead of
// hanging the request that triggered the send — without these, the admin email
// panel (which verifies both channels) blocks until the platform's own timeout.
const SMTP_TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
} as const;

const smtpPort = Number(process.env.SMTP_PORT) || 587;
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: smtpPort,
  secure: smtpPort === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  ...SMTP_TIMEOUTS,
});

// ---------------------------------------------------------------------------
// Two outbound channels (#1203).
//
// A reputable relay is what gets mail that MUST reach a human into the inbox —
// a verification link, an invitation, a password reset, a message notification.
// Those go to people who may not be engaged with us at all, and one that lands
// in spam costs a user. But relays meter: Brevo's free tier is 300/day across
// everything, and this app's own scheduled mail (hourly unread digests, daily
// reminders and activity digests, weekly digests and analytics, announcements
// to every user) eats that budget without any of it being urgent.
//
// So: critical mail rides the relay, bulk/system mail keeps going out over our
// own server, ideally under a separate From identity so the two reputations
// stay independent (a digest marked as spam must not drag the password-reset
// mail down with it).
//
// The bulk channel is OPTIONAL. With SMTP_BULK_HOST unset every category falls
// back to the primary transport, which is exactly today's behaviour — so
// preview and topic environments need no extra configuration.
// ---------------------------------------------------------------------------
const bulkSmtpPort = Number(process.env.SMTP_BULK_PORT) || 587;
const bulkConfigured = Boolean(process.env.SMTP_BULK_HOST && process.env.SMTP_BULK_USER);
const bulkTransporter = bulkConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_BULK_HOST,
      port: bulkSmtpPort,
      secure: bulkSmtpPort === 465,
      auth: {
        user: process.env.SMTP_BULK_USER,
        pass: process.env.SMTP_BULK_PASS,
      },
      ...SMTP_TIMEOUTS,
    })
  : null;

// Categories that ride the bulk channel. Everything else — including any call
// site that passes no category at all — stays on the primary transport. That
// default is deliberate: an uncategorised mail is more likely to be something
// a person is waiting for than a digest, and quietly downgrading its
// deliverability is the kind of regression nobody notices until it matters.
//
// This used to be a hand-maintained list, and it had already drifted from the
// group taxonomy it is supposed to mirror. It is now DERIVED from the groups
// marked `bulk: true` in src/lib/emailGroups.ts, so "which mail is automated
// volume?" is answered in exactly one place.
//
// One deliberate exception, unioned in below: 'retention-reminder' belongs to an
// ESSENTIAL group (a legally required notice — never unsubscribable, no List-*
// headers, no footer) that nevertheless belongs on the bulk relay. Which
// transport carries a mail is a *deliverability* decision; whether a person may
// opt out of it is a *consent* decision. They are allowed to disagree, and
// silently moving a dated blast back onto the relay that carries password
// resets would spend the reputation the channel split exists to protect.
//
// Diff vs. the hard-coded set this replaced (asserted in
// e2e/email-groups-footer.unit.spec.ts): every previous entry is still here,
// plus three additions the taxonomy already classes as automated volume —
//   + 'weekly-report'            (task_reminders; was on primary by oversight)
//   + 'meeting-series-reminder'  (new category, split out of 'meeting-reminder')
//   + 're-engagement'           (new category; that mail had none at all)
const LEGACY_BULK_CHANNEL = new Set(['retention-reminder']);
const BULK_CATEGORIES = new Set<string>([...BULK_GROUP_CATEGORIES, ...LEGACY_BULK_CHANNEL]);

export type MailTransport = 'primary' | 'bulk';

export function transportFor(category?: string): MailTransport {
  return bulkTransporter && category && BULK_CATEGORIES.has(category) ? 'bulk' : 'primary';
}

// ---------------------------------------------------------------------------
// Delivery modes (#2941).
//
// `request` is the transport every send has always used: one SMTP connection
// per message, opened inside the caller's request or cron tick. Two more exist
// for the mail outbox that follows this change, and NOTHING uses them yet:
//   • `drain`  — pooled, ONE connection (`maxConnections: 1`), reused for up to
//                50 messages. The queue drain sends through it, so a burst is one
//                session at the relay instead of a dozen handshakes, and its
//                pace is the budget's, never the pool's.
//   • `urgent` — short timeouts (3 s connect, 3 s greeting, 5 s socket) for the
//                critical lane sent inline: a person waiting at a sign-in screen
//                gets an answer quickly, and a slow relay sends the mail to the
//                queue instead of holding the request.
// Built on first use, per channel, so a process that never drains opens no pool.
// ---------------------------------------------------------------------------
export type DeliveryMode = 'request' | 'drain' | 'urgent';

const URGENT_TIMEOUTS = {
  connectionTimeout: 3_000,
  greetingTimeout: 3_000,
  socketTimeout: 5_000,
} as const;

function channelServer(channel: MailTransport) {
  const bulk = channel === 'bulk';
  // Read now, not at module load: these transports are built on first use, and
  // must describe the server the environment names at that moment.
  const port = (bulk ? Number(process.env.SMTP_BULK_PORT) : Number(process.env.SMTP_PORT)) || 587;
  return {
    host: bulk ? process.env.SMTP_BULK_HOST : process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: bulk ? process.env.SMTP_BULK_USER : process.env.SMTP_USER,
      pass: bulk ? process.env.SMTP_BULK_PASS : process.env.SMTP_PASS,
    },
  };
}

const modeTransports = new Map<string, Transporter>();
// Set by the test seam below only: `request` mode is then built from the
// environment on first use like the other two, instead of being the module's
// load-time transport.
let requestFromEnv = false;

/**
 * Forget the lazily built transports, so the next send builds them from the
 * CURRENT SMTP_* environment — `request` mode included from then on. Test seam
 * only: the mail queue spec points this process at a fake SMTP server it
 * controls, after this module was loaded with another environment.
 */
export function resetMailTransportsForTests(): void {
  for (const t of modeTransports.values()) t.close?.();
  modeTransports.clear();
  requestFromEnv = true;
}

/** Resolves once the meter has written everything this process observed so
 *  far. Test seam: a spec that reads the budget row waits for it first. */
export function mailMeterIdleForTests(): Promise<void> {
  return meterObserver.idle();
}

/** Does a bulk relay exist? The load-time answer, or — once the test seam has
 *  re-pointed this process (`requestFromEnv`) — the current environment's. */
function bulkChannelExists(): boolean {
  return requestFromEnv ? Boolean(process.env.SMTP_BULK_HOST && process.env.SMTP_BULK_USER) : !!bulkTransporter;
}

function smtpTransport(channel: MailTransport, mode: DeliveryMode): Transporter {
  // `transportFor()` only ever answers 'bulk' when the bulk channel exists.
  const ch: MailTransport = channel === 'bulk' && bulkChannelExists() ? 'bulk' : 'primary';
  if (mode === 'request' && !requestFromEnv) return ch === 'bulk' ? bulkTransporter! : transporter;
  const key = `${ch}:${mode}`;
  let t = modeTransports.get(key);
  if (!t) {
    t =
      mode === 'drain'
        ? nodemailer.createTransport({ ...channelServer(ch), pool: true, maxConnections: 1, maxMessages: 50, ...SMTP_TIMEOUTS })
        : mode === 'urgent'
          ? nodemailer.createTransport({ ...channelServer(ch), ...URGENT_TIMEOUTS })
          : nodemailer.createTransport({ ...channelServer(ch), ...SMTP_TIMEOUTS });
    modeTransports.set(key, t);
  }
  return t;
}

// ---------------------------------------------------------------------------
// The mail sink (#2953, src/lib/mailSinkRule.ts).
//
// With MAIL_SINK_HOST set (a per-PR topic environment), every mail whose
// recipients are not all on MAIL_RECIPIENT_ALLOWLIST goes to that SMTP server —
// a Mailpit container on the box that keeps the message for a look and relays
// nothing — instead of the real relay. Chosen per mail from its recipients
// alone, never from whether the sink answers: a sink that is down fails the
// send like any relay failure (the mail is queued and retried against the
// sink), and nothing ever falls back to the relay. No auth and no TLS: the sink
// listens on the box's loopback or a private docker network only.
// Unset, this is a no-op and every mail takes `smtpTransport()` as before.
// ---------------------------------------------------------------------------
let allowlistMemo: { raw: string; list: RecipientAllowlist } | null = null;

function recipientAllowlist(): RecipientAllowlist {
  const raw = process.env.MAIL_RECIPIENT_ALLOWLIST ?? '';
  if (!allowlistMemo || allowlistMemo.raw !== raw) allowlistMemo = { raw, list: parseRecipientAllowlist(raw) };
  return allowlistMemo.list;
}

/** Every address a prepared mail is addressed to — to, cc, bcc and an explicit
 *  envelope — parsed by nodemailer's OWN address parser, so the route is
 *  judged on exactly the addresses nodemailer will hand the server (it splits
 *  on `;` too, and reads `a@x b@y` as the single address `a@x`). A copy to a
 *  stranger cannot ride an allowlisted `to`. */
function envelopeRecipients(prepared: Pick<PreparedEmail, 'to' | 'message'>): string[] {
  const out: string[] = [];
  const collect = (v: unknown): void => {
    if (!v) return;
    if (typeof v === 'string') {
      for (const a of addressparser(v, { flatten: true })) out.push(typeof a.address === 'string' ? a.address : '');
    } else if (Array.isArray(v)) v.forEach(collect);
    else if (typeof v === 'object' && typeof (v as { address?: unknown }).address === 'string') out.push((v as { address: string }).address);
    else out.push(''); // unreadable: counts as a recipient that is not allowlisted
  };
  collect(prepared.to);
  collect(prepared.message?.to);
  collect(prepared.message?.cc);
  collect(prepared.message?.bcc);
  const envelope = prepared.message?.envelope as { to?: unknown; cc?: unknown; bcc?: unknown } | undefined;
  if (envelope) {
    collect(envelope.to);
    collect(envelope.cc);
    collect(envelope.bcc);
  }
  return out;
}

/** Which way this mail goes: the relay, or the environment's sink. */
export function mailRoute(prepared: Pick<PreparedEmail, 'to' | 'message'>): MailRoute {
  return mailRouteFor(envelopeRecipients(prepared), process.env.MAIL_SINK_HOST, recipientAllowlist());
}

function sinkTransport(mode: DeliveryMode): Transporter {
  const key = `sink:${mode}`;
  let t = modeTransports.get(key);
  if (!t) {
    const server = {
      host: process.env.MAIL_SINK_HOST,
      port: Number(process.env.MAIL_SINK_PORT) || 1025,
      secure: false,
      ignoreTLS: true,
    };
    const timeouts = mode === 'urgent' ? URGENT_TIMEOUTS : SMTP_TIMEOUTS;
    t =
      mode === 'drain'
        ? nodemailer.createTransport({ ...server, pool: true, maxConnections: 1, maxMessages: 50, ...timeouts })
        : nodemailer.createTransport({ ...server, ...timeouts });
    modeTransports.set(key, t);
  }
  return t;
}

/** The transport one prepared mail goes out on: the sink when the route says
 *  so, otherwise its channel's transport for this delivery mode. */
function transportForMail(prepared: PreparedEmail, mode: DeliveryMode): Transporter {
  return mailRoute(prepared) === 'sink' ? sinkTransport(mode) : smtpTransport(prepared.transport, mode);
}

/** The relay rejected our credentials: the operator alert's signal (#2953). */
function noteAuthFailure(reason: string, err: unknown): void {
  if (isAuthRejection(reason, smtpReplyCodeOf(err))) noteRelayAuthRejected();
}

// ── The shared send budget, observe mode (#2941) ────────────────────────────
//
// MAIL_METER_MODE=observe (the default) runs the meter beside every real send
// and logs what it WOULD have refused, without ever refusing, delaying or
// failing a mail; `off` leaves the meter untouched. The observer
// (src/lib/mailMeterObserver.ts) is fire-and-forget, swallows its own errors,
// keeps one budget row per SMTP channel and runs at most one meter statement at
// a time per process, so a broadcast cannot turn it into pool pressure.
const meterObserver = createMeterObserver();

// A From header with a display name ("Internship CRM <noreply@…>") looks less
// like bulk/spam than a bare address.
//
// The display name is the caller's brand when it gave one. A name already
// written into SMTP_FROM ("Name <addr>") is only the DEFAULT now: it used to be
// returned verbatim, which silently dropped every tenant's brand name — so on
// such a deployment a marketing recipient got the internship name on every mail.
function fromIdentity(brandName?: string | null, transport: MailTransport = 'primary'): { name: string; address: string } {
  // Bulk mail may carry its own sender identity (e.g. noreply@ersah.in) so that
  // digest complaints never touch the domain the password-reset mail is signed
  // with. Falls back to the primary address when unset, which keeps a
  // single-identity setup working unchanged.
  const configured =
    (transport === 'bulk' ? process.env.SMTP_BULK_FROM : undefined) ||
    process.env.SMTP_FROM ||
    (transport === 'bulk' ? process.env.SMTP_BULK_USER : undefined) ||
    process.env.SMTP_USER ||
    '';
  const angled = configured.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  const address = (angled ? angled[2] : configured).trim();
  const configuredName = angled?.[1].trim() || null;
  const name = brandName || configuredName || process.env.MAIL_FROM_NAME || 'Internship CRM';
  return { name, address };
}

function fromHeader(brandName?: string | null, transport: MailTransport = 'primary'): string {
  const { name, address } = fromIdentity(brandName, transport);
  return address ? `${name} <${address}>` : '';
}

// Record the outcome of one send attempt (#1194). Never throws and never blocks
// the caller's own error handling: a logging failure must not turn a delivered
// mail into an exception, nor hide the real SMTP error behind a Prisma one.
async function recordEmail(
  to: string,
  subject: string,
  category: string | undefined,
  status: 'SENT' | 'FAILED' | 'SKIPPED' | 'DEFERRED' | 'HELD',
  transport: MailTransport,
  error?: string,
  // Whose mail this is (#1556): the RECIPIENT's tenant — the caller's `orgId`,
  // else the org of the recipient's account (`userId`). Written explicitly,
  // null included, so the tenant middleware never stamps the SENDER's request
  // scope on someone else's mail. Unknown (an address with no account, a
  // hand-built mail) stays NULL and reads as the default org's.
  owner?: { orgId?: string | null; userId?: string | null },
) {
  try {
    await prisma.emailLog.create({
      data: {
        orgId: await emailLogOrg(owner),
        to: to.slice(0, 320),
        subject: subject.slice(0, 512),
        category: category?.slice(0, 64) ?? null,
        transport,
        status,
        error: error?.slice(0, 2000) ?? null,
      },
    });
  } catch (e) {
    logger.error('Failed to write EmailLog', { to, category, status, error: String(e) });
  }
}

async function emailLogOrg(owner?: { orgId?: string | null; userId?: string | null }): Promise<string | null> {
  if (owner?.orgId) return owner.orgId;
  if (!owner?.userId) return null;
  // Unscoped on purpose: the recipient's row may sit in another tenant than
  // the request that is sending (a super admin's invitation, a cron).
  const u = await runUnscoped(() => prisma.user.findUnique({ where: { id: owner.userId! }, select: { orgId: true } })).catch(() => null);
  return u?.orgId ?? null;
}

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

// ── E-mail delivery health alerts (#1190) ───────────────────────────────────
// The channel's own failures must not stay silent, but the alert also travels
// by e-mail — so the alert is best-effort and the durable signals are the
// ActivityLog row and /api/health.
//
// ONE ALERT PER KIND PER SIX-HOUR WINDOW (#2951). The window's key,
// `ops:email-<reason>:<window start>` (`dedupeKeyFor({ kind: 'ops' })`), is the
// de-duplication: the alert mail is QUEUED under it (`queueOnly`), and the
// queue's unique key lets one copy per window through however many replicas
// and restarts raise it — where the old per-process timestamp let every
// replica, and every restart, send its own. The same key kept in this
// process's memory spares the ActivityLog row and the enqueue on the repeats
// one process raises itself.
const EMAIL_ALERT_CATEGORY = 'ops-alert';
const EMAIL_ALERT_MIN_FAILURES = 3;
const EMAIL_ALERT_WINDOW_HOURS = 6;
const raisedEmailAlerts = new Set<string>();

async function alertEmailHealth(reason: 'consecutive_failures' | 'stale', health: EmailHealth) {
  const key = dedupeKeyFor({
    kind: 'ops',
    alert: `email-${reason.replace(/_/g, '-')}`,
    at: opsAlertWindow(new Date(), EMAIL_ALERT_WINDOW_HOURS),
  });
  if (raisedEmailAlerts.has(key)) return;
  if (raisedEmailAlerts.size > 64) raisedEmailAlerts.clear();
  raisedEmailAlerts.add(key);
  // ActivityLog.detail is VARCHAR(191) — an oversized JSON is silently lost
  // (P2000, the #1268 lesson), so the error is pre-trimmed and the whole
  // payload capped.
  const detail = JSON.stringify({
    reason,
    failuresSinceOk: health.failuresSinceOk,
    deferredSinceOk: health.deferredSinceOk,
    lastOkAt: health.lastOkAt,
    lastError: health.lastError?.slice(0, 80) ?? null,
  }).slice(0, 191);
  // The durable record — visible even when the alert e-mail below cannot leave.
  await logActivity({ level: 'error', action: 'email.health_alert', targetType: 'email', detail });
  const alertTo = process.env.ALERT_EMAIL_TO;
  if (!alertTo) return;
  try {
    await sendEmail({
      to: alertTo,
      subject: `[CRM] E-mail delivery ${reason === 'stale' ? 'stalled' : 'failing'} — ${health.failuresSinceOk} failures since last success`,
      html: `<p>E-mail delivery health alert (<b>${reason}</b>).</p><ul><li>Failures since last success: ${health.failuresSinceOk}</li><li>Deferred (queued for retry) since last success: ${health.deferredSinceOk}</li><li>Last success: ${health.lastOkAt ?? 'never'}</li><li>Last error: ${health.lastError ?? '-'}</li></ul><p>Watch /api/health (detail view) for the live state.</p>`,
      category: EMAIL_ALERT_CATEGORY,
      dedupeKey: key,
      queueOnly: true,
    });
  } catch (e) {
    logger.error('Email health alert could not be delivered', { error: String(e) });
  }
}

// The mail outbox (#2944) keeps a mail through a relay outage, so an outage no
// longer writes FAILED rows — it writes DEFERRED ones. A throttled burst that
// is delivered a few minutes later must not alert; a relay that has accepted
// nothing for half an hour while mail keeps being deferred (a revoked password,
// a dead host) must.
const EMAIL_ALERT_DEFERRED_STALL_MS = 30 * 60 * 1000;
function relayDeferralsStalled(health: EmailHealth): boolean {
  if (health.deferredSinceOk < EMAIL_ALERT_MIN_FAILURES || !health.firstDeferredSinceOkAt) return false;
  return Date.now() - Date.parse(health.firstDeferredSinceOkAt) >= EMAIL_ALERT_DEFERRED_STALL_MS;
}

// Fired after every FAILED attempt (never for the alert channel itself — the
// alert failing must not re-trigger the alert).
async function maybeAlertEmailFailures(category?: string) {
  if (category === EMAIL_ALERT_CATEGORY) return;
  try {
    const health = await getEmailHealth();
    if (health.failuresSinceOk >= EMAIL_ALERT_MIN_FAILURES || relayDeferralsStalled(health)) {
      await alertEmailHealth('consecutive_failures', health);
    }
  } catch (e) {
    logger.error('Email health evaluation failed', { error: String(e) });
  }
}

// Hourly check (#1190 item 4): the last success is older than 6h while real
// attempts kept happening — the queue is trying and nothing gets through.
export async function runEmailHealthCheck(): Promise<EmailHealth> {
  const health = await getEmailHealth();
  const sixHoursAgo = Date.now() - 6 * 60 * 60 * 1000;
  const stale =
    (!health.lastOkAt || new Date(health.lastOkAt).getTime() < sixHoursAgo) &&
    health.attempts24h + health.deferred24h > 0 &&
    health.failuresSinceOk + health.deferredSinceOk > 0;
  if (stale) await alertEmailHealth('stale', health);
  return health;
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

const UNSUB_FOOTER_MARKER = 'data-unsub-footer="1"';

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
function unsubscribeFooterHtml(userId: string, group: EmailGroupId, locale?: string | null, origin?: string): string {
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
function withUnsubscribeFooter(html: string, footer: string): string {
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

function unsubscribeHeaders(userId: string, group: EmailGroupId, origin?: string): Record<string, string> {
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
function unsubscribable(groupId: EmailGroupId | null, userId?: string | null): boolean {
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
async function optOutParts(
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

/** Test seam for e2e/email-groups-footer.unit.spec.ts — not part of the mail API. */
export const __testable = {
  optOutParts,
  UNSUB_FOOTER_MARKER,
  BULK_CATEGORIES,
  LEGACY_BULK_CHANNEL,
  unsubscribable,
  unsubscribeFooterHtml,
  withUnsubscribeFooter,
  unsubscribeHeaders,
  fromIdentity,
  recipientSenderName,
  htmlToText,
  // #1720 — the localisable fragments shared by the system mails. Exported for
  // the same reason as the footer builders above: SMTP never runs in a test
  // env, so the only way to assert "does this render in Turkish" is against the
  // string builders themselves. See e2e/system-mail-i18n.unit.spec.ts.
  resolveLocale,
  timeZoneNote,
  inMinutesText,
  organizerTimeLine,
  participantClocks,
  activityDigestTable,
  // Worlds (docs/worlds.md) — e2e/world-cron-builders.spec.ts.
  worldHeading,
  worldAccent,
  // #2558 — the invitation's role sentence, so a test can render it from a
  // MARKETING dictionary without an SMTP server.
  invitationBody,
  assignedEmailParts,
};
// What actually happened to a message, mirroring the EmailLog row this call
// writes (#1431). Returned rather than only recorded, because "did not throw"
// is not the same as "was delivered": the two SKIPPED paths below return
// normally, and four routes were reading that silence as success — reporting
// `emailSent: true` for an account nobody could ever sign in to.
//
// The throw behaviour is deliberately unchanged: a real transport failure still
// throws (and is recorded FAILED first), so every existing try/catch keeps
// working exactly as before. 'FAILED' is in the union for callers that catch and
// want to name the outcome; sendEmail itself never returns it.
export type EmailDeliveryResult = 'SENT' | 'QUEUED' | 'SKIPPED' | 'FAILED' | 'HELD' | 'BLOCKED';

/**
 * The From display name for a mail whose caller named none (docs/worlds.md):
 * whatever a mail produces stays in its recipient's world, and a builder that
 * forgot `fromName` must not introduce a marketing reader as "Internship CRM".
 *
 * `null` — the default world: keep the configured name, byte-for-byte what it
 * always was (an internship tenant's brand is applied by the builders that pass
 * `fromName`, as before). A string — the recipient org's brand name. `false` —
 * the lookup failed, so the world is unknown; the caller sends a bare address.
 * With neither org nor user there is no recipient identity (an operator alert,
 * a guest nobody resolved): the default, and the caller's job to say otherwise.
 */
async function recipientSenderName(
  orgId: string | null | undefined,
  userId: string | null | undefined,
  known?: { orgId: string | null; vertical: string | null | undefined },
): Promise<string | null | false> {
  try {
    let org = orgId;
    if (org === undefined) {
      const row = known ?? (userId
        ? await prisma.user
            .findUnique({ where: { id: userId }, select: { orgId: true, org: { select: { vertical: true } } } })
            .then((u) => (u ? { orgId: u.orgId, vertical: u.org?.vertical } : undefined))
        : undefined);
      // The default world needs no brand read — the hot path of every digest.
      if (!row || toVerticalKey(row.vertical) === DEFAULT_VERTICAL) return null;
      org = row.orgId;
    }
    if (!org) return null;
    const brand = await getOrgBranding(org);
    return brand.vertical === DEFAULT_VERTICAL ? null : brand.name;
  } catch (e) {
    logger.warning('Sender name unresolved; sending from a bare address', { error: String(e) });
    return false;
  }
}

export interface SendEmailArgs {
  subscriberId?: string; // Public interest recipient, not a User (#1406).
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
  // `cid` makes an attachment *inline*: the HTML can then reference it as
  // <img src="cid:…">, which is how images inside a message body reach mail
  // clients (a URL into this app would need a session and render as broken).
  attachments?: { filename: string; content: Buffer; contentType?: string; cid?: string }[];
  // Overrides the From display name (e.g. a tenant's brand name, #546). When
  // omitted, a recipient outside the default world is named after their own
  // org's brand (see recipientSenderName); everyone else keeps MAIL_FROM_NAME /
  // "Internship CRM".
  fromName?: string | null;
  // Coarse bucket for the delivery log ("verification", "message", …). Optional
  // so the dozens of existing call sites keep compiling; the ones that matter
  // for "did our mail get through?" pass it.
  category?: string;
  // The recipient's User.id. Supplying it is what turns on central unsubscribe
  // enforcement, the footer and the List-* headers — without it there is no
  // preference to read and no token to mint, which is exactly the right
  // behaviour for a recipient who is not a User row (an invitee who has not
  // registered, ALERT_EMAIL_TO, a mentor applicant, an arbitrary test address).
  //
  // Because it is optional, omitting it by accident compiles, delivers and looks
  // healthy while shipping bulk mail with no opt-out at all — so every send in a
  // non-essential group must either pass it or say on the call
  // `// no-user-row: <why>`. e2e/email-groups-footer.unit.spec.ts scans the
  // source for exactly that and names the file, the category and the fix.
  userId?: string | null;
  // Normally derived from `category`; an explicit value wins, for the rare send
  // whose taxonomy home the category cannot express.
  group?: EmailGroupId;
  // The recipient's language, for the FOOTER ONLY. Omit it when the body is
  // English: a translated footer under an untranslated body reads as a bug, not
  // as a courtesy (the same convention timeZoneNote() follows).
  locale?: string | null;
  // The two preference columns, when the caller has ALREADY read them for this
  // recipient. Purely an economy measure, for the one path where it matters:
  // the announcement broadcast selects `emailNotifications` +
  // `notificationPrefs` for every active user in a single query and filters on
  // them in memory, and without this the central check below re-read the same
  // two columns once per recipient — a thousand extra pooled round trips on top
  // of the thousand EmailLog inserts, all inside one Promise.all, against a
  // default Prisma pool of a dozen-odd connections. That is where a P2024 pool
  // timeout comes from, on the largest send the product makes.
  //
  // It is DATA, not a bypass flag, and the distinction is the whole reason this
  // is safe to add: what is passed is the answer to "what did this user
  // choose?", never "should I check?". Omitting it costs a query; it cannot
  // skip the check, and there is deliberately no value of it — and no sibling
  // flag — that means "send anyway". Do not add one.
  //
  // Deliberately NOT threaded through the scheduled jobs: the digests already
  // run several queries per recipient, so one more changes nothing there, and
  // every extra call site that hand-carries preference data is another place
  // for the row and the decision to drift apart.
  prefs?: EmailPrefUser;
  // Extra SMTP headers, from a caller that owns its own opt-out presentation.
  // Added for the newsletter's List-Unsubscribe pair
  // (#1469), which is what makes Gmail and Outlook render their own native
  // "unsubscribe" control next to the sender — a reader who uses that never
  // reaches for the spam button, and the spam button is what costs the whole
  // sending domain. Nothing else needs it, hence optional.
  //
  // These WIN over the pair this function computes for a gated send, and such a
  // caller also gets no footer: a send that brought its own List-Unsubscribe has
  // said it owns the opt-out, and two of them is worse than either. See the merge
  // in the body below.
  headers?: Record<string, string>;
  // The recipient's ORGANIZATION (`User.orgId`), when the caller already holds it
  // (#2590). It decides which product the mail belongs to: the host the footer's
  // unsubscribe / preference links, the List-Unsubscribe URL and the List-Id
  // point at, and — when the caller named no sender — the From display name. An
  // INTERNSHIP account keeps what it always had; a MARKETING account gets the
  // marketing host and its own brand.
  //
  // Three states, and the difference matters: a string or an explicit `null`
  // (the default org ⇒ INTERNSHIP) is an answer and costs nothing; `undefined`
  // means "not told", and for a gated send this function then asks the database
  // — folded into the preference read it makes anyway when it can, so the common
  // path pays no extra round trip. A broadcast that hands over `prefs` (and so
  // skips that read) should hand over `orgId` too; without it each recipient
  // costs one small extra read.
  orgId?: string | null;
  // The mail outbox (#2944). Only read when this mail ends up on the queue (a
  // temporary failure, a critical send past its inline cap, a paused relay):
  //   dedupeKey — the mail's natural identity (`dedupeKeyFor()` in
  //               mailDeliveryRule.ts), so the same logical mail is queued once;
  //               without it every call is its own mail (`fallbackRef()`).
  //   notAfter  — the moment the mail stops being worth sending (a token's
  //               expiry, a meeting's start). The lane's maximum age caps it.
  dedupeKey?: string;
  notAfter?: Date;
  // A LOWER lane than the category's own (#2951) — a bulk invitation run is
  // not two hundred people waiting at a sign-in screen. A higher one is
  // ignored (`effectiveLane()`): a lane is a claim on the critical reserve.
  lane?: MailLane;
  // The sender's own record of this mail, named for the queue's settle hook
  // (`src/lib/mailRefHooks.ts`) — the newsletter's NewsletterSend row. Without
  // it the queued row carries a random reference that names nothing.
  ref?: string;
  // Queue this mail even though its lane is sent inline (#2951). Only for an
  // operator alert: its `dedupeKey` (`ops:<kind>:<window>`) is then a durable,
  // cross-replica "already alerted", and the alert does not ride the very
  // inline path whose failure it reports. A mail that cannot be queued is
  // still sent inline.
  queueOnly?: boolean;
}

/**
 * One mail, fully built and ready for the wire (#2941): everything
 * `prepareEmail()` decided (consent, footer, headers, sender, channel, lane)
 * and nothing that still needs the database. The outbox (a later PR) seals it
 * into a queued row and hands it back to `deliverPrepared()`.
 */
export interface PreparedEmail {
  subscriberId?: string;
  to: string;
  subject: string;
  category?: string;
  transport: MailTransport;
  lane: MailLane;
  message: Mail.Options;
  // What the queue needs to re-run the preference gate and to place the row
  // (#2944): the group, the recipient's account and org, and the world when
  // the preference read learned it. Optional, so a hand-built mail (the e2e
  // spec's) still type-checks.
  group?: string | null;
  userId?: string | null;
  orgId?: string | null;
  world?: string | null;
}

export type PrepareResult = { status: 'SKIPPED' } | { status: 'READY'; prepared: PreparedEmail };

/**
 * The first half of `sendEmail()`: every decision that is not the SMTP
 * conversation — the central opt-out gate, demo mode, an unconfigured SMTP,
 * the footer and List-* headers, the From identity. Writes the same SKIPPED /
 * FAILED `EmailLog` rows it always did and throws where it always threw.
 */
export async function prepareEmail({
  subscriberId,
  to,
  subject,
  html,
  replyTo,
  attachments,
  fromName,
  category,
  userId,
  group,
  locale,
  prefs,
  headers,
  orgId,
  lane,
}: SendEmailArgs): Promise<PrepareResult> {
  if (subscriberId && !(await subscriberDeliveryAllowed(subscriberId, to, orgId, category))) {
    await recordEmail(to, subject, category, 'SKIPPED', transportFor(category), 'Interest consent unavailable', { orgId });
    return { status: 'SKIPPED' };
  }
  // ── A GENERATED ADDRESS IS NOBODY (#2970) ─────────────────────────────────
  // Before anything else — the opt-out read, demo mode, the approval hold, the
  // queue: a stand-in lead address (`import.local`) or an erased account's
  // (`erased.local`) is not a mailbox, so the mail is recorded SKIPPED with
  // the reason and goes nowhere — not on the queue, not into an outbox as a
  // draft somebody could approve. The rule is pure in mailDeliveryRule.ts.
  const unmailable = unmailableRecipient(to);
  if (unmailable) {
    logger.info('Email not sent: generated address', { category, reason: unmailable });
    await recordEmail(to, subject, category, 'SKIPPED', transportFor(category), `Unmailable address: ${unmailable}`, { orgId, userId });
    return { status: 'SKIPPED' };
  }

  // ── A SUPPRESSED ADDRESS IS NOT MAILED (#1692) ────────────────────────────
  // The mailbox said "this address does not exist" (a hard bounce, or soft
  // ones that kept coming) or the person told their provider "this is spam"
  // (a complaint) — src/lib/emailSuppressionRule.ts. Ahead of the opt-out gate
  // and, unlike it, for EVERY group, essential mail included: a password reset
  // to a dead mailbox reaches nobody and only adds a bounce to the sending
  // domain every tenant shares. Recorded SKIPPED with the reason, nothing
  // queued, nothing drafted; the caller learns SKIPPED, never a pretend SENT.
  // The lookup fails open, like the preference read below.
  const suppressed = await suppressedAmong(addressparser(to, { flatten: true }).map((a) => (typeof a.address === 'string' ? a.address : '')));
  if (suppressed.size > 0) {
    const reason = [...suppressed.values()][0];
    logger.info('Email not sent: suppressed address', { category, reason });
    await recordEmail(to, subject, category, 'SKIPPED', transportFor(category), suppressedLogReason(reason));
    return { status: 'SKIPPED' };
  }

  // ── AN ARCHIVED TENANT IS NOT MAILED (#1582) ─────────────────────────────
  // Archiving a tenant stops its mail (docs/tenant-lifecycle.md): every group,
  // essential included — a closed tenant's people cannot sign in, so a reset
  // or a sign-in link would only point at a refused door. The tenant is the
  // `orgId` the sender passed, else the recipient account's. Mail with
  // neither (a public inquiry's reply) is not a tenant's mail and passes.
  // Fails open (isOrgArchived), like the preference read below.
  const tenantOrgId =
    orgId ??
    (userId
      ? (await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } }).catch(() => null))?.orgId ?? null
      : null);
  if (await isOrgArchived(tenantOrgId)) {
    logger.info('Email not sent: tenant archived', { category });
    await recordEmail(to, subject, category, 'SKIPPED', transportFor(category), 'Tenant archived', { orgId: tenantOrgId, userId });
    return { status: 'SKIPPED' };
  }

  // No SMTP on this environment. This used to be a bare console.log + return,
  // which made a misconfigured or broken mail setup indistinguishable from a
  // user who simply never replied (#1194) — the whole reason a batch of
  // never-activated sign-ups went unexplained. Log it loudly and leave a row
  // behind so the admin mail view can show it.
  // Which channel carries this one (#1203). Resolves to 'primary' whenever the
  // bulk transport is not configured, so a single-SMTP setup is unchanged.
  const transport = transportFor(category);

  const groupId = group ?? groupForCategory(category);
  const gated = unsubscribable(groupId, userId);
  // The recipient's world, when the preference read below happened to learn it.
  let storedWorld: World | undefined;
  // …and the org behind it, so the sender name needs no second user read.
  let storedOrg: { orgId: string | null; vertical: string | null | undefined } | undefined;

  // ── CENTRAL ENFORCEMENT ───────────────────────────────────────────────────
  //
  // This — not the call sites — is the guarantee that an unsubscribe applies to
  // every mail we send. There are 41 send sites in this codebase and nine of
  // them had no per-user preference check at all before this change; the next
  // one somebody adds will forget too. The per-call-site checks stay (they keep
  // the scheduled jobs' returned `{ emailed: n }` counters truthful, which
  // several e2e specs assert), but they are an optimisation. This is the one
  // that cannot be forgotten.
  //
  // Deliberately placed AHEAD of the demo-mode and SMTP short-circuits below,
  // so the promise holds in every environment and the SKIPPED row records *why*:
  // "Unsubscribed: digests" is auditable, "Demo mode" is not.
  if (gated) {
    // `prefs` when the caller already holds this recipient's row, a read
    // otherwise. Same decision either way — see the parameter's note above.
    //
    // The read also brings back the recipient's organization vertical (#2590),
    // so the footer below can point at the recipient's own product without a
    // second query. A nested select on the same primary-key lookup, not a join
    // anybody would notice.
    const stored = prefs
      ? null
      : await prisma.user
          .findUnique({
            where: { id: userId! },
            select: {
              emailNotifications: true,
              notificationPrefs: true,
              orgId: true,
              org: { select: { vertical: true } },
            },
          })
          .catch(() => null);
    const u = prefs ?? stored;
    if (orgId === undefined && stored) {
      storedWorld = toVerticalKey(stored.org?.vertical);
      storedOrg = { orgId: stored.orgId, vertical: stored.org?.vertical };
    }
    // Fail OPEN on a missing row or a DB error, exactly like notifyIfAllowed: a
    // preference lookup that breaks must not silently swallow the mail.
    if (u && !emailGroupAllowed(u, groupId!)) {
      logger.info('Email not sent: unsubscribed', { ...(subscriberId ? {} : { to }), category, group: groupId });
      await recordEmail(to, subject, category, 'SKIPPED', transport, `Unsubscribed: ${groupId}`, { orgId: orgId ?? storedOrg?.orgId, userId });
      // 'SKIPPED', never a bare return: #1431 made this function report what
      // actually happened, because four routes had been reading "did not throw"
      // as "was delivered". A suppressed send is the newest way for a mail not
      // to arrive, so it owes callers the same honest answer as the demo-mode
      // and no-SMTP paths below.
      return { status: 'SKIPPED' };
    }
  }

  // Public demo (#966): never deliver. The demo accounts are synthetic
  // @demo.example.com addresses, but a visitor can type any address into an
  // invite or a mentor application, which would turn the demo into an open
  // relay pointed at strangers. Skipping here rather than blocking the routes
  // keeps every flow clickable, and the SKIPPED row means the admin email view
  // still shows what would have gone out — which is the part worth demoing.
  if (IS_DEMO_MODE) {
    logger.info('Email not sent: demo mode', { ...(subscriberId ? {} : { to, subject }), category });
    await recordEmail(to, subject, category, 'SKIPPED', transport, 'Demo mode — delivery disabled', { orgId: orgId ?? storedOrg?.orgId, userId });
    return { status: 'SKIPPED' };
  }

  if (!process.env.SMTP_USER) {
    logger.error('Email not sent: SMTP is not configured', { ...(subscriberId ? {} : { to, subject }), category });
    await recordEmail(to, subject, category, 'SKIPPED', transport, 'SMTP not configured (SMTP_USER unset)', { orgId: orgId ?? storedOrg?.orgId, userId });
    return { status: 'SKIPPED' };
  }

  // The footer and the headers ride together and only on gated (non-essential,
  // known-recipient) mail. Advertising an opt-out on a password reset invites
  // people to switch off the mail they cannot function without.
  //
  // Note this is deliberately NOT nodemailer's `list:` option: `_formatListUrl`
  // mangles `list: { 'unsubscribe-post': … }` into
  // `<http://List-Unsubscribe=One-Click>`. Raw `headers` pass ASCII through
  // verbatim, which is what RFC 8058 needs.
  // A caller that supplied its own `List-Unsubscribe` owns the opt-out for this
  // message, and gets neither our footer nor our header pair. The newsletter
  // (#1469) is that caller: it renders its own unsubscribe link in the body and
  // points its header at its own route. Adding a second link and a second
  // List-Unsubscribe would not be twice as good — a duplicate header is resolved
  // arbitrarily by the client, so the two mechanisms would disagree about which
  // one a native "Unsubscribe" button actually hit.
  //
  // Keyed on the header rather than a new boolean deliberately: the condition IS
  // the evidence. A caller cannot claim to own the opt-out without shipping the
  // thing that provides it, and there is no flag to set stale.
  const callerOwnsOptOut = !!headers && Object.keys(headers).some((k) => k.toLowerCase() === 'list-unsubscribe');
  let body = html;
  let computed: Record<string, string> | undefined;
  if (gated && !callerOwnsOptOut) {
    // WORLDS (#2590): the opt-out links open the recipient's OWN product. The
    // pages behind them are token-only and host-agnostic (the token names the
    // user row, the host can neither widen nor redirect it), so this is about
    // arriving in the right product — its brand, its language, its next click —
    // not about access.
    //
    // A lookup that fails fails the send. Falling back to the default origin
    // would put a marketing reader's unsubscribe link (and List-Id) on the
    // internship host; dropping the footer instead would ship bulk mail with no
    // opt-out. This mail is non-essential by definition (`gated`), so not
    // sending it during a database error is the cheap side of that trade — and
    // callers already handle a throw here, it is what an SMTP failure does.
    try {
      const origin =
        orgId !== undefined
          ? await appUrlFor(orgId)
          : storedWorld !== undefined
            ? appUrlForWorld(storedWorld)
            : undefined; // not told: optOutParts() asks the account behind userId
      ({ body, headers: computed } = await optOutParts(html, userId!, groupId!, locale, origin));
    } catch (e) {
      const message = `Recipient origin unresolved: ${e instanceof Error ? e.message : String(e)}`;
      logger.error('Email not sent: recipient origin unresolved', { ...(subscriberId ? {} : { to }), category, error: message });
      await recordEmail(to, subject, category, 'FAILED', transport, message, { orgId: orgId ?? storedOrg?.orgId, userId });
      throw e;
    }
  }
  // Caller last: an explicit header beats one we derived. Note the group check
  // above still ran either way — owning the *presentation* of an opt-out is not
  // permission to ignore the recipient's stored choice.
  const mergedHeaders = { ...(computed ?? {}), ...(headers ?? {}) };

  // After the SMTP short-circuits on purpose: a mail that is not going out
  // costs no brand lookup.
  const senderName = fromName || (await recipientSenderName(orgId, userId, storedOrg));
  const sender = fromIdentity(senderName || null, transport);

  return {
    status: 'READY',
    prepared: {
      ...(subscriberId ? { subscriberId } : {}),
      to,
      subject,
      category,
      transport,
      lane: effectiveLane(category, lane),
      group: groupId ?? null,
      userId: userId ?? null,
      orgId: orgId !== undefined ? orgId : (storedOrg?.orgId ?? null),
      world: storedWorld ?? null,
      message: {
        // `false`: the recipient's world could not be read — a bare address names
        // no product, where the default name might name the wrong one. An object,
        // not a formatted string, so a tenant brand with a comma or a quote in it
        // is encoded by nodemailer instead of splitting the header.
        from: !sender.address ? '' : senderName === false ? sender.address : { name: sender.name, address: sender.address },
        to,
        subject,
        html: mailDocument(body, { subject, locale: locale ? resolveLocale(locale) : null }),
        text: htmlToText(body),
        ...(replyTo ? { replyTo } : {}),
        ...(attachments?.length ? { attachments } : {}),
        ...(mergedHeaders && Object.keys(mergedHeaders).length ? { headers: mergedHeaders } : {}),
      },
    },
  };
}

/**
 * The second half of `sendEmail()`: the SMTP conversation and its ledger row.
 * Records SENT or FAILED exactly as before and rethrows a failure unchanged.
 *
 * `mode` picks the transport: `request` (the default, and the only one any
 * caller uses today) is the per-message connection every send has always used;
 * `drain` and `urgent` exist for the outbox (#2941) and are not used yet.
 * `via` and `observer` replace the transport and the meter observer — the
 * outbox's drain hands in its own, and the e2e spec a JSON transport and a
 * meter on a budget row of its own.
 */
export async function deliverPrepared(
  prepared: PreparedEmail,
  {
    mode = 'request',
    via,
    observer = meterObserver,
  }: { mode?: DeliveryMode; via?: Pick<Transporter, 'sendMail'>; observer?: MeterObserver } = {},
): Promise<'SENT'> {
  await assertSubscriberDelivery(prepared);
  const { to, subject, category, transport } = prepared;
  const transporterFor = via ?? transportForMail(prepared, mode);
  try {
    await transporterFor.sendMail(prepared.message);
  } catch (e) {
    // Record, then rethrow unchanged: callers that already catch (and the ones
    // that deliberately don't) keep behaving exactly as before.
    const message = e instanceof Error ? e.message : String(e);
    // Never the address or the subject (#2944): the recipient's hash and the
    // failure class are enough to correlate with the EmailLog row.
    const cls = classifySmtpError(e);
    noteAuthFailure(cls.reason, e);
    logger.error('Email send failed', { category, transport, kind: cls.kind, reason: cls.reason, rcpt: recipientHash(to).slice(0, 16) });
    await recordEmail(to, subject, category, 'FAILED', transport, message, prepared);
    void maybeAlertEmailFailures(category).catch(() => {});
    observeSafely(() => observer.outcome(prepared, e));
    throw e;
  }

  await recordEmail(to, subject, category, 'SENT', transport, undefined, prepared);
  observeSafely(() => observer.outcome(prepared, null));
  return 'SENT';
}

/** The meter is an instrument: nothing it does may change a send's outcome. */
function observeSafely(fn: () => void): void {
  try {
    fn();
  } catch {
    // Deliberately silent — the observer logs its own failures.
  }
}

/**
 * A prepared mail through the meter and onto the wire: exactly what `sendEmail()`
 * does after `prepareEmail()` — the same `dispatchPrepared()` (inline send, the
 * critical cap, the breaker, a temporary failure to the queue) — with an
 * optional transport and meter observer of the caller's own. The e2e meter spec
 * runs the real send path through it with a JSON transport.
 */
export async function sendPrepared(
  prepared: PreparedEmail,
  opts: { via?: Pick<Transporter, 'sendMail'>; observer?: MeterObserver } = {},
): Promise<'SENT' | 'QUEUED'> {
  await assertSubscriberDelivery(prepared);
  // The customer-mail lock (see sendEmail()): an approved draft to a marketing
  // org's lead is refused too — it throws, so the draft is not marked sent.
  if (await customerMailLocked(prepared)) {
    await recordEmailOutcome(prepared, 'SKIPPED', CUSTOMER_MAIL_LOCK_REASON);
    throw new Error('customer_mail_locked');
  }
  const now = new Date();
  return dispatchPrepared(prepared, { ref: fallbackRef(now), now }, { via: opts.via, observer: opts.observer });
}

/**
 * What happened to a mail: handed to the relay (`SENT`), on the mail queue and
 * still on its way (`QUEUED`, #2944), deliberately not sent (`SKIPPED`: an
 * opt-out, demo mode, no SMTP), or HELD for approval (#2960): the recipient's
 * organization approves automated mail to its leads and customers first, and
 * this one is now a draft in its outbox. A caller that reports "did the mail
 * go?" treats QUEUED like SENT — the queue retries it — and only SKIPPED as
 * "no". HELD reads as handled too, on purpose: every caller that compares
 * `!== 'SKIPPED'` stamps its claim (a digest, a reminder ladder) and moves on,
 * so tomorrow's run does not build the same draft again — the draft's own
 * de-duplication key catches the rest.
 *
 * BLOCKED (#3771) — the recipient org runs `outboundApproval =
 * 'lead_mail_blocked'` and this mail is one it would have held: it is not
 * sent, not drafted, not queued, and recorded SKIPPED (`Blocked:
 * outbound_blocked (…)`). It reads as handled exactly like HELD — every
 * `!== 'SKIPPED'` caller stamps its claim, so the same mail is not rebuilt and
 * re-blocked every day — and a caller that reports what reached a person
 * (a ledger, a tally) counts it with the skipped.
 */
export type SendEmailResult = 'SENT' | 'QUEUED' | 'SKIPPED' | 'HELD' | 'BLOCKED';

export async function sendEmail(args: SendEmailArgs): Promise<SendEmailResult> {
  const result = await prepareEmail(args);
  if (result.status === 'SKIPPED') return 'SKIPPED';
  // THE CUSTOMER-MAIL LOCK (src/lib/customerMailLockRule.ts): while the
  // marketing product is in its test phase, a MARKETING org's lead, customer
  // or contact gets nothing — no campaign, no reminder, no system mail; its
  // staff still do. Ahead of the approval hold, so no draft is built that
  // somebody could approve either. Recorded SKIPPED with the reason.
  if (await customerMailLocked(result.prepared)) {
    const p = result.prepared;
    logger.info('Email not sent: customer mail locked', { category: p.category });
    await recordEmailOutcome(p, 'SKIPPED', CUSTOMER_MAIL_LOCK_REASON);
    return 'SKIPPED';
  }
  const now = new Date();
  // OUTBOUND APPROVAL (#2960) — the ONE hook, here and nowhere else, so every
  // sender is covered: after every consent decision (an opted-out lead is not
  // drafted at all), before the first transport is touched. The rule is
  // src/lib/outboundApprovalRule.ts; a held mail leaves only through the
  // outbox's approval, which puts it straight on the queue. A check that cannot
  // be made throws (recorded FAILED), like a transport failure: a mail to a lead
  // never leaves because the database could not say whether it may.
  let hold: Awaited<ReturnType<typeof holdIfRequired>>;
  try {
    hold = await holdIfRequired(result.prepared, { dedupeKey: args.dedupeKey ?? null, notAfter: args.notAfter ?? null, ref: args.ref ?? null, now });
  } catch (e) {
    const p = result.prepared;
    logger.error('outbound_hold.check_failed', { category: p.category, error: e instanceof Error ? e.message : String(e) });
    await recordEmailOutcome(p, 'FAILED', 'Outbound approval check failed');
    throw e;
  }
  if (hold.blocked) {
    const p = result.prepared;
    await recordEmailOutcome(p, 'SKIPPED', outboundBlockedReason(hold.code));
    return 'BLOCKED';
  }
  if (hold.held) {
    if (hold.created) {
      const p = result.prepared;
      await recordEmailOutcome(p, 'HELD', `Held for approval (${hold.code})`);
    }
    return 'HELD';
  }
  return dispatchPrepared(
    result.prepared,
    {
      dedupeKey: args.dedupeKey ?? null,
      notAfter: args.notAfter ?? null,
      ref: args.ref ?? fallbackRef(now),
      now,
    },
    {},
    { queueOnly: !!args.queueOnly },
  );
}

type QueueOpts = Omit<EnqueueMailOptions, 'reason' | 'runAt' | 'priority'>;

/** Test seams: a transport (`via`) and a meter observer of the caller's own.
 *  `sendEmail()` passes none. */
type SendSeams = { via?: Pick<Transporter, 'sendMail'>; observer?: MeterObserver };

/**
 * The delivery decision for one prepared mail (#2944):
 *
 *   • a lane listed in `MAIL_QUEUE_LANES` (none by default) is queued outright;
 *   • a CRITICAL mail while the relay is paused (the breaker) is queued at
 *     priority 100 without an SMTP attempt — it would only cost the person the
 *     attempt's timeout;
 *   • a CRITICAL mail is otherwise sent inline through the short-timeout
 *     transport, capped at `MAIL_INLINE_TIMEOUT_MS` overall, and queued when the
 *     cap runs out (the in-flight send cancels the queued copy if it still
 *     goes through);
 *   • everything else is sent inline as it always was;
 *   • and in every case a TEMPORARY failure (a throttle, a refused session, a
 *     timeout, a 4xx about the message) is queued — EmailLog DEFERRED, the call
 *     returns 'QUEUED' — instead of being recorded FAILED and lost. A permanent
 *     failure (a 5xx) still records FAILED and throws, as before.
 *
 * A mail that cannot be queued (attachments over the cap, no server secret, the
 * database down) falls back to exactly the old behaviour.
 */
async function dispatchPrepared(
  prepared: PreparedEmail,
  queue: QueueOpts,
  seams: SendSeams = {},
  opts: { queueOnly?: boolean } = {},
): Promise<'SENT' | 'QUEUED'> {
  const policy = mailPolicy(process.env);
  const observer = seams.observer ?? meterObserver;

  const queuedLane = prepared.lane !== 'CRITICAL' && policy.queueLanes.has(prepared.lane);
  if ((queuedLane || opts.queueOnly) && canQueue(prepared)) {
    if (await tryEnqueue(prepared, { ...queue, reason: 'lane' })) return 'QUEUED';
  }
  // A paced lane's mail that could not take the queue (an image over the
  // queue's attachment cap, the queue unreachable) still waits for its token
  // under enforce mode, here in the caller: a broadcast of a large photo would
  // otherwise be N unpaced back-to-back sends while the admin is told the send
  // is paced (#2951).
  const pacedInline = queuedLane && (await paceInline(prepared));

  const relay = prepared.lane === 'CRITICAL' ? await relayState(prepared.transport) : null;
  if (prepared.lane === 'CRITICAL' && canQueue(prepared) && relay?.open) {
    if (await tryEnqueue(prepared, { ...queue, reason: 'breaker', priority: 100 })) {
      logger.warning('mail_outbox.breaker_open', { lane: prepared.lane, category: prepared.category, transport: prepared.transport });
      await recordEmailOutcome(prepared, 'DEFERRED', 'Relay paused — queued without an attempt');
      return 'QUEUED';
    }
  }

  if (!pacedInline) observeSafely(() => observer.spend(prepared));
  if (prepared.lane === 'CRITICAL') {
    const outcome = await sendCriticalCapped(prepared, policy.inlineTimeoutMs, queue, seams);
    // The pause ran out and this send was its probe: a delivery walks the
    // ladder down here too, not only in a process that saw the pause itself.
    if (outcome === 'SENT' && relay?.raised) void decayPause(budgetNameFor(prepared.transport)).catch(() => false);
    return outcome;
  }

  try {
    await transmit(prepared, { mode: 'request', via: seams.via });
  } catch (e) {
    return onInlineFailure(prepared, e, queue, seams);
  }
  await recordEmailOutcome(prepared, 'SENT');
  observeSafely(() => observer.outcome(prepared, null));
  return 'SENT';
}

/**
 * Wait, in the caller, for a budget token for a mail of a paced lane that is
 * being sent inline (#2951). Enforce mode only — observe and off return false
 * at once and the observer charges the meter as before. True when this call
 * spent the token (the observer must not charge it a second time).
 *
 * Bounded by `INLINE_PACE_MAX_WAIT_MS` per mail: past it, or on a refusal that
 * would last longer (the daily cap until midnight), or when the meter cannot be
 * read, the mail goes — a request is not held for hours, and the meter is
 * charged for the send so it keeps describing what the relay saw.
 */
async function paceInline(prepared: PreparedEmail): Promise<boolean> {
  const cfg = budgetConfig(process.env, prepared.transport);
  if (cfg.mode !== 'enforce') return false;
  const name = budgetNameFor(prepared.transport);
  const deadline = Date.now() + INLINE_PACE_MAX_WAIT_MS;
  for (;;) {
    const outcome = await spendToken(prepared.lane, cfg, name);
    if (outcome.allowed) return outcome.reason === 'spent';
    if (outcome.reason === 'db_error') return false;
    const left = deadline - Date.now();
    if (outcome.waitMs > left) {
      logger.warning('mail_inline.pace_overrun', {
        lane: prepared.lane,
        category: prepared.category,
        channel: prepared.transport,
        reason: outcome.reason,
        waitMs: outcome.waitMs,
      });
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(250, outcome.waitMs)));
  }
}

async function tryEnqueue(prepared: PreparedEmail, opts: EnqueueMailOptions) {
  try {
    return await enqueueMail(prepared, opts);
  } catch (e) {
    logger.error('mail_outbox.enqueue_failed', {
      lane: prepared.lane,
      category: prepared.category,
      reason: opts.reason,
      error: e instanceof Error ? e.name : 'unknown',
    });
    return null;
  }
}

/** The breaker: is this channel's relay paused (a throttle or a refused session
 *  whose pause has not run out)? `raised`: the ladder is above rung 0, so a
 *  delivery should walk it down. An unreadable budget is a closed breaker. */
async function relayState(transport: MailTransport): Promise<{ open: boolean; raised: boolean } | null> {
  const cfg = budgetConfig(process.env, transport);
  if (cfg.mode === 'off') return null;
  try {
    const state = await readBudgetState(budgetNameFor(transport));
    return { open: breakerOpen(state, cfg), raised: (state?.pauseLevel ?? 0) > 0 };
  } catch {
    return null;
  }
}

/** A temporary failure goes to the queue; a permanent one is recorded and
 *  rethrown exactly as before #2944. */
async function onInlineFailure(prepared: PreparedEmail, e: unknown, queue: QueueOpts, seams: SendSeams = {}): Promise<'QUEUED'> {
  const { to, subject, category, transport, lane } = prepared;
  const observer = seams.observer ?? meterObserver;
  observeSafely(() => observer.outcome(prepared, e));
  const cls = classifySmtpError(e);
  noteAuthFailure(cls.reason, e);
  const message = e instanceof Error ? e.message : String(e);
  if (cls.retryable && canQueue(prepared)) {
    const runAt = firstQueuedRunAt(cls, lane, new Date(), budgetConfig(process.env, transport));
    if (await tryEnqueue(prepared, { ...queue, reason: 'retry', runAt })) {
      logger.warning('mail_outbox.deferred', {
        lane,
        category,
        transport,
        kind: cls.kind,
        reason: cls.reason,
        rcpt: recipientHash(to).slice(0, 16),
      });
      await recordEmail(to, subject, category, 'DEFERRED', transport, message, prepared);
      // A relay-wide failure is the outage signal: nothing goes FAILED while
      // the queue keeps it, so the health check reads the deferrals too.
      if (cls.relayWide) void maybeAlertEmailFailures(category).catch(() => {});
      return 'QUEUED';
    }
  }
  // Never the address or the subject (the relay's text can echo the address
  // too): the recipient's hash and the failure class are enough to correlate.
  logger.error('Email send failed', {
    category,
    transport,
    kind: cls.kind,
    reason: cls.reason,
    rcpt: recipientHash(to).slice(0, 16),
  });
  await recordEmail(to, subject, category, 'FAILED', transport, message, prepared);
  void maybeAlertEmailFailures(category).catch(() => {});
  throw e;
}

/**
 * A critical mail inline, but never for longer than `capMs`: a person is
 * waiting at a sign-in or reset screen. Past the cap a copy is queued (it waits
 * `INLINE_FALLBACK_DELAY_MS` before the drain may take it) and the request is
 * answered; the send still in flight then settles the copy — cancels it when
 * it went through, leaves it as the retry when it failed temporarily.
 */
async function sendCriticalCapped(
  prepared: PreparedEmail,
  capMs: number,
  queue: QueueOpts,
  seams: SendSeams = {},
): Promise<'SENT' | 'QUEUED'> {
  const observer = seams.observer ?? meterObserver;
  const inflight: Promise<{ error: unknown } | null> = transmit(prepared, { mode: 'urgent', via: seams.via }).then(
    () => null,
    (error: unknown) => ({ error }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const capped = new Promise<'cap'>((resolve) => {
    timer = setTimeout(() => resolve('cap'), capMs);
  });
  const first = await Promise.race([inflight, capped]);
  clearTimeout(timer);

  const finish = async (outcome: { error: unknown } | null): Promise<'SENT' | 'QUEUED'> => {
    if (outcome) return onInlineFailure(prepared, outcome.error, queue, seams);
    await recordEmailOutcome(prepared, 'SENT');
    observeSafely(() => observer.outcome(prepared, null));
    return 'SENT';
  };
  if (first !== 'cap') return finish(first);

  const job = canQueue(prepared)
    ? await tryEnqueue(prepared, {
        ...queue,
        reason: 'inline_timeout',
        priority: 100,
        runAt: new Date(Date.now() + INLINE_FALLBACK_DELAY_MS),
      })
    : null;
  // Nothing to fall back on: wait for the send after all, as before #2944.
  if (!job) return finish(await inflight);

  logger.warning('mail_outbox.inline_timeout', { lane: prepared.lane, category: prepared.category, capMs });
  await recordEmailOutcome(prepared, 'DEFERRED', `Inline send exceeded ${capMs} ms — queued`);
  void inflight
    .then(async (outcome) => {
      observeSafely(() => observer.outcome(prepared, outcome ? outcome.error : null));
      if (outcome) {
        // The queued copy is the retry — unless the relay said no for good.
        if (classifySmtpError(outcome.error).retryable) return;
        if (await cancelQueuedMail(job, 'permanent_inline')) {
          const message = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
          await recordEmailOutcome(prepared, 'FAILED', message);
          void maybeAlertEmailFailures(prepared.category).catch(() => {});
        }
        return;
      }
      await recordEmailOutcome(prepared, 'SENT');
      if (!(await cancelQueuedMail(job))) {
        // The drain took the copy before the slow send finished: at-least-once.
        logger.warning('mail_outbox.inline_late_duplicate', { jobId: job.id, category: prepared.category });
      }
    })
    .catch((e) => logger.error('mail_outbox.inline_settle_failed', { jobId: job.id, error: e instanceof Error ? e.name : 'unknown' }));
  return 'QUEUED';
}

/**
 * The SMTP conversation alone: no ledger row, no meter. The queue drain and the
 * inline paths above decide what to record (#2944). `mode` picks the transport
 * (see `DeliveryMode`).
 */
// A held draft or paced inline mail may outlive its consent. Fail closed at
// the transport boundary too; the queue also cancels it before consuming SMTP.
async function assertSubscriberDelivery(prepared: PreparedEmail): Promise<void> {
  if (prepared.subscriberId && !(await subscriberDeliveryAllowed(prepared.subscriberId, prepared.to, prepared.orgId, prepared.category))) {
    await recordEmailOutcome(prepared, 'SKIPPED', 'Interest consent unavailable');
    throw new Error('subscriber_consent_unavailable');
  }
}

export async function transmit(
  prepared: PreparedEmail,
  { mode = 'request', via }: { mode?: DeliveryMode; via?: Pick<Transporter, 'sendMail'> } = {},
): Promise<void> {
  await assertSubscriberDelivery(prepared);
  await (via ?? transportForMail(prepared, mode)).sendMail(prepared.message);
}

/** The drain's ledger row for a queued mail (#2944): the same EmailLog row an
 *  inline send writes. */
export async function recordEmailOutcome(
  prepared: Pick<PreparedEmail, 'to' | 'subject' | 'category' | 'transport' | 'orgId' | 'userId'>,
  status: 'SENT' | 'FAILED' | 'SKIPPED' | 'DEFERRED' | 'HELD',
  error?: string,
): Promise<void> {
  await recordEmail(prepared.to, prepared.subject, prepared.category, status, prepared.transport, error, prepared);
}

/** Observe mode for a queued mail: the meter sees the send the drain makes. */
export function observeMeterSpend(prepared: PreparedEmail): void {
  observeSafely(() => meterObserver.spend(prepared));
}

/** A queued mail failed for good: the same delivery-health alert an inline
 *  failure triggers. */
export function noteFinalMailFailure(category?: string): void {
  void maybeAlertEmailFailures(category).catch(() => {});
}

/**
 * The delivery half the queue drain runs with (#2944): the pooled drain
 * transport, the EmailLog ledger, the meter and the health alert. Handed to
 * `drainOnce()` by its caller rather than imported by mailOutbox.ts, so the
 * import graph stays one-way (this module imports the outbox, never the
 * reverse).
 */
export function mailDrainDeps(): DrainDeps {
  return {
    transmit: (e) => transmit(e as unknown as PreparedEmail, { mode: 'drain' }),
    record: (e, status, error) => recordEmailOutcome(e, status, error),
    observe: (e) => observeMeterSpend(e as unknown as PreparedEmail),
    finalFailure: (e) => noteFinalMailFailure(e.category),
    failover: (e) => failoverEnvelope(e),
  };
}

/**
 * A primary-channel mail moved onto the bulk relay (#1690): the same message
 * under the bulk From identity — the bulk relay signs for its own domain
 * (`SMTP_BULK_FROM`), so a primary From on it would fail DMARC alignment. The
 * display name (the tenant's brand) is kept. Null when no bulk relay is
 * configured (one channel: nothing to fail over to) or the mail is not a
 * primary one.
 */
export function failoverEnvelope<E extends { transport: MailTransport; message: { from?: unknown } }>(e: E): E | null {
  if (!bulkChannelExists() || e.transport !== 'primary') return null;
  const bulk = fromIdentity(null, 'bulk');
  const from = e.message.from;
  let name: string | null = null;
  if (from && typeof from === 'object' && typeof (from as { name?: unknown }).name === 'string') name = (from as { name: string }).name;
  else if (typeof from === 'string' && from) name = addressparser(from, { flatten: true })[0]?.name || null;
  const nextFrom = !bulk.address ? from : name ? { name, address: bulk.address } : bulk.address;
  return { ...e, transport: 'bulk', message: { ...e.message, from: nextFrom } };
}

// Connectivity-only check (auth + reachability), no message sent — used by the
// opt-in `/api/health?smtp=1` probe so SMTP outages (#483) surface as a clear
// signal instead of only being visible per-user as "email never arrived".
// The bulk channel's own connectivity check. `configured: false` is not a
// failure — it means every category rides the primary transport, which is a
// valid (and the default) setup.
export async function verifyBulkSmtpConnection(): Promise<{ configured: boolean; ok: boolean; error?: string }> {
  if (!bulkTransporter) return { configured: false, ok: true };
  try {
    await bulkTransporter.verify();
    return { configured: true, ok: true };
  } catch (e) {
    return { configured: true, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// What the two channels are set to send as — shown in the admin email panel so
// the split is verifiable at a glance rather than by reading the env file.
export function mailChannelInfo() {
  return {
    primary: { host: process.env.SMTP_HOST || null, from: fromHeader(null, 'primary') || null },
    bulk: bulkTransporter
      ? { host: process.env.SMTP_BULK_HOST || null, from: fromHeader(null, 'bulk') || null }
      : null,
    bulkCategories: [...BULK_CATEGORIES],
  };
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.SMTP_USER) return { ok: false, error: 'SMTP not configured' };
  try {
    await transporter.verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

type InvitationCopy = Dictionary['notifications']['invitationEmail'];

// The sentence around the role, as three pieces so the role can be bolded
// without HTML entering the dictionary — and so a locale that opens the
// sentence with {role} (Turkish does) still renders correctly. An unknown role
// string (nothing else can reach this today) prints as-is rather than as an
// empty gap in the sentence.
export function invitationBody(I: InvitationCopy, role: string) {
  const roleLabel = I.roles[role as keyof typeof I.roles] ?? role;
  const [bodyBefore, bodyAfter = ''] = I.body.split('{role}');
  return { roleLabel, bodyBefore, bodyAfter };
}

// LOCALE (#1720): `locale` is REQUIRED thinking, not an optional nicety — the
// invitee is the one recipient in this whole file who provably has no stored
// preference, because they have no account at all. Reading Accept-Language is
// not an option either: half these sends come from a bulk paste or a resend
// long after the admin's browser is gone.
//
// So the language is a decision the inviting admin makes, captured on the
// InvitationToken at creation time (`InvitationToken.locale`, chosen in the
// invite form and defaulting to the inviter's own UI language) and replayed
// from that column on every resend, so the second mail matches the first. The
// caller passes that column through; when it is null — a pre-#1720 row, a
// seeder/system invite — resolveLocale() falls back to the deployment default.
export async function sendInvitationEmail({
  to,
  token,
  role,
  orgId,
  locale,
  lane,
}: {
  to: string;
  token: string;
  role: string;
  orgId?: string | null;
  /** The inviter's choice, stored on InvitationToken.locale. */
  locale?: string | null;
  /** A lower lane for a bulk run (#2951); omitted, the invitation's own. */
  lane?: MailLane;
}) {
  // WORLDS (#2590): the invitation opens the product of the organization that is
  // inviting — the invited person may already hold an account in the OTHER
  // product under this very address, and accepting here creates the second,
  // independent one. INTERNSHIP (or no org): the origin it always had.
  const registerUrl = `${await appUrlFor(orgId)}/auth/register?token=${token}`;
  const resolved = resolveLocale(locale);
  // In the inviting tenant's own vocabulary (#2558) and, when the org wrote
  // one, its own wording (#3399): the renderer reads emailDictionary() for the
  // recipient's org and the template editor's row; the token link is drawn
  // there and cannot be templated away.
  const { renderNotificationEmail } = await import('@/lib/notifications/emailRender');
  const mail = await renderNotificationEmail({ eventKey: 'account.invitation', locale: resolved, orgId, params: { role }, actionUrl: registerUrl });

  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: mail.fromName,
    category: 'invitation',
    lane,
    // An essential group, so there is no footer to translate here — but the
    // locale is passed anyway, so this send behaves like every other one if the
    // taxonomy ever moves it.
    locale: resolved,
    subject: mail.subject,
    html: mail.html,
  });
}

// LOCALE (#1720): a password reset is always for an EXISTING account, so the
// language is that account's `User.preferredLanguage` — every caller reads the
// row it is minting the token for and passes that column. Deliberately not the
// browser's Accept-Language: /api/auth/forgot answers identically for an
// unknown address (no enumeration), so the request that triggers this one is
// often not the account owner's request at all.
//
// The SET_INITIAL half is the exception worth naming: the account was created
// seconds ago by an admin/mentor and has no preference yet. Those callers pass
// the CREATOR's language, on the same reasoning as the invitation — the person
// setting the account up knows what the recipient reads.
export async function sendPasswordResetEmail({
  to,
  token,
  fullName,
  purpose = 'RESET',
  orgId,
  locale,
}: {
  to: string;
  token: string;
  fullName?: string | null;
  purpose?: 'RESET' | 'SET_INITIAL';
  orgId?: string | null;
  /** The account's User.preferredLanguage (or, for SET_INITIAL, its creator's). */
  locale?: string | null;
}) {
  // WORLDS (#2590): the reset page must open in the product the ACCOUNT lives in
  // (`orgId` is that account's org; every caller passes the row's own). A reset
  // link into the other product would ask the right person to reset a password
  // on a site where that account does not exist. No org ⇒ the default product.
  const resetUrl = `${await appUrlFor(orgId)}/auth/reset?token=${token}`;
  const resolved = resolveLocale(locale);
  // The org's template applies to a RESET only (#3399); SET_INITIAL keeps its
  // own copy — it activates an account, which a reset template does not say.
  const { renderNotificationEmail } = await import('@/lib/notifications/emailRender');
  const mail = await renderNotificationEmail({
    eventKey: 'account.passwordReset',
    locale: resolved,
    orgId,
    params: { name: fullName ?? '' },
    recipientName: fullName,
    actionUrl: resetUrl,
    bespokeOnly: purpose === 'SET_INITIAL',
  });

  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: mail.fromName,
    category: 'password-reset',
    // Queued only on a temporary failure (#2944): a link that has expired is
    // not worth delivering, so the queue lets it go when the token does.
    notAfter: new Date(Date.now() + RESET_TOKEN_TTL_MS[purpose]),
    locale: resolved,
    subject: mail.subject,
    html: mail.html,
  });
}

// Magic-link sign-in (#1959). LOCALE and WORLD follow the password-reset mail
// above for the same reasons: the mail goes to an existing account, so its own
// stored language decides, and the link must open in the product the ACCOUNT
// lives in — a sign-in link into the other product would sign nobody in.
// `token` is the raw value, which exists only in this mail; the row behind it
// holds a hash (src/lib/magicLinkToken.ts).
export async function sendMagicLinkEmail({
  to,
  token,
  fullName,
  orgId,
  locale,
}: {
  to: string;
  token: string;
  fullName?: string | null;
  orgId?: string | null;
  locale?: string | null;
}) {
  const signInUrl = `${await appUrlFor(orgId)}/auth/magic/complete?token=${token}`;
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const M = getDictionary(resolved).notifications.magicLinkEmail;

  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: brand.name,
    // Essential (account_security group): a sign-in link the person just asked
    // for is never a preference someone can have opted out of.
    category: 'security',
    locale: resolved,
    subject: M.subject.replace('{brand}', brand.name),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading.replace('{brand}', brand.name)))}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(M.body.replace('{brand}', brand.name))}</p>
        ${ctaBlock(brand, signInUrl, esc(M.cta))}
        <p style="color: #6b7280; font-size: 14px;">
          ${esc(M.expiry)}
        </p>
        <p style="color: #6b7280; font-size: 12px;">
          ${esc(M.copyLink)} ${signInUrl}
        </p>
      </div>
    `,
  });
}

// LOCALE (#1720): address verification always follows an existing account, so
// the language is that account's `User.preferredLanguage` — passed in by every
// caller, never read from the browser (the public resend path answers the same
// way for an address that does not exist, so the requester may not be the
// account owner). At sign-up the row is seconds old and the column is usually
// still null; registration through an invitation seeds it from
// `InvitationToken.locale`, and anything still unset falls back to the
// deployment default in resolveLocale().
export async function sendVerificationEmail({
  to,
  token,
  fullName,
  orgId,
  locale,
}: {
  to: string;
  token: string;
  fullName?: string | null;
  orgId?: string | null;
  /** The account's User.preferredLanguage. */
  locale?: string | null;
}) {
  // WORLDS (#2590): same rule as the reset link — the account's own product.
  const verifyUrl = `${await appUrlFor(orgId)}/auth/verify?token=${token}`;
  const resolved = resolveLocale(locale);
  // The org's own wording when it wrote one (#3399); the link is the renderer's.
  const { renderNotificationEmail } = await import('@/lib/notifications/emailRender');
  const mail = await renderNotificationEmail({
    eventKey: 'account.verification',
    locale: resolved,
    orgId,
    params: { name: fullName ?? '' },
    recipientName: fullName,
    actionUrl: verifyUrl,
  });

  await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: mail.fromName,
    category: 'verification',
    locale: resolved,
    subject: mail.subject,
    html: mail.html,
  });
}

export async function sendMeetingInviteEmail({
  attendeeEmail,
  fullName,
  title,
  scheduledAt,
  meetLink,
  rsvpToken,
  timeZone,
  organizerTimeZone,
  organizerName,
  userId,
  icsUid,
  sequence,
  durationMinutes,
  locale,
  orgId,
  startedNow,
}: {
  /** The invitee's own address, for the calendar file; the router resolves where the mail goes. */
  attendeeEmail: string;
  fullName?: string | null;
  title: string;
  scheduledAt: Date | null;
  meetLink?: string | null;
  // Omitted for announcements that have no Meeting row behind them — a
  // recurring series occurrence is computed from the rule, so there is nothing
  // to RSVP against and the buttons are left out.
  rsvpToken?: string | null;
  // The recipient's saved IANA zone; falls back to the deployment default.
  timeZone?: string | null;
  // The clock the organizer picked the time on (Meeting.timeZone, #1210) and
  // whose it is. Rendered as a second line when it differs from the invitee's,
  // so both sides can confirm they agreed on the same instant.
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  // The invitee. Never the organizer: the preferences asked are this account's.
  // A guest without an account gets sendMeetingGuestInviteEmail() instead.
  userId: string;
  // Identity of the event in the recipient's calendar (#2015). Supplying it is
  // what turns on the .ics attachment; the same value must be reused for every
  // later mail about the same meeting, or a reschedule lands as a second event
  // instead of moving the first one. Omitted by announcement-shaped callers
  // that have no single event behind them.
  icsUid?: string | null;
  // Bumped by whoever mails a change to the same icsUid — see buildMeetingIcs.
  sequence?: number;
  // The meeting's stored length (#1984), for the attachment's DTEND. Omitted or
  // null reads as the one default — never the 30 the builder used to assume.
  durationMinutes?: number | null;
  // LOCALE (#1720): the invitee is a User here (that is what `userId` means), so
  // this is their `User.preferredLanguage` — every caller selects the column
  // alongside `timezone`, which the mail already reads per recipient for exactly
  // the same reason. Unset → the deployment default, as before.
  locale?: string | null;
  // The invitee's organization (`User.orgId`), for the origin of the RSVP buttons
  // and the time-zone link (#2590). Trailing and optional so existing callers
  // keep compiling: when it is omitted the account behind `userId` is asked.
  orgId?: string | null;
  // The call is running right now ("Meet now"): the mail is worthless once it is over.
  startedNow?: boolean;
}) {
  // WORLDS (#2590): an RSVP button must open the product the invitee's account
  // lives in. The token in the URL is the credential, but the page it opens is
  // that product's, and a marketing invitee sent to the internship host lands in
  // a product they have no account in. The same org names the sender and
  // paints the header (docs/worlds.md) — none of the callers pass `orgId`.
  const recipientOrg =
    orgId !== undefined
      ? orgId
      : ((await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } }))?.orgId ?? null);
  const brand = await emailBrand(recipientOrg);
  const base = recipientOrg ? brand.appUrl : appUrl();
  const yes = `${base}/rsvp/${rsvpToken}?r=yes`;
  const no = `${base}/rsvp/${rsvpToken}?r=no`;
  const resolved = resolveLocale(locale);
  const M = (await emailDictionary(resolved, recipientOrg)).notifications.meetingInviteEmail;
  // A meeting with no set time is just a shared link — skip the "when" line and
  // the RSVP ask entirely.
  // The date is the payload of an invitation, so it follows the body's language
  // too — a Turkish invite that names the day in English is the half-translated
  // shape #1720 exists to end.
  const when = scheduledAt
    ? formatInTimeZone(scheduledAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved))
    : null;
  const askRsvp = Boolean(when && rsvpToken);
  // A link-only meeting (no scheduledAt) has no slot to occupy, so it gets no
  // attachment at all — an .ics without a DTSTART is not a thing.
  const ics =
    scheduledAt && icsUid
      ? meetingIcsAttachment({
          product: await productNameForRecipient(orgId, userId),
          uid: icsUid,
          title,
          start: scheduledAt,
          meetLink,
          sequence,
          durationMinutes,
          attendeeEmail,
          attendeeName: fullName,
          organizerName,
        })
      : null;

  // Worth reading until the meeting ends: a mail held by quiet hours past that is dropped.
  const endsAt = scheduledAt ? meetingEnd(scheduledAt, { durationMinutes }) : startedNow ? meetingEnd(new Date(), {}) : null;
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    notAfter: endsAt?.toISOString() ?? null,
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: M.subject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(M.body)}</p>
        ${when ? `<p><strong>${esc(M.when)}</strong> ${when}</p>` : ''}
        ${when && scheduledAt ? organizerTimeLine(scheduledAt, organizerTimeZone, timeZone, organizerName, resolved) : ''}
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${meetLink}</a></p>` : ''}
        ${askRsvp ? `
        <p style="margin-top: 20px;">${esc(M.rsvpAsk)}</p>
        ${rsvpButtons(yes, no, M)}
        ` : ''}
        ${when ? timeZoneNote(timeZone, resolved, base) : ''}
      </div>
    `,
  };
  // The meeting's own identity; an instant or link-only row is named by its RSVP
  // token (the ledger stores a hash of the key, never the key).
  const identity = icsUid ?? rsvpToken;
  const opts = {
    channels: ['email'] as const,
    orgId: recipientOrg,
    ...(identity ? { dedupeKey: `meeting-invite:${identity}` } : {}),
    email: mail,
  };
  if (startedNow && organizerName) await notifyEvent(userId, 'meeting.started', { organizer: organizerName, title }, opts);
  else if (startedNow) await notifyEvent(userId, 'meeting.startedGeneric', { title }, opts);
  else if (when) await notifyEvent(userId, 'meeting.scheduled', { title, when }, opts);
  else await notifyEvent(userId, 'meeting.scheduledNoTime', { title }, opts);
}

// The same invitation, addressed to someone who has no account here (#1446).
//
// Kept as a sibling of sendMeetingInviteEmail rather than a flag on it, because
// three things genuinely differ for an outsider and each of them is a
// correctness bug if it leaks through:
//   - the timezone footer must NOT link to /account#timezone, a page a guest
//     cannot reach (and would be asked to sign in for);
//   - there is no saved zone to render on, so the time is printed on the
//     organizer's clock and the mail says whose clock that is;
//   - the mail has to say who invited them and to what, since an unexpected
//     invitation from an unknown system otherwise reads as spam.
// The account-less reviewer's link (#1859): the programme named this address
// as the reviewer of one step of a document's review chain. The link is the
// credential and works once — deciding the step clears it.
export async function sendDocumentReviewInviteEmail({
  to,
  token,
  documentTitle,
  requirement,
  ownerName,
  locale,
  orgId,
}: {
  to: string;
  token: string;
  documentTitle: string;
  requirement: string;
  ownerName: string;
  locale?: string | null;
  orgId: string;
}) {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const M = (await emailDictionary(resolved, orgId)).notifications.documentReviewEmail;
  const link = `${brand.appUrl}/document-review/${token}`;
  await sendEmail({
    to,
    fromName: brand.name,
    orgId,
    subject: M.subject.replace('{requirement}', requirement),
    // no-user-row: an external reviewer is an address the programme typed in
    // (#1859) — an employer supervisor with no account, reached once per step.
    category: 'document-review',
    locale: resolved,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(M.body.replace('{owner}', ownerName).replace('{title}', documentTitle).replace('{requirement}', requirement))}</p>
        ${ctaBlock(brand, link, esc(M.cta))}
        <p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">${esc(M.footer)}</p>
      </div>`,
  });
}

// A stage-automation mail (#1703, src/lib/automation/). The copy is one of the
// catalogued templates (`AUTOMATION_EMAIL_TEMPLATES`) — an admin picks it, never
// writes it — and the recipient is the relation's own mentor or mentee, passed
// by userId so the central unsubscribe check, the footer and the List-* headers
// apply exactly as for every other pipeline mail ('stage-update' →
// pipeline_updates). The link is the recipient's own role root.
export async function sendAutomationEmail({
  to,
  userId,
  template,
  name,
  menteeName,
  stage,
  locale,
  orgId,
}: {
  to: string;
  userId: string;
  template: 'menteeNextStep' | 'mentorCheckIn';
  name?: string | null;
  menteeName: string;
  stage: string;
  locale?: string | null;
  orgId: string;
}): Promise<SendEmailResult> {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const T = (await emailDictionary(resolved, orgId)).notifications.automationEmail[template];
  const fill = (text: string) => text.replace('{stage}', stage).replace('{mentee}', menteeName);
  const link = `${brand.appUrl}${template === 'menteeNextStep' ? '/portal' : '/mentor'}`;
  return sendEmail({
    to,
    userId,
    fromName: brand.name,
    orgId,
    subject: fill(T.subject),
    category: 'stage-update',
    locale: resolved,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(fill(T.heading)))}
        ${name ? `<p>${esc(T.greeting.replace('{name}', name))}</p>` : ''}
        <p>${esc(fill(T.body))}</p>
        ${ctaBlock(brand, link, esc(T.cta))}
      </div>`,
  });
}

export async function sendMeetingGuestInviteEmail({
  to,
  name,
  title,
  scheduledAt,
  meetLink,
  rsvpToken,
  organizerTimeZone,
  organizerName,
  icsUid,
  sequence,
  durationMinutes,
  locale,
  orgId,
}: {
  to: string;
  name?: string | null;
  title: string;
  scheduledAt: Date | null;
  meetLink?: string | null;
  rsvpToken: string;
  // The clock the organizer picked the time on (Meeting.timeZone). A guest has
  // no profile, so this — or the deployment default — is the only clock there is.
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  // See sendMeetingInviteEmail. It matters most here: a guest has no account,
  // so the attachment is their only route into a calendar (#2015).
  icsUid?: string | null;
  sequence?: number;
  // See sendMeetingInviteEmail (#1984).
  durationMinutes?: number | null;
  // LOCALE (#1720): the organizer's `User.preferredLanguage` — the same
  // reasoning as `organizerTimeZone` two fields up. A guest has no profile, so
  // there is no preference of their own to read; the only person who knows
  // anything about them is whoever typed their address into the scheduler.
  locale?: string | null;
  // The ORGANIZER's organization (#2590). A guest has no account and so no world
  // of their own; the person who invited them does, and the RSVP page they are
  // sent to is that person's product. Trailing and optional: omitted, the guest
  // gets the default (internship) origin, which is what every guest mail was.
  orgId?: string | null;
}) {
  // The organizer's brand, whole: sender name, header and accent. No org is
  // the internship defaults (DEFAULT_ACCENT is the blue this used to hardcode).
  const brand = await emailBrand(orgId);
  // appUrlFor's rule, without its second read of the same org row.
  const url = orgId ? brand.appUrl : appUrl();
  const yes = `${url}/rsvp/${rsvpToken}?r=yes`;
  const no = `${url}/rsvp/${rsvpToken}?r=no`;
  const resolved = resolveLocale(locale);
  const M = getDictionary(resolved).notifications.meetingInviteEmail;
  const T = getDictionary(resolved).notifications.emailTimes;
  const zone = resolveTimeZone(organizerTimeZone);
  const when = scheduledAt
    ? `${formatInTimeZone(scheduledAt, zone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved))} (${zoneLabel(scheduledAt, zone)})`
    : null;
  const invitedBy = organizerName ? esc(organizerName) : null;
  const ics =
    scheduledAt && icsUid
      ? meetingIcsAttachment({
          product: await productNameForOrg(orgId),
          uid: icsUid,
          title,
          start: scheduledAt,
          meetLink,
          sequence,
          durationMinutes,
          attendeeEmail: to,
          attendeeName: name,
          organizerName,
        })
      : null;

  await sendEmail({
    to,
    fromName: brand.name,
    orgId: orgId ?? null,
    subject: M.subject.replace('{title}', title),
    ...(ics ? { attachments: [ics] } : {}),
    // no-user-row: a guest is an address somebody typed into the scheduler,
    // deliberately not an account here — there is no row to gate on and no
    // token to mint, and the mail says so in its own closing line instead.
    category: 'meeting-guest-invite',
    locale: resolved,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(title))}
        ${name ? `<p>${esc(M.greeting.replace('{name}', name))}</p>` : ''}
        <p>${invitedBy ? esc(M.guestBody).replace('{organizer}', invitedBy) : esc(M.guestBodyAnonymous)}</p>
        ${when ? `<p><strong>${esc(M.when)}</strong> ${esc(when)}</p>` : ''}
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${esc(meetLink)}</a></p>` : ''}
        ${when ? `
        <p style="margin-top: 20px;">${esc(M.rsvpAsk)}</p>
        ${rsvpButtons(yes, no, M)}
        <p style="margin-top:16px;"><a href="${url}/rsvp/${rsvpToken}" style="color:${esc(brand.accent)};font-size:14px;">${esc(M.guestOpen)}</a></p>
        ` : ''}
        ${when ? `<p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
          ${
            invitedBy
              ? esc(T.guestZoneNoteOrganizer.replace('{zone}', zone)).replace('{name}', invitedBy)
              : esc(T.guestZoneNote.replace('{zone}', zone))
          }
        </p>` : ''}
        <p style="color:#9ca3af;font-size:12px;line-height:1.5;">
          ${esc(M.guestFooter)}
        </p>
      </div>
    `,
  });
}

// A meeting moved or was called off (#1982). The human half of PATCH
// /api/meetings/[id]: everyone it affects learns it in their own language and on
// their own clock. Same split as the invite: a participant's mail reads their
// saved zone and links to /account#timezone; the guest siblings below print the
// organizer's clock and never link to a page a guest cannot reach.
//
// Same categories as the invite ('meeting-invite' / 'meeting-guest-invite'): a
// change to an invitation is part of the invitation, so the person who silenced
// meeting invites is not mailed about it — the in-app notice still reaches them
// (src/lib/meetingChangeNotices.ts).
export async function sendMeetingRescheduledEmail({
  changeKey,
  attendeeEmail,
  fullName,
  title,
  previousAt,
  scheduledAt,
  meetLink,
  rsvpToken,
  timeZone,
  organizerTimeZone,
  organizerName,
  userId,
  locale,
  orgId,
  calendar,
  durationMinutes,
}: {
  /** Identity of THIS move, shared with the bell's line: one mail per person per move. */
  changeKey: string;
  /** The recipient's own address, for the calendar file; the router resolves where the mail goes. */
  attendeeEmail: string;
  fullName?: string | null;
  title: string;
  previousAt: Date | null;
  scheduledAt: Date;
  meetLink?: string | null;
  // The recipient's own row token, when the RSVP is theirs to give again: a move
  // resets the answer to PENDING, so the invitee is asked again.
  rsvpToken?: string | null;
  timeZone?: string | null;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  userId: string;
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
  durationMinutes?: number | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const base = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const fmt = (at: Date) => formatInTimeZone(at, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved));
  const ics = calendar
    ? meetingIcsAttachment({
        ...calendar,
        method: 'REQUEST',
        product: await productNameForRecipient(orgId, userId),
        title,
        start: scheduledAt,
        meetLink,
        attendeeEmail,
        attendeeName: fullName,
        organizerName,
      })
    : null;
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    notAfter: meetingEnd(scheduledAt, { durationMinutes }).toISOString(),
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: C.movedSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(C.movedBody)}</p>
        ${previousAt ? `<p style="color:#6b7280;"><strong>${esc(C.was)}</strong> <s>${fmt(previousAt)}</s></p>` : ''}
        <p><strong>${esc(C.now)}</strong> ${fmt(scheduledAt)}</p>
        ${organizerTimeLine(scheduledAt, organizerTimeZone, timeZone, organizerName, resolved)}
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${meetLink}</a></p>` : ''}
        ${rsvpToken ? `
        <p style="margin-top: 20px;">${esc(C.rsvpAsk)}</p>
        ${rsvpButtons(`${base}/rsvp/${rsvpToken}?r=yes`, `${base}/rsvp/${rsvpToken}?r=no`, M)}
        ` : ''}
        ${timeZoneNote(timeZone, resolved, base)}
      </div>
    `,
  };
  await notifyEvent(
    userId,
    'meeting.rescheduled',
    { title, from: previousAt ? fmt(previousAt) : '—', to: fmt(scheduledAt) },
    { channels: ['email'], orgId: orgId ?? null, dedupeKey: changeKey, email: mail },
  );
}

export async function sendMeetingCancelledEmail({
  changeKey,
  attendeeEmail,
  fullName,
  title,
  scheduledAt,
  reason,
  timeZone,
  organizerTimeZone,
  organizerName,
  userId,
  locale,
  orgId,
  calendar,
}: {
  /** Identity of this call-off, shared with the bell's line. */
  changeKey: string;
  attendeeEmail: string;
  fullName?: string | null;
  title: string;
  scheduledAt: Date | null;
  reason?: string | null;
  timeZone?: string | null;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  userId: string;
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const base = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const ics = calendar && scheduledAt
    ? meetingIcsAttachment({
        ...calendar,
        method: 'CANCEL',
        product: await productNameForRecipient(orgId, userId),
        title,
        start: scheduledAt,
        attendeeEmail,
        attendeeName: fullName,
        organizerName,
      })
    : null;
  const when = scheduledAt ? formatInTimeZone(scheduledAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved)) : null;
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: C.cancelledSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(C.cancelledBody)}</p>
        ${when ? `<p><strong>${esc(C.plannedFor)}</strong> <s>${when}</s></p>` : ''}
        ${scheduledAt ? organizerTimeLine(scheduledAt, organizerTimeZone, timeZone, organizerName, resolved) : ''}
        ${reason ? `<p><strong>${esc(C.reason)}</strong> ${esc(reason)}</p>` : ''}
        ${scheduledAt ? timeZoneNote(timeZone, resolved, base) : ''}
      </div>
    `,
  };
  // No notAfter: a late call-off still takes the event off the calendar.
  const opts = { channels: ['email'] as const, orgId: orgId ?? null, dedupeKey: changeKey, email: mail };
  if (reason) await notifyEvent(userId, 'meeting.cancelledReason', { title, when: when ?? '—', reason }, opts);
  else await notifyEvent(userId, 'meeting.cancelled', { title, when: when ?? '—' }, opts);
}

// Group sessions (#1856): a waitlist promotion, or the session called off.
// Category `meeting-invite` on purpose — it is an invitation to a time, the
// same opt-out a person already chose for meeting invitations, and it reuses
// that category's outbound-approval and lane entries instead of adding one.
export async function sendGroupEventEmail({
  fullName,
  kind,
  title,
  startsAt,
  timeZone,
  path,
  userId,
  locale,
  orgId,
}: {
  fullName?: string | null;
  kind: 'promoted' | 'cancelled';
  title: string;
  startsAt: Date;
  timeZone?: string | null;
  /** The session's in-app page for this recipient's role (eventLinkFor). */
  path: string;
  userId: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const base = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const E = D.notifications.groupEventEmail;
  const M = D.notifications.meetingInviteEmail;
  const subject = (kind === 'promoted' ? E.promotedSubject : E.cancelledSubject).replace('{title}', title);
  const when = formatInTimeZone(startsAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved));
  const mail = {
    category: 'meeting-invite',
    locale: resolved,
    // A seat, or a call-off, is news until the session starts.
    notAfter: startsAt.toISOString(),
    subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(title), `<h2 style="color: #2563eb;">${esc(title)}</h2>`)}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(kind === 'promoted' ? E.promotedBody : E.cancelledBody)}</p>
        <p><strong>${esc(E.when)}</strong> ${kind === 'cancelled' ? `<s>${when}</s>` : when}</p>
        ${kind === 'promoted' ? `<p><a href="${esc(`${base}${path}`)}">${esc(E.open)}</a></p>` : ''}
        ${timeZoneNote(timeZone, resolved, base)}
      </div>
    `,
  };
  const opts = { channels: ['email'] as const, orgId: orgId ?? null, email: mail };
  if (kind === 'promoted') await notifyEvent(userId, 'event.promoted', { title, when }, opts);
  else await notifyEvent(userId, 'event.cancelled', { title, when }, opts);
}

/** The reminder before a group session (#4222), rendered for one person; src/lib/groupEventReminders.ts sends it. */
export async function groupEventReminderMail({
  event,
  person,
  isHost,
}: {
  event: { id: string; orgId: string | null; title: string; startsAt: Date; capacity: number | null; location: string | null; joinUrl: string | null };
  person: { role: string; fullName: string | null; timezone: string | null; preferredLanguage: string | null; orgId: string | null };
  isHost: boolean;
}) {
  const orgId = person.orgId ?? event.orgId;
  const brand = await emailBrand(orgId);
  const base = orgId ? brand.appUrl : appUrl();
  const locale = resolveLocale(person.preferredLanguage);
  const D = await emailDictionary(locale, orgId);
  const E = D.notifications.groupEventEmail;
  const when = formatInTimeZone(event.startsAt, person.timezone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(locale));
  const link = `${base}${notificationLink(person.role as NotificationRole, 'groupSession', { eventId: event.id })}`;
  const url = event.joinUrl ? esc(event.joinUrl) : null;
  return {
    locale,
    fromName: brand.name,
    subject: E.reminderSubject.replace('{title}', event.title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${worldHeading(brand, esc(event.title), `<h2 style="color: #2563eb;">${esc(event.title)}</h2>`)}
        ${person.fullName ? `<p>${esc(D.notifications.meetingInviteEmail.greeting.replace('{name}', person.fullName))}</p>` : ''}
        <p>${esc(isHost ? E.reminderHostBody : E.reminderBody)}</p>
        <p><strong>${esc(E.when)}</strong> ${when}</p>
        ${event.location ? `<p><strong>${esc(E.where)}</strong> ${esc(event.location)}</p>` : ''}
        ${url ? `<p><strong>${esc(D.notifications.meetingReminderEmail.link)}</strong> <a href="${url}">${url}</a></p>` : ''}
        ${!isHost && event.capacity != null ? `<p>${esc(E.reminderRelease)}</p>` : ''}
        ${ctaBlock(brand, link, esc(E.open))}
        ${timeZoneNote(person.timezone, locale, base)}
      </div>
    `,
  };
}

// The guest siblings — see sendMeetingGuestInviteEmail for why they are separate
// functions and not a flag: no saved zone (the organizer's clock, named), no
// /account link, and the mail says who changed it.
function guestZoneLine(zone: string, organizerName: string | null | undefined, locale: Locale): string {
  const T = getDictionary(locale).notifications.emailTimes;
  return `<p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
    ${organizerName ? esc(T.guestZoneNoteOrganizer.replace('{zone}', zone)).replace('{name}', esc(organizerName)) : esc(T.guestZoneNote.replace('{zone}', zone))}
  </p>`;
}

export async function sendMeetingGuestRescheduledEmail({
  to,
  name,
  title,
  previousAt,
  scheduledAt,
  meetLink,
  rsvpToken,
  organizerTimeZone,
  organizerName,
  locale,
  orgId,
  calendar,
}: {
  to: string;
  name?: string | null;
  title: string;
  previousAt: Date | null;
  scheduledAt: Date;
  meetLink?: string | null;
  rsvpToken: string;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  // The organizer's language and org, as for the guest invite.
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const url = orgId ? brand.appUrl : appUrl();
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const zone = resolveTimeZone(organizerTimeZone);
  const fmt = (at: Date) => `${formatInTimeZone(at, zone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved))} (${zoneLabel(at, zone)})`;
  const ics = calendar
    ? meetingIcsAttachment({
        ...calendar,
        method: 'REQUEST',
        product: await productNameForOrg(orgId),
        title,
        start: scheduledAt,
        meetLink,
        attendeeEmail: to,
        attendeeName: name,
        organizerName,
      })
    : null;
  await sendEmail({
    to,
    fromName: brand.name,
    orgId: orgId ?? null,
    // no-user-row: a guest is an address, not an account (see the guest invite).
    category: 'meeting-guest-invite',
    locale: resolved,
    ...(ics ? { attachments: [ics] } : {}),
    subject: C.movedSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(title))}
        ${name ? `<p>${esc(M.greeting.replace('{name}', name))}</p>` : ''}
        <p>${organizerName ? esc(C.guestMovedBody).replace('{organizer}', esc(organizerName)) : esc(C.movedBody)}</p>
        ${previousAt ? `<p style="color:#6b7280;"><strong>${esc(C.was)}</strong> <s>${esc(fmt(previousAt))}</s></p>` : ''}
        <p><strong>${esc(C.now)}</strong> ${esc(fmt(scheduledAt))}</p>
        ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${esc(meetLink)}</a></p>` : ''}
        <p style="margin-top: 20px;">${esc(C.rsvpAsk)}</p>
        ${rsvpButtons(`${url}/rsvp/${rsvpToken}?r=yes`, `${url}/rsvp/${rsvpToken}?r=no`, M)}
        ${guestZoneLine(zone, organizerName, resolved)}
        <p style="color:#9ca3af;font-size:12px;line-height:1.5;">${esc(M.guestFooter)}</p>
      </div>
    `,
  });
}

export async function sendMeetingGuestCancelledEmail({
  to,
  name,
  title,
  scheduledAt,
  reason,
  organizerTimeZone,
  organizerName,
  locale,
  orgId,
  calendar,
}: {
  to: string;
  name?: string | null;
  title: string;
  scheduledAt: Date | null;
  reason?: string | null;
  organizerTimeZone?: string | null;
  organizerName?: string | null;
  locale?: string | null;
  orgId?: string | null;
  calendar?: CalendarChange | null;
}) {
  const brand = await emailBrand(orgId ?? null);
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const C = D.notifications.meetingChangeEmail;
  const M = D.notifications.meetingInviteEmail;
  const zone = resolveTimeZone(organizerTimeZone);
  const ics = calendar && scheduledAt
    ? meetingIcsAttachment({
        ...calendar,
        method: 'CANCEL',
        product: await productNameForOrg(orgId),
        title,
        start: scheduledAt,
        attendeeEmail: to,
        attendeeName: name,
        organizerName,
      })
    : null;
  await sendEmail({
    to,
    fromName: brand.name,
    orgId: orgId ?? null,
    // no-user-row: a guest is an address, not an account (see the guest invite).
    category: 'meeting-guest-invite',
    locale: resolved,
    ...(ics ? { attachments: [ics] } : {}),
    subject: C.cancelledSubject.replace('{title}', title),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(title))}
        ${name ? `<p>${esc(M.greeting.replace('{name}', name))}</p>` : ''}
        <p>${organizerName ? esc(C.guestCancelledBody).replace('{organizer}', esc(organizerName)) : esc(C.cancelledBody)}</p>
        ${scheduledAt ? `<p><strong>${esc(C.plannedFor)}</strong> <s>${esc(`${formatInTimeZone(scheduledAt, zone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(resolved))} (${zoneLabel(scheduledAt, zone)})`)}</s></p>` : ''}
        ${reason ? `<p><strong>${esc(C.reason)}</strong> ${esc(reason)}</p>` : ''}
        ${scheduledAt ? guestZoneLine(zone, organizerName, resolved) : ''}
      </div>
    `,
  });
}

// The bare address out of a From header, which may be "Name <addr>". The
// ORGANIZER line takes a mailto: value, so the display name has to come off.
function bareAddress(header: string): string {
  const angled = header.match(/<([^>]+)>/);
  return (angled ? angled[1] : header).trim();
}

/**
 * What a change mail needs to update the event its invitation put on a calendar
 * (#4281): the invitation's own UID and a higher SEQUENCE. Passed only for a
 * recipient whose invitation carried a file — the row's invitee and its guests.
 */
type CalendarChange = { uid: string; sequence: number; durationMinutes?: number | null };

/** The calendar file as text, the form a routed mail carries (PrerenderedEmail.attachments). */
function textAttachment(file: ReturnType<typeof meetingIcsAttachment>) {
  return { ...file, content: file.content.toString('utf-8') };
}

// The calendar file that rides along with a meeting mail (#2015). METHOD:REQUEST
// is what makes a client treat it as an invitation rather than a read-only copy;
// the same header has to be repeated on the MIME part, because Outlook reads the
// content type and not the body. `.ics` generation itself stays in @/lib/ics —
// this only wraps it in the shape sendEmail's `attachments` takes.
//
// The length is the meeting's stored `durationMinutes` (#1984), threaded in by
// the caller; absent, it is the one default in src/lib/meetingDuration.ts.
//
// A REQUEST is an iTIP message, so it needs an ORGANIZER and an ATTENDEE or the
// clients ignore it (RFC 5546 §3.2.2): Gmail renders no invitation card without
// them, Outlook rejects a REQUEST with no organizer as an invalid meeting
// request, and a later CANCEL for the same UID can only be matched against the
// organizer that was stored. The deployment's own From address is the organizer
// — replies go nowhere useful, but RSVP is handled by the buttons in the mail
// body, not by iTIP. Both sides are optional: with no SMTP identity configured
// there is nothing to send anyway, and the file degrades to what it was before.
function meetingIcsAttachment(opts: {
  // The product the mail is sent in: the org's brand name, else its vertical's
  // default (`productNameForOrg`).
  product: string;
  uid: string;
  title: string;
  start: Date;
  meetLink?: string | null;
  sequence?: number;
  durationMinutes?: number | null;
  // CANCEL takes the event off the calendar it was put on (#4281).
  method?: 'REQUEST' | 'CANCEL';
  // The recipient of the mail this rides on — the person whose calendar the
  // event lands in.
  attendeeEmail: string;
  attendeeName?: string | null;
  // Shown as the organizer's display name when the deployment has one.
  organizerName?: string | null;
}) {
  const organizerEmail = bareAddress(fromHeader(null, 'primary'));
  const method = opts.method ?? 'REQUEST';
  const ics = buildMeetingIcs({
    product: opts.product,
    uid: opts.uid,
    title: opts.title,
    start: opts.start,
    durationMinutes: opts.durationMinutes,
    description: opts.meetLink ? `Join: ${opts.meetLink}` : null,
    location: opts.meetLink ?? null,
    method,
    sequence: opts.sequence,
    organizer: organizerEmail ? { email: organizerEmail, name: opts.organizerName } : null,
    attendee: { email: opts.attendeeEmail, name: opts.attendeeName },
  });
  return {
    filename: 'meeting.ics',
    content: Buffer.from(ics, 'utf-8'),
    contentType: `text/calendar; charset=utf-8; method=${method}`,
  };
}

// A branded button shared by the notification templates below. The table cell is
// for Outlook on Windows, which ignores padding on an <a> and would show a tight
// strip of colour behind the words: it takes the cell's `mso-padding-alt`, every
// other client keeps the link's own padding, so the whole button stays clickable.
// One line, because a body may be rendered `white-space:pre-wrap`.
export function ctaBlock(brand: { accent: string }, url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;"><tr><td bgcolor="${brand.accent}" style="background-color:${brand.accent};border-radius:6px;mso-padding-alt:12px 24px;"><a href="${url}" style="display:inline-block;color:#fff;padding:12px 24px;text-decoration:none;border-radius:6px;">${label}</a></td></tr></table>`;
}

/**
 * Yes and No side by side, in the same Outlook-safe shape as ctaBlock(). The
 * words of the answer carry it, not only the two colours; the spacer cell also
 * keeps the two links apart in the text part.
 */
function rsvpButtons(yesUrl: string, noUrl: string, labels: { rsvpYes: string; rsvpNo: string }): string {
  const cell = (color: string, url: string, label: string) =>
    `<td bgcolor="${color}" style="background-color:${color};border-radius:6px;mso-padding-alt:10px 20px;"><a href="${url}" style="display:inline-block;color:#fff;padding:10px 20px;text-decoration:none;border-radius:6px;">${esc(label)}</a></td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;"><tr>${cell('#16a34a', yesUrl, labels.rsvpYes)}<td width="8">&nbsp;</td>${cell('#dc2626', noUrl, labels.rsvpNo)}</tr></table>`;
}

// For the builders that predate per-org branding (#546): a default-world reader
// keeps the markup that mail always had, byte for byte (the same line the
// sender name draws, recipientSenderName); a reader of another world gets their
// own org's header and accent (docs/worlds.md).
function worldHeading(brand: Awaited<ReturnType<typeof emailBrand>>, heading: string, legacy: string): string {
  return brand.vertical === DEFAULT_VERTICAL ? legacy : brandHeader(brand, heading);
}
function worldAccent(brand: Awaited<ReturnType<typeof emailBrand>>): string {
  return brand.vertical === DEFAULT_VERTICAL ? '#2563eb' : esc(brand.accent);
}

// Per-org brands for a cron pass over many organizations — one lookup per
// distinct org per run, never one brand for the whole batch (createOriginBook's
// rule, below).
function createBrandBook() {
  const brands = new Map<string, ReturnType<typeof emailBrand>>();
  return (orgId: string | null | undefined) => {
    const key = orgId ?? '';
    let hit = brands.get(key);
    if (!hit) brands.set(key, (hit = emailBrand(orgId ?? null)));
    return hit;
  };
}

// ── Which product does this mail's link open? (#2590) ───────────────────────
//
// One person can hold two accounts under one address — an internship account and
// a marketing account — and the host they sign in on decides which product they
// are in. A link in a mail is a promise about the same thing: the recipient
// clicks it and must land in the product THEIR account lives in. A marketing
// user who receives a password-reset, invitation, RSVP or "open your dashboard"
// link that points at the internship host lands on a sign-in page for a product
// they have no account in there (or, worse, on the wrong person's tenant).
//
// So a recipient-facing origin is never read off the environment at the call
// site again. It comes from one of the resolvers below, in this order of
// preference:
//
//   appUrlFor(orgId)          one recipient whose organization the builder knows
//                             (every builder that already takes `orgId` for its
//                             brand header). The world is the org's vertical.
//   appUrlForRecipient(...)   the same, falling back to the account behind a
//                             `userId` when the caller did not pass the org — so
//                             the many existing call sites that only hand over
//                             `userId` are correct without being touched.
//   createOriginBook()        the digest / reminder crons that loop over
//                             recipients of MANY organizations. It resolves the
//                             origin PER RECIPIENT from that recipient's own
//                             `orgId`, one query per DISTINCT org per run — never
//                             one origin per batch, which would stamp whoever
//                             came first onto everybody else's mail.
//   appUrl()                  the anonymous / identity-less default (no recipient
//                             account exists yet or at all: an applicant, a
//                             guest, an operator alert). INTERNSHIP, by design.
//
// BYTE-IDENTICAL FOR INTERNSHIP. For the INTERNSHIP world every resolver returns
// exactly what `appUrl()` returned before this change — not `originForWorld()`'s
// normalised form (which also strips a trailing slash and uses the configured
// origin as its fallback) — so a single-world deployment's mail does not change
// by a byte. Only a non-default world takes the new origin.
//
// A LOOKUP THAT FAILS FAILS LOUD. These resolvers do not swallow a database
// error and fall back to the internship origin: for the links a person cannot do
// without (reset, verification, invitation) a wrong-world link is worse than a
// mail that reports itself failed, and every caller already handles a throw from
// its builder. sendEmail's footer is no exception (see there).
function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}

/** A world's origin. INTERNSHIP is the legacy `appUrl()` verbatim (see above). */
function appUrlForWorld(world: World): string {
  return world === DEFAULT_VERTICAL ? appUrl() : originForWorld(world);
}

/**
 * The origin for a mail addressed to a member of this organization. A missing
 * org (`null`/`undefined`) is the default org, i.e. the internship product.
 * Exported so a sender that lives outside this file (a route building its own
 * digest, the notification worker) resolves the origin the same way.
 */
export async function appUrlFor(orgId?: string | null): Promise<string> {
  if (!orgId) return appUrl();
  // One rule for every link into a tenant's product: its explicit public host
  // (#2495), else its world's origin (#2590) — src/lib/orgLinkOrigin.ts.
  return appOriginForOrg(orgId);
}

// The origin for the account behind a user id — for the senders whose callers
// hand over a `userId` and never told us the organization. One primary-key read.
async function appUrlForUser(userId: string | null | undefined): Promise<string> {
  if (!userId) return appUrl();
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
  return appUrlFor(row?.orgId);
}

/**
 * The origin for one recipient, from whatever the builder was given.
 *
 * `orgId` wins whenever it is an ANSWER — a string, or an explicit `null` (which
 * is the default org, i.e. INTERNSHIP). Only `undefined` ("the caller did not
 * say") sends us to the account behind `userId`; with neither, the mail is
 * identity-less and gets the default origin.
 */
async function appUrlForRecipient(orgId?: string | null, userId?: string | null): Promise<string> {
  if (orgId !== undefined) return appUrlFor(orgId);
  return appUrlForUser(userId);
}

// The product name for the same recipient `appUrlForRecipient` resolves.
async function productNameForRecipient(orgId?: string | null, userId?: string | null): Promise<string> {
  if (orgId === undefined && userId) {
    const row = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
    orgId = row?.orgId ?? null;
  }
  return productNameForOrg(orgId);
}

/**
 * Per-recipient origins for a batch (a cron pass over many people).
 *
 * `urlFor(orgId)` is async and fills lazily, one query per distinct org per book;
 * `prefetch(orgIds)` warms many at once with a single query, which is what a
 * loop over hundreds of recipients should do first (`verticalsFor` is the
 * batched form of the same read). A book is created per RUN and never kept at
 * module scope: an organization whose product an admin just changed must show
 * up correctly in the next run, exactly like the newsletter's brand cache.
 */
function createOriginBook() {
  const origins = new Map<string, string>();
  const prefetch = async (orgIds: Iterable<string | null | undefined>): Promise<void> => {
    const missing = [...new Set([...orgIds].filter((id): id is string => !!id && !origins.has(id)))];
    if (missing.length === 0) return;
    const found = await appOriginsForOrgs(missing);
    // An organization that is not there (deleted, stale id) gets the default
    // origin — the single-org form's own fallback.
    for (const id of missing) origins.set(id, found.get(id) ?? appUrl());
  };
  const urlFor = async (orgId: string | null | undefined): Promise<string> => {
    if (!orgId) return appUrl();
    await prefetch([orgId]);
    return origins.get(orgId) ?? appUrl();
  };
  return { prefetch, urlFor };
}

// --- Which clock is this email on? (#1210) ----------------------------------

// Every emailed time is rendered on exactly one clock — the recipient's saved
// zone, or the deployment default when they have none — and until now nothing
// in the email said so. A reader whose zone was guessed wrong could not tell a
// wrong time from a wrong assumption about them, and had nowhere to go with it.
// This is the small print that closes the loop: name the zone, and link to the
// one place it can be corrected.
//
// Localised since #1720. It used to be deliberately English, on the grounds that
// a translated footer under an untranslated body reads as a bug — the bodies
// that carry it are translated now, so the rule points the other way: pass the
// same `locale` the body was rendered with. Omitting it still yields English,
// which is correct for the templates that have not been translated yet.
//
// `origin` (#2590): the account page it links to is the RECIPIENT'S product's,
// so the builder that already resolved the recipient's origin hands it over.
// Optional and trailing: the sync callers/specs that pass nothing keep the
// internship origin.
function timeZoneNote(timeZone?: string | null, locale?: string | null, origin?: string): string {
  const zone = resolveTimeZone(timeZone);
  const T = getDictionary(resolveLocale(locale)).notifications.emailTimes;
  return `<p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
    ${esc(T.zoneNote.replace('{zone}', zone))}
    <a href="${origin ?? appUrl()}/account#timezone" style="color:#9ca3af;text-decoration:underline;">${esc(T.zoneNoteLink)}</a>.
  </p>`;
}

// "in about 7 minutes" / "in about a minute", in the recipient's language.
// Turkish and German both need the singular to be a different sentence, not a
// stripped "s", so the two cases are separate keys rather than a suffix.
function inMinutesText(minutes: number, locale?: string | null): string {
  const T = getDictionary(resolveLocale(locale)).notifications.emailTimes;
  return minutes === 1 ? T.inOneMinute : T.inMinutes.replace('{n}', String(minutes));
}

// The second reading: the clock the organizer set the time on. Printed only when
// it is a genuinely different clock — an organizer in Berlin and an invitee in
// Paris read the identical time, and repeating it would be noise, not
// confirmation. `sameWallClock` compares offsets *at this instant*, so two zones
// that agree today and diverge across a DST change are handled correctly.
function organizerTimeLine(
  at: Date,
  organizerTimeZone: string | null | undefined,
  recipientTimeZone: string | null | undefined,
  organizerName?: string | null,
  locale?: string | null
): string {
  if (!organizerTimeZone || sameWallClock(organizerTimeZone, recipientTimeZone, at)) return '';
  const loc = resolveLocale(locale);
  const T = getDictionary(loc).notifications.emailTimes;
  const who = organizerName
    ? esc(T.organizerTime.replace('{name}', organizerName))
    : esc(T.organizerTimeGeneric);
  return `<p style="color:#6b7280;font-size:14px;">${who}: ${formatInTimeZone(at, organizerTimeZone, { dateStyle: 'medium', timeStyle: 'short' }, dateLocale(loc))}</p>`;
}

// The same instant on everyone *else's* clock — one line per distinct clock, so
// a five-person project meeting spanning three zones prints three lines and not
// five. Only zones that actually differ from the reader's are listed: telling
// someone in Istanbul that it is also 17:00 in Istanbul for two colleagues adds
// nothing. Empty when the whole team reads the same time, which is the common
// case and should stay silent.
function participantClocks(
  at: Date,
  viewerTimeZone: string | null | undefined,
  others: ZonedPerson[],
  locale?: string | null
): string {
  const elsewhere = others.filter((p) => !sameWallClock(p.timezone, viewerTimeZone, at));
  if (elsewhere.length === 0) return '';
  const loc = resolveLocale(locale);
  const T = getDictionary(loc).notifications.emailTimes;
  // The readings themselves take the locale as well; a translated heading over
  // rows still reading "Thu, 10 Sept" is worse than leaving both in English.
  const rows = readingsByZone(at, elsewhere, dateLocale(loc))
    .map((r) => `<li>${esc(r.names.join(', '))} — ${esc(r.when)} (${esc(r.offsetLabel)})</li>`)
    .join('');
  return `<p style="color:#6b7280;font-size:14px;margin-bottom:4px;">${esc(T.others)}</p>
    <ul style="color:#6b7280;font-size:14px;margin-top:0;padding-left:20px;">${rows}</ul>`;
}

// --- Mentorship request lifecycle (#668) ------------------------------------
// These events previously produced an in-app notification only, so a mentee who
// wasn't logged in never learned their request had been decided.

export async function sendMentorshipDecisionEmail({
  fullName,
  approved,
  mentorName,
  orgId,
  userId,
  locale,
}: {
  fullName?: string | null;
  approved: boolean;
  mentorName?: string | null;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).mentorshipMail;
  const M = copy.decision;
  const body = !approved
    ? mailHtml(M.rejectedBody)
    : mentorName
      ? mailHtml(M.approvedWithMentor, { mentor: mentorName }, ['mentor'])
      : mailHtml(M.approvedBody);

  await notifyEvent(userId, approved ? 'mentorship_request.approved' : 'mentorship_request.rejected', {}, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-decision',
      fromName: brand.name,
      subject: approved ? M.approvedSubject : M.rejectedSubject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(approved ? M.approvedSubject : M.rejectedSubject))}
          ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
          <p>${body}</p>
          ${ctaBlock(brand, `${base}/portal`, esc(M.cta))}
        </div>
      `,
    },
  });
}

type AssignedCopy =
  | Dictionary['notifications']['menteeAssignedEmail']
  | Dictionary['notifications']['mentorAssignedEmail'];

// The two assignment mails' html, pure (#2558) so a test can render them from
// a MARKETING dictionary. `other` is the name the body is about (bolded),
// `self` the recipient's own name for the greeting (omitted when unknown).
function assignedEmailParts(
  C: AssignedCopy,
  names: { self?: string | null; other: string; selfKey: 'mentor' | 'mentee'; otherKey: 'mentor' | 'mentee' },
) {
  const fill = (template: string, key: string, value: string) => template.split(`{${key}}`).join(value);
  return {
    subject: fill(C.subject, names.otherKey, names.other),
    heading: esc(C.heading),
    greeting: names.self ? `<p>${esc(fill(C.greeting, names.selfKey, names.self))}</p>` : '',
    body: `<p>${esc(C.body).split(`{${names.otherKey}}`).join(`<strong>${esc(names.other)}</strong>`)}</p>`,
    cta: esc(C.cta),
  };
}

// LOCALE (#1720): an explicit `locale` wins; otherwise the recipient's stored
// preference (every caller passes `userId`), else the default.
async function assignedEmailLocale(locale: string | null | undefined, userId: string | null | undefined): Promise<Locale> {
  if (isLocale(locale ?? undefined)) return locale as Locale;
  if (!userId) return defaultLocale;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { preferredLanguage: true } }).catch(() => null);
  return resolveLocale(u?.preferredLanguage);
}

export async function sendMenteeAssignedEmail({
  mentorName,
  menteeName,
  orgId,
  userId,
  locale,
}: {
  mentorName?: string | null;
  menteeName: string;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  // The recipient's org decides the words (#2558): a MARKETING rep gets a new
  // lead, not a mentee — and their dashboard is /sales, not /mentor.
  const M = (await emailDictionary(await assignedEmailLocale(locale, userId), orgId)).notifications.menteeAssignedEmail;
  const parts = assignedEmailParts(M, { self: mentorName, other: menteeName, selfKey: 'mentor', otherKey: 'mentee' });
  const home = notificationLink('MENTOR', 'dashboard', {}, { capabilities: await shellCapabilities(orgId) });
  await notifyEvent(userId, 'mentorship_request.menteeAssigned', { menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentee-assigned',
      fromName: brand.name,
      subject: parts.subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, parts.heading)}
          ${parts.greeting}
          ${parts.body}
          ${ctaBlock(brand, `${base}${home}`, parts.cta)}
        </div>
      `,
    },
  });
}

// The bulk owner assignment's ONE mail to the incoming owner (#3968): a count,
// never one mail per row — the route already sends the bell as a count for the
// same reason. Pre-rendered through the router, e-mail channel only (the bell
// is the route's own notify()), so the batched catalogue event is not deferred
// into a digest that does not exist. The recipient is staff: outbound approval
// and the customer-mail lock never hold it.
export async function sendMenteesBulkAssignedEmail({
  userId,
  count,
  orgId,
}: {
  userId: string;
  count: number;
  orgId?: string | null;
}) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true, preferredLanguage: true } });
  if (!u) return;
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const locale = resolveLocale(u.preferredLanguage);
  const M = (await emailDictionary(locale, orgId)).notifications.menteesBulkAssignedEmail;
  const n = String(count);
  const home = notificationLink('MENTOR', 'dashboard', {}, { capabilities: await shellCapabilities(orgId) });
  await notifyEvent(userId, 'mentorship.bulkAssigned', { count }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentee-assigned',
      fromName: brand.name,
      locale: u.preferredLanguage,
      subject: M.subject.replace('{count}', n),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          <p>${esc(M.greeting.replace('{name}', u.fullName))}</p>
          <p>${esc(M.body.replace('{count}', n))}</p>
          ${ctaBlock(brand, `${base}${home}`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// A colleague's note on a lead this rep owns (#3978, src/lib/leadNotes.ts):
// usually the previous owner passing on news about a lead they handed over.
// Through the router, e-mail channel only — the bell is the note's own
// notify() with its exact link. The recipient is the record's owner, staff, so
// outbound approval never holds it. The note is the owner's working prose and
// they read it on the record anyway; it is escaped like every typed text.
export async function sendLeadNoteEmail({
  relationId,
  leadName,
  fromName,
  note,
  recipientName,
  orgId,
  userId,
  locale,
  dedupeKey,
  followUp = null,
}: {
  relationId: string;
  leadName: string;
  fromName: string;
  note: string;
  recipientName: string;
  orgId: string;
  userId: string;
  locale?: string | null;
  dedupeKey: string;
  /** The follow-up the note is about (#4051): the body names its day and time. */
  followUp?: { date: string; time?: string | null } | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const lang = await assignedEmailLocale(locale, userId);
  const M = (await emailDictionary(lang, orgId)).notifications.leadNoteEmail;
  // The follow-up's day is a calendar day (UTC midnight, like the follow-up itself).
  const when = followUp
    ? `${new Intl.DateTimeFormat(intlLocaleFor(lang), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${followUp.date}T00:00:00Z`))}${followUp.time ? ` ${followUp.time}` : ''}`
    : '';
  const fill = (t: string) =>
    t
      .replace('{from}', () => fromName)
      .replace('{lead}', () => leadName)
      .replace('{name}', () => recipientName)
      .replace('{when}', () => when);
  await notifyEvent(userId, 'lead.noteAdded', { menteeName: leadName, from: fromName, relationId }, {
    channels: ['email'],
    orgId,
    dedupeKey,
    email: {
      category: 'lead-note',
      locale: lang,
      fromName: brand.name,
      subject: fill(M.subject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(followUp ? M.followUpBody : M.body))}</p>
          <blockquote style="margin: 12px 0; padding: 8px 12px; border-left: 3px solid #d1d5db; white-space: pre-wrap;">${esc(note)}</blockquote>
          ${ctaBlock(brand, `${base}/sales/leads/${encodeURIComponent(relationId)}`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// A lead handed to this rep by a colleague or an admin (#3871,
// src/lib/leadHandoff.ts). The admin's direct assignment already mails the new
// owner (sendMenteeAssignedEmail); the board's hand-off told them only in-app,
// so a rep away from the app missed the lead until its follow-up came due.
// Through the router, e-mail channel only: the bell is the hand-off's own
// notify() with its exact link. The recipient is staff (a MENTOR/ADMIN of the
// org), so outbound approval never holds it.
export async function sendLeadHandedOffEmail({
  relationId,
  path = `/sales/leads/${encodeURIComponent(relationId)}`,
  leadName,
  fromName,
  action,
  dueOn,
  recipientName,
  orgId,
  userId,
  locale,
  dedupeKey,
}: {
  relationId: string;
  /** Where the button goes; the lead itself unless several were handed over at once. */
  path?: string;
  leadName: string;
  fromName: string;
  action: string;
  dueOn: Date | null;
  recipientName: string;
  orgId: string;
  userId: string;
  locale?: string | null;
  dedupeKey: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const lang = await assignedEmailLocale(locale, userId);
  const M = (await emailDictionary(lang, orgId)).notifications.leadHandedOffEmail;
  // Replacer functions: names and the note are typed text, and a `$&` in them
  // must not be read as a replacement pattern.
  const fill = (t: string) =>
    t
      .replace('{from}', () => fromName)
      .replace('{lead}', () => leadName)
      .replace('{name}', () => recipientName)
      .replace('{action}', () => action);
  // A follow-up day is a calendar day stored at UTC midnight.
  const day = dueOn ? new Intl.DateTimeFormat(intlLocaleFor(lang), { dateStyle: 'long', timeZone: 'UTC' }).format(dueOn) : null;
  await notifyEvent(userId, 'lead.handedOff', { menteeName: leadName, from: fromName, action, relationId }, {
    channels: ['email'],
    orgId,
    dedupeKey,
    email: {
      category: 'mentee-assigned',
      locale: lang,
      fromName: brand.name,
      subject: fill(M.subject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(M.body))}</p>
          <p><strong>${esc(fill(M.next))}</strong></p>
          ${day ? `<p>${esc(M.due.replace('{date}', () => day))}</p>` : ''}
          ${ctaBlock(brand, `${base}${path}`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// Mentor Offers (#1809): a mentor offered to mentor this mentee, or the one
// reminder before the offer expires. Sent only to a mentee who opted in
// (User.openToOffers) — the caller checks that and the opt-out chain; the
// footer says why the mail came and where to switch it off.
export async function sendMentorOfferEmail({
  menteeName,
  mentorName,
  message,
  kind,
  orgId,
  userId,
  locale,
}: {
  menteeName: string;
  mentorName: string;
  message?: string | null;
  kind: 'new' | 'reminder';
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const M = (await emailDictionary(await assignedEmailLocale(locale, userId), orgId)).notifications.mentorOfferEmail;
  const fill = (t: string) => t.replace('{mentorName}', mentorName).replace('{name}', menteeName);
  await notifyEvent(userId, 'mentor_offer.new', { mentorName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentor-offer',
      fromName: brand.name,
      subject: fill(kind === 'new' ? M.newSubject : M.reminderSubject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, M.heading)}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(kind === 'new' ? M.newBody : M.reminderBody))}</p>
          ${kind === 'new' && message ? `<p><strong>${esc(M.messageLabel)}</strong><br>${esc(message).replace(/\n/g, '<br>')}</p>` : ''}
          ${ctaBlock(brand, `${base}/portal`, M.cta)}
          <p style="color:#6b7280;font-size:12px">${esc(M.why)}</p>
        </div>
      `,
    },
  });
}

// The ONE ending-soon mail per agreed end date (#1786), to each participant of
// a pairing — sent by src/lib/relationEndingSweep.ts after it claimed the
// relation's stamp. The mentor's copy carries the signed one-click "extend by
// the original length" link; the mentee cannot extend, so theirs does not.
export async function sendRelationEndingEmail({
  userId,
  orgId,
  locale,
  recipientName,
  otherName,
  relationId,
  endDay,
  bookPath,
  extend,
}: {
  userId: string;
  orgId?: string | null;
  locale?: string | null;
  recipientName: string;
  otherName: string;
  relationId: string;
  /** The agreed end, YYYY-MM-DD. */
  endDay: string;
  /** Where the recipient books the wrap-up meeting. */
  bookPath: string;
  /** Mentor only: the original length the link extends by. */
  extend?: { months: number } | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const lang = await assignedEmailLocale(locale, userId);
  const M = (await emailDictionary(lang, orgId)).notifications.relationEndingEmail;
  const date = formatInTimeZone(new Date(`${endDay}T00:00:00Z`), 'UTC', { dateStyle: 'long' }, intlLocaleFor(lang));
  const fill = (t: string) =>
    t.replace('{name}', otherName).replace('{recipient}', recipientName).replace('{date}', date).replace('{months}', String(extend?.months ?? ''));
  await notifyEvent(userId, 'mentorship.ending_soon', { name: otherName, date: endDay, relationId }, {
    channels: ['email'],
    orgId: orgId ?? null,
    dedupeKey: dedupeKeyFor({ kind: 'relation-ending', relationId, userId, endDay }),
    email: {
      category: 'relation-ending',
      // One per recipient per end date, even if the sweep is retried.
      fromName: brand.name,
      subject: fill(M.subject),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, M.heading)}
          <p>${esc(fill(M.greeting))}</p>
          <p>${esc(fill(M.body))}</p>
          ${ctaBlock(brand, `${base}${bookPath}`, M.bookCta)}
          ${extend ? `<p>${esc(fill(M.extendHint))}</p>${ctaBlock(brand, extendRelationUrl(relationId, userId, endDay, base), fill(M.extendCta))}` : ''}
          <p style="color:#6b7280;font-size:12px">${esc(M.why)}</p>
        </div>
      `,
    },
  });
}

// An admin wiring up a mentorship directly (no prior mentee request, #668) —
// the mentee never asked, so the request-approval copy would not fit.
export async function sendMentorAssignedEmail({
  menteeName,
  mentorName,
  orgId,
  userId,
  locale,
}: {
  menteeName?: string | null;
  mentorName: string;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const M = (await emailDictionary(await assignedEmailLocale(locale, userId), orgId)).notifications.mentorAssignedEmail;
  const parts = assignedEmailParts(M, { self: menteeName, other: mentorName, selfKey: 'mentee', otherKey: 'mentor' });
  // The portal is a mentorship-vertical shell (#2351): a lead in a vertical
  // without it would be bounced to /account, so their CTA opens the one
  // role-neutral place their contact person can be reached.
  const capabilities = await shellCapabilities(orgId);
  const home = capabilities.includes('mentorship') ? '/portal' : '/messages';
  await notifyEvent(userId, 'mentorship_request.mentorAssigned', { mentorName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentor-assigned',
      fromName: brand.name,
      subject: parts.subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, parts.heading)}
          ${parts.greeting}
          ${parts.body}
          ${ctaBlock(brand, `${base}${home}`, parts.cta)}
        </div>
      `,
    },
  });
}

export async function sendMentorshipRequestEmail({
  adminName,
  menteeName,
  targetPosition,
  message,
  orgId,
  userId,
  locale,
}: {
  adminName?: string | null;
  menteeName: string;
  targetPosition?: string | null;
  message?: string | null;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).mentorshipMail;
  const M = copy.mentorshipRequest;
  await notifyEvent(userId, 'mentorship_request.new', { from: menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-request',
      fromName: brand.name,
      subject: interpolate(M.subject, { name: menteeName }),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          ${adminName ? `<p>${mailHtml(copy.greeting, { name: adminName })}</p>` : ''}
          <p>${mailHtml(M.body, { name: menteeName }, ['name'])}</p>
          ${targetPosition ? `<p>${mailHtml(M.position, { position: targetPosition })}</p>` : ''}
          ${message ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message)}</blockquote>` : ''}
          ${ctaBlock(brand, `${base}/admin/mentorship`, esc(M.cta))}
        </div>
      `,
    },
  });
}

// --- Re-match (#1801) -------------------------------------------------------
// Two mails, both localized to the recipient's own `User.preferredLanguage`.
//
// Neither one carries the mentee's reason code or their free-text note. The
// admin mail is a nudge to open the queue (the reason lives behind the ADMIN
// role, in the queue itself); the outgoing mentor's mail says the pairing ended
// and nothing more — a candid reason only stays candid if it is not read back
// by the person it is about.

export async function sendRematchRequestedEmail({
  adminName,
  menteeName,
  orgId,
  locale,
  userId,
}: {
  adminName?: string | null;
  menteeName: string;
  orgId?: string | null;
  /** The admin's User.preferredLanguage. */
  locale?: string | null;
  userId: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const resolved = resolveLocale(locale);
  const R = (await emailDictionary(resolved, orgId)).notifications.rematchRequestedEmail;
  await notifyEvent(userId, 'mentorship_request.rematch', { from: menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-request',
      locale: resolved,
      fromName: brand.name,
      subject: R.subject.replace('{name}', menteeName),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(R.heading))}
          ${adminName ? `<p>${esc(R.greeting.replace('{name}', adminName))}</p>` : ''}
          <p>${esc(R.body.replace('{name}', menteeName))}</p>
          <p style="color:#6b7280;font-size:14px;">${esc(R.privacy)}</p>
          ${ctaBlock(brand, `${base}/admin/mentorship`, esc(R.cta))}
        </div>
      `,
    },
  });
}

export async function sendRematchMentorNoticeEmail({
  mentorName,
  menteeName,
  orgId,
  locale,
  userId,
}: {
  mentorName?: string | null;
  menteeName: string;
  orgId?: string | null;
  /** The outgoing mentor's User.preferredLanguage. */
  locale?: string | null;
  userId: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const resolved = resolveLocale(locale);
  const R = (await emailDictionary(resolved, orgId)).notifications.rematchMentorEmail;
  await notifyEvent(userId, 'mentorship_request.rematchMentorNotice', { menteeName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    email: {
      category: 'mentorship-decision',
      locale: resolved,
      fromName: brand.name,
      subject: R.subject.replace('{name}', menteeName),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(R.heading))}
          ${mentorName ? `<p>${esc(R.greeting.replace('{name}', mentorName))}</p>` : ''}
          <p>${esc(R.body.replace('{name}', menteeName))}</p>
          <p>${esc(R.thanks)}</p>
          ${ctaBlock(brand, `${base}/mentor`, esc(R.cta))}
        </div>
      `,
    },
  });
}

// --- Mentor applications (#904/#905/#933) -----------------------------------
// The only transactional emails in this file localized to the recipient: the
// applicant is never a signed-in User with an account-level language, so the
// `locale` captured on submit (src/app/apply-as-mentor/page.tsx) is all we have.
function resolveLocale(locale?: string | null): Locale {
  return isLocale(locale ?? undefined) ? (locale as Locale) : defaultLocale;
}

// The app's locale codes are 'en' | 'tr' | 'de'; Intl wants a BCP-47 tag. Every
// helper in lib/timezone.ts defaults to 'en-GB', and bare 'en' resolves to
// en-US — which would silently flip every English mail to "Sep 10, 2026, 5:00 PM"
// while the rest of the product writes 24-hour times. #1720 is about writing the
// mails in the recipient's language, not about re-formatting the English ones,
// so English keeps the tag it always had and only tr/de change.
function dateLocale(locale: Locale): string {
  return locale === 'en' ? 'en-GB' : locale;
}

export async function sendMentorApplicationReceivedEmail({
  to,
  fullName,
  locale,
  orgId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  await sendEmail({
    to,
    // no-user-row: the applicant is a MentorApplication and nothing else yet —
    // no User row exists to hold a preference, so there is nothing to
    // unsubscribe and no footer is emitted (see `userId` in sendEmail).
    category: 'mentor-application-received',
    locale,
    fromName: brand.name,
    subject: M.received.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.received.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.received.body)}</p>
      </div>
    `,
  });
}

export async function sendMentorApplicationUnderReviewEmail({
  to,
  fullName,
  locale,
  orgId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  await sendEmail({
    to,
    // no-user-row: same recipient as the acknowledgement above — an application
    // under review still has no account behind it, so there is no preference to
    // read and no unsubscribe token to mint.
    // The applicant's org, so the outbound rule (#3771) sees who owns the mail.
    orgId,
    category: 'mentor-application-received',
    locale,
    fromName: brand.name,
    subject: M.underReview.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.underReview.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.underReview.body)}</p>
      </div>
    `,
  });
}

// `registerUrl` set → no account existed yet, an invitation token was created
// (mirrors sendInvitationEmail's link). Omitted → an existing account was
// promoted to MENTOR in place, so the CTA is just "sign in".
export async function sendMentorApplicationApprovedEmail({
  to,
  fullName,
  locale,
  orgId,
  registerUrl,
  userId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
  registerUrl?: string | null;
  // Set only on the "existing account promoted in place" path — the invited
  // path has no User row yet, so that copy ships without a footer. The invited
  // caller carries the `no-user-row:` marker itself: a marker here would exempt
  // every call site of this sender at once, including the promoted one, which is
  // the opposite of what the scan is for.
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  const isNewAccount = !!registerUrl;
  // WORLDS (#2590): a supplied `registerUrl` was built by the caller from the
  // applicant's org and is used as given. The "sign in" fallback (an existing
  // account promoted in place) is the promoted account's own product — its org,
  // or the account behind `userId` when the caller did not pass the org.
  const signInUrl = registerUrl ? null : `${await appUrlForRecipient(orgId, userId)}/auth/signin`;
  await sendEmail({
    to,
    userId,
    category: 'mentor-application',
    locale,
    fromName: brand.name,
    subject: M.approved.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.approved.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(isNewAccount ? M.approved.bodyNewAccount : M.approved.bodyExistingAccount)}</p>
        ${ctaBlock(brand, registerUrl || signInUrl!, isNewAccount ? M.approved.ctaRegister : M.approved.ctaSignIn)}
      </div>
    `,
  });
}

// The rejection *reason* an admin records is internal-only (never sent here) —
// the applicant gets a generic, kind decline instead.
export async function sendMentorApplicationRejectedEmail({
  to,
  fullName,
  locale,
  orgId,
}: {
  to: string;
  fullName: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).mentorApplicationEmail;
  await sendEmail({
    to,
    // no-user-row: a declined application never became a User row, so there is
    // nothing to unsubscribe from — and this is the last mail it will ever
    // produce, which is the one case where that is self-evidently fine.
    // The applicant's org, so the outbound rule (#3771) sees who owns the mail.
    orgId,
    category: 'mentor-application',
    locale,
    fromName: brand.name,
    subject: M.rejected.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.rejected.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.rejected.body)}</p>
      </div>
    `,
  });
}

// --- Offers (#809) -----------------------------------------------------------

function formatOfferDate(d: Date | null | undefined, locale: Locale): string | null {
  if (!d) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(d);
}

// RENDER, NOT SEND (#1944): the offer mails are handed to the notification
// router as a PrerenderedEmail (`notifyEvent(…, { email })`), which sends them
// byte-for-byte once it has said yes — so the offer events gain the ledger, the
// channel matrix, quiet hours and chat without a word of the mail changing.
export async function renderOfferSentEmail({
  fullName,
  position,
  companyName,
  startDate,
  expiresAt,
  locale,
  orgId,
  userId,
}: {
  fullName: string;
  position: string;
  companyName?: string | null;
  startDate?: Date | null;
  expiresAt?: Date | null;
  locale?: string | null;
  orgId?: string | null;
  userId?: string | null;
}): Promise<PrerenderedEmail> {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).offerEmail;
  const start = formatOfferDate(startDate, loc);
  const expires = formatOfferDate(expiresAt, loc);
  return {
    category: 'offer',
    locale: locale ?? null,
    fromName: brand.name,
    subject: M.sent.subject.replace('{position}', position),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.sent.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.sent.body.replace('{position}', position).replace('{company}', companyName ? ` (${companyName})` : ''))}</p>
        ${start ? `<p><strong>${esc(M.startDate)}:</strong> ${esc(start)}</p>` : ''}
        ${expires ? `<p><strong>${esc(M.decideBy)}:</strong> ${esc(expires)}</p>` : ''}
        ${ctaBlock(brand, `${base}/portal`, M.sent.cta)}
      </div>
    `,
  };
}

// The trial reminder mail (#2415, copy from #2412, story #2392).
//
// Lives here rather than in the job for the reason `renderOfferSentEmail` does:
// the org brand header, the CTA block, `esc()` and `appUrl()` are this module's,
// and a second copy of them in src/lib/jobs would drift. The job keeps the
// DECISION (who, when, which threshold, and both preference gates); this
// function only renders and sends — the same split lib/offerNotify.ts already
// uses.
//
// ONE BODY, THREE SUBJECTS: the dictionary carries `subject7`/`subject3`/
// `subject0` over a single shared body, so the three marks cannot drift apart.
// The subject's number is always true because the selector fires on the exact
// calendar day (src/lib/trialReminderRule.ts), never as a catch-up on a later
// one. An unknown threshold falls back to the closest mark below it rather than
// inventing a fourth subject.
//
// Category `stage-deadline` — deliberately an EXISTING one (task_reminders in
// src/lib/emailGroups.ts). A trial reminder is the same kind of mail as the
// stage-deadline nudge ("this record needs you before a date"), and somebody who
// muted one meant to mute both. No new category, no new preference key.
export async function sendTrialReminderEmail({
  fullName,
  companyName,
  trialEndsAt,
  threshold,
  link,
  locale,
  orgId,
  userId,
}: {
  fullName: string;
  /** The account the trial belongs to. A proper noun — never translated. */
  companyName: string;
  trialEndsAt: Date;
  threshold: number;
  /** Deep link to the funnel record, already resolved for the recipient's role. */
  link: string;
  locale?: string | null;
  orgId?: string | null;
  userId: string;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = getDictionary(loc).trials;
  const subject = threshold >= 7 ? M.subject7 : threshold >= 3 ? M.subject3 : M.subject0;
  const endsOn = new Intl.DateTimeFormat(dateLocale(loc), { dateStyle: 'medium', timeZone: 'UTC' }).format(trialEndsAt);
  // Through the router (#1711): the copy built here, sent as-is.
  await notifyEvent(userId, 'trial.endingSoon', { company: companyName, days: String(threshold) }, {
    channels: ['email'],
    orgId: orgId ?? null,
    // One reminder per (trial end, threshold): a second tick — another replica,
    // a retried job — is absorbed by the ledger instead of queuing a twin.
    dedupeKey: `trial:${trialEndsAt.toISOString().slice(0, 10)}:${threshold}`,
    email: {
      category: 'stage-deadline',
      locale,
      fromName: brand.name,
      subject: subject.replace('{company}', companyName),
      html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(M.body.replace('{company}', companyName).replace('{date}', endsOn))}</p>
        <p style="color:#666;font-size:13px;">${esc(M.hint)}</p>
        ${ctaBlock(brand, `${base}${link}`, esc(M.cta))}
      </div>
    `,
    },
  });
}

export async function renderOfferDecisionEmail({
  fullName,
  menteeName,
  position,
  outcome,
  locale,
  orgId,
  userId,
}: {
  fullName: string;
  menteeName: string;
  position: string;
  outcome: 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  locale?: string | null;
  orgId?: string | null;
  userId?: string | null;
}): Promise<PrerenderedEmail> {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const M = (await emailDictionary(resolveLocale(locale), orgId)).offerEmail;
  const copy = outcome === 'ACCEPTED' ? M.accepted : outcome === 'DECLINED' ? M.declined : M.expired;
  return {
    category: 'offer',
    locale: locale ?? null,
    fromName: brand.name,
    subject: copy.subject.replace('{mentee}', menteeName),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, copy.heading)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(copy.body.replace('{mentee}', menteeName).replace('{position}', position))}</p>
        ${ctaBlock(brand, `${base}/admin/candidates`, M.cta)}
      </div>
    `,
  };
}

// Account role converted by an admin (#1252). Deliberately NOT gated on
// emailAllowed(): the conversion signs the person out of every device — an
// account-level notice like a password reset, not an opt-out-able digest.
export async function sendRoleChangeEmail({
  fullName,
  newRole,
  userId,
  locale,
  orgId,
}: {
  fullName: string;
  newRole: 'MENTOR' | 'MENTEE';
  userId: string;
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlFor(orgId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).roleChangeEmail;
  const mentor = newRole === 'MENTOR';
  const mail = {
    locale: loc,
    fromName: brand.name,
    subject: mentor ? M.subjectMentor : M.subjectMentee,
    category: 'account',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, mentor ? M.headingMentor : M.headingMentee)}
        <p>${esc(M.greeting.replace('{name}', fullName))}</p>
        <p>${esc(mentor ? M.bodyMentor : M.bodyMentee)}</p>
        ${ctaBlock(brand, `${base}/auth/signin`, M.cta)}
      </div>
    `,
  };
  // Essential (account_security): the router asks no preference and holds it for no quiet hour.
  await notifyEvent(userId, mentor ? 'role_changed.toMentor' : 'role_changed.toMentee', {}, { channels: ['email'], orgId: orgId ?? null, email: mail });
}

// An organization's IdP signing certificate is about to lapse (#1933). Sent by
// the `sso-certificates` job (src/lib/jobs/ssoCertificateExpiry.ts), which owns
// the decision — which org, which mark (30 or 7 days), claimed before sending;
// this only renders. Category `sso-certificate`, in the essential
// account_security group: a lapsed certificate locks the whole tenant out of
// single sign-on, so no preference may mute the two warnings.
// One admin-authored nudge (#1684, src/lib/nudges/evaluate.ts). The subject and
// body are the rule's own text in the reader's language (already chosen and
// `{name}`-filled by the evaluator); here they are only escaped — nothing in
// them is evaluated or rendered as markup. Category 'nudge' (task_reminders):
// non-essential, so the reader's unsubscribe and the outbound approval hold
// apply exactly as to every other reminder.
export async function sendNudgeEmail({
  to,
  userId,
  orgId,
  locale,
  subject,
  body,
  role,
}: {
  to: string;
  userId: string;
  orgId: string;
  locale: string;
  subject: string;
  body: string;
  role: 'MENTOR' | 'MENTEE';
}): Promise<SendEmailResult> {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).nudgeEmail;
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  return sendEmail({
    to,
    userId,
    orgId,
    category: 'nudge',
    locale: loc,
    fromName: brand.name,
    subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(subject))}
        ${paragraphs}
        ${ctaBlock(brand, `${base}${role === 'MENTOR' ? '/mentor' : '/portal'}`, esc(role === 'MENTOR' ? M.ctaMentor : M.ctaMentee))}
        <p style="color:#666;font-size:12px;">${esc(M.why)}</p>
      </div>
    `,
  });
}

// A webhook was auto-disabled after a failure streak (#1695,
// src/lib/webhookDelivery.ts). Sent once per disable, to the org's admins,
// as an operator alert: the integration is silently down until they act.
export async function sendWebhookDisabledEmail({
  to,
  fullName,
  url,
  reason,
  locale,
  orgId,
  userId,
}: {
  to: string;
  fullName?: string | null;
  url: string;
  reason: string;
  locale?: string | null;
  orgId: string;
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).webhookDisabledEmail;
  return sendEmail({
    to,
    userId,
    orgId,
    category: 'ops-alert',
    locale,
    fromName: brand.name,
    subject: M.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(fullName ? M.greeting.replace('{name}', fullName) : M.greetingNoName)}</p>
        <p>${esc(M.body.replace('{url}', url).replace('{reason}', reason))}</p>
        <p>${esc(M.action)}</p>
        ${ctaBlock(brand, `${base}/admin/integrations?tab=api`, esc(M.cta))}
      </div>
    `,
  });
}

export async function sendSsoCertificateExpiryEmail({
  to,
  fullName,
  orgName,
  notAfter,
  daysLeft,
  fingerprint,
  locale,
  orgId,
  userId,
}: {
  to: string;
  fullName?: string | null;
  orgName: string;
  notAfter: Date;
  daysLeft: number;
  fingerprint: string;
  locale?: string | null;
  orgId: string;
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const base = await appUrlForRecipient(orgId, userId);
  const loc = resolveLocale(locale);
  const M = (await emailDictionary(loc, orgId)).ssoCertExpiryEmail;
  const date = new Intl.DateTimeFormat(dateLocale(loc), { dateStyle: 'medium', timeZone: 'UTC' }).format(notAfter);
  const fill = (t: string) => t.replace('{org}', orgName).replace('{date}', date).replace('{days}', String(daysLeft));
  return sendEmail({
    to,
    userId,
    orgId,
    category: 'sso-certificate',
    locale,
    fromName: brand.name,
    subject: fill(M.subject),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        <p>${esc(fullName ? M.greeting.replace('{name}', fullName) : M.greetingNoName)}</p>
        <p>${esc(fill(M.body))}</p>
        <p>${esc(M.action)}</p>
        <p style="color:#666;font-size:12px;font-family:monospace;">${esc(M.fingerprint.replace('{fingerprint}', fingerprint))}</p>
        ${ctaBlock(brand, `${base}/admin/organizations`, esc(M.cta))}
      </div>
    `,
  });
}

// The account owner's copy of an admin 2FA reset (#1543). Sent from the reset
// route, not left to a preference: their second factor is gone and somebody else
// removed it, so this is a disclosure rather than a notification — the same
// class as "an administrator accessed your account". It names the administrator,
// because "who did this" is the only question the owner actually has, and that
// is what turns an insider reset into something they can dispute.
export async function sendTwoFactorResetEmail({
  to,
  fullName,
  adminName,
  locale,
  orgId,
}: {
  to: string;
  fullName?: string | null;
  adminName: string;
  /** The account's User.preferredLanguage — the target's language, not the admin's (#1720). */
  locale?: string | null;
  orgId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in. No userId here, so `orgId` is the whole answer (none ⇒ the default product).
  const base = await appUrlFor(orgId);
  const resolved = resolveLocale(locale);
  const M = getDictionary(resolved).twoFactorResetEmail;
  return await sendEmail({
    to,
    // The recipient's tenant: an archived one is not mailed (#1582).
    orgId,
    fromName: brand.name,
    category: 'account',
    locale: resolved,
    subject: M.subject,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        ${fullName ? `<p>${esc(M.greeting.replace('{name}', fullName))}</p>` : ''}
        <p>${esc(M.body.replace('{admin}', adminName))}</p>
        <p>${esc(M.reenrol)}</p>
        ${ctaBlock(brand, `${base}/account`, M.cta)}
        <p style="color: #6b7280; font-size: 14px;">${esc(M.notYou)}</p>
      </div>
    `,
  });
}

// --- Meeting requests (#668) ------------------------------------------------

export async function sendMeetingRequestEmail({
  requestId,
  fullName,
  requesterName,
  topic,
  proposedAt,
  link,
  orgId,
  timeZone,
  requesterTimeZone,
  userId,
  locale,
}: {
  requestId: string;
  fullName?: string | null;
  requesterName: string;
  topic: string;
  proposedAt: Date | null;
  link: string;
  orgId?: string | null;
  timeZone?: string | null;
  // The clock the requester proposed on. Worth naming here above all: the
  // mentor is being asked to agree to a time somebody else picked (#1210).
  requesterTimeZone?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.meetingRequest;
  const when = proposedAt ? formatInTimeZone(proposedAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(loc)) : null;
  await notifyEvent(userId, 'meeting_request.new', { from: requesterName }, {
    channels: ['email'],
    orgId: orgId ?? null,
    dedupeKey: `meeting-request:${requestId}`,
    email: {
      category: 'meeting-request',
      locale: loc,
      // Held by quiet hours past the proposed time, the question is moot.
      notAfter: proposedAt?.toISOString() ?? null,
      fromName: brand.name,
      subject: interpolate(M.subject, { topic }),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${brandHeader(brand, esc(M.heading))}
          ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
          <p>${mailHtml(M.body, { name: requesterName, topic }, ['name', 'topic'])}</p>
          ${when ? `<p><strong>${esc(M.proposed)}</strong> ${when}</p>` : ''}
          ${when && proposedAt ? organizerTimeLine(proposedAt, requesterTimeZone, timeZone, requesterName, loc) : ''}
          ${ctaBlock(brand, `${base}${link}`, esc(M.cta))}
          ${when ? timeZoneNote(timeZone, loc, base) : ''}
        </div>
      `,
    },
  });
}

export async function sendMeetingRequestDecisionEmail({
  requestId,
  attendeeEmail,
  fullName,
  topic,
  accepted,
  scheduledAt,
  meetLink,
  link,
  orgId,
  timeZone,
  userId,
  calendar,
  organizerName,
  locale,
}: {
  requestId: string;
  /** The recipient's own address, for the calendar file; the router resolves where the mail goes. */
  attendeeEmail: string;
  fullName?: string | null;
  topic: string;
  accepted: boolean;
  scheduledAt?: Date | null;
  meetLink?: string | null;
  link: string;
  orgId?: string | null;
  timeZone?: string | null;
  userId: string;
  // The booked meeting, as its invitation would carry it (#4281).
  calendar?: CalendarChange | null;
  organizerName?: string | null;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.meetingDecision;
  const when = scheduledAt ? formatInTimeZone(scheduledAt, timeZone, { dateStyle: 'full', timeStyle: 'short' }, dateLocale(loc)) : null;
  const ics = accepted && scheduledAt && calendar
    ? meetingIcsAttachment({
        ...calendar,
        product: await productNameForRecipient(orgId, userId),
        title: topic,
        start: scheduledAt,
        meetLink,
        attendeeEmail,
        attendeeName: fullName,
        organizerName,
      })
    : null;
  const mail = {
    category: 'meeting-request-decision',
    locale: loc,
    notAfter: accepted ? (scheduledAt?.toISOString() ?? null) : null,
    fromName: brand.name,
    ...(ics ? { attachments: [textAttachment(ics)] } : {}),
    subject: interpolate(accepted ? M.acceptedSubject : M.declinedSubject, { topic }),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(accepted ? M.acceptedHeading : M.declinedHeading))}
        ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
        ${accepted
          ? `<p>${mailHtml(M.acceptedBody, { topic }, ['topic'])}</p>
             ${when ? `<p><strong>${esc(M.when)}</strong> ${when}</p>` : ''}
             ${meetLink ? `<p><strong>${esc(M.link)}</strong> <a href="${meetLink}">${meetLink}</a></p>` : ''}`
          : `<p>${mailHtml(M.declinedBody, { topic }, ['topic'])}</p>`}
        ${ctaBlock(brand, `${base}${link}`, esc(M.cta))}
        ${when ? timeZoneNote(timeZone, loc, base) : ''}
      </div>
    `,
  };
  const opts = { channels: ['email'] as const, orgId: orgId ?? null, dedupeKey: `meeting-request-answer:${requestId}`, email: mail };
  if (accepted) await notifyEvent(userId, 'meeting_request.accepted', { topic }, opts);
  else await notifyEvent(userId, 'meeting_request.declined', {}, opts);
}

// --- Public profile contact form (#668) -------------------------------------
// An outside enquiry (e.g. a recruiter) is the most time-sensitive thing a
// profile owner can receive, and it was in-app only. Reply-To is set to the
// sender so the owner can answer straight from their inbox.

export async function sendPublicContactEmail({
  ownerName,
  fromName,
  fromEmail,
  message,
  orgId,
  userId,
  locale,
}: {
  ownerName?: string | null;
  fromName: string;
  fromEmail: string;
  message: string;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.publicContact;
  const mail = {
    category: 'public-contact',
    locale: loc,
    fromName: brand.name,
    replyTo: fromEmail,
    subject: interpolate(M.subject, { name: fromName }),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        ${ownerName ? `<p>${mailHtml(copy.greeting, { name: ownerName })}</p>` : ''}
        <p>${mailHtml(M.body, { name: fromName, email: fromEmail }, ['name'])}</p>
        <blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message).replace(/\n/g, '<br>')}</blockquote>
        <p style="color:#6b7280;font-size:14px;">${esc(M.reply)}</p>
      </div>
    `,
  };
  await notifyEvent(userId, 'public_contact.message', { name: fromName, email: fromEmail, preview: message.slice(0, 300) }, { channels: ['email'], orgId: orgId ?? null, email: mail });
}

// A new in-app bug / feedback report (#3132), to one admin of the reporter's
// org. Category 'support-report' (group inbound_requests); staff mail, so the
// outbound approval never holds it. The description is the reporter's own
// words — escaped, and shown to the same admins who can open the report.
export async function sendSupportReportEmail({
  to,
  userId,
  locale,
  orgId,
  reportId,
  type,
  path,
  reporterName,
  reporterEmail,
  rating,
  description,
  contactAllowed,
}: {
  to: string;
  userId: string;
  locale?: string | null;
  orgId: string;
  reportId: string;
  type: 'BUG' | 'FEEDBACK';
  path: string;
  reporterName: string;
  reporterEmail: string;
  rating: number | null;
  description: string;
  contactAllowed: boolean;
}) {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const M = D.supportReportEmail;
  const link = `${await appUrlFor(orgId)}/admin/support/reports/${reportId}`;
  const kind = type === 'BUG' ? M.typeBug : M.typeFeedback;
  return await sendEmail({
    to,
    userId,
    orgId,
    category: 'support-report',
    locale: resolved,
    fromName: brand.name,
    dedupeKey: `support-report:${reportId}:${userId}`,
    subject: M.subjectNew.replace('{type}', kind).replace('{path}', path || '/'),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.headingNew))}
        <p>${esc(M.from.replace('{name}', reporterName).replace('{email}', reporterEmail))}</p>
        <p>${esc(M.page)}: <code>${esc(path || '/')}</code>${rating ? ` · ${esc(M.rating)}: ${rating}/5` : ''}</p>
        <blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(description.slice(0, 2000)).replace(/\n/g, '<br>')}</blockquote>
        <p style="color:#6b7280;font-size:14px;">${esc(contactAllowed ? M.contactYes : M.contactNo)}</p>
        ${ctaBlock(brand, link, esc(M.open))}
      </div>
    `,
  });
}

// The reporter is told that their report moved (#3132) — only when an admin
// ticks "tell the reporter" AND the reporter allowed contact; the route checks
// both. Category 'support-report-update' (group direct_messages: a human on
// the support team chose to write); under outbound approval it waits like the
// e-mail copy of any other message to a lead.
export async function sendSupportReportUpdateEmail({
  to,
  userId,
  locale,
  orgId,
  status,
  note,
}: {
  to: string;
  userId: string;
  locale?: string | null;
  orgId: string;
  /** A SupportReportStatus key; labelled in the RECIPIENT's language. */
  status: string;
  note?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const resolved = resolveLocale(locale);
  const D = await emailDictionary(resolved, orgId);
  const M = D.supportReportEmail;
  const statusLabel = (D.adminReports as Record<string, string>)[`status${status}`] ?? status;
  return await sendEmail({
    to,
    userId,
    orgId,
    category: 'support-report-update',
    locale: resolved,
    fromName: brand.name,
    subject: M.subjectUpdate,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.headingUpdate))}
        <p>${esc(M.statusLine.replace('{status}', statusLabel))}</p>
        ${note ? `<p><strong>${esc(M.noteLabel)}</strong></p><blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(note).replace(/\n/g, '<br>')}</blockquote>` : ''}
        <p style="color:#6b7280;font-size:14px;">${esc(M.thanks)}</p>
      </div>
    `,
  });
}

// A company enquiry from the public /for-companies page, mailed to every admin.
// Reply-To is the company's address, so answering is one click — this is the
// most time-sensitive thing the public site produces.
export async function sendCompanyInquiryEmail({
  to,
  adminName,
  companyName,
  contactName,
  fromEmail,
  phone,
  openRoles,
  marketplaces,
  message,
  locale,
  orgId,
  userId,
}: {
  to: string;
  adminName?: string | null;
  companyName: string;
  contactName: string;
  fromEmail: string;
  phone?: string | null;
  openRoles?: string | null;
  // The MARKETING demo form's "marketplaces you sell on" (#2569).
  marketplaces?: string | null;
  message?: string | null;
  locale?: string | null;
  orgId?: string | null;
  userId?: string | null;
}) {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).companyInquiryEmail;
  await sendEmail({
    to,
    userId,
    category: 'company-inquiry',
    locale,
    fromName: brand.name,
    replyTo: fromEmail,
    subject: `${M.subject}: ${companyName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.heading)}
        ${adminName ? `<p>${esc(M.greeting.replace('{name}', adminName))}</p>` : ''}
        <p><strong>${esc(companyName)}</strong> — ${esc(contactName)} (${esc(fromEmail)})</p>
        ${phone ? `<p>${esc(M.phone)}: ${esc(phone)}</p>` : ''}
        ${openRoles ? `<p>${esc(M.openRoles)}: ${esc(openRoles)}</p>` : ''}
        ${marketplaces ? `<p>${esc(M.marketplaces)}: ${esc(marketplaces)}</p>` : ''}
        ${message ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message).replace(/\n/g, '<br>')}</blockquote>` : ''}
        <p style="color:#6b7280;font-size:14px;">${esc(M.replyHint)}</p>
      </div>
    `,
  });
}

// The double opt-in confirmation for the demo form's product-news box (#2577).
//
// Transactional, and it must stay that way: the mail the person asked for when
// they ticked the box, carrying exactly one question. It advertises nothing —
// an advertising sentence here would itself be the unsolicited advertising
// e-mail the double opt-in exists to prevent (BGH I ZR 164/09). Category
// `consent` (essential): the recipient is not a User, so there is no preference
// to read, and the opt-out link in the body is the way out.
export async function sendContactPermissionConfirmationEmail({
  to,
  contactName,
  companyName,
  confirmUrl,
  optOutUrl,
  locale,
  orgId,
}: {
  to: string;
  contactName: string;
  companyName: string;
  confirmUrl: string;
  optOutUrl: string;
  locale?: string | null;
  orgId?: string | null;
}): Promise<EmailDeliveryResult> {
  const brand = await emailBrand(orgId);
  const M = getDictionary(resolveLocale(locale)).contactPermissionEmail;
  return await sendEmail({
    to,
    // The org the enquiry was sent to (#3771): without it the outbound rule
    // read this mail as owned by no org, and a MARKETING org that blocks lead
    // mail would still have sent it.
    orgId,
    category: 'consent',
    locale,
    fromName: brand.name,
    subject: M.subject.replace('{brand}', brand.name),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, M.heading)}
        <p>${esc(M.greeting.replace('{name}', contactName))}</p>
        <p>${esc(M.body.replace('{brand}', brand.name).replace('{company}', companyName))}</p>
        ${ctaBlock(brand, esc(confirmUrl), esc(M.confirm))}
        <p style="color:#6b7280;font-size:14px;">${esc(M.ignore)}</p>
        <p style="color:#6b7280;font-size:14px;"><a href="${esc(optOutUrl)}" style="color:#6b7280;">${esc(M.optOut)}</a></p>
      </div>
    `,
  });
}

// --- Project join requests (#51) --------------------------------------------

export async function sendProjectJoinRequestEmail({
  fullName,
  projectId,
  projectName,
  requesterName,
  message,
  orgId,
  userId,
  locale,
}: {
  fullName?: string | null;
  projectId: string;
  projectName: string;
  requesterName: string;
  message?: string | null;
  orgId?: string | null;
  userId: string;
  locale?: string | null;
}) {
  const brand = await emailBrand(orgId);
  // WORLDS (#2590): the CTA opens the product the RECIPIENT'S account lives in.
  const base = await appUrlForRecipient(orgId, userId);
  const loc = await assignedEmailLocale(locale, userId);
  const copy = (await emailDictionary(loc, orgId)).personMail;
  const M = copy.joinRequest;
  const mail = {
    category: 'project-join-request',
    locale: loc,
    fromName: brand.name,
    subject: interpolate(M.subject, { name: requesterName, project: projectName }),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        ${brandHeader(brand, esc(M.heading))}
        ${fullName ? `<p>${mailHtml(copy.greeting, { name: fullName })}</p>` : ''}
        <p>${mailHtml(M.body, { name: requesterName, project: projectName }, ['name', 'project'])}</p>
        ${message ? `<blockquote style="border-left:3px solid #ccc;padding-left:12px;color:#444;">${esc(message).replace(/\n/g, '<br>')}</blockquote>` : ''}
        ${ctaBlock(brand, `${base}/projects/${projectId}`, esc(M.cta))}
      </div>
    `,
  };
  // The router asks the reader's preferences (group inbound_requests). No dedupe
  // key: a declined request may be made again, and that is a new request.
  await notifyEvent(userId, 'project.joinRequested', { from: requesterName, project: projectName }, { channels: ['email'], orgId: orgId ?? null, email: mail });
}

export async function checkMentorInteractionReminders() {
  return withSettingsCache(checkMentorInteractionRemindersInner);
}

async function checkMentorInteractionRemindersInner() {
  // `reminderDays` is each relation's OWN org's (#2628) and, inside it, its own
  // programme's (#1621): this job sweeps every tenant with none bound, and an
  // unqualified read is the global row — not the number any tenant admin set.
  // Resolved per relation, inside the loop; the bound settings cache makes that
  // one query per distinct (org, programme), not one per relation.
  const staleCutoffFor = async (orgId: string | null, programId: string | null) => {
    const days = parseInt(
      await resolveSettingRaw('reminderDays', { orgId: await settingsOrgOfRow(orgId), programId }),
      10,
    ) || 14;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    return cutoff;
  };

  const allActive = await prisma.mentorshipRelation.findMany({
    // Not a paused pair (#1772): nobody is expected to log anything during a pause.
    where: activeRelationWhere(),
    include: {
      mentor: true,
      mentee: true,
    },
  });
  // Mentorship work only (#2580 review): a vertical without the `mentorship`
  // module — a MARKETING sales book — gets neither this mail nor the bell, the
  // same line the sales attention queue draws by leaving `inactive` out.
  const capabilitiesOf = capabilitiesMemo();
  const activeRelations: typeof allActive = [];
  for (const relation of allActive) {
    if (interactionReminderApplies(await capabilitiesOf(relation.orgId))) activeRelations.push(relation);
  }

  // "Contact" is not "a row in InteractionLog": a mentor who is mid-thread with
  // a mentee in the app's messaging has been in touch, and nagging them to log
  // it is how this reminder taught mentors to ignore it. Same rule and same
  // implementation as the in-app attention queue (lib/lastContact.ts).
  const lastContacts = await getLastContacts(
    activeRelations.map((relation) => ({ id: relation.id, menteeId: relation.menteeId })),
  );

  const remindersToSend: typeof activeRelations = [];

  // People who signed up, got their first message and were never heard from
  // again would otherwise be reminded about daily, forever. The mentor already
  // did their part there, so they are dropped from this nudge exactly as they
  // are dropped from the in-app attention queue (see lib/dormantFirstContact.ts).
  const dormant = await findDormantFirstContacts(
    activeRelations.map((relation) => ({
      id: relation.id,
      orgId: relation.orgId,
      menteeId: relation.menteeId,
      pipelineStatus: relation.pipelineStatus,
      stageDeadline: relation.stageDeadline,
    })),
  );

  for (const relation of activeRelations) {
    if (dormant.has(relation.id)) continue;
    const lastContact = lastContacts.get(relation.id);
    const stale = !lastContact || lastContact.at < (await staleCutoffFor(relation.orgId, relation.cohortId));
    if (stale) {
      remindersToSend.push(relation);
      // In-app notification once per staleness episode (#573): only when we
      // haven't already flagged this stretch of inactivity. In-app bell items
      // are always created (consistent with deadline/retention notifications);
      // email opt-out is handled separately below.
      if (!relation.stalenessReminderSentAt) {
        await notify(
          relation.mentorId,
          'stale_mentee.noContact',
          { menteeName: relation.mentee.fullName },
          `/mentor/mentees/${relation.id}`
        );
        await prisma.mentorshipRelation.update({
          where: { id: relation.id },
          data: { stalenessReminderSentAt: new Date() },
        });
      }
    } else if (relation.stalenessReminderSentAt) {
      // Mentee is active again — clear the flag so a future staleness episode
      // re-notifies the mentor.
      await prisma.mentorshipRelation.update({
        where: { id: relation.id },
        data: { stalenessReminderSentAt: null },
      });
    }
  }

  // One email per MENTOR, not per relation. This job runs daily, so a mentor
  // with 7 stale mentees used to get 7 separate mails every single day — and
  // unlike every other scheduled job it never consulted the recipient's
  // preferences, so there was no way to turn them off. Grouped + opt-out aware
  // ('deadlines', the same category as the stage-deadline nudge): one summary
  // listing each mentee and how long it has been.
  const byMentor = new Map<string, typeof remindersToSend>();
  for (const relation of remindersToSend) {
    const list = byMentor.get(relation.mentorId) ?? [];
    list.push(relation);
    byMentor.set(relation.mentorId, list);
  }

  // WORLDS (#2590): this job sweeps EVERY tenant with no session, and its
  // recipients are mentors of different products. The dashboard link is resolved
  // per MENTOR from that mentor's own organization (one batched read up front,
  // before anything is stamped) — never once for the run.
  const origins = createOriginBook();
  await origins.prefetch([...byMentor.values()].map((relations) => relations[0].mentor.orgId));

  const dictionaryOf = emailDictionaryMemo();
  let emailed = 0;
  for (const relations of byMentor.values()) {
    const mentor = relations[0].mentor;
    if (!mentor.email || !emailAllowed(mentor, 'deadlines') || !emailGroupAllowedForCategory(mentor, 'interaction-reminder')) continue;
    const base = await origins.urlFor(mentor.orgId);
    const loc = resolveLocale(mentor.preferredLanguage);
    const copy = (await dictionaryOf(loc, mentor.orgId)).mentorshipMail;
    const M = copy.interactionReminder;

    const rows = relations
      .map((relation) => {
        const lastDate = lastContacts.get(relation.id)?.at;
        const daysSince = lastDate
          ? Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24))
          : null;
        const since = daysSince !== null
          ? daysSince === 1 ? M.sinceOne : interpolate(M.sinceMany, { n: String(daysSince) })
          : M.never;
        return `<li style="margin-bottom:6px;"><strong>${esc(relation.mentee.fullName)}</strong> — ${esc(since)}</li>`;
      })
      .join('');

    try {
      await sendEmail({
        category: 'interaction-reminder',
        locale: loc,
        userId: mentor.id,
        to: mentor.email,
        subject: relations.length === 1
          ? interpolate(M.subjectOne, { name: relations[0].mentee.fullName })
          : interpolate(M.subjectMany, { n: String(relations.length) }),
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #2563eb;">${esc(M.heading)}</h2>
            <p>${mailHtml(copy.greeting, { name: mentor.fullName })}</p>
            <p>${esc(M.intro)}</p>
            <ul style="padding-left:18px;">${rows}</ul>
            <p>${esc(M.outro)}</p>
            ${ctaBlock({ accent: '#2563eb' }, `${base}/mentor`, esc(M.cta))}
          </div>
        `,
      });
      emailed++;
    } catch (e) {
      logger.error('checkMentorInteractionReminders email failed', { mentorId: relations[0].mentorId, error: e });
    }
  }

  return {
    checked: activeRelations.length,
    reminded: remindersToSend.length,
    emailed,
  };
}

// The stage-SLA escalation ladder (#1722). Every relation past its stage
// deadline has ONE open SlaBreach for that deadline; this sweep opens it
// (level 1: the mentor is told — the reminder this job always sent, still once
// per deadline), climbs it (level 2: the org's administrators, once the stage's
// `escalateAfterDays` have passed without a move, unless acknowledged or
// snoozed) and closes the ones that no longer stand. The rule is
// src/lib/slaLadderRule.ts; the table's only writer is src/lib/slaBreach.ts.
// A stage move closes its breach on the spot (stageChangeEffects.ts) — this
// sweep is the backstop for everything else that ends one.
//
// THE FIRST RUN AFTER THE DEPLOY sends nothing it already sent: a breach that
// opens on a relation whose `deadlineReminderSentAt` is set adopts level 1
// silently (`mentorAlreadyTold`). Every write of a new deadline clears that
// stamp, so it can only mean "this deadline was reminded about". The stamp is
// still written when level 1 is sent, so it keeps meaning that.
//
// Both channels of both rungs go through the same 'deadlines' gate: the bell
// through notifyEvent() (category 'deadlines'), the mail inline through
// sendEmail() under 'stage-deadline' after the same preference checks —
// the router's e-mail channel only enqueues a job no worker consumes yet
// (see src/lib/securityNotices.ts, which made the same call).
//
// PER RELATION HERE IS CORRECT, and that is a decision rather than an oversight
// (#2287 asked for it to be settled rather than left ambiguous). The cap the
// dormant and weekly-report sweeps had to fix was "one HUMAN, N identical
// messages": a mentee with two ACTIVE mentorships received the same mail twice.
// This sweep's recipient is the MENTOR (or an admin), and each message is about
// a different mentee — same person, different content, no duplicate.
// Collapsing them would drop a deadline on the floor. If volume ever needs
// fixing it is a digest, not a per-person cap.
export async function checkStageDeadlineReminders() {
  const now = new Date();
  // Whether a deadline is still actionable is the ONE stage-clock rule every
  // surface reads (`isStageOverdue`, src/lib/stageClock.ts, #1724), fed the
  // tenant's own stages (#1884) and the re-engagement pool as `paused`.
  // Stages and escalation settings are resolved once per org per run; the job
  // has no session, so the relation's own orgId decides.
  const stagesByOrg = new Map<string, Promise<ResolvedStage[]>>();
  const stagesOf = (orgId: string | null) => {
    const key = orgId ?? '';
    let hit = stagesByOrg.get(key);
    if (!hit) {
      hit = resolvePipelineStages(orgId);
      stagesByOrg.set(key, hit);
    }
    return hit;
  };
  // Per relation SCOPE, not per org (#3204): a cohort or mentor override may
  // carry its own rung (or inherit the org's) — memoised per scope per run.
  const escalationsByScope = new Map<string, Promise<Map<string, number>>>();
  const escalationsOf = (rel: { orgId: string | null; cohortId: string | null; mentorId: string }) => {
    const key = `${rel.orgId ?? ''}|${rel.cohortId ?? ''}|${rel.mentorId}`;
    let hit = escalationsByScope.get(key);
    if (!hit) {
      hit = resolveStageEscalations({ orgId: rel.orgId, cohortId: rel.cohortId, mentorId: rel.mentorId });
      escalationsByScope.set(key, hit);
    }
    return hit;
  };
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();
  // One business-day rule per programme for the tick (#1638).
  const dayRules = new Map<string, ReturnType<typeof resolveSlaDayRule>>();
  const dayRuleOf = (rel: { orgId: string | null; cohortId: string | null }) => {
    const key = `${rel.orgId ?? ''}|${rel.cohortId ?? ''}`;
    let hit = dayRules.get(key);
    if (!hit) {
      hit = resolveSlaDayRule({ orgId: rel.orgId, cohortId: rel.cohortId });
      dayRules.set(key, hit);
    }
    return hit;
  };

  const candidates = await prisma.mentorshipRelation.findMany({
    // Not a paused pair (#1772): its clock is frozen (stageClockPatch), this is the second guard.
    where: { ...activeRelationWhere(), stageDeadline: { lt: now } },
    include: {
      mentor: {
        select: {
          id: true,
          email: true,
          fullName: true,
          emailNotifications: true,
          notificationPrefs: true,
          preferredLanguage: true,
        },
      },
      mentee: { select: { id: true, fullName: true, reEngageAt: true } },
      slaBreaches: {
        where: { resolvedAt: null },
        select: { id: true, dueAt: true, level: true, acknowledgedAt: true, snoozedUntil: true },
      },
    },
  });

  let reminded = 0;
  let adopted = 0;
  let escalated = 0;
  // The breaches that still stand after this pass; every other open one closes.
  const standing = new Set<string>();

  for (const rel of candidates) {
    const overdue = isStageOverdue(
      { stageDeadline: rel.stageDeadline, pipelineStatus: rel.pipelineStatus, paused: rel.mentee.reEngageAt != null },
      await stagesOf(rel.orgId),
      now.getTime()
    );
    if (!overdue || !rel.stageDeadline) continue;
    const dueAt = rel.stageDeadline;

    // The open breach for THIS deadline. One for an older deadline (moved by
    // hand without a stage move) is not standing and closes below.
    let breach = rel.slaBreaches.find((b) => b.dueAt.getTime() === dueAt.getTime()) ?? null;
    if (!breach) {
      const opened = await openBreach({ orgId: rel.orgId, relationId: rel.id, stageKey: rel.pipelineStatus, dueAt, now });
      if (opened) {
        if (mentorAlreadyTold(rel.deadlineReminderSentAt)) {
          adopted++;
        } else {
          // A MARKETING rep's record is /sales/leads/<id> (#2580); notificationLink
          // keeps /mentor/mentees/<id> for everyone else.
          await notifyEvent(
            rel.mentor,
            'deadline.stagePassed',
            { menteeName: rel.mentee.fullName, relationId: rel.id },
            { channels: ['inApp'], orgId: rel.orgId, dedupeKey: `sla-breach:${opened.id}:1` }
          );
          if (emailAllowed(rel.mentor, 'deadlines') && emailGroupAllowedForCategory(rel.mentor, 'stage-deadline')) {
            const preferredLanguage = rel.mentor.preferredLanguage ?? undefined;
            const locale = isLocale(preferredLanguage) ? preferredLanguage : defaultLocale;
            const emailText = (await dictionaryOf(locale, rel.orgId)).notifications.deadlineEmail;
            const subject = emailText.subject.replace('{mentee}', rel.mentee.fullName);
            const greeting = emailText.greeting.replace('{mentor}', rel.mentor.fullName);
            const body = emailText.body.replace('{mentee}', `<strong>${rel.mentee.fullName}</strong>`);
            // Say which day mode produced the date, so a mentor questioning it can see why (#1638).
            const dayNote = (await dayRuleOf(rel)).mode === 'business' ? `<p style="color:#6b7280;font-size:13px;">${esc(emailText.businessDays)}</p>` : '';
            // Through the router (#1711), the same event and key as the bell above:
            // the mail is the copy built here, sent as-is, once per breach rung.
            await brandOf(rel.orgId).then((brand) => notifyEvent(
              rel.mentor,
              'deadline.stagePassed',
              { menteeName: rel.mentee.fullName, relationId: rel.id },
              {
                channels: ['email'],
                // The record's org — the same one that picks the bell's link above.
                orgId: rel.orgId,
                dedupeKey: `sla-breach:${opened.id}:1`,
                email: {
                  category: 'stage-deadline',
                  locale: rel.mentor.preferredLanguage,
                  subject,
                  html: `${worldHeading(brand, esc(subject), '')}<p>${greeting}</p><p>${body}</p>${dayNote}`,
                },
              },
            )).catch((error) => {
              logger.error('checkStageDeadlineReminders email failed', { relationId: rel.id, mentorId: rel.mentorId, error });
            });
          }
          await prisma.mentorshipRelation.update({ where: { id: rel.id }, data: { deadlineReminderSentAt: now } });
          reminded++;
        }
        breach = { id: opened.id, dueAt, level: SLA_LEVEL_MENTOR, acknowledgedAt: null, snoozedUntil: null };
      } else {
        // Another tick opened it between our read and our insert; it is
        // standing, and that tick owns its first rung.
        const existing = await prisma.slaBreach.findFirst({
          where: { relationId: rel.id, dueAt, resolvedAt: null },
          select: { id: true, dueAt: true, level: true, acknowledgedAt: true, snoozedUntil: true },
        });
        if (!existing) continue;
        breach = existing;
      }
    }
    standing.add(breach.id);

    const escalateAfterDays = (await escalationsOf(rel)).get(rel.pipelineStatus);
    if (!escalationDue(breach, escalateAfterDays, now)) continue;
    if (!(await claimEscalation(breach.id, breach.level, now))) continue;
    escalated++;
    const days = daysOverdue(dueAt, now);
    const admins = await escalationRecipients(rel.orgId, rel);
    await notifyEvent(
      admins,
      'deadline.slaEscalated',
      { menteeName: rel.mentee.fullName, mentorName: rel.mentor.fullName, days: String(days), relationId: rel.id, menteeId: rel.menteeId },
      { channels: ['inApp'], orgId: rel.orgId, dedupeKey: `sla-breach:${breach.id}:${breach.level + 1}` }
    );
    for (const admin of admins) {
      if (!emailAllowed(admin, 'deadlines') || !emailGroupAllowedForCategory(admin, 'stage-deadline')) continue;
      const preferredLanguage = admin.preferredLanguage ?? undefined;
      const locale = isLocale(preferredLanguage) ? preferredLanguage : defaultLocale;
      const emailText = (await dictionaryOf(locale, rel.orgId)).notifications.slaEscalationEmail;
      const subject = emailText.subject.replace('{mentee}', rel.mentee.fullName).replace('{days}', String(days));
      const greeting = emailText.greeting.replace('{admin}', esc(admin.fullName));
      const body = emailText.body
        .replace('{mentee}', `<strong>${esc(rel.mentee.fullName)}</strong>`)
        .replace('{mentor}', esc(rel.mentor.fullName))
        .replace('{days}', String(days));
      // Through the router (#1711), the same event and key as the bell above.
      await brandOf(rel.orgId).then((brand) => notifyEvent(
        admin,
        'deadline.slaEscalated',
        { menteeName: rel.mentee.fullName, mentorName: rel.mentor.fullName, days: String(days), relationId: rel.id, menteeId: rel.menteeId },
        {
          channels: ['email'],
          orgId: rel.orgId,
          dedupeKey: `sla-breach:${breach.id}:${breach.level + 1}`,
          email: {
            category: 'stage-deadline',
            locale: admin.preferredLanguage,
            subject,
            html: `${worldHeading(brand, esc(subject), '')}<p>${greeting}</p><p>${body}</p>`,
          },
        },
      )).catch((error) => {
        logger.error('SLA escalation email failed', { relationId: rel.id, adminId: admin.id, error });
      });
    }
  }

  // Close every open breach that did not stand this pass: the deadline was
  // cleared or moved, the relation left ACTIVE, its stage stopped the clock,
  // or the mentee went into the pool.
  const open = await prisma.slaBreach.findMany({ where: { resolvedAt: null }, select: { id: true } });
  const resolved = await resolveBreaches({ ids: open.filter((b) => !standing.has(b.id)).map((b) => b.id) }, now);

  // The owner's own follow-up dates (#2563) ride on this same job: the issue
  // asked for no second timer and no new notification category, and "a record
  // needs you on a date" is exactly what the 'deadlines' / 'stage-deadline'
  // pair already means (the trial ladder made the same call, #2412).
  const nextActions = await checkNextActionReminders(now);

  return { reminded, adopted, escalated, resolved, nextActions };
}

// Remind each owner once on the day of the next action they wrote on a record
// (#2563). The rule — calendar day in UTC, on-or-before today, caught up after
// a missed tick, re-armed only by moving the date — is lib/nextActionRule.ts.
//
// CLAIM FIRST, THEN SEND. The guard is a conditional `updateMany` on the exact
// date that was read (`nextActionAt` unchanged AND `nextActionRemindedAt`
// still null), the shape `checkStageDeadlineReminders` above lacks and the
// trial sweep's claim rows have: two overlapping ticks cannot both win, and an
// owner who moved the date between the read and the claim gets the NEW date's
// reminder on its own day rather than a stale one now. A failed mail after a
// won claim is not retried — the same trade the other sweeps make; the bell
// row is written first and the record reaches the attention queue the next
// day regardless, so the follow-up is not lost in silence.
//
// A failed BELL write is different: nothing reached the owner at all, so the
// claim is released (conditionally, on the exact stamp this tick wrote) and
// the next tick tries again, mail included. Every record runs in its own
// try/catch — one bad row must not skip the rest of the tick, nor reject the
// all-jobs `/api/cron` batch this sweep rides inside.
export async function checkNextActionReminders(now = new Date()) {
  const due = await prisma.mentorshipRelation.findMany({
    where: {
      // Not a paused pair (#1772): the follow-up waits for the resume like everything else.
      ...activeRelationWhere(),
      nextActionAt: { lt: nextActionDueBefore(now) },
      nextActionRemindedAt: null,
    },
    select: {
      id: true,
      orgId: true,
      menteeId: true,
      nextActionAt: true,
      nextActionNote: true,
      nextActionRemindedAt: true,
      company: { select: { name: true } },
      mentee: { select: { fullName: true } },
      mentor: {
        select: {
          id: true,
          role: true,
          orgId: true,
          email: true,
          fullName: true,
          emailNotifications: true,
          notificationPrefs: true,
          preferredLanguage: true,
        },
      },
    },
  });

  // WORLDS (#2590): the owner's own organization decides which product the
  // reminder's link opens. Read for the whole batch BEFORE the first claim below,
  // so a failure here costs nothing (no record has been marked reminded yet) and
  // the next tick simply tries again.
  const origins = createOriginBook();
  await origins.prefetch(due.map((rel) => rel.mentor.orgId));

  let reminded = 0;
  let failures = 0;
  const capabilitiesOf = capabilitiesMemo();
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();
  for (const rel of due) {
    if (!isNextActionReminderDue(rel, now)) continue;
    const claim = await prisma.mentorshipRelation.updateMany({
      where: { id: rel.id, nextActionAt: rel.nextActionAt, nextActionRemindedAt: null },
      data: { nextActionRemindedAt: now },
    });
    // Another tick won, or the owner changed the date in between. Quiet: one
    // of the contenders is supposed to lose.
    if (claim.count === 0) continue;
    const owner = rel.mentor;
    // What the bell and the mail call this record: the account for a funnel
    // record with a company, else the person — the trial sweep's fallback.
    const name = rel.company?.name ?? rel.mentee.fullName;
    const link = notificationLink(
      owner.role as NotificationRole,
      'relation',
      { relationId: rel.id, menteeId: rel.menteeId },
      { capabilities: await capabilitiesOf(rel.orgId) },
    );
    try {
      if (notificationCategoryAllowed(owner, 'deadlines')) {
        await notify(owner.id, 'deadline.nextActionDue', { name }, link);
      }
    } catch (error) {
      failures += 1;
      logger.error('Next action reminder bell failed', { relationId: rel.id, userId: owner.id, error: String(error) });
      // Give the reminder back so the next tick retries it. Conditional on our
      // own stamp: an owner who moved the date meanwhile already re-armed it.
      await prisma.mentorshipRelation
        .updateMany({
          where: { id: rel.id, nextActionAt: rel.nextActionAt, nextActionRemindedAt: now },
          data: { nextActionRemindedAt: null },
        })
        .catch((releaseError) => {
          logger.error('Next action reminder claim release failed', { relationId: rel.id, error: String(releaseError) });
        });
      continue;
    }
    reminded += 1;

    if (emailAllowed(owner, 'deadlines') && emailGroupAllowedForCategory(owner, 'stage-deadline')) {
      try {
        const locale = isLocale(owner.preferredLanguage ?? undefined) ? (owner.preferredLanguage as Locale) : defaultLocale;
        const text = (await dictionaryOf(locale, rel.orgId)).notifications.nextActionEmail;
        const noteHtml = rel.nextActionNote
          ? `<p><strong>${esc(text.noteLabel)}</strong> ${esc(rel.nextActionNote)}</p>`
          : '';
        const base = await origins.urlFor(owner.orgId);
        const brand = await brandOf(owner.orgId);
        const subject = text.subject.replace('{name}', name);
        // Through the router (#1711): the copy built here, sent as-is.
        await notifyEvent(owner.id, 'deadline.nextActionDue', { name, relationId: rel.id, menteeId: rel.menteeId }, {
          channels: ['email'],
          orgId: owner.orgId,
          email: {
            category: 'stage-deadline',
            locale: owner.preferredLanguage,
            subject,
            html: `${worldHeading(brand, esc(subject), '')}<p>${esc(text.greeting.replace('{owner}', owner.fullName))}</p><p>${esc(text.body.replace('{name}', name))}</p>${noteHtml}${
              brand.vertical === DEFAULT_VERTICAL
                ? `<p><a href="${base}${link}">${esc(text.cta)}</a></p>`
                : ctaBlock(brand, `${base}${link}`, esc(text.cta))
            }`,
          },
        });
      } catch (error) {
        failures += 1;
        logger.error('Next action reminder email failed', { relationId: rel.id, userId: owner.id, error: String(error) });
      }
    }
  }

  return { checked: due.length, reminded, failures };
}

// Friday reminder for the current UTC week. The unique relation/week claim is
// created before either channel is sent, so overlapping cron runs cannot send
// the same reminder twice.
//
// `relationIds` narrows the run to a coordinator's chase-up selection
// (/admin/weekly-reports, #1918). It narrows only: the eligibility rules and the
// per-week claim below are the same ones, so a chase-up after Friday's run —
// or a second click — sends nothing new for that week.
export async function sendWeeklyReportReminders(now = new Date(), options: { relationIds?: string[] } = {}) {
  const weekStart = utcWeekStart(now);
  if (options.relationIds && options.relationIds.length === 0) return { checked: 0, reminded: 0, emailed: 0, remindedRelationIds: [] as string[] };
  const relations = await prisma.mentorshipRelation.findMany({
    where: {
      ...(options.relationIds ? { id: { in: options.relationIds } } : {}),
      // Not a paused pair (#1772): reports are still accepted, just never chased during a pause.
      ...activeRelationWhere(), pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450', mentee: { isActive: true, ...notBenched() },
      weeklyReports: { none: { weekStart, status: { in: [...SUBMITTED_WEEKLY_REPORT_STATUSES] } } },
    },
    select: {
      id: true, orgId: true,
      mentee: { select: { id: true, orgId: true, fullName: true, email: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true } },
    },
  });
  if (relations.length === 0) return { checked: 0, reminded: 0, emailed: 0, remindedRelationIds: [] as string[] };

  // ONE reminder per PERSON per week (#2287), not per relation. The eligibility
  // query returns a row per ACTIVE relation, so a mentee holding two of them
  // used to get two identical mails and two identical bell items every Friday,
  // indefinitely — the same defect as the dormant budget below, without the
  // "we will not write again" promise attached to it.
  //
  // The collapse happens BEFORE the claim, by picking one relation per mentee,
  // and the pick is deterministic (lowest id): two overlapping ticks then
  // choose the SAME relation, so the existing @@unique([relationId, weekStart])
  // settles the race atomically. Deduplicating after the claim would need a
  // unique on the person, which this change deliberately does not add yet (see
  // the schema comment on WeeklyReportReminder.recipientId).
  const byMentee = new Map<string, (typeof relations)[number]>();
  for (const relation of [...relations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (!byMentee.has(relation.mentee.id)) byMentee.set(relation.mentee.id, relation);
  }
  const candidates = [...byMentee.values()];

  // Someone already reminded this week through a DIFFERENT relation — one that
  // has since been completed, or simply a run that picked differently — must
  // not be reminded again. The relation-keyed unique cannot see that; the
  // recipient column is what makes the question answerable at all.
  const alreadyReminded = new Set(
    (
      await prisma.weeklyReportReminder.findMany({
        where: { weekStart, recipientId: { in: candidates.map((relation) => relation.mentee.id) } },
        select: { recipientId: true },
      })
    )
      .map((row) => row.recipientId)
      .filter((id): id is string => !!id)
  );

  const toRemind = candidates.filter((relation) => !alreadyReminded.has(relation.mentee.id));
  // WORLDS (#2590): each mentee's portal link is resolved from THAT mentee's own
  // organization (a Friday run reminds people of every tenant). Read before the
  // claims below, so a failed read leaves nobody claimed-but-unmailed.
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();
  await origins.prefetch(toRemind.map((relation) => relation.mentee.orgId));
  const claims = toRemind.map((relation) => ({ id: randomUUID(), relationId: relation.id, recipientId: relation.mentee.id, weekStart }));
  if (claims.length > 0) await prisma.weeklyReportReminder.createMany({ data: claims, skipDuplicates: true });
  const claimedIds = new Set((await prisma.weeklyReportReminder.findMany({ where: { id: { in: claims.map((claim) => claim.id) } }, select: { relationId: true } })).map((claim) => claim.relationId));
  let reminded = 0;
  let emailed = 0;
  const remindedRelationIds: string[] = [];
  for (const relation of toRemind) {
    if (!claimedIds.has(relation.id)) continue;
    remindedRelationIds.push(relation.id);
    const preferredLanguage = relation.mentee.preferredLanguage ?? undefined;
    const locale = isLocale(preferredLanguage) ? preferredLanguage : defaultLocale;
    const copy = (await dictionaryOf(locale, relation.mentee.orgId)).weeklyReports;
    const formattedWeek = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(weekStart);
    reminded++;
    // One router call for both channels (#1711): the bell row and the mail are
    // the same event, so the category switch, the e-mail group, the channel
    // matrix and quiet hours are judged once, in the router, instead of by two
    // hand-written conjuncts here. The week's claim above stays the idempotency
    // guard; the router's key only keeps a retried tick from writing twice.
    const brand = await emailBrand(relation.orgId);
    const base = await origins.urlFor(relation.mentee.orgId);
    const told = await notifyEvent(relation.mentee.id, 'weekly_report_reminder.due', {}, {
      orgId: relation.mentee.orgId ?? relation.orgId ?? null,
      dedupeKey: `weekly-report:${utcDayKey(weekStart)}`,
      email: {
        category: 'weekly-report',
        fromName: brand.name,
        locale: relation.mentee.preferredLanguage,
        subject: copy.reminderSubject,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">${brandHeader(brand, copy.reminderHeading)}<p>${copy.reminderGreeting.replace('{name}', esc(relation.mentee.fullName))}</p><p>${copy.reminderBody.replace('{date}', formattedWeek)}</p>${ctaBlock(brand, `${base}${PORTAL_LINKS.weeklyReports}`, copy.reminderCta)}</div>`,
      },
    });
    // The mail leaves through the router's e-mail job; `queued` is the mail.
    emailed += told.queued;
  }
  return { checked: relations.length, reminded, emailed, remindedRelationIds };
}

/**
 * "Are you still interested?" — the check-in for dormant first contacts (#1508).
 *
 * A lot of people register, get one message and are never heard from again.
 * lib/dormantFirstContact.ts drops them from the mentor's queue precisely so
 * nobody keeps chasing them by hand; this is the other half of that bargain —
 * the system asks them itself, twice, and then stops. Twice is the whole
 * budget: a third mail to somebody who has ignored two is not persistence, it
 * is what gets a sending domain marked as spam, and the cost of that is borne
 * by every meeting invitation and password reset the product sends.
 *
 * The cadence is day 14 and day 45. The first is anchored on `dormantSince`,
 * which the sweep only stamps once the outreach is already DORMANT_GRACE_DAYS
 * (14) old — so being flagged IS being due, and the job never has to re-derive
 * when the mentor last reached out. (It must not: an outreach is often an
 * in-app message rather than a logged interaction, and reading only the
 * interaction log is exactly the bug that left a mentee who had been written to
 * four times sitting in the queue.) The second is measured from the FIRST
 * NUDGE rather than from the outreach, which is what keeps the backlog sane: on
 * the day this ships, everybody whose outreach was months ago is due for nudge
 * one, and an outreach-anchored second nudge would follow it the very next
 * morning.
 *
 * No in-app notification: the entire premise is a person who does not sign in.
 * The mail is the channel that can reach them — or chat, where they linked one
 * (#1946): then the same claimed nudge goes there instead of the mail, never
 * as well. A bell item nobody will ever look at is not a second attempt.
 */
// No DORMANT_FIRST_NUDGE_DAYS here: the first nudge's timing is DORMANT_GRACE_DAYS
// in lib/dormantFirstContact.ts, spent before the flag is even stamped. Two
// constants for one delay is how they drift apart.
export const DORMANT_SECOND_NUDGE_GAP_DAYS = 31;
export const DORMANT_MAX_NUDGES = 2;
// A ceiling on one tick, not on the feature: the first run after this ships
// faces the whole accumulated backlog at once, and a few hundred near-identical
// mails leaving in one minute is exactly the shape of traffic that gets a
// domain throttled. The remainder simply goes out on the following days.
export const DORMANT_NUDGE_MAX_PER_RUN = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function sendDormantCheckIns(now = new Date()) {
  const flagged = await prisma.mentorshipRelation.findMany({
    where: {
      // Not a paused pair (#1772): "still interested?" is the wrong question when the programme paused.
      ...activeRelationWhere(),
      dormantSince: { not: null },
      dormantNudgeCount: { lt: DORMANT_MAX_NUDGES },
      // Not inactive, not on the bench (#1778): nobody on the bench is nudged.
      mentee: { isActive: true, ...notBenched() },
    },
    select: {
      id: true,
      orgId: true,
      dormantSince: true,
      dormantNudgeCount: true,
      dormantNudgeSentAt: true,
      mentee: {
        select: { id: true, orgId: true, fullName: true, email: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true },
      },
    },
    // Longest-dormant first, so a capped run always drains the oldest backlog
    // rather than a random slice of it.
    orderBy: { dormantSince: 'asc' },
  });

  // THE CAPABILITY GATE (#2970). The check-in is mentorship work; in a vertical
  // without `mentorship` (MARKETING) the MENTEE is a lead, and the product must
  // never write to a lead on its own — not even as a draft. Filtered before
  // anything is claimed, so a lead's two-nudge budget is never spent here.
  const capabilitiesOf = capabilitiesMemo();
  const relations: typeof flagged = [];
  for (const relation of flagged) {
    if (dormantCheckInApplies(await capabilitiesOf(relation.orgId))) relations.push(relation);
  }

  let sent = 0;
  let checked = 0;

  // WORLDS (#2590): the check-in's button opens the product the MENTEE's account
  // lives in. Resolved from each mentee's own organization, read for the whole
  // batch before the first nudge is claimed (a claim spends one of the person's
  // two-ever budget, so nothing may fail between claiming and having the link).
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();
  await origins.prefetch(relations.map((relation) => relation.mentee.orgId));

  // THE CAP IS A PROMISE TO A PERSON, AND IT IS COUNTED PER PERSON (#2287).
  //
  // It is still SPENT on the relation (`dormantNudgeCount`, the atomic claim
  // below), because that is what makes two overlapping ticks safe. But what the
  // product owes is "at most two, ever, to this human, and the second one says
  // nobody will write again" — docs/dormant-first-contacts.md declares that
  // non-negotiable on sender-reputation grounds. A mentee holding two ACTIVE
  // mentorships holds two independent budgets, so read per relation the promise
  // breaks by a clean multiple: four mails, two of which already said there
  // would be no more.
  //
  // #2283 put an in-memory Set here. That deduplicates ONE TICK, which is not
  // the same thing: the second relation's budget is untouched, so the extra
  // mail is deferred to tomorrow's run rather than cancelled. The fix is to ask
  // the question of the person — the SUM of what their relations have spent,
  // and the LATEST nudge any of them sent, which is also the right clock for
  // the spacing rule. Both come out of rows that already exist, so this needs
  // no column and no migration.
  //
  // While "one mentee, at most one ACTIVE mentor" (#419) holds, the sum equals
  // the relation's own count and nothing here behaves differently. That is the
  // point: it is defence in depth, and it becomes load-bearing the day #1799
  // raises that limit above one deliberately.
  const menteeIds = [...new Set(relations.map((relation) => relation.mentee.id))];
  const spend = menteeIds.length
    ? await prisma.mentorshipRelation.groupBy({
        by: ['menteeId'],
        // ACTIVE only, matching the eligibility query: a completed mentorship's
        // spent budget is not a reason to stay silent in a new one.
        where: { menteeId: { in: menteeIds }, status: 'ACTIVE' },
        _sum: { dormantNudgeCount: true },
        _max: { dormantNudgeSentAt: true },
      })
    : [];
  const spentByMentee = new Map(spend.map((row) => [row.menteeId, row._sum.dormantNudgeCount ?? 0]));
  const lastNudgeByMentee = new Map(spend.map((row) => [row.menteeId, row._max.dormantNudgeSentAt]));
  for (const relation of relations) {
    if (sent >= DORMANT_NUDGE_MAX_PER_RUN) break;
    checked += 1;
    // The claim below is still guarded on THIS relation's own count; the
    // decision to send is made on the person's.
    const count = relation.dormantNudgeCount;
    const spent = spentByMentee.get(relation.mentee.id) ?? count;
    if (spent >= DORMANT_MAX_NUDGES) continue;
    const lastNudgeAt = lastNudgeByMentee.get(relation.mentee.id) ?? relation.dormantNudgeSentAt;
    if (spent > 0) {
      // Every nudge after the first is spaced from the one before it — the last
      // one this PERSON got, whichever relation sent it. This is also what
      // stops a second relation in the SAME run: the map is updated on the
      // claim, so the gap is zero days and the branch below refuses.
      if (!lastNudgeAt) continue;
      const days = Math.floor((now.getTime() - lastNudgeAt.getTime()) / DAY_MS);
      if (days < DORMANT_SECOND_NUDGE_GAP_DAYS) continue;
    } else if (!relation.dormantSince || relation.dormantSince > now) {
      // Flagged is due (see the note above); a stamp in the future can only
      // come from a caller passing a `now` in the past, and is not due.
      continue;
    }

    // Preferences are read BEFORE the claim on purpose: claiming first would
    // spend an opted-out person's two-nudge budget on mail that was never sent,
    // so opting back in later would buy them silence rather than the check-in.
    if (!emailAllowed(relation.mentee, 'announcements') || !emailGroupAllowedForCategory(relation.mentee, 'dormant-check-in')) {
      continue;
    }

    // Claim before sending, guarded on the count we read: two overlapping ticks
    // (or a retried container) can then never write the same person twice. A
    // mid-send failure loses one nudge, which is the far better failure than
    // sending it again.
    const claimed = await prisma.mentorshipRelation.updateMany({
      where: { id: relation.id, dormantNudgeCount: count },
      data: { dormantNudgeCount: count + 1, dormantNudgeSentAt: now },
    });
    if (claimed.count === 0) continue;
    spentByMentee.set(relation.mentee.id, spent + 1);
    lastNudgeByMentee.set(relation.mentee.id, now);

    // "Final" is the person's last nudge, not the relation's.
    const isFinal = spent + 1 >= DORMANT_MAX_NUDGES;
    // The episode is part of the name: an answer resets the counter, so the next
    // silence counts from 1 again and must not read as the nudge already sent.
    const nudgeKey = `dormant:${relation.id}:${relation.dormantSince?.toISOString() ?? 'none'}:${count + 1}`;
    // CHAT IS A CHANNEL, NOT A THIRD NUDGE (#1946): the nudge just claimed is
    // delivered as a chat card INSTEAD of this mail when the mentee linked a
    // chat identity; the mail below only goes when the card did not. One
    // claim, one message, whichever channel — the two-ever cap above is the
    // one counter for both.
    if (await deliverCheckInOnChat(relation.mentee.id, isFinal, nudgeKey)) {
      sent += 1;
      continue;
    }

    const locale = isLocale(relation.mentee.preferredLanguage ?? undefined)
      ? (relation.mentee.preferredLanguage as Locale)
      : defaultLocale;
    const copy = (await dictionaryOf(locale, relation.orgId)).dormantCheckIn;
    const brand = await emailBrand(relation.orgId);
    const base = await origins.urlFor(relation.mentee.orgId);
    // Through the router (#1711), the copy built here sent as-is. The key is the
    // chat card's (`dormant:<relation>:<episode>:<n>`): one claimed nudge, one delivery
    // per channel, so a rerun of this tick cannot queue the mail twice.
    await notifyEvent(relation.mentee.id, isFinal ? 'dormant.checkIn.final' : 'dormant.checkIn.first', {}, {
      channels: ['email'],
      orgId: relation.mentee.orgId ?? relation.orgId ?? null,
      dedupeKey: nudgeKey,
      email: {
        category: 'dormant-check-in',
        locale: relation.mentee.preferredLanguage,
        fromName: brand.name,
        subject: copy.subject,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">${brandHeader(brand, copy.heading)}<p>${copy.greeting.replace('{name}', esc(relation.mentee.fullName))}</p><p>${isFinal ? copy.finalBody : copy.firstBody}</p><p style="color:#666;font-size:13px;">${copy.hint}</p>${ctaBlock(brand, `${base}/portal`, copy.cta)}</div>`,
      },
    })
      .then(() => { sent += 1; })
      .catch((error) => logger.error('Dormant check-in email failed', { relationId: relation.id, error: String(error) }));
  }

  return { checked, sent };
}

// Reminders for meetings starting within the next ~60 minutes that haven't been
// reminded yet (#777).
//
//   • in-app: EVERY participant (mentee *and* mentor) is notified, always —
//     bell items are not subject to the email category opt-outs.
//   • email: only participants whose 'meetingReminders' category is on.
//
// Idempotency: `reminderSentAt` is claimed *before* anything is sent, with a
// `reminderSentAt: null` guard so an overlapping cron tick can't double-send.
// Marking first means a mid-send failure loses a reminder rather than
// duplicating one — the far less annoying failure mode, and it keeps the in-app
// notification and the email behind the same single marker.
//
// LEAD TIMES (#1636, src/lib/meetingReminderLeads.ts): a meeting may carry its
// own lead (`reminderLeadMinutes`, 0 = none) and a programme may set a list
// (`meetingReminderLeadsMinutes`); with neither, the one lead is the hour above
// and everything below behaves exactly as it always did. Each lead is claimed
// in `remindedLeads` by one guarded update; the smallest lead also stamps
// `reminderSentAt`, so a meeting reminded before the deploy is not reminded
// again.
export async function sendMeetingReminders() {
  return withSettingsCache(sendMeetingRemindersInner);
}

async function sendMeetingRemindersInner() {
  const now = new Date();
  // The furthest any lead can reach; each meeting is then judged on its own leads.
  const horizon = new Date(now.getTime() + lookaheadMinutes([MAX_LEAD_MINUTES]) * 60 * 1000);
  const leadsSettingOf = (orgId: string | null, programId: string | null) =>
    settingsOrgOfRow(orgId).then((org) => resolveSettingRaw('meetingReminderLeadsMinutes', { orgId: org, programId }));
  const participantSelect = {
    id: true,
    email: true,
    fullName: true,
    role: true,
    orgId: true,
    emailNotifications: true,
    notificationPrefs: true,
    timezone: true,
    // #1720: the reminder is written per participant anyway (each side reads the
    // time on their own clock), so it reads the language on the same row.
    preferredLanguage: true,
  } as const;

  const meetings = await prisma.meeting.findMany({
    // `seriesId: null` — a recurring project meeting is reminded by
    // sendProjectMeetingSeriesReminders(), which covers the whole project team
    // rather than only the two sides of a relation. Without this exclusion the
    // people who have both a relation and a membership got the hour-before
    // reminder twice (#51).
    // `relationId: { not: null }` — a project/conversation meeting (#1051) has
    // no two-sided relation to remind; those rooms are instant and time-less,
    // so they never match the scheduledAt window either.
    where: {
      scheduledAt: { gt: now, lte: horizon },
      seriesId: null,
      // A meeting that asked for no reminder is never loaded. Spelled with an
      // explicit NULL branch: `NOT (col = 0)` is NULL — false — for a NULL row in
      // SQL, so `NOT: { reminderLeadMinutes: 0 }` would drop every default meeting.
      OR: [{ reminderLeadMinutes: null }, { reminderLeadMinutes: { gt: 0 } }],
      relationId: { not: null },
      // A cancelled meeting (#1980) is not reminded about. Moving one clears
      // `reminderSentAt`, so the new time gets its own reminder from here.
      status: 'SCHEDULED',
    },
    include: {
      relation: {
        include: {
          mentee: { select: participantSelect },
          mentor: { select: participantSelect },
        },
      },
      // External guests (#1446). Without this an outsider gets the invitation
      // and then silence — and unlike a participant they have no dashboard, no
      // in-app notification and no calendar feed to fall back on, so the
      // reminder email is the *only* nudge they can get.
      guests: { select: { email: true, name: true, rsvp: true } },
    },
  });

  // WORLDS (#2590): the reminder's button and time-zone link open the product
  // each PARTICIPANT's account lives in. The two sides of a relation are
  // normally the same organization, but the origin is resolved per participant
  // from their own `orgId` (one batched read for the whole tick, before any
  // meeting is claimed) rather than assumed from the first one.
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();
  await origins.prefetch(
    meetings.flatMap((m) => [m.relation?.mentee?.orgId, m.relation?.mentor?.orgId]),
  );
  let reminded = 0;
  let notified = 0;
  let emailed = 0;

  for (const m of meetings) {
    // Guaranteed by the query above; the guard is what tells TypeScript so.
    if (!m.relation) continue;
    const leads = leadsFor({
      override: m.reminderLeadMinutes,
      configured: parseLeadList(await leadsSettingOf(m.relation.orgId, m.relation.cohortId)),
      legacy: LEGACY_MEETING_LEADS,
    });
    if (leads.length === 0) continue;
    const smallest = Math.min(...leads);
    const sentLeads = readRemindedLeads(m.remindedLeads);
    // A pre-#1636 claim covers the one lead that existed then.
    if (m.reminderSentAt) sentLeads.add(smallest);
    const minutesAway = (m.scheduledAt!.getTime() - now.getTime()) / 60000;
    const lead = dueLead(minutesAway, leads, sentLeads);
    if (lead === null) continue;
    // Claim it first — see the idempotency note above.
    const claim = await prisma.meeting.updateMany({
      where: { id: m.id, remindedLeads: m.remindedLeads, ...(lead === smallest ? { reminderSentAt: null } : {}) },
      data: {
        remindedLeads: writeRemindedLeads(new Set([...sentLeads, lead])),
        ...(lead === smallest ? { reminderSentAt: new Date() } : {}),
      },
    });
    if (claim.count === 0) continue;
    reminded++;

    const minutes = Math.max(1, Math.round((m.scheduledAt!.getTime() - Date.now()) / 60000));

    // Both sides of the relation are participants. Series-generated meetings
    // (seriesId set) carry the same relation, so they need no special casing.
    const participants = [m.relation.mentee, m.relation.mentor].filter(
      (u, i, all) => u && all.findIndex((o) => o?.id === u.id) === i
    );

    for (const user of participants) {
      // LOCALE (#1720): the recipient is a signed-up participant, so the
      // language is their own stored preference — for the mail below and for
      // the date it is about. Resolved up here because the in-app notification
      // carries the same pre-rendered string and is addressed to the same
      // person.
      // The mail's button target (the bell's link is the router's own).
      const link = user.id === m.relation.mentorId ? '/mentor/meetings' : '/portal/calendar';
      const uLocale = resolveLocale(user.preferredLanguage);
      // Per participant: the two sides of a relation can sit in different zones,
      // and each must read the time on their own clock (#1030).
      const when = formatInTimeZone(m.scheduledAt!, user.timezone, undefined, dateLocale(uLocale));
      // The bell, push and chat (#1942) through the router — never a chat
      // call from here. `reminderSentAt` (claimed above) is the single-shot
      // guard for every channel together; the dedupe key holds the same line
      // inside the router should one participant be reached twice.
      await notifyEvent(
        user.id,
        'meeting_reminder.startingSoon',
        { title: m.title, minutes, when },
        {
          dedupeKey: `meeting-reminder:${m.id}:${user.id}:${m.scheduledAt!.toISOString()}`,
          chatCard: meetingChatCard(m, 'reminder'),
        }
      );
      notified++;

      try {
        const brand = await emailBrand(user.orgId);
        const base = await origins.urlFor(user.orgId);
        const R = (await dictionaryOf(uLocale, user.orgId)).notifications.meetingReminderEmail;
        const [bodyBefore, bodyAfter = ''] = R.body.split('{title}');
        // The mail through the router too (#1711): the category switch, the
        // e-mail group and the channel matrix are judged there, once. Keyed per
        // lead (each lead is its own reminder), and `notAfter` keeps a mail held
        // by quiet hours from arriving after the meeting has begun.
        const told = await notifyEvent(user.id, 'meeting_reminder.startingSoon', { title: m.title, minutes, when }, {
          channels: ['email'],
          // One host per mail (#2495): the footer follows the same org the body's
          // links were resolved from.
          orgId: user.orgId,
          dedupeKey: `meeting-reminder-mail:${m.id}:${user.id}:${m.scheduledAt!.toISOString()}:${lead}`,
          email: {
            category: 'meeting-reminder',
            fromName: brand.name,
            notAfter: m.scheduledAt!.toISOString(),
            locale: uLocale,
            subject: R.subject.replace('{title}', m.title),
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              ${brandHeader(brand, esc(R.heading))}
              <p>${esc(R.greeting.replace('{name}', user.fullName ?? ''))}</p>
              <p>${esc(bodyBefore)}<strong>${esc(m.title)}</strong>${esc(bodyAfter)}</p>
              <p><strong>${esc(R.when)}</strong> ${when} (${esc(inMinutesText(minutes, uLocale))})</p>
              ${participantClocks(
                m.scheduledAt!,
                user.timezone,
                participants.filter((p) => p.id !== user.id).map((p) => ({ name: p.fullName, timezone: p.timezone })),
                uLocale
              )}
              ${m.meetLink ? `<p><strong>${esc(R.link)}</strong> <a href="${m.meetLink}">${esc(m.meetLink)}</a></p>` : ''}
              ${ctaBlock(brand, `${base}${link}`, esc(R.cta))}
              ${timeZoneNote(user.timezone, uLocale, base)}
            </div>`,
          },
        });
        emailed += told.queued;
      } catch (e) {
        // Swallowed on purpose: a bad address or an SMTP hiccup must not stop
        // the remaining participants (or meetings) from being reminded.
        logger.error('Meeting reminder email failed', { error: e });
      }
    }

    // Guests, after the participants. No notify() — there is no userId — and no
    // emailAllowed() — there are no notificationPrefs to consult. Someone who
    // already declined is left alone: they answered, and a reminder for a
    // meeting you said no to reads as not having been listened to.
    for (const guest of m.guests) {
      if (guest.rsvp === 'DECLINED') continue;
      try {
        await sendMeetingGuestReminderEmail({
          to: guest.email,
          name: guest.name,
          title: m.title,
          scheduledAt: m.scheduledAt!,
          meetLink: m.meetLink,
          organizerTimeZone: m.timeZone,
          minutes,
          // LOCALE (#1720): a MeetingGuest has no account and therefore no
          // preference. The mentor side of the relation is the person who
          // scheduled this and typed the address in, so their language is the
          // best evidence there is — the same rule the guest INVITE follows.
          locale: m.relation.mentor?.preferredLanguage,
          // …and whose product this is: the organizer's world, as for the invite.
          orgId: m.relation.orgId ?? m.relation.mentor?.orgId ?? null,
          meetingId: m.id,
          lead,
        });
        emailed++;
      } catch (e) {
        logger.error('Meeting guest reminder email failed', { error: e });
      }
    }
  }
  return { checked: meetings.length, reminded, notified, emailed };
}

// The reminder half of sendMeetingGuestInviteEmail — same reasons for being a
// sibling rather than a flag: no /account link a guest could use, the
// organizer's clock instead of a saved zone they don't have, and a line saying
// why this arrived at all.
async function sendMeetingGuestReminderEmail({
  to,
  name,
  title,
  scheduledAt,
  meetLink,
  organizerTimeZone,
  minutes,
  locale,
  orgId,
  meetingId,
  lead,
}: {
  to: string;
  name?: string | null;
  title: string;
  scheduledAt: Date;
  meetLink?: string | null;
  organizerTimeZone?: string | null;
  minutes: number;
  /** The organizer's language — a guest has none of their own (#1720). */
  locale?: string | null;
  /** The organizer's organization — a guest has no world of their own either. */
  orgId?: string | null;
  /** The meeting, for the queued mail's natural key (#2951). */
  meetingId?: string;
  /** The lead this reminder is for (#1636); part of its dedupe key. */
  lead?: number;
}) {
  const zone = resolveTimeZone(organizerTimeZone);
  const resolved = resolveLocale(locale);
  const when = `${formatInTimeZone(scheduledAt, zone, undefined, dateLocale(resolved))} (${zoneLabel(scheduledAt, zone)})`;
  const R = (await emailDictionary(resolved, orgId)).notifications.meetingReminderEmail;
  const [bodyBefore, bodyAfter = ''] = R.body.split('{title}');
  const brand = await emailBrand(orgId);
  await sendEmail({
    to,
    // Names the sender after the organizer's org outside the default world.
    orgId: orgId ?? null,
    // no-user-row: the reminder half of the guest invite, addressed to the same
    // account-less MeetingGuest — and it already stops on its own when the guest
    // declines, which is the only "opt out" that address can express.
    category: 'meeting-guest-reminder',
    // On the queue (#2951): once per guest per start time, never after it.
    ...(meetingId ? { dedupeKey: dedupeKeyFor({ kind: 'guest-reminder', meetingId, guest: to, at: scheduledAt, lead }) } : {}),
    notAfter: scheduledAt,
    locale: resolved,
    subject: R.subject.replace('{title}', title),
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      ${worldHeading(brand, esc(R.heading), '')}
      ${name ? `<p>${esc(R.greeting.replace('{name}', name))}</p>` : ''}
      <p>${esc(bodyBefore)}<strong>${esc(title)}</strong>${esc(bodyAfter)}</p>
      <p><strong>${esc(R.when)}</strong> ${esc(when)} (${esc(inMinutesText(minutes, resolved))})</p>
      ${meetLink ? `<p><strong>${esc(R.link)}</strong> <a href="${meetLink}">${esc(meetLink)}</a></p>` : ''}
      <p style="color:#9ca3af;font-size:12px;line-height:1.5;margin-top:20px;">
        ${esc(R.guestFooter)}
      </p>
    </div>`,
  });
}

// --- Recurring project meetings (#51) ---------------------------------------
//
// A project's weekly call belongs to the whole project, not to a mentorship: the
// people who should show up are its members (owner, mentors, mentee developers
// and testers alike), and most of them have no MentorshipRelation carrying the
// project. So these reminders are driven straight off the MeetingSeries rule
// instead of the per-relation `Meeting` rows, and their idempotency marker is a
// MeetingSeriesReminder row per (series, occurrence, lead time): the insert has
// to win before anything is sent, so an overlapping cron tick can't double-mail.
//
// Two lead times, because "the weekly meeting is tomorrow" and "it starts in an
// hour" are different reminders: DAY_BEFORE (~24h) and HOUR_BEFORE (~1h).
const SERIES_LOOKAHEAD_MINUTES = 25 * 60;

// Occurrences strictly after `from` and within the lookahead. The expansion
// itself lives in lib/meetingSeriesOccurrences so the reminder can never
// disagree with the calendar about what time the meeting is (#1110).
function upcomingSeriesOccurrences(series: SeriesRule, from: Date, withinMinutes: number): Date[] {
  const horizon = new Date(from.getTime() + withinMinutes * 60 * 1000);
  // Cadence included (#2013): a biweekly rule is not reminded on its off weeks,
  // and a rule past its end condition is not reminded at all.
  return ruleOccurrences(series, from, horizon).filter((when) => when > from);
}

// Which lead is due is src/lib/meetingReminderLeads.ts (#1636): with nothing
// configured the leads are [1440, 60] and the windows are exactly the old
// DAY_BEFORE (from 23h on) and HOUR_BEFORE (≤ 60 min).
export async function sendProjectMeetingSeriesReminders() {
  return withSettingsCache(sendProjectMeetingSeriesRemindersInner);
}

async function sendProjectMeetingSeriesRemindersInner() {
  const now = new Date();
  const leadsSettingOf = (orgId: string | null, programId: string | null) =>
    settingsOrgOfRow(orgId).then((org) => resolveSettingRaw('meetingReminderLeadsMinutes', { orgId: org, programId }));
  const seriesList = await prisma.meetingSeries.findMany({
    // A project's recurring call, and a standing 1:1 on a live relation (#2013).
    where: {
      active: true,
      OR: [{ projectId: { not: null } }, { relationId: { not: null }, relation: { is: { status: 'ACTIVE' } } }],
    },
    select: {
      id: true,
      title: true,
      ...SERIES_RULE_SELECT,
      fixedLink: true,
      projectId: true,
      relationId: true,
      project: { select: { id: true, name: true, orgId: true } },
      relation: {
        select: {
          orgId: true,
          cohortId: true,
          mentorId: true,
          menteeId: true,
          mentor: { select: { fullName: true } },
          mentee: { select: { fullName: true } },
        },
      },
    },
  });

  let reminded = 0;
  let notified = 0;
  let emailed = 0;
  // WORLDS (#2590): a project team can span organizations' products only in
  // principle, but the link is still resolved per TEAM MEMBER from their own
  // `orgId` — one book for the whole tick, one query per distinct org.
  const origins = createOriginBook();
  const dictionaryOf = emailDictionaryMemo();

  for (const series of seriesList) {
    const oneToOne = !series.projectId ? series.relation : null;
    if (!series.projectId && !oneToOne) continue;

    // The series' lead times (#1636): its programme's (a 1:1's cohort), else its org's.
    const leads = leadsFor({
      configured: parseLeadList(
        await leadsSettingOf(series.project?.orgId ?? oneToOne?.orgId ?? null, oneToOne?.cohortId ?? null),
      ),
      legacy: LEGACY_SERIES_LEADS,
    });
    if (leads.length === 0) continue;
    const occurrences = upcomingSeriesOccurrences(series, now, Math.max(SERIES_LOOKAHEAD_MINUTES, lookaheadMinutes(leads)));
    if (occurrences.length === 0) continue;
    // What was already sent per occurrence — rows from before #1636 carry only the enum.
    const sentRows = await prisma.meetingSeriesReminder.findMany({
      where: { seriesId: series.id, occurrenceAt: { in: occurrences } },
      select: { occurrenceAt: true, lead: true, leadMinutes: true },
    });
    const sentFor = (when: Date) =>
      new Set(
        sentRows
          .filter((r) => r.occurrenceAt.getTime() === when.getTime())
          .map((r) => r.leadMinutes ?? (r.lead === 'DAY_BEFORE' ? 1440 : 60)),
      );

    // The whole team, not just the ProjectMember rows: a mentee attached to the
    // project the legacy way (MentorshipRelation.projectId) is expected at the
    // same call, and since series meetings are now excluded from the
    // per-relation reminder they would otherwise be reminded by nobody.
    // A standing 1:1 (#2013) is its two people.
    const team = oneToOne
      ? [{ id: oneToOne.mentorId }, { id: oneToOne.menteeId }]
      : await loadProjectTeam(series.projectId!);
    if (team.length === 0) continue;
    const recipients = await prisma.user.findMany({
      where: { id: { in: team.map((m) => m.id) }, isActive: true },
      select: {
        id: true,
        orgId: true,
        email: true,
        fullName: true,
        role: true,
        emailNotifications: true,
        notificationPrefs: true,
        timezone: true,
        // #1720: same rule as the per-relation reminder — the mail is already
        // rendered once per team member, so it reads their language too.
        preferredLanguage: true,
      },
    });
    if (recipients.length === 0) continue;
    // Before the occurrence is claimed below, so a failed read leaves the
    // occurrence unclaimed and the next quarter-hour tick reminds the team.
    await origins.prefetch(recipients.map((r) => r.orgId));

    for (const when of occurrences) {
      const lead = dueLead((when.getTime() - now.getTime()) / 60000, leads, sentFor(when));
      if (lead === null) continue;
      const soon = !isDayAheadLead(lead);
      // The pre-#1636 key for 1440/60, so the queue dedupes across the deploy.
      const leadKey = legacyLeadEnum(lead) ?? `L${lead}`;

      // Claim first — see the idempotency note above. Both unique keys guard it:
      // (…, leadMinutes) and, for 1440/60, the old (…, lead) a pre-deploy row holds.
      try {
        await prisma.meetingSeriesReminder.create({ data: { seriesId: series.id, occurrenceAt: when, lead: legacyLeadEnum(lead), leadMinutes: lead } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
      reminded++;

      for (const user of recipients) {
        // For a standing 1:1 the context line is the OTHER person, where a
        // project's call names the project; each lands on their own calendar.
        const projectName = oneToOne
          ? (user.id === oneToOne.mentorId ? oneToOne.mentee.fullName : oneToOne.mentor.fullName) ?? ''
          : series.project?.name ?? '';
        const link = oneToOne ? (user.role === 'MENTEE' ? '/portal/calendar' : '/mentor/calendar') : `/projects/${series.projectId}`;
        // LOCALE (#1720): a project team member is a signed-up User, so their
        // own stored preference decides — for the occurrence's date as much as
        // for the sentence around it, and for the in-app copy of the same line.
        const uLocale = resolveLocale(user.preferredLanguage);
        const whenLocal = formatInTimeZone(when, user.timezone, undefined, dateLocale(uLocale));
        await notify(
          user.id,
          soon ? 'meeting_reminder.seriesSoon' : 'meeting_reminder.seriesTomorrow',
          { title: series.title, project: projectName, when: whenLocal },
          link
        );
        notified++;

        try {
          const brand = await emailBrand(series.project?.orgId ?? oneToOne?.orgId ?? null);
          const base = await origins.urlFor(user.orgId);
          const S = (await dictionaryOf(uLocale, user.orgId)).notifications.meetingSeriesReminderEmail;
          // Two sentences, because the project name is only appended when there
          // is one — and in Turkish and German that is not a suffix you can bolt
          // on to the end of the translated sentence.
          const template = projectName ? S.bodyWithProject : S.body;
          const [bodyBefore, bodyRest = ''] = template.split('{title}');
          const [bodyMiddle, bodyAfter = ''] = bodyRest.split('{project}');
          // The mail through the router (#1711): the category switch, the
          // e-mail group and the channel matrix are judged there, once. One per
          // member per occurrence and lead time, and `notAfter` keeps a mail
          // held by quiet hours from arriving once the occurrence has started.
          const told = await notifyEvent(
            user.id,
            soon ? 'meeting_reminder.seriesSoon' : 'meeting_reminder.seriesTomorrow',
            { title: series.title, project: projectName, when: whenLocal },
            {
              channels: ['email'],
              orgId: user.orgId,
              dedupeKey: `series-reminder-mail:${series.id}:${user.id}:${when.toISOString()}:${leadKey}`,
              email: {
                // Split out of 'meeting-reminder' so the recurring project blast is
                // distinguishable in the delivery log; same group either way.
                category: 'meeting-series-reminder',
                fromName: brand.name,
                notAfter: when.toISOString(),
                locale: uLocale,
                subject:
                  soon
                    ? S.subjectSoon.replace('{title}', series.title)
                    : S.subjectTomorrow.replace('{title}', series.title).replace('{project}', projectName),
                html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                  ${brandHeader(brand, esc(oneToOne ? S.headingOneToOne : S.heading))}
                  <p>${esc(S.greeting.replace('{name}', user.fullName ?? ''))}</p>
                  <p>${esc(bodyBefore)}<strong>${esc(series.title)}</strong>${esc(bodyMiddle)}${projectName ? esc(projectName) : ''}${esc(bodyAfter)}</p>
                  <p><strong>${esc(S.when)}</strong> ${whenLocal}</p>
                  ${participantClocks(
                    when,
                    user.timezone,
                    recipients.filter((r) => r.id !== user.id).map((r) => ({ name: r.fullName, timezone: r.timezone })),
                    uLocale
                  )}
                  ${series.fixedLink ? `<p><strong>${esc(S.link)}</strong> <a href="${series.fixedLink}">${esc(series.fixedLink)}</a></p>` : ''}
                  ${ctaBlock(brand, `${base}${link}`, esc(oneToOne ? S.ctaOneToOne : S.cta))}
                  ${timeZoneNote(user.timezone, uLocale, base)}
                </div>`,
              },
            },
          );
          emailed += told.queued;
        } catch (e) {
          // One bad address must not cost the rest of the team their reminder.
          logger.error('Project meeting reminder email failed', { error: e });
        }
      }
    }
  }

  return { series: seriesList.length, reminded, notified, emailed };
}

// Weekly per-mentor digest: stale mentees, upcoming meetings, new applications.
export async function sendWeeklyMentorDigests() {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const in7d = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const mentors = await prisma.user.findMany({
    where: { role: 'MENTOR', isActive: true, ...notBenched() },
    select: {
      id: true,
      orgId: true,
      email: true,
      fullName: true,
      emailNotifications: true,
      notificationPrefs: true,
      // #1720: this select did not fetch the language at all — the real bug
      // behind "the digest is always English". It does now.
      preferredLanguage: true,
      mentorRelations: {
        select: {
          id: true,
          menteeId: true,
          startDate: true,
          meetings: { where: { scheduledAt: { gt: now, lte: in7d } }, select: { id: true } },
        },
      },
    },
  });

  // One grouped read for every mentor's relations rather than one per mentor —
  // and the same definition of contact the attention queue uses, so the digest
  // and the dashboard cannot disagree about who is stale (lib/lastContact.ts).
  const lastContacts = await getLastContacts(
    mentors.flatMap((m) => m.mentorRelations.map((r) => ({ id: r.id, menteeId: r.menteeId }))),
  );

  // WORLDS (#2590): one digest per mentor across EVERY tenant, so the dashboard
  // button is resolved per mentor from that mentor's own organization — a
  // marketing-world mentor's digest must not send them to the internship host.
  const origins = createOriginBook();
  await origins.prefetch(mentors.map((m) => m.orgId));
  const capabilitiesOf = capabilitiesMemo();
  const brandOf = createBrandBook();

  let sent = 0;
  // Opt-outs honoured this run (#2054): `sent` keeps meaning "actually sent".
  let skipped = 0;
  const dictionaryOf = emailDictionaryMemo();
  for (const m of mentors) {
    if (m.mentorRelations.length === 0) continue;
    if (!emailAllowed(m, 'digest') || !emailGroupAllowedForCategory(m, 'mentor-digest')) {
      // Honoured — and on record (#2054).
      await recordOptOut(m.email, 'mentor-digest', 'Weekly mentor digest (not sent: opted out)');
      skipped++;
      continue;
    }
    // Mentorship work (stale mentees, /mentor): a sales rep is a MENTOR row
    // with a book of leads, and gets no mentoring summary — skipped, not
    // re-branded, as checkMentorInteractionReminders does.
    if (!interactionReminderApplies(await capabilitiesOf(m.orgId))) continue;
    const stale = m.mentorRelations.filter((r) => {
      const contact = lastContacts.get(r.id);
      return !contact || contact.at < fourteenDaysAgo;
    }).length;
    const upcoming = m.mentorRelations.reduce((n, r) => n + r.meetings.length, 0);
    const newApplications = m.mentorRelations.filter((r) => r.startDate >= weekAgo).length;

    // LOCALE (#1720): the recipient is a registered mentor, so their stored
    // `preferredLanguage` decides — no other source is needed or wanted.
    const mLocale = resolveLocale(m.preferredLanguage);
    const D = (await dictionaryOf(mLocale, m.orgId)).notifications.mentorDigestEmail;
    // The count is bolded, so each line is split on its {n} rather than
    // replaced — the number is not at the same position in all three languages.
    const countLine = (template: string, n: number) => {
      const [before, after = ''] = template.split('{n}');
      return `<li>${esc(before)}<strong>${n}</strong>${esc(after)}</li>`;
    };
    try {
      const base = await origins.urlFor(m.orgId);
      const brand = await brandOf(m.orgId);
      await notifyEvent(m.id, 'digest.mentorWeekly', {}, {
        channels: ['email'],
        orgId: m.orgId ?? null,
        dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'mentor-weekly', userId: m.id, day: utcDayKey(new Date()) }),
        email: {
          category: 'mentor-digest',
          locale: mLocale,
          subject: D.subject,
          html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            ${worldHeading(brand, esc(D.heading), `<h2 style="color:#2563eb;">${esc(D.heading)}</h2>`)}
            <p>${esc(D.greeting.replace('{name}', m.fullName))}</p>
            <ul>
              ${countLine(D.stale, stale)}
              ${countLine(D.upcoming, upcoming)}
              ${countLine(D.newApplications, newApplications)}
            </ul>
            ${ctaBlock({ accent: worldAccent(brand) }, `${base}/mentor`, esc(D.cta))}
          </div>`,
        },
      });
      sent++;
    } catch (e) {
      logger.error('Mentor digest failed', { error: e });
    }
  }
  return { mentors: mentors.length, sent, skipped };
}

// Renders the per-mentee rows of the daily activity digest email. Page-view /
// time-on-site columns are only meaningful for mentees who opted into activity
// tracking; they simply read 0 for those who didn't.
// `copy` is the digest block the caller already resolved for its recipient
// (vertical included, #2558); without it the table reads the base dictionary.
function activityDigestTable(
  items: MenteeActivity[],
  locale?: string | null,
  copy?: Dictionary['notifications']['activityDigestEmail'],
): string {
  const A = copy ?? getDictionary(resolveLocale(locale)).notifications.activityDigestEmail;
  const rows = items
    .map((m) => {
      const login =
        m.daysSinceLogin === null
          ? A.loginNever
          : m.daysSinceLogin <= 0
            ? A.loginToday
            : A.loginDaysAgo.replace('{n}', String(m.daysSinceLogin));
      const flag = m.daysSinceLogin !== null && m.daysSinceLogin >= 7 ? ' ⚠️' : '';
      // NOT lib/activityReport.ts § formatDuration: that one hardcodes "2h 5m",
      // which is the last English left in an otherwise translated row (#1720).
      // Same arithmetic, dictionary units.
      const hours = Math.floor(m.timeOnSiteSec / 3600);
      const mins = Math.round((m.timeOnSiteSec % 3600) / 60);
      const onSite = `${
        hours > 0
          ? A.onSiteHours.replace('{h}', String(hours)).replace('{m}', String(mins))
          : A.onSiteMinutes.replace('{m}', String(mins))
      } · ${A.onSitePages.replace('{n}', String(m.pageViews))}`;
      return `<tr>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${m.menteeName}${flag}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${esc(login)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${esc(onSite)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${m.goalsCompleted}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${m.interactions}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${m.meetings}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${m.pipelineChanges}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;">${m.messagesSent}/${m.messagesReceived}</td>
      </tr>`;
    })
    .join('');
  const C = A.columns;
  return `<table style="border-collapse:collapse;width:100%;font-size:13px;">
    <thead><tr style="text-align:left;color:#6b7280;">
      <th style="padding:6px 8px;">${esc(C.mentee)}</th><th style="padding:6px 8px;">${esc(C.login)}</th>
      <th style="padding:6px 8px;">${esc(C.onSite)}</th><th style="padding:6px 8px;">${esc(C.goals)}</th>
      <th style="padding:6px 8px;">${esc(C.interactions)}</th><th style="padding:6px 8px;">${esc(C.meetings)}</th>
      <th style="padding:6px 8px;">${esc(C.stage)}</th><th style="padding:6px 8px;">${esc(C.messages)}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

// The overdue to-dos that ride ALONG with the daily digest (#2440).
//
// It is a block in a mail that is already going out — no new send, no new
// recipient, nothing mailed *because* a to-do is late. What counts as late is
// src/lib/taskDue.ts's answer and not a `lt: new Date()` written here: a to-do
// due TODAY is not late, and `overdueBefore()` is that rule as a query bound.
//
// The caller passes the reach: a mentor's own mentees by id, an admin's
// organisation by orgId — ProjectTask carries no orgId of its own and this runs
// in a cron with no tenant context, so the scope has to be said out loud. Reach
// is not permission, though: within it the same privacy rule applies that
// /api/todos applies to a page, and it is the one in src/lib/todoVisibility.ts.
const OVERDUE_DIGEST_LIMIT = 10;
// How far down the late-to-do list the block looks before it prints the first
// ten. The privacy filter below runs in JS — it compares two columns of the same
// row — so the query has to bring back more than it prints, or ten private lines
// at the top would hide the eleventh, readable one. It also makes "and N more"
// an actual count instead of the "and 1 more" that `take: LIMIT + 1` could say.
const OVERDUE_DIGEST_SCAN = 100;

async function overdueTodoBlock(
  reach: Prisma.ProjectTaskWhereInput,
  locale: Locale,
  recipientId: string,
  copy?: Dictionary['notifications']['activityDigestEmail'],
  withHeading = true,
): Promise<string> {
  const rows = await prisma.projectTask.findMany({
    where: { ...reach, done: false, archivedAt: null, dueDate: { lt: overdueBefore() } },
    orderBy: { dueDate: 'asc' },
    take: OVERDUE_DIGEST_SCAN,
    select: {
      id: true,
      title: true,
      dueDate: true,
      // The three columns the privacy rule reads (src/lib/todoVisibility.ts).
      projectId: true,
      createdById: true,
      assigneeId: true,
      assignee: { select: { fullName: true } },
    },
  });
  // A line somebody wrote for themselves on their own list is theirs: /api/todos
  // hides it from their mentor and from an admin alike, and a mail may not carry
  // what no page will show. Same predicate as the team list, one copy (#2440).
  const visible = visibleToViewer(rows, recipientId);
  if (visible.length === 0) return '';
  const A = copy ?? getDictionary(locale).notifications.activityDigestEmail;
  const items = visible
    .slice(0, OVERDUE_DIGEST_LIMIT)
    .map((row) => {
      const line = A.overdueLine
        .replace('{name}', row.assignee?.fullName ?? '')
        .replace('{title}', row.title)
        // The stored value names a UTC day (src/lib/taskDue.ts § rule 2).
        .replace('{date}', row.dueDate ? formatDate(row.dueDate, locale, { timeZone: 'UTC' }) : '');
      return `<li style="margin:2px 0;">${esc(line)}</li>`;
    })
    .join('');
  const rest = visible.length > OVERDUE_DIGEST_LIMIT
    ? `<p style="color:#6b7280;font-size:12px;">${esc(A.overdueMore.replace('{n}', String(visible.length - OVERDUE_DIGEST_LIMIT)))}</p>`
    : '';
  const heading = withHeading
    ? `<h3 style="margin:20px 0 6px;color:#b91c1c;font-size:15px;">${esc(A.overdueHeading)}</h3>`
    : '';
  return `${heading}
    <ul style="margin:0;padding-left:18px;font-size:13px;color:#374151;">${items}</ul>${rest}`;
}

type DigestRecipient = {
  id: string;
  orgId: string | null;
  email: string;
  fullName: string;
  preferredLanguage: string | null;
};

// What an org without mentorship gets instead of the daily digest: the overdue
// to-dos alone, in its own brand and linking to /todos — /todos is not a
// mentorship feature, and this digest was the only mail that reminded anyone.
async function sendOverdueTodoMail(
  u: DigestRecipient,
  reach: Prisma.ProjectTaskWhereInput,
  base: string,
  brand: Awaited<ReturnType<typeof emailBrand>>
): Promise<boolean> {
  const locale = resolveLocale(u.preferredLanguage);
  const block = await overdueTodoBlock(reach, locale, u.id, undefined, false);
  if (!block) return false;
  const A = (await emailDictionary(locale, u.orgId)).notifications.activityDigestEmail;
  await notifyEvent(u.id, 'digest.overdueTodos', {}, {
    channels: ['email'],
    orgId: u.orgId ?? null,
    dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-todo', userId: u.id, day: utcDayKey(new Date()) }),
    email: {
      category: 'activity-digest',
      locale: u.preferredLanguage,
      subject: A.todoSubject,
      html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
        ${worldHeading(brand, esc(A.todoSubject), `<h2 style="color:#2563eb;">${esc(A.todoSubject)}</h2>`)}
        <p>${esc(A.todoGreeting.replace('{name}', u.fullName))}</p>
        ${block}
        ${ctaBlock({ accent: worldAccent(brand) }, `${base}/todos`, esc(A.todoCta))}
      </div>`,
    },
  });
  return true;
}

/** How many sales attention lines a daily round-up lists before "and N more". */
const SALES_DIGEST_LIMIT = 15;

/**
 * The daily round-up a rep of an org WITHOUT mentorship gets instead of the
 * mentee-activity digest (#3968): the records on their own book that the
 * /sales dashboard puts in its attention queue — the same `getAttentionItems()`
 * call with the same SALES_ATTENTION_REASONS, so the mail can never list a
 * record the dashboard does not, nor nag about the "no contact in N days" rule
 * the sales surface deliberately leaves out — followed by the overdue to-dos
 * this branch already mailed on their own. Sent only when either half has
 * something; one per rep per UTC day (the router dedupes on the key).
 */
async function sendSalesDailyMail(
  u: DigestRecipient,
  todoReach: Prisma.ProjectTaskWhereInput | null,
  base: string,
  brand: Awaited<ReturnType<typeof emailBrand>>,
): Promise<boolean> {
  const { getAttentionItems } = await import('@/lib/mentorAttention');
  const { SALES_ATTENTION_REASONS, salesLeadHref } = await import('@/lib/salesSurface');
  const locale = resolveLocale(u.preferredLanguage);
  const dict = await emailDictionary(locale, u.orgId);
  const A = dict.notifications.activityDigestEmail;
  const L = dict.mentor.attention;
  const queue = await getAttentionItems(u.id, { reasons: SALES_ATTENTION_REASONS, orgId: u.orgId ?? undefined });
  // The dashboard's own labels (MentorAttentionQueue), one per sales reason:
  // `satisfies` makes a reason added to SALES_ATTENTION_REASONS a type error here.
  const label = {
    overdue: L.overdue,
    trial_expired: L.trialExpired,
    trial_no_end_date: L.trialNoEndDate,
    next_action_due: L.nextActionDue,
    close_date_passed: L.closeDatePassed,
    usage_drop: L.usageDrop,
    trial_inactive: L.trialInactive,
    free_quota_exceeded: L.freeQuotaExceeded,
    cancellation_pending: L.cancellationPending,
    decision_window_closing: L.decisionWindowClosing,
  } satisfies Record<(typeof SALES_ATTENTION_REASONS)[number], string>;
  const labelOf = (item: (typeof queue.items)[number], r: (typeof queue.items)[number]['reasons'][number]): string => {
    const raw = (label as Partial<Record<string, string>>)[r] ?? '';
    if (r === 'cancellation_pending' && item.contractEndsAt) return raw.replace('{date}', formatDate(item.contractEndsAt, locale, { timeZone: 'UTC' }));
    if (r === 'decision_window_closing' && item.decisionWindowEndsAt) return raw.replace('{date}', formatDate(item.decisionWindowEndsAt, locale, { timeZone: 'UTC' }));
    if (r === 'close_date_passed' && item.expectedCloseOn) return raw.replace('{date}', formatDate(item.expectedCloseOn, locale, { timeZone: 'UTC' }));
    return raw;
  };
  const lines = queue.items
    .slice(0, SALES_DIGEST_LIMIT)
    .map((item) => {
      const why = item.reasons.map((r) => labelOf(item, r)).filter(Boolean).join(' · ');
      return `<li style="margin:4px 0;"><a href="${base}${salesLeadHref(item.relationId)}" style="color:${worldAccent(brand)};">${esc(item.menteeName)}</a> <span style="color:#6b7280;">— ${esc(why)}</span></li>`;
    })
    .join('');
  const more = queue.items.length > SALES_DIGEST_LIMIT
    ? `<p style="color:#6b7280;font-size:12px;">${esc(A.salesMore.replace('{n}', String(queue.items.length - SALES_DIGEST_LIMIT)))}</p>`
    : '';
  const attention = lines ? `<h3 style="margin:16px 0 4px;">${esc(A.salesHeading)}</h3><ul style="padding-left:18px;">${lines}</ul>${more}` : '';
  const todos = todoReach ? await overdueTodoBlock(todoReach, locale, u.id, A) : '';
  if (!attention && !todos) return false;
  await notifyEvent(u.id, 'digest.overdueTodos', {}, {
    channels: ['email'],
    orgId: u.orgId ?? null,
    dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-sales', userId: u.id, day: utcDayKey(new Date()) }),
    email: {
      category: 'activity-digest',
      locale: u.preferredLanguage,
      subject: A.salesSubject,
      html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
        ${worldHeading(brand, esc(A.salesSubject), `<h2 style="color:#2563eb;">${esc(A.salesSubject)}</h2>`)}
        <p>${esc(A.salesGreeting.replace('{name}', u.fullName))}</p>
        ${attention}
        ${todos}
        ${ctaBlock({ accent: worldAccent(brand) }, `${base}/sales`, esc(A.salesCta))}
      </div>`,
    },
  });
  return true;
}

// Daily mentee-activity digest. Each mentor gets a summary of THEIR mentees'
// activity in the last 24h; each admin gets their own org's summary. Respects the
// 'digest' email preference. Recipients with no mentees / no data are skipped.
export async function sendDailyActivityDigests() {
  const now = new Date();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  let sent = 0;
  // Opt-outs honoured this run (#2054): `sent` keeps meaning "actually sent".
  let skipped = 0;

  const mentors = await prisma.user.findMany({
    where: { role: 'MENTOR', isActive: true, ...notBenched() },
    // #1720: `preferredLanguage` was missing here too — every recipient of this
    // digest is a registered user, so their own preference is the whole answer.
    select: { id: true, orgId: true, email: true, fullName: true, emailNotifications: true, notificationPrefs: true, preferredLanguage: true },
  });
  // WORLDS (#2590): both digests below go to people of EVERY tenant, so the
  // button is resolved per recipient from that recipient's own organization —
  // never one origin for the batch.
  const origins = createOriginBook();
  await origins.prefetch(mentors.map((m) => m.orgId));
  // Mentee activity is mentorship work: an org without the module (a MARKETING
  // sales book) gets neither half of this digest — skipped, not re-branded —
  // and only the overdue to-dos of the same reach (sendOverdueTodoMail).
  const capabilitiesOf = capabilitiesMemo();
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();
  for (const m of mentors) {
    if (!emailAllowed(m, 'digest') || !emailGroupAllowedForCategory(m, 'activity-digest')) {
      await recordOptOut(m.email, 'activity-digest', 'Daily activity digest (not sent: opted out)');
      skipped++;
      continue;
    }
    if (!interactionReminderApplies(await capabilitiesOf(m.orgId))) {
      // A sales rep (#3968): their attention queue and overdue to-dos in one mail.
      try {
        const leads = await prisma.mentorshipRelation.findMany({ where: { mentorId: m.id }, select: { menteeId: true } });
        if (leads.length === 0) continue;
        const reach = { assigneeId: { in: leads.map((l) => l.menteeId) } };
        if (await sendSalesDailyMail(m, reach, await origins.urlFor(m.orgId), await brandOf(m.orgId))) sent++;
      } catch (e) {
        logger.error('Sales daily mail failed', { error: e });
      }
      continue;
    }
    const items = await getMentorMenteeActivity(m.id, since);
    if (items.length === 0) continue;
    const mLocale = resolveLocale(m.preferredLanguage);
    const A = (await dictionaryOf(mLocale, m.orgId)).notifications.activityDigestEmail;
    // Their own mentees, the same people the table above is about.
    const overdue = await overdueTodoBlock(
      { assigneeId: { in: items.map((i) => i.menteeId) } },
      mLocale,
      m.id,
      A,
    );
    try {
      const base = await origins.urlFor(m.orgId);
      const brand = await brandOf(m.orgId);
      await notifyEvent(m.id, 'digest.activity', {}, {
        channels: ['email'],
        orgId: m.orgId ?? null,
        dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-mentor', userId: m.id, day: utcDayKey(new Date()) }),
        email: {
          category: 'activity-digest',
          locale: mLocale,
          subject: A.subject,
          html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
            ${worldHeading(brand, esc(A.heading), `<h2 style="color:#2563eb;">${esc(A.heading)}</h2>`)}
            <p>${esc(A.greetingMentor.replace('{name}', m.fullName))}</p>
            ${activityDigestTable(items, mLocale, A)}
            ${overdue}
            ${ctaBlock({ accent: worldAccent(brand) }, `${base}/mentor/mentee-activity`, esc(A.cta))}
            <p style="color:#9ca3af;font-size:12px;">${esc(A.trackingNote)}</p>
          </div>`,
        },
      });
      sent++;
    } catch (e) {
      logger.error('Mentor activity digest failed', { error: e });
    }
  }

  // Each org's admins get THEIR org's mentees and nobody else's (#2542): this
  // used to compute one platform-wide list and mail it to every admin of every
  // tenant, i.e. one product's mentee names in the other product's inbox. A
  // NULL-org admin is the default org's (orgWhere), the rule tenantWhere()
  // applies on every screen.
  // PROGRAM_ADMINs included: each one's table is narrowed below (#1577).
  const adminsByOrg = await activeAdminsByOrg({
    id: true, orgId: true, email: true, fullName: true, emailNotifications: true, notificationPrefs: true, preferredLanguage: true,
  }, { includeProgramAdmins: true });
  const admins = [...adminsByOrg.values()].flat();
  await origins.prefetch(admins.map((a) => a.orgId));
  for (const [orgId, orgAdmins] of adminsByOrg) {
    const orgFilter = await orgWhere(orgId);
    const brand = await brandOf(orgId);
    // Mentee activity is mentorship work: an org without the module (a MARKETING
    // sales book) gets no activity table — skipped, not re-branded — only the
    // overdue to-dos of its own people (sendOverdueTodoMail).
    if (!interactionReminderApplies(await capabilitiesOf(orgId))) {
      for (const a of orgAdmins) {
        if (!emailAllowed(a, 'digest') || !emailGroupAllowedForCategory(a, 'activity-digest')) {
          await recordOptOut(a.email, 'activity-digest', 'Daily activity digest (not sent: opted out)');
          skipped++;
          continue;
        }
        // A PROGRAM_ADMIN's to-dos: the people of its programmes only (#3485).
        const todoGrants = await programGrantsFor({ id: a.id, role: 'ADMIN', orgId });
        const todoPeople = (todoGrants ? { AND: [orgFilter, programPeopleWhere(todoGrants)] } : orgFilter) as Prisma.UserWhereInput;
        try {
          if (await sendOverdueTodoMail(a, { assignee: { is: todoPeople } }, await origins.urlFor(a.orgId), brand)) sent++;
        } catch (e) {
          logger.error('Overdue to-do mail failed', { error: e });
        }
      }
      continue;
    }
    const adminItems = await getSystemMenteeActivity(since, orgFilter);
    if (adminItems.length === 0) continue;
    for (const a of orgAdmins) {
      if (!emailAllowed(a, 'digest') || !emailGroupAllowedForCategory(a, 'activity-digest')) {
        await recordOptOut(a.email, 'activity-digest', 'Daily activity digest (not sent: opted out)');
        skipped++;
        continue;
      }
      // A PROGRAM_ADMIN's table holds its own programmes' mentees only (#1577).
      const grants = await programGrantsFor({ id: a.id, role: 'ADMIN', orgId });
      const items = grants ? await getSystemMenteeActivity(since, orgFilter, programRelationWhere(grants) as Prisma.MentorshipRelationWhereInput) : adminItems;
      if (items.length === 0) continue;
      const aLocale = resolveLocale(a.preferredLanguage);
      const A = (await dictionaryOf(aLocale, a.orgId)).notifications.activityDigestEmail;
      // Their own organisation's to-dos, by the same org rule as the table —
      // a PROGRAM_ADMIN's narrowed to its programmes' people (#3485).
      const todoPeople = (grants ? { AND: [orgFilter, programPeopleWhere(grants)] } : orgFilter) as Prisma.UserWhereInput;
      const overdue = await overdueTodoBlock({ assignee: { is: todoPeople } }, aLocale, a.id, A);
      try {
        const base = await origins.urlFor(a.orgId);
        await notifyEvent(a.id, 'digest.activity', {}, {
          channels: ['email'],
          orgId: a.orgId ?? null,
          dedupeKey: dedupeKeyFor({ kind: 'digest', digest: 'activity-admin', userId: a.id, day: utcDayKey(new Date()) }),
          email: {
            category: 'activity-digest',
            locale: aLocale,
            subject: A.subjectAll,
            html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
              ${worldHeading(brand, esc(A.heading), `<h2 style="color:#2563eb;">${esc(A.heading)}</h2>`)}
              <p>${esc(A.greetingAdmin.replace('{name}', a.fullName))}</p>
              ${activityDigestTable(items, aLocale, A)}
              ${overdue}
              ${ctaBlock({ accent: worldAccent(brand) }, `${base}/admin/mentee-activity`, esc(A.cta))}
            </div>`,
          },
        });
        sent++;
      } catch (e) {
        logger.error('Admin activity digest failed', { error: e });
      }
    }
  }

  return { mentors: mentors.length, admins: admins.length, sent, skipped };
}

// Retention re-consent (GDPR Art. 5(1)(e) + 7): when a candidate's consent is
// older than the retention limit, email them a renewal link, notify them and
// admins in-app, and stamp the send so it isn't repeated. If they don't renew
// within the grace period they surface in the admin retention review for manual
// erasure — nothing is deleted automatically.
/**
 * One in-app summary per org, to that org's admins only, carrying that org's
 * own count (#2542). `counts` is keyed by the subject's org (NULL = the default
 * org's, folded in by tenantAdminIds). Orgs with a zero count hear nothing.
 */
async function notifyAdminsPerOrg(
  counts: Map<string | null, number>,
  type: 'retention.adminSummary' | 're_engagement.adminSummary',
  link: string,
): Promise<void> {
  const byOrg = new Map<string, number>();
  const fallback = await defaultOrgId();
  for (const [org, n] of counts) {
    const key = org || fallback;
    byOrg.set(key, (byOrg.get(key) ?? 0) + n);
  }
  for (const [org, count] of byOrg) {
    if (count <= 0) continue;
    const adminIds = await tenantAdminIds(org);
    await Promise.all(adminIds.map((id) => notify(id, type, { count }, link)));
  }
}

export async function checkRetentionReminders() {
  // Each candidate is held to their OWN org's retention limit (#2628) — the
  // job sweeps every tenant with none bound. The query takes the shortest limit
  // any org has (the latest cutoff, so nobody due is missed) and each row is
  // then checked against its own org's.
  const monthsOf = settingByOrg('retentionMonths');
  const retentionMonthsOf = async (orgId: string | null) => parseInt(await monthsOf(orgId), 10) || 12;
  const cutoffFor = (m: number) => {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - m);
    return cutoff;
  };
  const orgIds = (await prisma.organization.findMany({ select: { id: true } })).map((o) => o.id);
  const months = Math.min(...(await Promise.all([null, ...orgIds].map(retentionMonthsOf))));
  const dueCutoff = cutoffFor(months);

  const candidates = await prisma.user.findMany({
    where: {
      role: 'MENTEE',
      consentAt: { not: null, lt: dueCutoff },
      retentionReminderSentAt: null,
    },
    select: { id: true, orgId: true, fullName: true, email: true, consentAt: true, preferredLanguage: true },
  });
  const users: (typeof candidates[number] & { months: number })[] = [];
  for (const u of candidates) {
    const own = await retentionMonthsOf(u.orgId);
    if (u.consentAt && u.consentAt < cutoffFor(own)) users.push({ ...u, months: own });
  }

  // WORLDS (#2590): the renewal link opens the product the CANDIDATE's account
  // lives in — a legal notice that lands on a site where the person has no
  // account cannot be acted on, and this job sweeps every tenant. Resolved from
  // each candidate's own organization, read for the batch BEFORE the first
  // `retentionReminderSentAt` stamp so a failed read stamps nobody.
  const origins = createOriginBook();
  await origins.prefetch(users.map((u) => u.orgId));
  const brandOf = createBrandBook();
  const dictionaryOf = emailDictionaryMemo();

  // Counted per org (#2542): each org's admins hear how many of THEIR
  // candidates are up for review — the summary used to be one platform-wide
  // count sent to every tenant's admins.
  const remindedByOrg = new Map<string | null, number>();

  let reminded = 0;
  for (const u of users) {
    const renewUrl = `${await origins.urlFor(u.orgId)}/consent/renew?token=${makeConsentRenewToken(u.id)}`;
    // Legal/retention notice — always sent (not gated by marketing opt-out).
    try {
      const brand = await brandOf(u.orgId);
      const loc = resolveLocale(u.preferredLanguage);
      const copy = (await dictionaryOf(loc, u.orgId)).personMail;
      const M = copy.retention;
      const heading = esc(M.heading);
      await sendEmail({
        category: 'retention-reminder',
        locale: loc,
        to: u.email,
        // No userId (essential mail, no footer), so the org names the sender.
        orgId: u.orgId,
        subject: M.subject,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            ${worldHeading(brand, heading, `<h2 style="color:#2563eb;">${heading}</h2>`)}
            <p>${mailHtml(copy.greeting, { name: u.fullName })}</p>
            <p>${mailHtml(M.body, { months: String(u.months) })}</p>
            ${ctaBlock({ accent: worldAccent(brand) }, renewUrl, esc(M.cta))}
            <p style="color:#6b7280;font-size:12px;">${esc(M.footer)}</p>
          </div>`,
      });
    } catch (e) {
      logger.error('checkRetentionReminders email failed', { userId: u.id, error: e });
    }
    await notify(u.id, 'retention.confirm', {}, `/consent/renew?token=${makeConsentRenewToken(u.id)}`);
    await prisma.user.update({ where: { id: u.id }, data: { retentionReminderSentAt: new Date() } });
    reminded += 1;
    remindedByOrg.set(u.orgId, (remindedByOrg.get(u.orgId) ?? 0) + 1);
  }

  // Let each org's admins know how many of their candidates are up for review.
  await notifyAdminsPerOrg(remindedByOrg, 'retention.adminSummary', '/admin/retention');

  return { checked: users.length, reminded, retentionMonths: months, graceDays: RETENTION_GRACE_DAYS };
}

/**
 * "You said to write again — here we are" (#834).
 *
 * Idempotent by `reEngageNotifiedAt`: a tick that runs twice, or a container
 * that restarts mid-run, must not mail the same person twice. The stamp is
 * written per person immediately after their message, not in a batch at the
 * end, so a crash halfway through resumes rather than repeats.
 *
 * Consent is re-checked here (via dueForReminder) rather than trusted from the
 * date that was set months ago: someone can withdraw in between, and the whole
 * promise of the one-click link is that withdrawing actually stops the mail.
 */
export async function checkReEngagementReminders(opts: { userIds?: readonly string[] } = {}) {
  // `userIds`: "Re-invite the bench" (#1778) — the same message, the same
  // consent check and the same stamp, for the given people only.
  const people = await dueForReminder(new Date(), opts);

  // WORLDS (#2590): the one-click "leave the pool" link opens the product the
  // PERSON's account lives in. `dueForReminder()` selects no organization, so it
  // is read here for the whole batch in one query (not one per person), and the
  // origin is resolved per person from it — before the first `reEngageNotifiedAt`
  // stamp, so a failed read stamps nobody.
  const accountOf = new Map(
    people.length
      ? (
          await prisma.user.findMany({
            where: { id: { in: people.map((p) => p.id) } },
            select: { id: true, orgId: true, preferredLanguage: true },
          })
        ).map((u) => [u.id, u] as const)
      : [],
  );
  const origins = createOriginBook();
  await origins.prefetch([...accountOf.values()].map((u) => u.orgId));


  let reminded = 0;
  for (const p of people) {
    const orgId = accountOf.get(p.id)?.orgId ?? null;
    const locale = resolveLocale(accountOf.get(p.id)?.preferredLanguage);
    const leaveUrl = `${await origins.urlFor(orgId)}/re-engage?token=${makeLeaveToken(p.id)}`;
    try {
      const M = (await emailDictionary(locale, orgId)).reEngagementEmail;
      await sendEmail({
        to: p.email,
        // The bespoke leave link in the body stays: it revokes the
        // RE_ENGAGEMENT_POOL *consent*, which is a stronger and different action
        // than "stop this group of mail". The group footer is additive.
        category: 're-engagement',
        userId: p.id,
        // One host per mail (#2495): the footer follows the org the leave link
        // above was resolved from.
        orgId,
        locale,
        subject: M.subject,
        html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          ${p.fullName ? `<p>${esc(interpolate(M.greeting, { name: p.fullName }))}</p>` : ''}
          <p>${esc(M.body)}</p>
          ${p.reEngageNote ? `<p><em>${esc(p.reEngageNote)}</em></p>` : ''}
          <p>${esc(M.leave)} <a href="${leaveUrl}">${esc(M.leaveLink)}</a>.</p>
        </div>`,
      });
    } catch (e) {
      logger.error('checkReEngagementReminders email failed', { userId: p.id, error: e });
    }
    await notify(p.id, 're_engagement.due', {}, '/portal');
    await prisma.user.update({ where: { id: p.id }, data: { reEngageNotifiedAt: new Date() } });
    reminded += 1;
  }

  // Per org (#2542): each org's admins get THEIR pool's count, not the
  // platform's.
  const remindedByOrg = new Map<string | null, number>();
  for (const p of people) {
    const org = accountOf.get(p.id)?.orgId ?? null;
    remindedByOrg.set(org, (remindedByOrg.get(org) ?? 0) + 1);
  }
  await notifyAdminsPerOrg(remindedByOrg, 're_engagement.adminSummary', '/admin/candidates?view=pool');
  return { checked: people.length, reminded };
}

// The title fallback (a requisition without required skills) lives with the
// rest of the match rule in src/lib/requisitionMatchRule.ts (#1401), shared
// with the admin's matching-candidates list.

function escapeMailText(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

// Only an OPEN requisition is hiring: DRAFT is unpublished, and ON_HOLD /
// FILLED / CANCELLED are all "do not send me candidates" (#1387).
const ALERTABLE_REQUISITION_STATUS = 'OPEN';

// The fit score (#2042) a requisition match needs before it is worth an e-mail.
// A nudge threshold only: the admin list and the applicant board still show
// every match, ordered — a low score never removes anybody from a list.
const ALERT_MIN_FIT = 40;

// Premium open-position match alerts (Faz 1, #530). For every company holding
// the COMPANY_NEED_MATCH_ALERTS entitlement, scan the consenting talent pool
// (the same publicProfile-only visibility as talent-pool search) for candidates
// matching an open position, and notify the company's users once per candidate.
// Repeat notifications are prevented by the CompanyNeedAlert dedupe row (the
// unique [companyId, menteeId] insert is the marker — createMany/skipDuplicates
// makes "insert-or-skip" atomic, so a candidate only ever alerts a company once).
//
// Positions come from Requisition ONLY (#1875). Until then the job also read
// the legacy CompanyNeed table (#1387 added Requisition as a second source);
// the admin form no longer writes CompanyNeed and the deploy converts every
// remaining row into a Requisition (backfill 0012, keyed on
// legacyCompanyNeedId), so a converted role still alerts — through the title
// fallback below, since a converted row has no required skills. The
// [companyId, menteeId] dedupe key is unchanged, so nobody already alerted is
// alerted again.
//
// WHO IS ENTITLED (#1733): a company whose ORG may use the feature (its plan or
// an org grant — orgIdsEntitledTo(), the set form of entitled()), OR a company
// with a legacy per-company CompanyEntitlement row (grandfathered, the same
// rule hasFeature() applies).
export async function checkRequisitionMatches() {
  const entitledOrgIds = await orgIdsEntitledTo('COMPANY_NEED_MATCH_ALERTS');
  const companies = await prisma.company.findMany({
    where: {
      AND: [
        { OR: [{ orgId: { in: entitledOrgIds } }, { entitlements: { some: { feature: 'COMPANY_NEED_MATCH_ALERTS' } } }] },
        { requisitions: { some: { status: ALERTABLE_REQUISITION_STATUS } } },
      ],
    },
    select: {
      id: true,
      orgId: true,
      name: true,
      requisitions: {
        where: { status: ALERTABLE_REQUISITION_STATUS },
        // `openings`/`filled` so a role that is open-but-fully-staffed can be
        // dropped: the API accepts status OPEN with filled === openings, and
        // Prisma cannot compare two columns in a `where`, so it is filtered
        // below in JS.
        select: {
          id: true,
          orgId: true,
          title: true,
          openings: true,
          filled: true,
          city: true,
          workMode: true,
          skills: { select: { skillId: true, required: true } },
        },
      },
      users: {
        where: { role: 'COMPANY', isActive: true },
        select: {
          id: true,
          orgId: true,
          email: true,
          fullName: true,
          preferredLanguage: true,
          emailNotifications: true,
          notificationPrefs: true,
        },
      },
    },
  });
  if (companies.length === 0) return { companies: 0, alerts: 0 };

  // The consenting talent pool — publicProfile opt-in AND an active
  // TALENT_POOL_VISIBILITY consent (#527), same visibility rule as talent-pool
  // search.
  const pool = await prisma.user.findMany({
    where: CONSENTING_POOL_WHERE,
    select: {
      id: true,
      orgId: true,
      fullName: true,
      targetPosition: true,
      city: true,
      skills: true,
      skillRows: { select: { skillId: true } },
      // The fit score's stage dimension (#2042).
      menteeRelations: { where: activeRelationWhere(), select: { pipelineStatus: true }, take: 1 },
    },
  });
  if (pool.length === 0) return { companies: companies.length, alerts: 0 };
  const stagesOfOrg = new Map<string, Promise<ResolvedStage[]>>();
  const stagesFor = (orgId: string | null) => {
    const key = orgId ?? '';
    let hit = stagesOfOrg.get(key);
    if (!hit) {
      hit = resolvePipelineStages(orgId);
      stagesOfOrg.set(key, hit);
    }
    return hit;
  };
  // A company is matched against ITS OWN tenant's pool only: this cron binds no
  // tenant context, and an alert naming another tenant's (or world's) candidate
  // is a leak with a /p/<id> link attached. NULL is the default org either side.
  const defaultId = await defaultOrgId();
  const brandOf = createBrandBook();
  const capabilitiesOf = capabilitiesMemo();

  // WORLDS (#2590): the "view profile" link opens the product the COMPANY USER's
  // account lives in, resolved per user from their own organization. Read for
  // every company user up front, before the first dedupe row is inserted (an
  // inserted row is a candidate this company will never be alerted about again).
  const origins = createOriginBook();
  await origins.prefetch(companies.flatMap((company) => company.users.map((u) => u.orgId)));
  const dictionaryOf = emailDictionaryMemo();
  let alerts = 0;
  // Recipients who opted out of match alerts, each on record (#2054).
  let skipped = 0;

  for (const company of companies) {
    // Matching the talent pool against open roles is placement work: an org
    // without the module (a MARKETING sales book) gets no alert at all —
    // skipped before any dedupe row is written, not re-branded.
    if (!(await capabilitiesOf(company.orgId)).includes('placements')) continue;
    // Two kinds of open position (#1821):
    //   - a Requisition with required skills is matched on its CANONICAL skills
    //     (`RequisitionSkill`, #1815) against the candidate's `UserSkill` rows —
    //     `requisitionSkillMatch`, adjacency-aware. This used to be impossible:
    //     the free-text skills could only be substring-matched in both
    //     directions, so "Go" or "R" matched almost every title and the
    //     required skills were left out on purpose. Canonical ids remove that
    //     objection: "Go" is one skill, not two letters.
    //   - a Requisition without skills falls back to its title, against the
    //     candidate's target position only (every row converted from the
    //     legacy CompanyNeed table lands here, #1875).
    const openReqs = company.requisitions.filter((r) => r.filled < r.openings);
    // Still reachable after the OR filter above: a company can match on having
    // open requisitions and then have every one of them fully staffed.
    if (openReqs.length === 0) continue;
    const skillOrg = company.orgId ?? defaultId;
    const allSkillIds = openReqs.flatMap((r) => r.skills.map((x) => x.skillId));
    const edges = allSkillIds.length ? await loadSkillEdges(skillOrg, allSkillIds) : [];
    const stages = await stagesFor(company.orgId);

    for (const cand of pool) {
      if (!sameTenant(cand.orgId, company.orgId, defaultId)) continue;
      // The one requisition rule (#1401) decides who matches; the fit score
      // (#2042) picks the role this candidate fits BEST and is what the mail
      // shows. Below ALERT_MIN_FIT the requisition match is not worth a nudge.
      // The alert stays a nudge: no stage moves, no application is created.
      const candidate = {
        id: cand.id,
        targetPosition: cand.targetPosition,
        skillIds: cand.skillRows.map((r) => r.skillId),
        city: cand.city,
        stageProgress: stageProgressOf(cand.menteeRelations[0]?.pipelineStatus, stages),
      };
      let best: { requisition: (typeof openReqs)[number]; match: RequisitionMatch } | null = null;
      for (const r of openReqs) {
        const m = matchCandidate(
          {
            title: r.title,
            requiredSkillIds: r.skills.map((x) => x.skillId),
            niceSkillIds: r.skills.filter((x) => !x.required).map((x) => x.skillId),
            city: r.city,
            workMode: r.workMode,
          },
          candidate,
          edges
        );
        if (m && m.fit.score >= ALERT_MIN_FIT && (!best || m.fit.score > best.match.fit.score)) best = { requisition: r, match: m };
      }
      const matched = !!best;
      if (!matched) continue;

      // Atomic dedupe: the insert succeeds only the first time; count 0 means
      // this company was already alerted about this candidate — skip silently.
      const created = await prisma.companyNeedAlert.createMany({
        data: [{ companyId: company.id, menteeId: cand.id }],
        skipDuplicates: true,
      });
      if (created.count === 0) continue;

      alerts += 1;
      // What the company was nudged with is kept, per pair (#2042).
      if (best) {
        await recordRequisitionFits(best.requisition.orgId, best.requisition.id, [{ menteeId: cand.id, fit: best.match.fit }]);
      }
      const link = `/p/${cand.id}`;
      for (const u of company.users) {
        await notify(u.id, 'need_match.newCandidate', { candidateName: cand.fullName }, link);
        // 'company-need-alert' is `opportunities`, not `digests` — the stray
        // legacy 'digest' conjunct that used to stand here was reading another
        // group's key and dropping alerts the surfaces showed as ON. It now
        // lives in opportunities.legacy.
        if (!emailGroupAllowedForCategory(u, 'company-need-alert')) {
          // Honoured — and on record (#2054).
          await recordOptOut(u.email, 'company-need-alert', 'A candidate matches your open position (not sent: opted out)');
          skipped++;
        } else {
          const base = await origins.urlFor(u.orgId);
          // In the recipient's language (#1821), naming the skills that matched
          // so the company sees WHY — exact ones, then "related" ones with the
          // required skill they stand in for.
          const locale = resolveLocale(u.preferredLanguage);
          const M = (await dictionaryOf(locale, u.orgId)).notifications.needMatchEmail;
          let skillsLine = '';
          if (best && best.match.via === 'skills') {
            const ids = [...best.match.direct, ...best.match.adjacent.flatMap((x) => [x.skillId, x.via])];
            const names = await skillLabels(skillOrg, ids, locale);
            const name = (id: string) => escapeMailText(names.get(id) ?? id);
            const parts = [
              ...best.match.direct.map(name),
              ...best.match.adjacent.map((x) => M.related.replace('{skill}', name(x.skillId)).replace('{via}', name(x.via))),
            ];
            skillsLine = `<p>${M.skills.replace('{skills}', parts.join(', '))}</p>`;
          }
          // The fit score and the role it is for (#2042) — a rule-satisfaction
          // figure, said as one, never a prediction.
          const fitLine = best
            ? `<p>${M.fit.replace('{score}', String(best.match.fit.score)).replace('{position}', escapeMailText(best.requisition.title))}</p>`
            : '';
          const body = M.body
            .replace('{candidate}', `<strong>${cand.fullName}</strong>`)
            .replace('{company}', company.name)
            .replace('{position}', cand.targetPosition ? ` (${cand.targetPosition})` : '');
          await brandOf(u.orgId).then((brand) => sendEmail({
            category: 'company-need-alert',
            userId: u.id,
            // One host per mail (#2495): the footer follows the same org as `base`.
            orgId: u.orgId,
            to: u.email,
            subject: M.subject,
            html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              ${worldHeading(brand, M.heading, `<h2 style="color:#2563eb;">${M.heading}</h2>`)}
              <p>${M.greeting.replace('{name}', u.fullName)}</p>
              <p>${body}</p>
              ${fitLine}
              ${skillsLine}
              <p><a href="${base}${link}">${M.cta}</a></p>
            </div>`,
          })).catch((error) => {
            logger.error('checkRequisitionMatches email failed', { companyId: company.id, userId: u.id, error });
          });
        }
      }
    }
  }

  return { companies: companies.length, alerts, skipped };
}

// Weekly missing-document reminders (#811). Completion is derived live from
// requirements + uploaded documents; this job stores only per-week delivery
// claims so overlapping/manual cron runs cannot notify the same recipient twice.
export async function sendWeeklyMissingDocumentReminders(now = new Date()) {
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = weekStart.getUTCDay();
  weekStart.setUTCDate(weekStart.getUTCDate() - ((day + 6) % 7));

  const orgs = await prisma.organization.findMany({
    where: { documentRequirements: { some: { active: true, mandatory: true } } },
    select: { id: true },
  });
  // WORLDS (#2590): each RECIPIENT's link opens the product their own account
  // lives in — the mentee and the mentors on their relations are resolved
  // separately from their own `orgId`, one batched read per page below.
  const origins = createOriginBook();
  const capabilitiesOf = capabilitiesMemo();
  let claims = 0;
  let notified = 0;
  let emailed = 0;

  const remindTenant = async (org: { id: string }) => {
    let page = 1;
    let eligibleUserCount = 0;
    do {
      const result = await bulkMissingRequirements({ orgId: org.id, role: 'MENTEE', page, pageSize: 100, locale: defaultLocale });
      eligibleUserCount = result.eligibleUserCount;
      const mentees = await prisma.user.findMany({
        where: { id: { in: result.rows.map((row) => row.user.id) }, isActive: true },
        select: {
          id: true, fullName: true, email: true, orgId: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true,
          menteeRelations: {
            where: { status: 'ACTIVE', mentor: { isActive: true } },
            select: { id: true, lifecycleState: true, mentor: { select: { id: true, fullName: true, email: true, orgId: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true } } },
          },
        },
      });
      const byId = new Map(mentees.map((mentee) => [mentee.id, mentee]));
      // Before this page's claims, so a failed read leaves them unwritten.
      await origins.prefetch(
        mentees.flatMap((mentee) => [mentee.orgId, ...mentee.menteeRelations.map((relation) => relation.mentor.orgId)]),
      );

      for (const row of result.rows) {
        const mentee = byId.get(row.user.id);
        if (!mentee) continue;
        // A paused pair is not chased (#1772): a mentee whose only live
        // pairings are all paused gets no reminder, and a paused pairing's
        // mentor is not copied. A mentee with no pairing at all still is —
        // role-based requirements do not depend on one.
        const unpaused = mentee.menteeRelations.filter((relation) => relation.lifecycleState !== PAUSED);
        if (mentee.menteeRelations.length > 0 && unpaused.length === 0) continue;
        const recipients = [
          { ...mentee, relationId: null },
          ...unpaused.map((relation) => ({ ...relation.mentor, relationId: relation.id })),
        ]
          .filter((recipient, index, all) => all.findIndex((candidate) => candidate.id === recipient.id) === index);
        for (const requirement of row.missing) {
          for (const recipient of recipients) {
            const claim = await prisma.documentRequirementReminder.createMany({
              data: [{ requirementId: requirement.id, menteeId: mentee.id, recipientId: recipient.id, weekStart }],
              skipDuplicates: true,
            });
            if (claim.count === 0) continue;
            claims++;
            const locale: Locale = isLocale(recipient.preferredLanguage) ? recipient.preferredLanguage : defaultLocale;
            const t = getDictionary(locale).documentRequirements;
            const label = requirement.labels[locale] || requirement.labels.en || requirement.key;
            const isMentee = recipient.id === mentee.id;
            // A MARKETING rep's record is /sales/leads/<id>, never the mentor
            // module their shell would bounce them out of (notificationLink).
            const link = isMentee
              ? '/portal/profile#documents'
              : notificationLink(
                  'MENTOR',
                  'relation',
                  { relationId: recipient.relationId ?? undefined },
                  { capabilities: await capabilitiesOf(org.id) },
                );
            await notify(
              recipient.id,
              isMentee ? 'missing_document.self' : 'missing_document.mentor',
              isMentee ? { requirement: label } : { mentee: mentee.fullName, requirement: label },
              link
            );
            notified++;

            if (!recipient.email || !emailAllowed(recipient, 'documents') || !emailGroupAllowedForCategory(recipient, 'document-reminder')) continue;
            try {
              const brand = await emailBrand(recipient.orgId);
              const base = await origins.urlFor(recipient.orgId);
              // Through the router (#1711), the same event as the bell above; the
              // weekly claim row already made this send once per week.
              const mail = {
                channels: ['email'] as const,
                orgId: recipient.orgId,
                email: {
                category: 'document-reminder',
                locale: recipient.preferredLanguage,
                fromName: brand.name,
                subject: t.reminderSubject.replace('{requirement}', label),
                html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
                  ${brandHeader(brand, t.reminderHeading)}
                  <p>${esc(t.reminderGreeting.replace('{name}', recipient.fullName))}</p>
                  <p>${esc(t.reminderBody.replace('{requirement}', label).replace('{mentee}', mentee.fullName))}</p>
                  ${ctaBlock(brand, `${base}${link}`, t.reminderCta)}
                </div>`,
                },
              };
              if (isMentee) await notifyEvent(recipient.id, 'missing_document.self', { requirement: label }, mail);
              else await notifyEvent(recipient.id, 'missing_document.mentor', { mentee: mentee.fullName, requirement: label, relationId: recipient.relationId ?? undefined }, mail);
              emailed++;
            } catch (error) {
              logger.error('Missing document reminder email failed', { menteeId: mentee.id, recipientId: recipient.id, requirementId: requirement.id, error });
            }
          }
        }
      }
      page++;
    } while ((page - 1) * 100 < eligibleUserCount);
  };

  const failures = sweepFailures('documents.missingReminders');
  for (const org of orgs) await failures.step({ orgId: org.id }, () => remindTenant(org));
  failures.rethrow();
  return { organizations: orgs.length, claims, notified, emailed, weekStart };
}

// The weekly analytics report (#541) is a report subscription now (#1905):
// every reader of the old Monday mail was seeded a `pipeline-summary`
// subscription (src/lib/jobs/reportSubscriptions.ts → seedLegacyWeeklyReports),
// sent by the hourly subscription job. docs/report-subscriptions.md.

// Unread-message digest (#667): once an hour, gather messages that have been
// unread for over UNREAD_DIGEST_AFTER_MIN minutes and not yet digested, group by
// recipient, and send ONE summary email (opt-in). Complements the instant in-app
// notification without spamming per message. Idempotent via Message.digestedAt,
// so a message is never included in more than one digest.
const UNREAD_DIGEST_AFTER_MIN = 60;

// How far back the digest looks (#2951). A message is only stamped digested
// once its recipient's digest actually left (SENT, or QUEUED and on its way),
// so a recipient whose digest did not go — opted out, refused for good — keeps
// unstamped messages. This window bounds both what each hourly run re-reads
// for them and the backlog a later digest could carry: a week-old unread line
// is not news any more.
const UNREAD_DIGEST_LOOKBACK_DAYS = 7;

export async function sendUnreadMessageDigests() {
  const now = new Date();
  const cutoff = new Date(now.getTime() - UNREAD_DIGEST_AFTER_MIN * 60 * 1000);
  const lookback = new Date(now.getTime() - UNREAD_DIGEST_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  // #1720: `preferredLanguage` was not selected here either — the highest-volume
  // mail in the app went out in English to everyone. Both sides of a relation
  // are loaded through this select, and the digest is rendered once per
  // recipient, so each half reads its own language.
  const userSelect = { id: true, orgId: true, fullName: true, email: true, emailNotifications: true, notificationPrefs: true, preferredLanguage: true } as const;
  const msgs = await prisma.message.findMany({
    // relationId is nullable since #768; the digest covers mentorship threads
    // only, so conversation-only messages are skipped (and left un-digested for
    // the conversation-layer digest to pick up later).
    where: { readAt: null, digestedAt: null, deletedForEveryoneAt: null, createdAt: { lt: cutoff, gte: lookback }, relationId: { not: null } },
    orderBy: { createdAt: 'asc' },
    include: {
      relation: { include: { mentor: { select: userSelect }, mentee: { select: userSelect } } },
    },
  });

  // Group unread messages by recipient (the participant who is NOT the sender).
  type Recipient = NonNullable<(typeof msgs)[number]['relation']>['mentor'];
  const byRecipient = new Map<
    string,
    { recipient: Recipient; items: { relationId: string; from: string; preview: string }[]; ids: string[] }
  >();
  const allIds: string[] = [];
  // What is stamped digested at the end (#2951): muted lines (a mute is a
  // decision, not a postponement) and the lines of every recipient whose
  // digest actually left. Nothing else — a digest that did not go out keeps
  // its lines for the next run.
  const stampIds: string[] = [];

  // Muted threads (#1609): a recipient who muted the pair's conversation gets
  // no digest line for it. Read once for the batch. A mentorship thread's
  // messages may not carry the conversation id yet (it is adopted lazily,
  // #1156), so the pair's directKey identifies the thread as well. The skipped
  // lines are still marked digested below — a mute is not a postponement, and
  // unmuting must not deliver a backlog of old digests.
  const recipientIds = [...new Set(msgs.flatMap((m) => (m.relation ? [m.senderId === m.relation.mentorId ? m.relation.menteeId : m.relation.mentorId] : [])))];
  const mutedRows = recipientIds.length
    ? await prisma.conversationParticipant.findMany({
        where: { userId: { in: recipientIds }, mutedUntil: { gt: now } },
        select: { userId: true, conversationId: true, conversation: { select: { directKey: true } } },
      })
    : [];
  const mutedThreads = new Set(
    mutedRows.flatMap((r) => [`c:${r.conversationId}|${r.userId}`, ...(r.conversation.directKey ? [`d:${r.conversation.directKey}|${r.userId}`] : [])]),
  );

  for (const m of msgs) {
    const rel = m.relation;
    // Defensive: the query filters relationId out, so this cannot normally fire.
    if (!rel) continue;
    allIds.push(m.id);
    const recipient = m.senderId === rel.mentorId ? rel.mentee : rel.mentor;
    const sender = m.senderId === rel.mentorId ? rel.mentor : rel.mentee;
    // No address: nobody can ever be mailed this line, so it is settled.
    if (!recipient?.email) {
      stampIds.push(m.id);
      continue;
    }
    if (
      (m.conversationId && mutedThreads.has(`c:${m.conversationId}|${recipient.id}`)) ||
      mutedThreads.has(`d:${directKeyFor(rel.mentorId, rel.menteeId)}|${recipient.id}`)
    ) {
      stampIds.push(m.id);
      continue;
    }
    const entry = byRecipient.get(recipient.id) ?? { recipient, items: [], ids: [] };
    entry.ids.push(m.id);
    entry.items.push({
      relationId: rel.id,
      // In the recipient's language too — a deleted sender should not be the one
      // English word in an otherwise Turkish digest (#1720).
      from:
        sender?.fullName ??
        getDictionary(resolveLocale(recipient.preferredLanguage)).notifications.unreadDigestEmail.unknownSender,
      preview: m.body.slice(0, 120),
    });
    byRecipient.set(recipient.id, entry);
  }

  // WORLDS (#2590): the digest's message and mark-as-read links open the product
  // the RECIPIENT's account lives in, resolved per recipient from their own
  // `orgId`. Read for the whole batch before anything is marked digested.
  const origins = createOriginBook();
  await origins.prefetch([...byRecipient.values()].map((entry) => entry.recipient.orgId));
  const brandOf = createBrandBook();

  // An environment that can never deliver (demo, no SMTP) settles every line as
  // before: a retry there is the same SKIPPED, written to the ledger again
  // every hour.
  const neverDelivers = IS_DEMO_MODE || !process.env.SMTP_USER;
  let sent = 0;
  for (const { recipient, items, ids } of byRecipient.values()) {
    // The mail's taxonomy home is `digests`, and that is the only thing checked
    // here. The legacy 'messages' key existing opt-outs are recorded under maps
    // to direct_messages, so as a conjunct it suppressed a digest the surfaces
    // showed as ON; it is listed in digests.legacy instead.
    if (!emailGroupAllowedForCategory(recipient, 'unread-digest')) continue;
    // LOCALE (#1720): a message recipient is always a registered participant of
    // the relation, so their own stored preference is the only input.
    const rLocale = resolveLocale(recipient.preferredLanguage);
    const base = await origins.urlFor(recipient.orgId);
    const U = getDictionary(rLocale).notifications.unreadDigestEmail;
    const one = items.length === 1;
    const rows = items
      .map((it) => {
        const safe = it.preview.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string));
        // Deliberately NO per-line reaction links here, unlike the live
        // notification. A five-item digest would carry 25 extra links, and a
        // high link count is one of the strongest spam signals there is —
        // exactly what this whole change set exists to avoid. The digest is a
        // "what did I miss" summary; reacting belongs on the message email.
        return `<li style="margin-bottom:8px;"><strong>${it.from}:</strong> ${safe || esc(U.attachment)} — <a href="${base}/messages/${it.relationId}">${esc(U.open)}</a></li>`;
      })
      .join('');
    // One link that clears the whole summary. Every item here belongs to the
    // same recipient, so marking each distinct thread read covers all of them.
    const relationIds = [...new Set(items.map((it) => it.relationId))];
    const markAllHtml = relationIds
      .map(
        (relationId, i) =>
          `<a href="${markReadUrl(relationId, recipient.id, base)}" style="color:#6b7280;">${esc(
            relationIds.length === 1 ? U.markOne : U.markNth.replace('{n}', String(i + 1)),
          )}</a>`,
      )
      .join(' · ');
    try {
      const brand = await brandOf(recipient.orgId);
      const delivery = await sendEmail({
        to: recipient.email!,
        userId: recipient.id,
        orgId: recipient.orgId,
        category: 'unread-digest',
        // One digest per recipient per hour on the queue (#2951): a run that
        // fires twice in the hour queues it once.
        dedupeKey: dedupeKeyFor({
          kind: 'digest',
          digest: 'unread',
          userId: recipient.id,
          day: now.toISOString().slice(0, 13),
        }),
        locale: rLocale,
        // One and many are separate keys, not an appended "s": Turkish puts the
        // count before an uninflected noun and German inflects the noun itself.
        subject: one ? U.subjectOne : U.subjectMany.replace('{n}', String(items.length)),
        html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
          ${worldHeading(brand, esc(U.heading), `<h2 style="color:#2563eb;">${esc(U.heading)}</h2>`)}
          <p>${esc(
            (one ? U.greetingOne : U.greetingMany.replace('{n}', String(items.length))).replace(
              '{name}',
              recipient.fullName,
            ),
          )}</p>
          <ul style="padding-left:18px;">${rows}</ul>
          <p style="font-size:13px;color:#6b7280;">${markAllHtml}</p>
          <p style="font-size:12px;color:#9ca3af;">${esc(U.footer)}</p>
        </div>`,
      });
      // SENT, or QUEUED and on its way: these lines are digested. SKIPPED is
      // not — the lines wait for a run whose digest leaves (#2951).
      if (delivery !== 'SKIPPED') stampIds.push(...ids);
      if (delivery !== 'SKIPPED') sent++;
    } catch (e) {
      // A permanent refusal (a 5xx for this mailbox) is final: stamp the lines,
      // or the next hourly run builds a fresh digest under a new hour key and
      // bounces off the same mailbox again for the whole lookback week — the
      // reputation damage this queue exists to prevent. Only a failure that a
      // later run could get past leaves them unstamped. Never the relay's text:
      // it can echo the address.
      const cls = classifySmtpError(e);
      if (!cls.retryable) stampIds.push(...ids);
      logger.error('Unread message digest failed', {
        kind: cls.kind,
        reason: cls.reason,
        settled: !cls.retryable,
        rcpt: recipientHash(recipient.email ?? '').slice(0, 16),
      });
    }
  }

  // Stamp what was settled above — and ONLY that (#2951). This used to stamp
  // every considered message, so a recipient whose digest failed lost those
  // lines for good. An opted-out recipient's lines stay unstamped too and age
  // out of the lookback window; switching the digest back on brings at most a
  // week of them.
  if (neverDelivers) stampIds.push(...[...byRecipient.values()].flatMap((entry) => entry.ids));
  const toStamp = [...new Set(stampIds)];
  for (let i = 0; i < toStamp.length; i += 1000) {
    await prisma.message.updateMany({ where: { id: { in: toStamp.slice(i, i + 1000) } }, data: { digestedAt: now } });
  }
  return { sent, considered: allIds.length, digested: toStamp.length };
}

// How long a delivery-log row is kept (#1211). The log exists to answer "did
// our mail go out?", and that question is asked within hours of a problem —
// but every row holds a recipient address, so keeping them forever would build
// a second, unmanaged store of personal data next to the one the retention
// rules already govern.
export const EMAIL_LOG_RETENTION_DAYS = 90;

/**
 * Prune the delivery ledger. Called by the daily retention job (#1678), which
 * registers it as the `emailLog` entry of the one retention registry — this is
 * no longer a line inside the 09:00 mail tick.
 *
 * Batched since #1678, and the reason is the first run rather than the steady
 * state: after a year of unpruned growth a single `DELETE ... WHERE createdAt <
 * ?` locks every matched row for the length of the statement, and every mail
 * being logged queues behind it. The steady state is a few hundred rows a day
 * either way.
 */
export async function pruneEmailLog(
  retentionDays: number = EMAIL_LOG_RETENTION_DAYS,
  opts: { batchSize?: number; budget?: number } = {}
) {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const { processed, capped } = await pruneInBatches({
    batchSize: opts.batchSize,
    budget: opts.budget,
    selectIds: async (take) =>
      (
        await prisma.emailLog.findMany({
          where: { createdAt: { lt: cutoff } },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
          take,
        })
      ).map((r) => r.id),
    handleBatch: async (ids) => (await prisma.emailLog.deleteMany({ where: { id: { in: ids } } })).count,
  });
  return { deleted: processed, cutoff, capped };
}
