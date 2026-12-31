// Per-tenant and platform sweeps that used to own their node-cron timer
// (#1677). A scheduled run has an empty payload (every tenant, now); a manual
// run from GET /api/cron?job=…&enqueue=1 may narrow it (`orgIds`, `at`).
//
// Idempotency:
//   newsletter.dispatch    — one NewsletterSend row per recipient; a sent issue is sealed.
//   newsletter.queue       — queues at most the next unused template per cadence slot.
//   usage.rollup           — computed metrics are written absolutely (docs/metering.md).
//   trial.reminders        — each reminder is stamped on the trial; expiry is a state move.
//   invitations.reminders  — `reminderSentAt` is claimed before the mail leaves.
//   verification.reminders — a second link row exists before the mail leaves.
//   inquiries.waiting      — one notice per organization and day (ledger key).
//   reports.subscriptions  — a period is claimed before its report is sent.
//   relationHealth.sweep   — one snapshot per relation per day.
//   surveys.campaigns      — invitations and reminders are claimed per recipient.
//   evaluations.reminders  — due rows are created once; reminders stamped.
//   programJourney.run     — a unique claim per step and person.
//   sso.certificateExpiry  — each warning stage is stamped per certificate before it mails.
//   klaviyo.sync           — each connection takes its own lease and cursor;
//                            a rerun finds the connection busy or up to date.
import { registerJob } from '@/lib/jobs/registry';
import { counters, SWEEP_OPTS } from './summary';
import type { ScopedPayload } from '@/lib/jobs/types';
import { dispatchDueNewsletters, queueScheduledNewsletter } from '@/lib/newsletterDispatch';
import { runUsageRollup } from '@/lib/jobs/usageRollup';
import { runTrialReminders } from '@/lib/jobs/trialReminders';
import { runInvitationReminders } from '@/lib/jobs/invitationReminders';
import { runVerificationReminders } from '@/lib/jobs/verificationReminders';
import { runInquiryWaiting } from '@/lib/jobs/inquiryWaiting';
import { runAffiliateWindowNotices } from '@/lib/jobs/affiliateWindowNotices';
import { runReportSubscriptions } from '@/lib/jobs/reportSubscriptions';
import { sweepRelationHealth } from '@/lib/jobs/relationHealthSweep';
import { dispatchDueSurveyCampaigns } from '@/lib/surveyCampaigns';
import { sendDueSurveyReminders } from '@/lib/surveyReminders';
import { sendEvaluationReminders } from '@/lib/evaluationDue';
import { runProgramJourney } from '@/lib/programJourney';
import { runKlaviyoTick } from '@/lib/klaviyoSync';
import { runSsoCertificateExpiry } from '@/lib/jobs/ssoCertificateExpiry';

/** `at` as a Date when it parses; anything else is "now". */
export function atOf(p: ScopedPayload | undefined): Date | undefined {
  const at = p?.at;
  return at && !Number.isNaN(Date.parse(at)) ? new Date(at) : undefined;
}

function scope(p: ScopedPayload | undefined): { orgIds?: string[] } {
  return Array.isArray(p?.orgIds) && p.orgIds.length > 0 ? { orgIds: p.orgIds } : {};
}

export function registerPlatformJobs(): void {
  registerJob('newsletter.dispatch', async () => counters(await dispatchDueNewsletters()), SWEEP_OPTS);
  registerJob('newsletter.queue', async () => {
    const r = await queueScheduledNewsletter();
    return { queued: (r.queued ? 1 : 0) + r.others };
  }, SWEEP_OPTS);
  registerJob('usage.rollup', async () => counters(await runUsageRollup()), SWEEP_OPTS);
  registerJob('trial.reminders', async (p) => counters(await runTrialReminders({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  // Claim-before-send per customer (#3556): a rerun finds nothing left to claim.
  registerJob('affiliate.windowNotices', async (p) => counters(await runAffiliateWindowNotices({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  registerJob('invitations.reminders', async (p) => counters(await runInvitationReminders({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  registerJob('verification.reminders', async (p) => counters(await runVerificationReminders({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  registerJob('inquiries.waiting', async (p) => counters(await runInquiryWaiting({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  registerJob('reports.subscriptions', async (p) => counters(await runReportSubscriptions({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  registerJob('relationHealth.sweep', async (p) => counters(await sweepRelationHealth({ ...scope(p), now: atOf(p) })), SWEEP_OPTS);
  registerJob('surveys.campaigns', async (p) => {
    const now = atOf(p) ?? new Date();
    const opts = { ...scope(p), batch: typeof p?.batch === 'number' && p.batch > 0 ? p.batch : undefined };
    const invited = await dispatchDueSurveyCampaigns(now, opts);
    // The reminder pass (#1889) runs after the invitations, in the same job.
    const reminded = await sendDueSurveyReminders(now, opts);
    return { invitationsDue: invited.due ?? 0, remindersDue: reminded.due ?? 0 };
  }, SWEEP_OPTS);
  registerJob('evaluations.reminders', async (p) => counters(await sendEvaluationReminders(atOf(p) ?? new Date(), scope(p))), SWEEP_OPTS);
  registerJob('programJourney.run', async (p) => {
    const r = await runProgramJourney({ ...scope(p), now: atOf(p) });
    return { delivered: r.delivered, skipped: r.skipped, unresolved: r.unresolved.length };
  }, SWEEP_OPTS);
  registerJob('klaviyo.sync', async () => counters(await runKlaviyoTick()), SWEEP_OPTS);
  registerJob('sso.certificateExpiry', async () => counters(await runSsoCertificateExpiry()), SWEEP_OPTS);
}
