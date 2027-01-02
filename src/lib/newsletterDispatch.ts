import { defaultOrgId } from '@/lib/defaultOrg';
import { Prisma } from '@prisma/client';
import { HAS_LOGIN_WHERE } from '@/lib/menteeAccount';
import { prisma } from '@/lib/prisma';
import { logger } from '@/lib/logger';
import { logActivity } from '@/lib/activity';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import { getOrgBranding, type OrgBranding } from '@/lib/orgBranding';
import { brandAssetPath } from '@/lib/brandRule';
import { mailAccentFor } from '@/lib/accent';
import { orgsWithOwnSetting, resolveSettingRaw } from '@/lib/settingsResolver';
import { broadcastMonth, checkBroadcastQuota, type BroadcastQuotaCheck } from '@/lib/broadcastQuota';
import { buildNewsletterQuotaHoldAlert, runNewsletterTick } from '@/lib/newsletterQuotaHold';
import { getDictionary } from '@/i18n/dictionaries';
import { defaultLocale, type Locale } from '@/i18n/config';
import { appUrlFor, sendEmail } from '@/services/emailService';
import { dedupeKeyFor, opsAlertWindow } from '@/lib/mailDeliveryRule';
import { newsletterSendRef } from '@/lib/mailRefHooks';
import { reconcileQueuedMail } from '@/lib/mailOutbox';
import { fanOutWidth, mailPolicy } from '@/lib/mailWorkerRule';
import { mapWithConcurrency } from '@/lib/bulkInvite';
import { renderNewsletterHtml, type NewsletterEmailLabels } from '@/lib/newsletterEmail';
import { nextUnusedTemplate } from '@/lib/newsletterContent';
import { verticalFor } from '@/lib/verticalContext';
import {
  newsletterArchiveUrl,
  newsletterPreferencesUrl,
  newsletterUnsubscribeUrl,
} from '@/lib/newsletterTokens';
import {
  NEWSLETTER_EMAIL_CATEGORY,
  audienceRoles,
  canonicalNewsletterContent,
  normalizeNewsletterContent,
  resolveNewsletterContent,
  resolveNewsletterLocale,
  showsMentorNote,
  type NewsletterAudience,
  type NewsletterIssueContent,
  type NewsletterVariants,
} from '@/lib/newsletter';

/**
 * Sending a newsletter issue, and the schedule that does it unattended (#1469).
 *
 * ── WHY THIS IS NOT IN emailService.ts ─────────────────────────────────────
 * emailService owns the transport (two SMTP channels, the delivery log, the
 * health alerts). This file is a *consumer* of it. Keeping the dependency
 * one-way means the newsletter can import `sendEmail` without emailService
 * importing anything back — no import cycle. The schedules are the queued jobs
 * `newsletter.dispatch` / `newsletter.queue` (src/jobs/platform.ts, #1677),
 * which import this file; nothing here imports src/jobs.
 *
 * ── WHY A PER-RECIPIENT ROW ────────────────────────────────────────────────
 * `NewsletterSend` is written before the counters are updated and is unique per
 * (issue, address). That single constraint buys two things at once:
 *
 *   1. A dispatch run that dies half-way can simply be re-run — everyone
 *      already mailed is skipped, nobody gets the issue twice.
 *   2. The sent history survives EmailLog's 90-day pruning, so "which issues
 *      has this person been sent?" stays answerable.
 *
 * The row is written AFTER the mail, so on its own it does not keep two runs that
 * overlap from mailing the same person. The claim below does (#4506): a run
 * that is still going keeps its issue fresh, and only a stale one is resumed.
 */

// How many sends are in flight at once follows `MAIL_QUEUE_LANES` (#2951,
// `fanOutWidth`): with BULK on the mail queue each recipient is one enqueue,
// the drain paces the relay, and the fan-out goes one at a time. With BULK
// still inline it keeps the four it always had — small, because this rides the
// bulk SMTP channel, but not sequential: an admin's "send now" waits for it.

/**
 * How a live run is told from a dead one (#4506). The run touches its issue
 * (`updatedAt`) every HEARTBEAT_MS while it sends; a SENDING issue nobody has
 * touched for STALE_RUN_MS was left behind by a process that died.
 */
const HEARTBEAT_MS = 60_000;
export const STALE_RUN_MS = 5 * 60_000;

export interface NewsletterDispatchResult {
  newsletterId: string;
  /** Recipients considered — i.e. active users in the audience with an address. */
  recipients: number;
  sent: number;
  failed: number;
  skipped: number;
  /**
   * Of `sent`, how many are on the mail queue rather than already handed to
   * the relay (#2951) — each recipient's NewsletterSend row says QUEUED until
   * the drain settles it. Absent on a no-op.
   */
  queued?: number;
  /** True when the issue was already sent, canceled, or still a draft. */
  noop?: boolean;
  reason?: string;
  /**
   * Set only when `reason` is `'broadcast_quota_exceeded'`: the band of the
   * first tenant in the audience that would be crossed, so the route can return
   * a 403 the admin can act on instead of a bare refusal (#1754).
   */
  quota?: BroadcastQuotaCheck;
}

