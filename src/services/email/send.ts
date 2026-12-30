import { resolveMailIdentity } from '@/lib/orgMailIdentity';
import { platformFromIdentity } from '@/lib/orgMailIdentityRule';
import { subscriberDeliveryAllowed } from '@/lib/subscriberDelivery';
import type { Transporter } from 'nodemailer';
import addressparser from 'nodemailer/lib/addressparser';
import { suppressedAmong } from '@/lib/emailSuppression';
import { suppressedLogReason } from '@/lib/emailSuppressionRule';
import { prisma } from '@/lib/prisma';
import { isOrgArchived } from '@/lib/orgArchive';
import { logger } from '@/lib/logger';
import { type EmailHealth, getEmailHealth } from '@/lib/emailHealth';
import { logActivity } from '@/lib/activity';
import { runUnscoped } from '@/lib/tenantAmbient';
import { getOrgBranding } from '@/lib/orgBranding';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import {
  dedupeKeyFor,
  opsAlertWindow,
  type MailLane,
  unmailableRecipient,
  effectiveLane,
  classifySmtpError,
  recipientHash,
  budgetNameFor,
  budgetConfig,
} from '@/lib/mailDeliveryRule';
import { mailDocument, htmlToText } from '@/lib/mailHtml';
import { createMeterObserver, type MeterObserver } from '@/lib/mailMeterObserver';
import { decayPause, spendToken, readBudgetState } from '@/lib/mailBudgetStore';
import { fallbackRef, mailPolicy, INLINE_PACE_MAX_WAIT_MS, breakerOpen, firstQueuedRunAt, INLINE_FALLBACK_DELAY_MS } from '@/lib/mailWorkerRule';
import { type EnqueueMailOptions, canQueue, enqueueMail, cancelQueuedMail, type DrainDeps } from '@/lib/mailOutbox';
import { type EmailGroupId, type EmailPrefUser, groupForCategory, emailGroupAllowed, isBulkGroup } from '@/lib/emailGroups';
import { SWITCHED_OFF_SELECT, switchedOffRefuses } from '@/lib/switchedOffAccount';
import type { World } from '@/lib/hostWorld';
import { toVerticalKey, DEFAULT_VERTICAL } from '@/lib/verticals';
import { holdIfRequired } from '@/lib/outboundDrafts';
import { outboundBlockedReason } from '@/lib/outboundApprovalRule';
import { customerMailLocked } from '@/lib/customerMailLock';
import { CUSTOMER_MAIL_LOCK_REASON } from '@/lib/customerMailLockRule';
import {
  type MailTransport,
  type PreparedEmail,
  transportFor,
  fromIdentity,
  type DeliveryMode,
  transportForMail,
  noteAuthFailure,
  failoverEnvelope,
} from './transport';
import { unsubscribable, optOutParts } from './unsubscribe';
import { appUrlFor, appUrlForWorld } from './links';
import { resolveLocale } from './layout';

/** Resolves once the meter has written everything this process observed so
 *  far. Test seam: a spec that reads the budget row waits for it first. */
export function mailMeterIdleForTests(): Promise<void> {
  return meterObserver.idle();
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
export async function recipientSenderName(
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
              ...SWITCHED_OFF_SELECT,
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
    // An account somebody switched off gets no scheduled mail (#4498): its links
    // lead to a sign-in that refuses the person. Bulk groups only — an answer to
    // something that person did still leaves. A broadcast that hands over `prefs`
    // has already selected active accounts.
    if (switchedOffRefuses(stored, { bulkGroup: isBulkGroup(groupId!), category })) {
      await recordEmail(to, subject, category, 'SKIPPED', transport, 'Account switched off', { orgId: orgId ?? storedOrg?.orgId, userId });
      return { status: 'SKIPPED' };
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
  const effectiveOrgId = orgId !== undefined ? orgId : tenantOrgId;
  const platform = fromIdentity(senderName || null, transport);
  const identity = await resolveMailIdentity(effectiveOrgId, transport, senderName || null, platform);
  const sender = identity.from;

  return {
    status: 'READY',
    prepared: {
      ...(effectiveOrgId ? { mailIdentity: { platform, transport, barePlatform: senderName === false, explicitReplyTo: !!replyTo } } : {}),
      ...(subscriberId ? { subscriberId } : {}),
      to,
      subject,
      category,
      transport,
      lane: effectiveLane(category, lane),
      group: groupId ?? null,
      userId: userId ?? null,
      orgId: effectiveOrgId,
      world: storedWorld ?? null,
      message: {
        // `false`: the recipient's world could not be read — a bare address names
        // no product, where the default name might name the wrong one. An object,
        // not a formatted string, so a tenant brand with a comma or a quote in it
        // is encoded by nodemailer instead of splitting the header.
        from: !sender.address ? '' : senderName === false && identity.source === 'platform' ? sender.address : { name: sender.name, address: sender.address },
        to,
        subject,
        html: mailDocument(body, { subject, locale: locale ? resolveLocale(locale) : null }),
        text: htmlToText(body),
        ...((replyTo || identity.replyTo) ? { replyTo: replyTo || identity.replyTo } : {}),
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
    await transporterFor.sendMail(await currentMailIdentity(prepared));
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
// Approval/queue envelopes can outlive proof. Re-resolve immediately before
// transmission, also after a primary→bulk failover. Channel selection is untouched.
async function currentMailIdentity(prepared: PreparedEmail): Promise<PreparedEmail['message']> {
  if (!prepared.orgId || !prepared.mailIdentity) return prepared.message;
  const meta = prepared.mailIdentity;
  const platform = meta.transport === prepared.transport ? meta.platform
    : platformFromIdentity(meta.platform.name, prepared.transport);
  const identity = await resolveMailIdentity(prepared.orgId, prepared.transport, platform.name, platform, true);
  const from = !identity.from.address ? '' : meta.barePlatform && identity.source === 'platform'
    ? identity.from.address : identity.from;
  const { replyTo, ...message } = prepared.message;
  const resolvedReply = meta.explicitReplyTo ? replyTo : identity.replyTo;
  return { ...message, from, ...(resolvedReply ? { replyTo: resolvedReply } : {}) };
}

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
  await (via ?? transportForMail(prepared, mode)).sendMail(await currentMailIdentity(prepared));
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