/** The mail chrome for one recipient's language. */
function labelsFor(locale: Locale): NewsletterEmailLabels {
  const n = getDictionary(locale).newsletter;
  return {
    kicker: n.emailKicker,
    actionTitle: n.emailActionTitle,
    mentorTitle: n.emailMentorTitle,
    footerWhy: n.emailFooterWhy,
    archiveLink: n.emailArchiveLink,
    preferencesLink: n.emailPreferencesLink,
    unsubscribeLink: n.emailUnsubscribeLink,
  };
}

export const NEWSLETTER_IMAGE_CID = 'newsletter-hero';
const IMAGE_CID = NEWSLETTER_IMAGE_CID;

/** Derived from the allow-listed MIME type, never from the uploaded filename. */
export function newsletterImageFilename(contentType: string): string {
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[contentType] ?? 'img';
  return `newsletter.${ext}`;
}

interface Recipient {
  id: string;
  email: string;
  role: string;
  /** Which tenant's brand this person's copy carries. Null → product default. */
  orgId: string | null;
  preferredLanguage: string | null;
  emailNotifications: boolean | null;
  notificationPrefs: Prisma.JsonValue;
}

/**
 * Resolved branding for one dispatch run, memoised by `orgId` (`''` = no org).
 *
 * The brand has to be resolved per RECIPIENT (#1667): one issue fans out across
 * people who may belong to different organizations, so a single lookup hoisted
 * out of the send loop would stamp whoever happened to be first onto everybody
 * else's copy. Resolving inside the loop is correct but would read a row per
 * recipient; this keeps the correctness and pays one query per *tenant* — the
 * 400 members of one org cost one lookup.
 *
 * It caches the promise rather than the value, so concurrent renders (the
 * preview, a test send) share a single query instead of racing to issue the
 * same one.
 *
 * Created per run and never at module scope: branding edited between two issues
 * must show up in the second one.
 */
export type NewsletterBrandCache = Map<string, Promise<OrgBranding>>;

export function newNewsletterBrandCache(): NewsletterBrandCache {
  return new Map();
}

function brandFor(orgId: string | null | undefined, cache?: NewsletterBrandCache): Promise<OrgBranding> {
  const key = orgId ?? '';
  const hit = cache?.get(key);
  if (hit) return hit;
  const pending = getOrgBranding(orgId ?? null);
  cache?.set(key, pending);
  return pending;
}

/**
 * The origin the links in ONE recipient's copy open on (#2590): the product that
 * recipient's account lives in — the footer's unsubscribe, archive and
 * preferences links, and the List-Unsubscribe URL in the header.
 *
 * Resolved per RECIPIENT from their organization, never once per issue: an
 * issue is filed under one tenant and normally reaches only that tenant's
 * members, but the function that renders a copy is also the preview and the
 * admin test send, and nothing about it should assume the audience is a single
 * world. Memoised per run exactly like the brand — same key, same lifetime, and
 * the same reason (the 400 members of one org must cost one lookup, not 400) —
 * but kept in a side table keyed by the run's cache object so the exported
 * `NewsletterBrandCache` type, which callers construct, does not change shape.
 *
 * A reader whose account is in the INTERNSHIP world (or has no org) gets the
 * origin these links always carried; only a non-default world differs.
 */
const originMemo = new WeakMap<NewsletterBrandCache, Map<string, Promise<string>>>();

function originFor(orgId: string | null | undefined, cache?: NewsletterBrandCache): Promise<string> {
  if (!cache) return appUrlFor(orgId);
  let perRun = originMemo.get(cache);
  if (!perRun) {
    perRun = new Map();
    originMemo.set(cache, perRun);
  }
  const key = orgId ?? '';
  const hit = perRun.get(key);
  if (hit) return hit;
  const pending = appUrlFor(orgId);
  perRun.set(key, pending);
  return pending;
}

/**
 * Render one recipient's copy. Exported because the admin preview and the test
 * send have to show *exactly* what a real recipient would get — a preview built
 * by a second code path is a preview of nothing.
 */
export async function renderNewsletterFor(options: {
  variants: NewsletterVariants;
  canonical: NewsletterIssueContent;
  audience: NewsletterAudience;
  role: string;
  preferredLanguage: string | null | undefined;
  /** `cid:` for a real send, a browser-loadable URL for the preview, null for neither. */
  imageSrc?: string | null;
  imageAlt?: string | null;
  /** Omitted for the preview: there is no subscription to cancel from there. */
  userId?: string | null;
  /**
   * The reader's tenant. Their organization's name, logo and accent brand this
   * copy; null (no org, or a caller with no tenant context) keeps the product
   * default, which is what a single-tenant install has always sent.
   */
  orgId?: string | null;
  /** Per-run memo, so a fan-out over one tenant reads its branding once. */
  brandCache?: NewsletterBrandCache;
}): Promise<{ subject: string; html: string; locale: Locale }> {
  const { variants, canonical, audience, role, preferredLanguage, imageSrc, imageAlt, userId, orgId, brandCache } = options;
  const locale = resolveNewsletterLocale(variants, preferredLanguage);
  const content = resolveNewsletterContent(variants, canonical, preferredLanguage);
  const brand = await brandFor(orgId, brandCache);
  const origin = await originFor(orgId, brandCache);

  return {
    subject: content.subject,
    locale,
    html: renderNewsletterHtml({
      locale,
      content,
      // A tenant that set no brand colour takes its world's mail accent, so a
      // marketing copy takes the marketing accent rather than the internship blue.
      // An uploaded mark (#2922) stands in for a logo URL the tenant never set.
      brand: {
        name: brand.name,
        accent: brand.color ?? mailAccentFor(brand.vertical),
        logoUrl: brand.logoUrl ?? (brand.markVersion ? `${origin}${brandAssetPath(brand.markVersion, 'mark-128')}` : null),
      },
      labels: labelsFor(locale),
      withMentorNote: showsMentorNote(audience, role),
      imageSrc: imageSrc ?? null,
      imageAlt: imageAlt ?? null,
      archiveUrl: newsletterArchiveUrl(origin),
      preferencesUrl: newsletterPreferencesUrl(origin),
      unsubscribeUrl: userId ? newsletterUnsubscribeUrl(userId, origin) : null,
    }),
  };
}

/** The active members of one tenant in an audience who can sign in. */
async function audienceMembers(orgId: string | null, audience: string): Promise<Recipient[]> {
  const roles = audienceRoles(audience as NewsletterAudience);
  return (await prisma.user.findMany({
    where: { isActive: true, ...HAS_LOGIN_WHERE, role: { in: roles as ('MENTEE' | 'MENTOR')[] }, orgId },
    select: { id: true, email: true, role: true, orgId: true, preferredLanguage: true, emailNotifications: true, notificationPrefs: true },
  })) as Recipient[];
}

/** How many people an issue sent now would mail, and how many of the audience have unsubscribed. */
export async function newsletterReach(orgId: string | null, audience: NewsletterAudience): Promise<{ recipients: number; optedOut: number }> {
  const users = (await audienceMembers(orgId, audience)).filter((u) => u.email);
  const recipients = users.filter((u) => emailGroupAllowedForCategory(u, 'newsletter')).length;
  return { recipients, optedOut: users.length - recipients };
}

/**
 * Everyone this issue would still mail: the active members of ITS tenant in its
 * audience who can sign in (a typed-in or imported record never signed up), minus everyone a previous run already reached.
 *
 * Shared by the dispatcher and by the history's "on hold" line
 * (`newsletterQuotaHold`), so the figure an admin is shown is the figure the
 * dispatcher meters — a second resolution of the audience would be a second
 * answer to the same question.
 */
async function pendingRecipients(issue: { id: string; audience: string; orgId: string | null }): Promise<Recipient[]> {
  // Scope recipients to the issue's own tenant (#2357). This runs from the cron
  // with no request context, so the middleware does not engage; the issue row
  // carries its orgId and we filter by it explicitly, so a marketing issue never
  // reaches an internship tenant's members. A legacy issue with orgId = NULL
  // (backfilled to the default org on deploy) still resolves to one tenant.
  const users = await audienceMembers(issue.orgId, issue.audience);

  // Resume safety: everyone this issue has already reached.
  const already = new Set(
    (await prisma.newsletterSend.findMany({ where: { newsletterId: issue.id }, select: { email: true } })).map((r) => r.email)
  );

  return users.filter((u) => u.email && !already.has(u.email));
}

/**
 * The broadcast quota (#1754): the first tenant band this send would cross, or
 * null when it fits.
 *
 * Counted per tenant, over the recipients that would ACTUALLY be mailed —
 * someone who opted out is skipped by the send loop and costs the sending domain
 * nothing, so metering them would refuse sends that were never going to happen.
 * A resumed run only ever asks for what is left to send, so finishing a
 * half-delivered issue is never blocked by the half already delivered.
 *
 * ALL-OR-NOTHING PER ISSUE, deliberately. An issue that would cross its band is
 * refused whole and nothing is sent — never truncated to the part that fits,
 * because a sent issue is immutable and undeletable (docs/newsletter.md): the
 * rest of the list could never receive it. Refusing whole keeps the issue
 * re-sendable once the month rolls over, the plan changes or the operator
 * raises the cap. Since #2357 an issue reaches only its own tenant, so the band
 * that can hold it is that tenant's alone; the loop still walks every tenant the
 * recipients resolve to, so a row that ever spans two again is metered against
 * each of them rather than against whichever came first.
 *
 * NEVER CALLED FOR A RESUME. A SENDING issue is finishing a run the quota
 * already authorised. Metering it again would double-count —
 * `checkBroadcastQuota` reads NewsletterSend rows in the window, which by then
 * include this issue's own delivered half — and because the refusal returns
 * BEFORE the claim, it would strand the row in SENDING: half-delivered,
 * un-editable and un-cancellable, the precise outcome the ordering exists to
 * prevent.
 */
async function quotaRefusal(recipients: Recipient[]): Promise<BroadcastQuotaCheck | null> {
  const quotaByOrg = new Map<string, number>();
  for (const user of recipients) {
    if (!user.orgId) continue; // no tenant resolves → unmetered, like planGate
    if (!emailGroupAllowedForCategory(user, 'newsletter')) continue;
    quotaByOrg.set(user.orgId, (quotaByOrg.get(user.orgId) ?? 0) + 1);
  }
  for (const [orgId, requested] of quotaByOrg) {
    const quota = await checkBroadcastQuota({ orgId, requested });
    if (!quota.allowed) return quota;
  }
  return null;
}

/** The part of a quota refusal the history hands to the composer (#2335). */
export interface NewsletterQuotaHold {
  limit: number | null;
  used: number;
  requested: number;
  remaining: number | null;
  resetsAt: string;
}

/**
 * Is this issue due and being held by its tenant's broadcast band right now?
 * The history's "on hold" line (#2335).
 *
 * Only a SCHEDULED issue whose time has come can be held: a future one may still
 * fit when its date arrives (the meter resets monthly), and calling it blocked
 * would be a forecast, not a fact. Evaluated with the dispatcher's own audience
 * and meter, never a copy of them.
 */
export async function newsletterQuotaHold(
  issue: { id: string; audience: string; orgId: string | null; status: string; scheduledAt: Date | null },
  now: Date = new Date(),
): Promise<NewsletterQuotaHold | null> {
  if (issue.status !== 'SCHEDULED' || !issue.scheduledAt || issue.scheduledAt > now) return null;
  const quota = await quotaRefusal(await pendingRecipients(issue));
  if (!quota) return null;
  return {
    limit: quota.limit,
    used: quota.used,
    requested: quota.requested,
    remaining: quota.remaining,
    resetsAt: quota.resetsAt.toISOString(),
  };
}

/**
 * Send one issue.
 *
 * Accepts SCHEDULED (the normal path, from the cron or from "send now") and
 * SENDING (resuming a run that died). A DRAFT is refused: the whole point of the
 * draft state is that the scheduler cannot touch it.
 */
export async function dispatchNewsletter(newsletterId: string, now: Date = new Date()): Promise<NewsletterDispatchResult> {
  const issue = await prisma.newsletter.findUnique({
    where: { id: newsletterId },
    select: {
      id: true,
      subject: true,
      audience: true,
      status: true,
      updatedAt: true,
      content: true,
      orgId: true,
      // Not the image: its bytes are loaded only once the issue is claimed
      // below. A held issue is refused before that, every tick until its band
      // allows, and must not pull the hero blob each time just to be refused.
    },
  });
  if (!issue) return { newsletterId, recipients: 0, sent: 0, failed: 0, skipped: 0, noop: true, reason: 'not_found' };
  if (issue.status !== 'SCHEDULED' && issue.status !== 'SENDING') {
    return { newsletterId, recipients: 0, sent: 0, failed: 0, skipped: 0, noop: true, reason: `status_${issue.status.toLowerCase()}` };
  }

  // Another run is still sending it: this is not a resume.
  const staleBefore = new Date(now.getTime() - STALE_RUN_MS);
  if (issue.status === 'SENDING' && issue.updatedAt > staleBefore) {
    return { newsletterId, recipients: 0, sent: 0, failed: 0, skipped: 0, noop: true, reason: 'in_progress' };
  }

  const variants = normalizeNewsletterContent(issue.content);
  const canonical = canonicalNewsletterContent(variants);
  if (!canonical) {
    // Nothing sendable. Left SCHEDULED rather than marked SENT so the admin
    // sees it is still pending and why.
    logger.error('Newsletter has no sendable content', { newsletterId });
    return { newsletterId, recipients: 0, sent: 0, failed: 0, skipped: 0, noop: true, reason: 'empty_content' };
  }

  // The audience is resolved BEFORE the issue is claimed, because the broadcast
  // quota below has to see the whole recipient count while nothing has happened
  // yet: a refusal must leave the issue exactly as it was (still SCHEDULED, so
  // the cron retries it and a human can still edit or cancel it), and a claimed
  // row that then refuses to send would be stuck in SENDING for good.
  const recipients = await pendingRecipients(issue);

  // A RESUME IS NEVER METERED — see quotaRefusal(). When `issue.status` is
  // already 'SENDING' this call is finishing a run the quota already
  // authorised, and it can never mail more than that authorisation covered.
  const quota = issue.status === 'SENDING' ? null : await quotaRefusal(recipients);
  if (quota) {
    logger.warning('Newsletter refused by the broadcast quota', {
      newsletterId,
      orgId: quota.orgId,
      used: quota.used,
      limit: quota.limit,
      requested: quota.requested,
    });
    return {
      newsletterId,
      recipients: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      noop: true,
      reason: 'broadcast_quota_exceeded',
      quota,
    };
  }

  // Claim it. `status: 'SCHEDULED'` in the filter makes this a compare-and-set,
  // so a second concurrent tick finds 0 rows and walks away. A resumed run
  // (already SENDING) is claimed by its staleness instead: the claim itself
  // touches `updatedAt`, so of two resumes only one still finds it stale.
  const claimed = await prisma.newsletter.updateMany({
    where: { id: newsletterId, status: issue.status, ...(issue.status === 'SENDING' ? { updatedAt: { lte: staleBefore } } : {}) },
    data: { status: 'SENDING' },
  });
  if (claimed.count === 0) {
    return { newsletterId, recipients: 0, sent: 0, failed: 0, skipped: 0, noop: true, reason: 'claimed_elsewhere' };
  }

  const heartbeat = setInterval(() => {
    prisma.newsletter
      .updateMany({ where: { id: newsletterId, status: 'SENDING' }, data: { status: 'SENDING' } })
      .catch((e) => logger.warning('Newsletter heartbeat failed', { newsletterId, error: String(e) }));
  }, HEARTBEAT_MS);
  try {
    return await sendClaimedIssue(issue, { variants, canonical, recipients });
  } finally {
    clearInterval(heartbeat);
  }
}

/** The fan-out of an issue this process has claimed (`SENDING`). */
async function sendClaimedIssue(
  issue: { id: string; audience: string },
  { variants, canonical, recipients }: { variants: NewsletterVariants; canonical: NewsletterIssueContent; recipients: Recipient[] },
): Promise<NewsletterDispatchResult> {
  const newsletterId = issue.id;
  const image = await prisma.newsletterImage.findUnique({
    where: { newsletterId },
    select: { contentType: true, data: true, altText: true },
  });
  const attachments = image
    ? [{
        filename: newsletterImageFilename(image.contentType),
        content: Buffer.from(image.data),
        contentType: image.contentType,
        cid: IMAGE_CID,
      }]
    : undefined;

  let sent = 0;
  let queued = 0;
  let failed = 0;
  // Opted out, or SMTP is not configured on this environment. Counted, but an
  // opt-out deliberately leaves NO NewsletterSend row: storing the address of
  // someone who asked not to be mailed, in order to record not mailing them,
  // is the wrong trade.
  let skipped = 0;
  // One memo for the whole fan-out; see NewsletterBrandCache.
  const brandCache = newNewsletterBrandCache();

  await mapWithConcurrency(recipients, fanOutWidth(mailPolicy(process.env), 'BULK'), async (user) => {
    // The group check, not the bare legacy key. They agree today — 'newsletter'
    // is the `newsletter` group's own legacy key — but only this form honours an
    // explicit opt-back-IN: someone who used the newsletter's own unsubscribe
    // (which writes `newsletter: false`) and later re-enabled "Career newsletter"
    // in the preference centre has `email:newsletter: true`, and the bare key
    // would keep suppressing them while both surfaces showed the group as ON.
    // That mismatch is the same one this PR removed from ten other call sites.
    if (!emailGroupAllowedForCategory(user, 'newsletter')) {
      skipped++;
      return;
    }

    const { subject, html, locale } = await renderNewsletterFor({
      variants,
      canonical,
      audience: issue.audience as NewsletterAudience,
      role: user.role,
      preferredLanguage: user.preferredLanguage,
      imageSrc: image ? `cid:${IMAGE_CID}` : null,
      imageAlt: image?.altText ?? null,
      userId: user.id,
      orgId: user.orgId,
      brandCache,
    });
    // The header's unsubscribe URL must open the same product the body's links do
    // (#2590). Already resolved by the render above, so this is a memo hit — and
    // it is awaited HERE, outside the send's try/catch, for the same reason the
    // render is: a failed lookup is a failed run, not one recipient marked FAILED.
    const origin = await originFor(user.orgId, brandCache);

    // HELD (#2960): the reader's org approves automated mail first; counted
    // with the skipped — it has not reached anyone yet.
    let status: 'SENT' | 'QUEUED' | 'FAILED' | 'SKIPPED' | 'HELD' = 'SENT';
    let error: string | null = null;
    // The queued copy's identity and the record it settles (#2951).
    const dedupeKey = dedupeKeyFor({ kind: 'newsletter', newsletterId, recipient: user.email });
    const ref = newsletterSendRef(newsletterId, user.id);
    try {
      const result = await sendEmail({
        to: user.email,
        subject,
        html,
        category: NEWSLETTER_EMAIL_CATEGORY,
        // The recipient, so the `newsletter` group is enforced centrally as well
        // as by the guard above. This send keeps its OWN opt-out presentation —
        // it supplies a List-Unsubscribe below, which suppresses the generic
        // footer and header pair — but owning the presentation is not a reason
        // to sit outside the one check that cannot be forgotten.
        userId: user.id,
        prefs: user,
        // Handed over for the same reason as `prefs`: this fan-out already knows
        // it. It also names the sender after the reader's org outside the
        // default world (sendEmail), matching the brand the body wears.
        orgId: user.orgId,
        attachments,
        dedupeKey,
        ref,
        headers: {
          // Both halves matter: the URL alone gets a "click to unsubscribe"
          // link in Gmail, the One-Click pair gets the native control that
          // needs no page load at all.
          'List-Unsubscribe': `<${newsletterUnsubscribeUrl(user.id, origin)}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      // QUEUED (#2951): on the mail queue — BULK queued outright, or a
      // temporary refusal being retried. Counted as reached (like SENT) and
      // recorded as QUEUED; the drain's settle hook moves the row to SENT,
      // FAILED or SKIPPED, and corrects the issue's tally if it did not arrive.
      // BLOCKED (#3771): the reader's org blocks automated mail to leads —
      // recorded as a skipped send with the reason, never as reached.
      if (result === 'BLOCKED') {
        status = 'SKIPPED';
        error = 'outbound_blocked';
      } else status = result;
    } catch (e) {
      status = 'FAILED';
      error = e instanceof Error ? e.message : String(e);
      // Already logged (and EmailLog-recorded) inside sendEmail; here it only
      // decides this recipient's row.
    }

    if (status === 'SENT' || status === 'QUEUED') sent++;
    else if (status === 'FAILED') failed++;
    else skipped++;
    if (status === 'QUEUED') queued++;

    try {
      await prisma.newsletterSend.create({
        data: { newsletterId, userId: user.id, email: user.email, locale, status, error },
      });
      // A drain quicker than this insert settled the queued mail before its
      // record existed: settle the record now.
      if (status === 'QUEUED') await reconcileQueuedMail(dedupeKey, ref);
    } catch (e) {
      // A unique-constraint hit here means a concurrent run got there first —
      // which is the guarantee working, not a problem.
      logger.warning('Newsletter send row not written', { newsletterId, error: String(e) });
    }
  });

  await prisma.newsletter.update({
    where: { id: newsletterId },
    data: {
      status: 'SENT',
      sentAt: new Date(),
      // Cumulative across resumed runs: `increment` rather than `set`, so a
      // second pass over a half-sent issue adds to the tally instead of
      // replacing it with only what this pass did.
      recipientCount: { increment: recipients.length },
      sentCount: { increment: sent },
      failedCount: { increment: failed },
      skippedCount: { increment: skipped },
    },
  });

  await logActivity({
    action: 'newsletter.sent',
    targetType: 'newsletter',
    targetId: newsletterId,
    detail: JSON.stringify({ sent, failed, skipped, recipients: recipients.length }).slice(0, 191),
  });

  return { newsletterId, recipients: recipients.length, sent, failed, skipped, queued };
}

/** The ActivityLog action a held issue writes, once per broadcast month. */
export const NEWSLETTER_QUOTA_HOLD_ACTION = 'newsletter.quota_hold';
const OPS_ALERT_CATEGORY = 'ops-alert';

/**
 * Make held issues loud — ONCE (#2335).
 *
 * An issue nobody pressed Send on (the cadence's own, or one an admin scheduled
 * for a date) used to leave nothing behind but a server-log warning every
 * fifteen minutes; for a cron-driven issue there is no 403 for anybody to read.
 * The first time a tick finds an issue held in a broadcast month, this writes
 * one ActivityLog row for it, then mails ALERT_EMAIL_TO — one mail per tick,
 * covering every issue the tick newly found held, so a tenant with several
 * queued issues is one mail, not several. The row is the dedupe key
 * (restart-safe, unlike an in-memory timer) and the durable record — written
 * FIRST, the same order the dead-letter alert uses, so it exists even when the
 * mail cannot leave.
 *
 * The row carries the tenant's id and nothing else about it: the activity feed
 * is installation-wide today, so another tenant's name and broadcast figures
 * stay in the operator's mail (and in the tenant's own history line), not in a
 * list every ADMIN can page through.
 *
 * Never throws: failing to report a hold must not turn into failing the tick.
 */
async function reportNewsletterQuotaHolds(
  held: { newsletterId: string; quota: BroadcastQuotaCheck }[],
  now: Date,
): Promise<void> {
  if (held.length === 0) return;
  try {
    const { start } = broadcastMonth(now);
    const reported = new Set(
      (
        await prisma.activityLog.findMany({
          where: {
            action: NEWSLETTER_QUOTA_HOLD_ACTION,
            targetId: { in: held.map((h) => h.newsletterId) },
            createdAt: { gte: start },
          },
          select: { targetId: true },
        })
      ).map((row) => row.targetId),
    );
    const fresh = held.filter((h) => !reported.has(h.newsletterId));
    if (fresh.length === 0) return;

    const orgIds = [...new Set(fresh.map((h) => h.quota.orgId).filter((id): id is string => !!id))];
    const [issues, orgs] = await Promise.all([
      prisma.newsletter.findMany({
        where: { id: { in: fresh.map((h) => h.newsletterId) } },
        select: { id: true, subject: true, scheduledAt: true },
      }),
      orgIds.length
        ? prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, slug: true } })
        : Promise.resolve([]),
    ]);
    const issueById = new Map(issues.map((i) => [i.id, i]));
    const orgById = new Map(orgs.map((o) => [o.id, o]));

    for (const { newsletterId, quota } of fresh) {
      await logActivity({
        level: 'warning',
        action: NEWSLETTER_QUOTA_HOLD_ACTION,
        targetType: 'newsletter',
        targetId: newsletterId,
        // ActivityLog.detail is VARCHAR(191) and an oversized value is silently
        // dropped (P2000, the #1268 lesson) — and see above for why this is
        // all it says about the tenant.
        detail: JSON.stringify({ orgId: quota.orgId, month: start.toISOString().slice(0, 7) }).slice(0, 191),
      });
    }

    const alertTo = process.env.ALERT_EMAIL_TO;
    if (!alertTo) return;
    const message = buildNewsletterQuotaHoldAlert(
      fresh.map(({ newsletterId, quota }) => {
        const issue = issueById.get(newsletterId);
        const org = quota.orgId ? orgById.get(quota.orgId) : undefined;
        return {
          newsletterId,
          subject: issue?.subject ?? '',
          orgName: org?.name ?? null,
          orgSlug: org?.slug ?? null,
          used: quota.used,
          limit: quota.limit,
          requested: quota.requested,
          remaining: quota.remaining,
          resetsAt: quota.resetsAt.toISOString(),
          scheduledAt: issue?.scheduledAt?.toISOString() ?? null,
        };
      }),
    );
    const delivery = await sendEmail({
      to: alertTo,
      subject: message.subject,
      html: message.html,
      category: OPS_ALERT_CATEGORY,
      // One per hour if it ends up on the queue (#2951).
      dedupeKey: dedupeKeyFor({ kind: 'ops', alert: 'newsletter-hold', at: opsAlertWindow(now) }),
      // no-user-row: ALERT_EMAIL_TO is an operator alert address configured in
      // the server env, not a User row — there is no preference to read and no
      // unsubscribe token to mint for it.
    });
    if (delivery === 'SKIPPED') {
      logger.warning('Newsletter quota-hold alert was not delivered', { held: fresh.length, delivery });
    }
  } catch (e) {
    logger.error('Newsletter quota hold could not be reported', { held: held.length, error: String(e) });
  }
}

/**
 * Every SCHEDULED issue whose time has come, plus any run left mid-flight.
 *
 * Which of them one tick attempts is `runNewsletterTick`'s rule
 * (src/lib/newsletterQuotaHold.ts, #2335): an issue its tenant's band is
 * holding does not take a slot another tenant's issue could use, every issue is
 * still metered on its own, a tenant's held attempts per tick are capped, and a
 * resume is never skipped. Before that rule, the ten oldest due issues were
 * attempted whatever happened to them — so ten held issues from one tenant
 * whose month was spent stopped every other tenant's newsletter until that one
 * tenant's meter reset.
 */
export async function dispatchDueNewsletters(now: Date = new Date()): Promise<{
  dispatched: number;
  results: NewsletterDispatchResult[];
  /** Due SCHEDULED issues left for the next tick because their tenant used up its held attempts. */
  deferred: string[];
}> {
  // Ids, tenants and states only, and deliberately no `take`: the per-tick cap
  // is the rule's budget, counted over attempts that could mail someone. A
  // `take` here would cap the SCAN instead, and one tenant's held backlog could
  // fill it. `status` is what tells the rule a row is a resume.
  const due = await prisma.newsletter.findMany({
    where: {
      OR: [
        { status: 'SCHEDULED', scheduledAt: { not: null, lte: now } },
        // A process that died mid-send leaves this behind. Re-running is safe
        // (dispatchNewsletter() leaves a run that is still going alone, #4506) and the alternative is an issue that
        // reached half its audience and then stopped forever.
        { status: 'SENDING' },
      ],
    },
    select: { id: true, orgId: true, status: true },
    orderBy: { scheduledAt: 'asc' },
  });

  const { results, deferred } = await runNewsletterTick(
    due,
    async (issue) => {
      try {
        return await dispatchNewsletter(issue.id, now);
      } catch (e) {
        logger.error('Newsletter dispatch failed', { newsletterId: issue.id, error: String(e) });
        return null;
      }
    },
    { isHeld: (result) => !!result.quota },
  );

  await reportNewsletterQuotaHolds(
    results.flatMap((r) => (r.quota ? [{ newsletterId: r.newsletterId, quota: r.quota }] : [])),
    now,
  );
  return { dispatched: results.filter((r) => !r.noop).length, results, deferred };
}

const CADENCE_DAYS: Record<string, number> = { weekly: 7, biweekly: 14, monthly: 30 };

/**
 * The unattended cadence: queue the next unused issue from the curated library
 * when enough time has passed since the last one.
 *
 * It SCHEDULES rather than sends — for the configured hour of the same day — so
 * there is always a window in which a human can read what is about to go out,
 * edit a line, or cancel it. An automated newsletter that mails the moment it
 * is decided is the kind of feature that sends the wrong issue to 400 people at
 * 6am.
 */
export async function queueScheduledNewsletter(now: Date = new Date()): Promise<QueuedIssue & { others: number }> {
  const home = await defaultOrgId();
  const result = await queueIssueFor(home, now);
  // Every other organization whose admin switched a schedule on. Its OWN row
  // only: the global value belongs to the default org, and nobody may start
  // receiving mail because of a switch their admin never touched.
  const own = await orgsWithOwnSetting('newsletterSchedule', Object.keys(CADENCE_DAYS));
  const live = await prisma.organization.findMany({
    where: { id: { in: own.filter((id) => id !== home) }, archivedAt: null },
    select: { id: true },
  });
  let others = 0;
  for (const { id } of live) {
    try {
      if ((await queueIssueFor(id, now)).queued) others += 1;
    } catch (e) {
      logger.error('Newsletter schedule failed', { orgId: id, error: String(e) });
    }
  }
  return { ...result, others };
}

interface QueuedIssue {
  queued: boolean;
  reason?: string;
  newsletterId?: string;
  templateKey?: string;
  scheduledAt?: Date;
}

async function queueIssueFor(orgId: string, now: Date): Promise<QueuedIssue> {
  // Nothing leaves a sales organization by itself: its people are leads, and a
  // mail to one is always an operator's decision. Said here, not only through
  // the empty library, so adding sales issues later cannot switch it on.
  const vertical = await verticalFor(orgId);
  if (vertical !== 'INTERNSHIP') return { queued: false, reason: 'not_this_product' };
  // The issues are stamped with the organization below (#2357), so every read
  // that GATES the cadence is scoped to it too (#2335).
  // Unscoped, any other tenant's issue counted as "the previous cycle": one held
  // by its own tenant's spent band stopped this cadence until that tenant's
  // month rolled over, and another tenant's send reset "too soon" for an
  // audience that never received it. The three settings are that org's as well:
  // /admin/newsletters writes them into the admin's own org row (#2628), and
  // this job runs with no tenant bound, so an unqualified read is the global row.
  const cadence = await resolveSettingRaw('newsletterSchedule', { orgId });
  const days = CADENCE_DAYS[cadence];
  if (!days) return { queued: false, reason: 'disabled' };

  // Anything already waiting means the previous cycle has not gone out yet.
  const pending = await prisma.newsletter.count({ where: { orgId, status: { in: ['SCHEDULED', 'SENDING'] } } });
  if (pending > 0) return { queued: false, reason: 'already_pending' };

  const last = await prisma.newsletter.findFirst({
    where: { orgId, status: 'SENT' },
    orderBy: { sentAt: 'desc' },
    select: { sentAt: true },
  });
  if (last?.sentAt && now.getTime() - last.sentAt.getTime() < days * 24 * 60 * 60 * 1000) {
    return { queued: false, reason: 'too_soon' };
  }

  const audience = (await resolveSettingRaw('newsletterAudience', { orgId })) as NewsletterAudience;
  // Which library entries have been used before — so the cadence walks the
  // library instead of re-sending its first issue forever.
  const used = await prisma.newsletter.findMany({
    where: { orgId, templateKey: { not: null } },
    select: { templateKey: true },
  });
  const template = nextUnusedTemplate(
    used.map((u) => u.templateKey!).filter(Boolean),
    ['MENTEE', 'MENTOR', 'BOTH'].includes(audience) ? audience : 'MENTEE',
    // The library of the org's own vertical — never another product's issues.
    vertical
  );
  // Exhausted. Reported rather than looped: "we are out of content" is
  // something an admin has to know, and quietly re-sending old issues is worse
  // than sending nothing.
  if (!template) return { queued: false, reason: 'library_exhausted' };

  const hour = Math.min(23, Math.max(0, parseInt(await resolveSettingRaw('newsletterSendHour', { orgId }), 10) || 9));
  const scheduledAt = new Date(now);
  scheduledAt.setHours(hour, 0, 0, 0);
  // Past that hour already (the job ran late, or the hour is set early): go
  // tomorrow rather than immediately, so the review window is never zero.
  if (scheduledAt <= now) scheduledAt.setDate(scheduledAt.getDate() + 1);

  const canonical = template.content[defaultLocale];
  const created = await prisma.newsletter.create({
    data: {
      // Its own members only (dispatchNewsletter's recipient filter, #2357).
      orgId,
      templateKey: template.key,
      audience: template.audience,
      status: 'SCHEDULED',
      subject: canonical.subject,
      content: template.content as unknown as Prisma.InputJsonValue,
      scheduledAt,
      // Queued by the schedule, not by a person. The column is required, and a
      // sentinel is more honest than borrowing some admin's id.
      createdById: 'system',
    },
    select: { id: true },
  });

  await logActivity({
    action: 'newsletter.queued',
    targetType: 'newsletter',
    targetId: created.id,
    detail: `${template.key} → ${scheduledAt.toISOString()}`.slice(0, 191),
  });

  return { queued: true, newsletterId: created.id, templateKey: template.key, scheduledAt };
}


