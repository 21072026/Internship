// The account-event writer (#2450/#2451, generic since #2914) — the Prisma
// half. The rule is src/lib/accountEventRule.ts; the public contract is
// docs/integrations/account-events.md. The source is a registered
// `IntegrationSource` row (src/lib/integrationSources.ts): its slug is the
// `provider` every claim and high-water mark is keyed on, its label names a
// placeholder account. Push (the route) and a future pull job call the SAME
// function — only the caller differs.
//
// ONE EVENT, ONCE. An `IntegrationEvent` row is inserted FIRST and its unique
// index (orgId, provider, eventId) is the claim — the CompanyInquiry
// conditional-claim pattern: a repeated event_id writes nothing. A claim left
// `processing` by a crashed run is taken over after CLAIM_STALE_MS; a run that
// throws releases its claim so the source can retry.
//
// NEVER BACKWARDS. Every stage move goes through `isBackwardMove`
// (src/lib/stageChange.ts) — a machine never drags a record to an earlier
// stage, and a refused move is logged, not swallowed. What an event does to a
// record is decided by ONE pure table, `planAccountEvent`
// (src/lib/accountEventRule.ts). A lost (off-path) or closed record is never
// reopened: a new trial, a `converted` or a `reactivated` opens a NEW journey
// chained by `previousRelationId` through the one win-back writer,
// `winBack()` (src/lib/winBack.ts), and the old record stays as it ended.
//
// ONE ACCOUNT NAMESPACE PER ORG. The claim and the high-water mark are kept per
// source, but the account is matched on `Company.externalId` inside the org,
// whichever source sent the event: two sources of one org that use the same id
// for different accounts would act on one Company. The contract says so and the
// operator CLI warns when a second enabled source joins an org; scoping the
// match by source would need a source column on Company (an expand step).
//
// A FUNNEL RECORD NEEDS A PERSON. A new account is placed on the funnel only
// when the event carries `contact.email` (the record's lead is a person, see
// planFunnel in src/lib/marketingImport.ts); without one the account is created
// alone and the answer says so in `detail`.
//
// NOT AUTHORITATIVE. On an existing account the feed only fills gaps
// (`planFieldUpdates`, authoritative: false); an operator's edit is never
// overwritten. It never writes a marketing permission: a new account gets the
// machine NONE row and nothing else (#2577).
//
// LIVE MOVES ARE MOVES (#2966). A live (non-historic) stage move goes through
// the shared stage write path, `commitStageMove()` + `recordStageMove()` (src/lib/stageMove.ts): the
// history row, the `pipeline.stage_change` activity line, the stage SLA, the
// owner's bell and the webhook — exactly what a person's move of the card does
// (the lead itself is never told: a MARKETING org has no portal, see
// runStageChangeEffects). A HISTORIC move stays silent: its history row is written
// here, backdated, and nothing else.
//
// ONE WRITER, ANY HANDLE. Every read and write goes through `ctx.db`
// (src/lib/dbHandle.ts) — the root client, or the transaction the batch's dry
// run rolls back (`ingestAccountEventBatch`): a dry run is this same call with
// a writer that does not write.
//
// HISTORIC MODE (docs/integrations/account-events.md § Historic mode). An event
// the sender marks `replay: true`, or one older than HISTORIC_EVENT_AGE_DAYS,
// describes the past, and is written as the past: every row it creates or moves
// is dated at `occurred_at` (`backdateFor`), a trial that has already run out
// lands at TRIAL_EXPIRED with a history row dated at its end, a decision window
// that has already closed is claimed up front so the daily sweep never rings
// it, and the per-event activity lines fold into ONE aggregated line per
// request (`ReplayLog`). A live event is written exactly as before.
// Two guards keep a record's history in order: a historic move is never dated
// at or before the newest row the record already has (`historicMoveAt` — a
// person's move from today stays the newest), and a move that happened before
// the replay's own eager expiry takes that expiry back first
// (`shouldUndoHistoricExpiry` — a customer who paid during the trial never
// expired).
import { customerNameFrom } from '@/lib/affiliateCustomerNameRule';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { inTransaction, unitFailedIn, type Db } from '@/lib/dbHandle';
import { runWithOrg } from '@/lib/orgContext';
import { orgWhere, withinTenant } from '@/lib/tenantFilter';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { statusChangeData, validateDropoffReason } from '@/lib/stageChange';
import { commitStageMove, lockForStageMove, recordStageMove } from '@/lib/stageMove';
import { lossColumns } from '@/lib/winBackRule';
import { stageDeadlineUpdate } from '@/lib/stageSla';
import { winBack, WinBackConflictError } from '@/lib/winBack';
import { AlreadyMentoredError } from '@/lib/activeMentorship';
import { findOrCreateSource } from '@/lib/leadSource';
import {
  DECISION_WINDOW_CLAIM,
  TRIAL_ACTIVE_STAGE_KEY,
  TRIAL_EXPIRED_STAGE_KEY,
  trialWindowFor,
} from '@/lib/trialReminderRule';
import { decisionWindowDaysFor, trialLengthDaysFor } from '@/lib/trialWindow';
import { planFieldUpdates } from '@/lib/externalSyncPolicy';
import { resolveDefaultLeadOwner } from '@/lib/leadOwner';
import { createMarketingAccount } from '@/lib/marketingImportStore';
import { recordMachineContactPermission } from '@/lib/contactPermission';
import { leadSourceName } from '@/lib/leadSourceName';
import { logActivity, type ActivityInput } from '@/lib/activity';
import {
  accountNameFor,
  backdateFor,
  contactFullName,
  historicMoveAt,
  historicTrialLanding,
  ingestIntent,
  ingestTrialWindow,
  isHistoricEvent,
  isStaleEvent,
  missingReplayStages,
  paymentRefusal,
  refundRefusal,
  planAccountEvent,
  shouldUndoHistoricExpiry,
  batchOrder,
  type EventPlan,
  type IngestIntent,
} from '@/lib/accountEventRule';
import {
  customerRefFor,
  planAffiliateAttribution,
  referralCodeKey,
} from '@/lib/affiliateAttributionRule';
import type { AccountEvent } from '@/lib/accountEventSchema';
import { AffiliateWriteError, recordAffiliatePayment } from '@/lib/affiliatePaymentWriter';
import { recordInvoiceRefund } from '@/lib/affiliateRefundWriter';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { relationsEverWon } from '@/lib/wonHistory';
import { accountEventRecord } from '@/lib/secondLeadRule';
import { isUniqueViolation } from '@/lib/prismaErrors';
import { logger } from '@/lib/logger';

/** A `processing` claim older than this belongs to a run that died. */
export const CLAIM_STALE_MS = 10 * 60 * 1000;

/** The `detail` of a new account created without a funnel record. */
export const NO_FUNNEL_RECORD_CREATED =
  "account created without a funnel record (a record needs the contact's e-mail); an operator places it on the funnel";

/** The one aggregated activity line a historic request writes. */
export const REPLAY_ACTIVITY_ACTION = 'integration.replay';

export type IngestOutcome =
  | 'applied'
  | 'duplicate'
  | 'stale'
  | 'refused_backward'
  | 'recorded'
  | 'unknown_account'
  | 'conflict'
  | 'no_default_owner'
  // payment_received (#3355): no partner brought this customer in.
  | 'no_partner';

export interface IngestResult {
  outcome: IngestOutcome;
  companyId?: string;
  relationId?: string;
  detail?: string;
  /** Present (true) when the event was handled in historic mode. */
  historic?: true;
}

type Stages = Awaited<ReturnType<typeof resolvePipelineStages>>;

/** What the writer needs to know about the source: its key and its name. */
export interface EventSource {
  slug: string;
  label: string;
}

/**
 * What the historic events of one request did, folded into one activity line.
 * A caller handling several events in one request (a batch) passes one log to
 * every call and flushes it once; a single call makes and flushes its own.
 */
export interface ReplayLog {
  events: number;
  tally: Record<string, number>;
}

export function newReplayLog(): ReplayLog {
  return { events: 0, tally: {} };
}

/** Write the log's one activity line — nothing when no historic event was handled. */
export async function flushReplayLog(orgId: string, source: EventSource, log: ReplayLog): Promise<void> {
  if (log.events === 0) return;
  const parts = Object.entries(log.tally)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, n]) => `${key}=${n}`)
    .join(' ');
  await runWithOrg(orgId, () =>
    logActivity({
      action: REPLAY_ACTIVITY_ACTION,
      orgId,
      targetType: 'IntegrationSource',
      targetId: source.slug,
      detail: `${source.slug}: ${log.events} historic event(s): ${parts}`.slice(0, 1000),
    }),
  );
}

export interface IngestOptions {
  /** The wall clock; injectable so a test can place the request anywhere. */
  now?: Date;
  /** Share one aggregated activity line across several events (see ReplayLog). */
  replayLog?: ReplayLog;
  /** The handle every read and write goes through; omitted = the root client. */
  db?: Db;
}

/** One event's write context: who, what, and whether it replays the past. */
interface Ctx {
  orgId: string;
  source: EventSource;
  event: AccountEvent;
  now: Date;
  historic: boolean;
  /** The moment historic rows are dated; undefined for a live event. */
  at: Date | undefined;
  log: ReplayLog | null;
  db: Db;
}

const RELATION_SELECT = {
  id: true,
  contactId: true,
  status: true,
  lifecycleState: true,
  pipelineStatus: true,
  mentorId: true,
  menteeId: true,
  companyId: true,
  trialStartedAt: true,
  trialEndsAt: true,
  startDate: true,
} as const;
type RelationRow = Prisma.MentorshipRelationGetPayload<{ select: typeof RELATION_SELECT }>;

/**
 * What `apply` answers, plus whether the event's claim must be released: a
 * configuration gap of the org (no default lead owner, a missing stage) is not
 * a verdict on the event, so the same event can be sent again once it is fixed.
 */
type Applied = IngestResult & { release?: true };

export async function ingestAccountEvent(
  orgId: string,
  source: EventSource,
  event: AccountEvent,
  options: IngestOptions = {},
): Promise<IngestResult> {
  return (await ingestEvent(orgId, source, event, options)).result;
}

/** One event; `released` says its claim was given back (the event may be sent again). */
async function ingestEvent(
  orgId: string,
  source: EventSource,
  event: AccountEvent,
  options: IngestOptions,
): Promise<{ result: IngestResult; released: boolean }> {
  const now = options.now ?? new Date();
  const historic = isHistoricEvent(event.occurred_at, now, event.replay);
  const ownLog = historic && !options.replayLog ? newReplayLog() : null;
  const ctx: Ctx = {
    orgId,
    source,
    event,
    now,
    historic,
    at: backdateFor(historic, event.occurred_at, now),
    log: historic ? (options.replayLog ?? ownLog) : null,
    db: options.db ?? prisma,
  };
  const { result, released } = await runWithOrg(orgId, () => ingestOne(ctx));
  if (!historic) return { result, released };
  if (ctx.log && result.outcome !== 'duplicate' && !released) {
    ctx.log.events += 1;
    tally(ctx, result.outcome);
  }
  if (ownLog) await flushReplayLog(orgId, source, ownLog);
  return { result: { ...result, historic: true }, released };
}

async function ingestOne(ctx: Ctx): Promise<{ result: IngestResult; released: boolean }> {
  const { orgId, source, event, db } = ctx;
  const claimId = await claim(db, orgId, source, event);
  if (!claimId) return { result: { outcome: 'duplicate' }, released: false };
  let applied: Applied;
  try {
    applied = await apply(ctx);
  } catch (e) {
    // A claim that stays answers the sender's retry `duplicate`: a lost event.
    await db.integrationEvent.delete({ where: { id: claimId } }).catch((err) => logger.error('Integration event claim could not be released', { claimId, error: err }));
    throw e;
  }
  const { release, ...result } = applied;
  if (release || result.outcome === 'no_default_owner') {
    // Retryable: the event decided nothing (a gap fill it may have made is
    // idempotent), and an org setting is what is missing (the default lead
    // owner, a stage). Keeping the claim would answer the
    // same event `duplicate` after the operator fixed it — a lost event.
    await db.integrationEvent.delete({ where: { id: claimId } });
    return { result, released: true };
  }
  await db.integrationEvent.update({
    where: { id: claimId },
    data: { outcome: result.outcome, companyId: result.companyId ?? null, detail: result.detail?.slice(0, 500) ?? null },
  });
  return { result, released: false };
}

function tally(ctx: Ctx, key: string): void {
  if (ctx.log) ctx.log.tally[key] = (ctx.log.tally[key] ?? 0) + 1;
}

/**
 * An activity line of the ingest: written as it always was for a live event;
 * counted into the request's one aggregated line for a historic one.
 */
async function note(ctx: Ctx, entry: ActivityInput & { action: string }): Promise<void> {
  if (ctx.historic) {
    tally(ctx, entry.action.replace(/^integration\./, ''));
    return;
  }
  await logActivity(entry);
}

/** The claim row's id, or null when the event was already seen. */
async function claim(db: Db, orgId: string, source: EventSource, event: AccountEvent): Promise<string | null> {
  const data = {
    orgId,
    provider: source.slug,
    eventId: event.event_id,
    eventType: event.event_type,
    externalId: event.external_id,
    occurredAt: event.occurred_at,
    outcome: 'processing',
  };
  try {
    return (await db.integrationEvent.create({ data, select: { id: true } })).id;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
  }
  // Seen before. A finished event stays finished; a `processing` claim whose run
  // died is taken over by ONE conditional update (two takers cannot both win).
  const where = { orgId, provider: source.slug, eventId: data.eventId, outcome: 'processing', createdAt: { lt: new Date(Date.now() - CLAIM_STALE_MS) } };
  const taken = await db.integrationEvent.updateMany({ where, data: { createdAt: new Date() } });
  if (taken.count === 0) return null;
  const row = await db.integrationEvent.findFirst({
    where: { orgId, provider: source.slug, eventId: data.eventId },
    select: { id: true },
  });
  return row?.id ?? null;
}

async function apply(ctx: Ctx): Promise<Applied> {
  const { orgId, source, event, db } = ctx;
  const intent = ingestIntent(event.event_type);
  if (intent.kind === 'payment') return recordPayment(ctx);
  if (intent.kind === 'refund') return recordRefund(ctx);
  if (intent.kind === 'record') {
    await note(ctx, {
      action: 'integration.event',
      orgId,
      targetType: 'company_external_id',
      targetId: event.external_id,
      detail: `${source.slug}: ${event.event_type} (recorded; this event type has no funnel mapping)`,
    });
    // Recorded, but what it says about where the account came from still counts.
    if (event.referral_code || event.acquisition_source || event.plan) {
      const known = await findAccounts(ctx);
      if (known.length === 1) {
        await fillLeadSource(ctx, known[0].id);
        await attributeToAffiliate(ctx);
        await recordPlan(ctx, known[0].id);
      }
    }
    return { outcome: 'recorded', detail: event.event_type };
  }

  const newest = await db.integrationEvent.findFirst({
    where: { orgId, provider: source.slug, externalId: event.external_id, outcome: 'applied' },
    orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true },
  });
  if (isStaleEvent(event.occurred_at, newest?.occurredAt ?? null)) return { outcome: 'stale' };

  const accounts = await findAccounts(ctx);
  if (accounts.length > 1) return { outcome: 'conflict', detail: 'the external id is on several accounts — merge them first' };
  let companyId = accounts[0]?.id ?? null;
  const stages = await resolvePipelineStages(orgId);

  if (intent.kind !== 'open_trial') {
    // The affiliate customer's end is its own fact, kept whether or not the CRM
    // knows the account: a linked customer exists without a Company.
    if (intent.kind === 'lost' || intent.kind === 'reactivate') await recordAffiliateEnd(ctx, intent.kind);
    // Only a trial event creates an account: a conversion, a loss or a
    // reactivation of an account the CRM never heard of has nothing to act on.
    if (!companyId) return { outcome: 'unknown_account' };
    const result = await moveAccount(ctx, companyId, intent, stages);
    await fillLeadSource(ctx, companyId);
    await attributeToAffiliate(ctx);
    await recordPlan(ctx, companyId);
    return result;
  }

  if (!companyId) {
    // A new account lands at TRIAL_ACTIVE: an org without it is not ready for
    // the feed yet (an older stage set), and the event waits for it.
    if (!stages.some((s) => s.key === TRIAL_ACTIVE_STAGE_KEY)) return missingStage(TRIAL_ACTIVE_STAGE_KEY);
    const created = await createAccount(ctx, stages);
    if (created.outcome !== 'exists') {
      // A brand-new account is the sign-up a referral link leads to: link it too.
      if (created.outcome === 'applied') await attributeToAffiliate(ctx);
      return created;
    }
    companyId = created.companyId;
  }
  await fillGaps(ctx, companyId);
  const result = await moveAccount(ctx, companyId, intent, stages);
  await fillLeadSource(ctx, companyId);
  await attributeToAffiliate(ctx);
  await recordPlan(ctx, companyId);
  return result;
}

/**
 * `payment_received` (#3355): the customer's payment goes to the ONE affiliate
 * payment writer, `recordAffiliatePayment({ source: 'API' })` — the same checks,
 * partner lock and commission reconciliation as the admin's manual entry, so
 * an API payment and a typed one produce the same commissions. It moves nothing
 * on the funnel. The customer is the event's `external_id` (customerRefFor, the
 * reference the referral link stored); a referral code on the same event links
 * the customer first. Inside a dry run the write runs in the run's transaction
 * (`ctx.db`) and is rolled back with it. Every refusal writes nothing and
 * answers through paymentRefusal().
 */
async function recordPayment(ctx: Ctx): Promise<Applied> {
  const { orgId, event, db } = ctx;
  if (!(await shellCapabilities(orgId)).includes('affiliate')) {
    return { outcome: 'recorded', detail: 'payment_received: this organisation has no affiliate programme; nothing recorded' };
  }
  const payment = event.payment;
  const customerRef = customerRefFor(event.external_id);
  if (!payment || !customerRef) return { outcome: 'conflict', detail: 'payment refused: invalid_input' };
  await attributeToAffiliate(ctx);
  // The invoice number, when sent, is the reference (#4081): one key with the workbook import.
  const reference = payment.invoice_no ?? payment.id;
  try {
    const written = await recordAffiliatePayment(
      {
        orgId,
        customerExternalRef: customerRef,
        amountMinor: payment.amount_minor,
        transactionCount: payment.transaction_count,
        unitPriceMinor: payment.unit_price_minor,
        currency: payment.currency,
        receivedAt: payment.received_at ?? event.occurred_at,
        externalPaymentRef: reference,
        // An invoice's amount is the total paid on it so far (#4238): a larger one than
        // recorded adds the difference. `payment.id` alone names one payment, once.
        invoiceTotal: payment.invoice_no != null && payment.amount_minor != null,
        source: 'API',
        enteredById: null,
        now: ctx.now,
      },
      db === prisma ? undefined : (db as Prisma.TransactionClient),
    );
    await note(ctx, {
      action: 'integration.affiliate_payment',
      orgId,
      targetType: 'AffiliatePartner',
      targetId: written.partnerId,
      detail: `${ctx.source.slug}: payment ${reference}${written.difference ? ` (difference of ${written.amountMinor})` : ''} recorded for customer ${customerRef} (commissions: +${written.created} ~${written.updated} -${written.removed})`,
    });
    return { outcome: 'applied', detail: written.difference ? `payment ${reference}: difference of ${written.amountMinor} recorded` : `payment ${reference} recorded` };
  } catch (e) {
    // An input refusal names its issue (e.g. `invalid_input (amount_mismatch)`), so the sender can fix it.
    if (e instanceof AffiliateWriteError) return paymentRefusal(e.code === 'invalid_input' && e.issues.length ? `invalid_input (${e.issues.join(', ')})` : e.code);
    throw e;
  }
}

/**
 * `payment_refunded` (#3475): money the customer got back goes to the ONE refund
 * writer, which takes its share of the commission back. Only a payment of the
 * event's own customer, in the key's organisation, is found.
 */
async function recordRefund(ctx: Ctx): Promise<Applied> {
  const { orgId, event, db } = ctx;
  if (!(await shellCapabilities(orgId)).includes('affiliate')) {
    return { outcome: 'recorded', detail: 'payment_refunded: this organisation has no affiliate programme; nothing recorded' };
  }
  const refund = event.refund;
  const customerRef = customerRefFor(event.external_id);
  if (!refund || !customerRef) return refundRefusal('invalid_input');
  try {
    const written = await recordInvoiceRefund(
      {
        orgId,
        invoiceRef: refund.payment_ref,
        customerExternalRef: customerRef,
        currency: refund.currency,
        amountMinor: refund.amount_minor,
        refundedAt: refund.refunded_at ?? event.occurred_at,
        externalRefundRef: refund.id,
        source: 'API',
        now: ctx.now,
      },
      db === prisma ? undefined : (db as Prisma.TransactionClient),
    );
    await note(ctx, {
      action: 'integration.affiliate_refund',
      orgId,
      targetType: 'AffiliatePartner',
      targetId: written.partnerId,
      detail: `${ctx.source.slug}: refund ${refund.id} of ${written.amountMinor} recorded on ${refund.payment_ref} for customer ${customerRef} (commission taken back: ${written.commissionMinor})`,
    });
    return { outcome: 'applied', detail: `refund ${refund.id} recorded on ${refund.payment_ref}` };
  } catch (e) {
    if (e instanceof AffiliateWriteError) return refundRefusal(e.code);
    throw e;
  }
}

/** A stage the event needs is missing from the org's funnel: a conflict, and a retryable one. */
function missingStage(stage: string, ids: { companyId?: string; relationId?: string } = {}): Applied {
  return { outcome: 'conflict', ...ids, detail: `the org has no ${stage} stage`, release: true };
}

/** The accounts of the org carrying the event's external id (at most two: one is the answer, two a conflict). */
async function findAccounts(ctx: Ctx): Promise<{ id: string }[]> {
  const tenant = await orgWhere(ctx.orgId);
  return ctx.db.company.findMany({
    where: withinTenant({ externalId: ctx.event.external_id }, tenant),
    select: { id: true },
    take: 2,
  });
}

/**
 * A new account on the default owner's funnel, straight into TRIAL_ACTIVE — or,
 * when the event names no contact e-mail, the account alone (no funnel record).
 */
async function createAccount(
  ctx: Ctx,
  stages: Stages,
): Promise<IngestResult | { outcome: 'exists'; companyId: string }> {
  const { orgId, source, event, db } = ctx;
  const owner = await resolveDefaultLeadOwner(orgId);
  if (!owner) return { outcome: 'no_default_owner' };
  const leadSource = leadSourceName({ reference: event.referral_code, acquisitionSource: event.acquisition_source });
  const outcome = await createMarketingAccount({
    owner,
    fields: {
      name: accountNameFor(event.external_id, event.contact, source.label),
      contactName: contactFullName(event.contact) || undefined,
      contactEmail: event.contact?.email ?? undefined,
      externalId: event.external_id,
      stage: 'TRIAL_ACTIVE',
    },
    origin: 'ingest',
    actor: null,
    leadSourceName: leadSource.kind === 'unknown' ? null : leadSource.name,
    // What this source CREATED, for the rollback CLI (#2959).
    createdBySource: source.slug,
    // Historic: the account, its lead and its record are dated at the event.
    ...(ctx.at ? { now: ctx.at, quiet: true } : {}),
    db,
  });
  switch (outcome.kind) {
    case 'created': {
      tally(ctx, 'account_created');
      const relation = await db.mentorshipRelation.findFirst({
        where: { companyId: outcome.companyId, status: 'ACTIVE' },
        select: { id: true },
      });
      // The import stamped the CRM's default window seconds ago; the dates the
      // event carries replace it.
      if (relation && (event.trial_started_at || event.trial_ends_at)) {
        await db.mentorshipRelation.update({
          where: { id: relation.id },
          data: {
            ...(event.trial_started_at ? { trialStartedAt: event.trial_started_at } : {}),
            ...(event.trial_ends_at ? { trialEndsAt: event.trial_ends_at } : {}),
          },
        });
      }
      await recordMachineContactPermission(db, {
        writer: 'ingest',
        orgId,
        companyId: outcome.companyId,
        address: event.contact?.email ?? null,
      });
      if (!relation) {
        return { outcome: 'applied', companyId: outcome.companyId, detail: NO_FUNNEL_RECORD_CREATED };
      }
      await settleHistoricTrial(ctx, relation.id, stages);
      return { outcome: 'applied', companyId: outcome.companyId, relationId: relation.id };
    }
    case 'exists':
      // Matched by name/VAT, not by the external id: the existing-account path
      // stamps the id into the gap and moves the record.
      return { outcome: 'exists', companyId: outcome.companyId };
    default:
      return { outcome: 'conflict', detail: 'reason' in outcome ? `${outcome.kind}: ${outcome.reason}` : outcome.kind };
  }
}

/** Gap-fill only: an operator's value is never overwritten by the feed. */
async function fillGaps(ctx: Ctx, companyId: string): Promise<void> {
  const { db, event } = ctx;
  const current = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { externalId: true, contactEmail: true, contactName: true },
  });
  const plan = planFieldUpdates(
    current,
    { externalId: event.external_id, contactEmail: event.contact?.email ?? null, contactName: contactFullName(event.contact) || null },
    { authoritative: false },
  );
  if (plan.changed.length > 0) await db.company.update({ where: { id: companyId }, data: plan.changes });
}

/**
 * The account's plan at the source (#2846). The source owns this field, so it
 * overwrites — but only forward in time: the write is conditional on the
 * stored `productPlanAt` not being newer than this event, so a late or replayed
 * older event never puts a stale plan back. No `plan` on the event = no opinion.
 */
async function recordPlan(ctx: Ctx, companyId: string): Promise<void> {
  const { db, event } = ctx;
  if (!event.plan) return;
  await db.company.updateMany({
    where: { id: companyId, OR: [{ productPlanAt: null }, { productPlanAt: { lte: event.occurred_at } }] },
    data: { productPlan: event.plan, productPlanAt: event.occurred_at },
  });
}

/**
 * Source fill (#2966): an acquisition source the source system learnt later —
 * an affiliate code or a sign-up channel on any event — is the lead's `Source`
 * when the lead has none yet. First touch, the import's own rule
 * (src/lib/marketingImportStore.ts placeOnFunnel): a lead that already has a
 * Source or a referring person keeps it, and the write is conditional on
 * exactly that, so a concurrent attribution is never overwritten.
 */
async function fillLeadSource(ctx: Ctx, companyId: string): Promise<void> {
  const { db, event, orgId } = ctx;
  const name = leadSourceName({ reference: event.referral_code, acquisitionSource: event.acquisition_source });
  if (name.kind === 'unknown') return;
  const records = await db.mentorshipRelation.findMany({
    where: { companyId, orgId },
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    select: { id: true, status: true, menteeId: true, contactId: true, pipelineStatus: true, trialStartedAt: true, trialEndsAt: true },
    take: ACCOUNT_RECORDS,
  });
  const record = accountEventRecord(records, await wonAmongSeveral(ctx, records));
  if (!record || record === 'unclear') return;
  const lead = await db.user.findUnique({ where: { id: record.menteeId }, select: { sourceId: true, referredById: true } });
  if (!lead || lead.sourceId || lead.referredById) return;
  const row = await findOrCreateSource(orgId, name.name, {}, db);
  const filled = await db.user.updateMany({
    where: { id: record.menteeId, sourceId: null, referredById: null },
    data: { sourceId: row.id },
  });
  if (filled.count > 0) tally(ctx, 'source_filled');
}

/**
 * Affiliate attribution (#3354): an event whose `referral_code` names an ACTIVE
 * partner of THIS org links the account's customer row to that partner, so the
 * partner's customer list shows it and a later payment finds it without an admin
 * picking a partner. The decision is the pure `planAffiliateAttribution`
 * (first link wins; suspended/terminated partners never link); this half reads
 * the partner and the existing row and writes. Every read and write passes
 * `orgId` explicitly (the ingest is sessionless) and goes through `ctx.db`, so a
 * dry run's rollback takes the link with it. `createMany({ skipDuplicates })`
 * is an INSERT IGNORE: a concurrent twin of the same event cannot make the
 * unique key throw inside a transaction, and the loser simply links nothing.
 *
 * The event's `campaign` (#3735) is stored on the row the first time one arrives
 * with the linked partner's own code, and never changed after that.
 */
async function attributeToAffiliate(ctx: Ctx): Promise<void> {
  const { db, event, orgId } = ctx;
  const code = referralCodeKey(event.referral_code);
  const externalRef = customerRefFor(event.external_id);
  // The source's name for the account (#4079): kept current on the customer row
  // whatever the event, so a rename on the product side reaches the screens.
  const sourceName = customerNameFrom(event.contact);
  if (externalRef && sourceName) {
    await db.affiliateCustomer.updateMany({ where: { orgId, externalRef, OR: [{ sourceName: null }, { NOT: { sourceName } }] }, data: { sourceName } });
  }
  if (!code || !externalRef) return;
  const partner = await db.affiliatePartner.findFirst({
    where: { orgId, code },
    select: { id: true, status: true, noticeEffectiveAt: true },
  });
  const existing = await db.affiliateCustomer.findFirst({
    where: { orgId, externalRef },
    select: { partnerId: true },
  });
  const plan = planAffiliateAttribution({ referralCode: code, externalId: event.external_id, partner, existing, eventAt: ctx.at ?? ctx.now });
  if (plan.kind === 'kept_first') {
    await keptFirstNote(ctx, externalRef, plan.keptPartnerId, plan.offeredPartnerId);
    return;
  }
  if (plan.kind === 'already_linked') {
    if (event.campaign) {
      await db.affiliateCustomer.updateMany({
        where: { orgId, externalRef, partnerId: plan.partnerId, campaign: null },
        data: { campaign: event.campaign },
      });
    }
    return;
  }
  if (plan.kind !== 'link') return;
  const created = await db.affiliateCustomer.createMany({
    data: [{ orgId, partnerId: plan.partnerId, externalRef: plan.externalRef, sourceName, campaign: event.campaign, ...(ctx.at ? { createdAt: ctx.at } : {}) }],
    skipDuplicates: true,
  });
  if (created.count === 0) {
    // Lost a race to a concurrent event: if it linked ANOTHER partner, the
    // documented first-link-wins line is still owed.
    const winner = await db.affiliateCustomer.findFirst({ where: { orgId, externalRef: plan.externalRef }, select: { partnerId: true } });
    if (winner && winner.partnerId !== plan.partnerId) {
      await keptFirstNote(ctx, plan.externalRef, winner.partnerId, plan.partnerId);
    }
    return;
  }
  await note(ctx, {
    action: 'integration.affiliate_linked',
    orgId,
    targetType: 'AffiliatePartner',
    targetId: plan.partnerId,
    detail: `${ctx.source.slug}: ${event.event_type}: customer ${plan.externalRef} linked to partner ${plan.partnerId}`,
  });
}

/**
 * The affiliate customer's end (#3542): `cancelled` / `deactivated` stamp
 * `AffiliateCustomer.endedAt` at the event's `occurred_at`, `reactivated` clears
 * it. Only the customer row of THIS org with the event's external id is touched
 * (explicit `orgId`, the ingest is sessionless), through `ctx.db` so a dry run
 * writes nothing. Both writes are guarded and idempotent: a first end is kept
 * (a second cancel does not move it), and a reactivation clears only an end
 * that happened at or before it — an older reactivation arriving late cannot
 * undo a newer cancellation. The status rule reads the column
 * (src/lib/affiliateCustomerStatusRule.ts).
 */
async function recordAffiliateEnd(ctx: Ctx, kind: 'lost' | 'reactivate'): Promise<void> {
  const { db, event, orgId } = ctx;
  const externalRef = customerRefFor(event.external_id);
  if (!externalRef) return;
  const at = event.occurred_at;
  const written =
    kind === 'lost'
      ? await db.affiliateCustomer.updateMany({ where: { orgId, externalRef, endedAt: null }, data: { endedAt: at } })
      : await db.affiliateCustomer.updateMany({ where: { orgId, externalRef, endedAt: { lte: at } }, data: { endedAt: null } });
  if (written.count === 0) return;
  await note(ctx, {
    action: kind === 'lost' ? 'integration.affiliate_ended' : 'integration.affiliate_reactivated',
    orgId,
    targetType: 'AffiliateCustomer',
    targetId: externalRef,
    detail: `${ctx.source.slug}: ${event.event_type}: customer ${externalRef} ${kind === 'lost' ? 'ended' : 'active again'}`,
  });
}

async function keptFirstNote(ctx: Ctx, externalRef: string, keptPartnerId: string, offeredPartnerId: string): Promise<void> {
  await note(ctx, {
    action: 'integration.affiliate_kept_first',
    orgId: ctx.orgId,
    targetType: 'AffiliateCustomer',
    targetId: externalRef,
    detail: `${ctx.source.slug}: ${ctx.event.event_type}: the customer stays with partner ${keptPartnerId}; the code named partner ${offeredPartnerId} (first link wins)`,
  });
}

/** The account's records read to decide which one an event is about. */
const ACCOUNT_RECORDS = 50;

/** Which of an account's open records ever signed — asked only when there are several (#4273). */
async function wonAmongSeveral(ctx: Ctx, records: { id: string; status: string; pipelineStatus: string }[]): Promise<Set<string>> {
  const open = records.filter((r) => r.status === 'ACTIVE');
  return open.length > 1 ? relationsEverWon(open, ctx.db) : new Set();
}

/** Did this record ever sign? It is at DEAL_WON, or its history shows the move. */
async function recordWasWon(ctx: Ctx, relation: RelationRow): Promise<boolean> {
  return (await relationsEverWon([relation], ctx.db)).has(relation.id);
}

async function moveAccount(
  ctx: Ctx,
  companyId: string,
  intent: Exclude<IngestIntent, { kind: 'record' } | { kind: 'payment' } | { kind: 'refund' }>,
  stages: Stages,
): Promise<Applied> {
  const { orgId, source, event, db } = ctx;
  const relations = await db.mentorshipRelation.findMany({
    where: { companyId, orgId },
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    select: RELATION_SELECT,
    take: ACCOUNT_RECORDS,
  });
  const relation = accountEventRecord(relations, await wonAmongSeveral(ctx, relations));
  if (relation === 'unclear') {
    const detail = 'the account has several open leads and none is clearly the customer; nothing moved';
    await note(ctx, {
      action: 'integration.event',
      orgId,
      targetType: 'Company',
      targetId: companyId,
      detail: `${source.slug}: ${event.event_type} (recorded; ${detail})`,
    });
    return { outcome: 'recorded', companyId, detail };
  }
  if (!relation) return { outcome: 'recorded', companyId, detail: 'the account has no funnel record; nothing moved' };

  const needsWon = intent.kind === 'lost' || intent.kind === 'reactivate';
  const plan = planAccountEvent({
    intent,
    record: {
      status: relation.status,
      pipelineStatus: relation.pipelineStatus,
      wasWon: needsWon ? await recordWasWon(ctx, relation) : false,
      trialEndsAt: relation.trialEndsAt,
    },
    stages,
    occurredAt: event.occurred_at,
    sourceSlug: source.slug,
  });

  switch (plan.kind) {
    case 'missing_stage':
      return missingStage(plan.stage, { companyId, relationId: relation.id });
    case 'nothing':
      await note(ctx, {
        action: 'integration.event',
        orgId,
        targetType: 'MentorshipRelation',
        targetId: relation.id,
        detail: `${source.slug}: ${event.event_type} (recorded; ${plan.detail})`,
      });
      return { outcome: 'recorded', companyId, relationId: relation.id, detail: plan.detail };
    case 'refused_backward':
      await note(ctx, {
        action: 'integration.backward_refused',
        orgId,
        level: 'warning',
        targetType: 'MentorshipRelation',
        targetId: relation.id,
        detail: `${source.slug}: ${event.event_type}: ${relation.pipelineStatus} → ${plan.toStage} refused (a machine never moves a record backwards)`,
      });
      return { outcome: 'refused_backward', companyId, relationId: relation.id, detail: `${relation.pipelineStatus} → ${plan.toStage}` };
    case 'win_back':
      return newJourney(ctx, companyId, relation, plan, stages);
    case 'move': {
      if (plan.reasonCode) {
        // The drop-off reason is checked BEFORE the write, as on every stage
        // write path: a refused reason must never leave a moved record behind.
        const check = await validateDropoffReason({
          orgId,
          toStatus: plan.toStage,
          reasonCode: plan.reasonCode,
          reasonNote: plan.reasonNote ?? undefined,
        });
        if (!check.ok) return { outcome: 'conflict', companyId, relationId: relation.id, detail: check.error };
        tally(ctx, `lost_${plan.reasonCode.toLowerCase()}`);
      }
      await moveRelation(ctx, relation, plan);
      if (plan.toStage === TRIAL_ACTIVE_STAGE_KEY) await settleHistoricTrial(ctx, relation.id, stages);
      return { outcome: 'applied', companyId, relationId: relation.id };
    }
  }
}

/** The newest row of a record's stage history (null when it has none). */
function newestHistory(db: Db, relationId: string) {
  return db.statusChange.findFirst({
    where: { relationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, fromStatus: true, toStatus: true, changedById: true, createdAt: true },
  });
}

/**
 * One in-place move. A LIVE move writes the stage and its trial window, then
 * hands the rest to the shared stage write path (`recordStageMove`: history
 * row, activity line, SLA, bell, webhook). A HISTORIC move is one silent
 * transaction: the stage, its window and a backdated history row. It first
 * takes back the replay's own expiry when the move came before it
 * (`shouldUndoHistoricExpiry`), and is dated at the event but never at or
 * before the record's newest history row (`historicMoveAt`).
 */
async function moveRelation(ctx: Ctx, relation: RelationRow, plan: Extract<EventPlan, { kind: 'move' }>): Promise<void> {
  const { orgId, event, source } = ctx;
  const toStage = plan.toStage;
  const window =
    toStage === TRIAL_ACTIVE_STAGE_KEY
      ? ingestTrialWindow(
          { trialStartedAt: relation.trialStartedAt, trialEndsAt: relation.trialEndsAt },
          { trialStartedAt: event.trial_started_at ?? null, trialEndsAt: event.trial_ends_at ?? null },
          trialWindowFor({
            toStage,
            enteredAt: event.occurred_at,
            existing: {
              trialStartedAt: relation.trialStartedAt ?? event.trial_started_at,
              trialEndsAt: relation.trialEndsAt ?? event.trial_ends_at,
            },
            lengthDays: await trialLengthDaysFor(orgId),
          }),
        )
      : {};

  if (!ctx.at) {
    // The stage and its history row commit together (as they always did here);
    // only the effects (activity line, SLA, bell, webhook) follow the commit.
    // A failure in those releases the claim, and the retry finds the record
    // already there — its history is never the part that went missing.
    const move = {
      relation: { id: relation.id, menteeId: relation.menteeId, orgId, status: relation.status, lifecycleState: relation.lifecycleState, pipelineStatus: relation.pipelineStatus },
      toStatus: toStage,
      actor: null,
      reasonCode: plan.reasonCode ?? null,
      reasonNote: plan.reasonNote ?? null,
    };
    await inTransaction(ctx.db, async (tx) => {
      await lockForStageMove(tx, move);
      await tx.mentorshipRelation.update({ where: { id: relation.id }, data: { pipelineStatus: toStage, ...lossColumns(relation, toStage, new Date()), ...window } });
      await commitStageMove(tx, move);
    });
    await recordStageMove({ ...move, cause: `${source.slug}: ${event.event_type}` });
    return;
  }

  const at = ctx.at;
  // Historic: the stage the record leaves takes its service-level deadline
  // with it, and the one it lands on gets none — a deadline dated from the
  // past would be overdue the moment it is written, and a replay rings
  // nothing. Only where the org manages deadlines by SLA (`stageDeadlineUpdate`
  // non-null); elsewhere a deadline is a person's own date and stays.
  const deadline = (await stageDeadlineUpdate(orgId, toStage, at)) ? { stageDeadline: null, deadlineReminderSentAt: null } : {};
  const undone = await inTransaction(ctx.db, async (tx) => {
    let fromStatus = relation.pipelineStatus;
    let undoneExpiry = false;
    let newest = await newestHistory(tx, relation.id);
    if (newest && shouldUndoHistoricExpiry({ pipelineStatus: fromStatus, toStage, at, newest })) {
      // Conditional, like the expiry itself: only the state just read.
      const back = await tx.mentorshipRelation.updateMany({
        where: { id: relation.id, pipelineStatus: TRIAL_EXPIRED_STAGE_KEY },
        data: { pipelineStatus: TRIAL_ACTIVE_STAGE_KEY },
      });
      if (back.count === 1) {
        await tx.statusChange.delete({ where: { id: newest.id } });
        fromStatus = TRIAL_ACTIVE_STAGE_KEY;
        undoneExpiry = true;
        newest = await newestHistory(tx, relation.id);
      }
    }
    // Historic: the move happened at the event, not at the replay — but not
    // underneath history the record already has.
    const createdAt = historicMoveAt(at, { startDate: relation.startDate, newestHistoryAt: newest?.createdAt ?? null });
    const history = statusChangeData({
      relationId: relation.id,
      fromStatus,
      toStatus: toStage,
      changedById: null,
      createdAt,
      ...(plan.reasonCode ? { reasonCode: plan.reasonCode } : {}),
      ...(plan.reasonNote ? { reasonNote: plan.reasonNote } : {}),
    });
    await tx.mentorshipRelation.update({ where: { id: relation.id }, data: { pipelineStatus: toStage, ...lossColumns(relation, toStage, createdAt), ...window, ...deadline } });
    if (history) await tx.statusChange.create({ data: history });
    return undoneExpiry;
  });
  if (undone) tally(ctx, 'trial_expiry_undone');
}

/**
 * A new journey for an account whose record has ended (lost, closed) or whose
 * trial ran out: chained by `previousRelationId`, for the same lead and owner,
 * through the one win-back writer (`winBack()`, src/lib/winBack.ts). The old
 * record is not reopened; an ACTIVE one is closed first (ENDED_CHURNED), so the
 * lead never has two active records (#419) — and if the lead somehow already
 * has another active record, nothing is written and the answer is a conflict.
 * Historic: the old record ends, and the new one starts, at the event (never
 * underneath what the old record already went through), with no stage deadline.
 */
async function newJourney(
  ctx: Ctx,
  companyId: string,
  previous: RelationRow,
  plan: Extract<EventPlan, { kind: 'win_back' }>,
  stages: Stages,
): Promise<IngestResult> {
  const { orgId, source, event } = ctx;
  const at = ctx.at
    ? historicMoveAt(ctx.at, {
        startDate: previous.startDate,
        newestHistoryAt: (await newestHistory(ctx.db, previous.id))?.createdAt ?? null,
      })
    : undefined;
  const trialWindow =
    plan.toStage === TRIAL_ACTIVE_STAGE_KEY
      ? ingestTrialWindow(
          { trialStartedAt: null, trialEndsAt: null },
          { trialStartedAt: event.trial_started_at ?? null, trialEndsAt: event.trial_ends_at ?? null },
          trialWindowFor({
            toStage: plan.toStage,
            enteredAt: event.occurred_at,
            existing: null,
            lengthDays: await trialLengthDaysFor(orgId),
          }),
        )
      : {};
  let newRelationId: string;
  try {
    ({ newRelationId } = await winBack({
      relationId: previous.id,
      toStage: plan.toStage,
      expect: { pipelineStatus: previous.pipelineStatus, ...(plan.predecessorClosed ? { closed: true } : {}) },
      ...(at ? { at } : {}),
      quiet: ctx.historic,
      trialWindow,
      db: ctx.db,
    }));
  } catch (e) {
    if (e instanceof WinBackConflictError) {
      return { outcome: 'conflict', companyId, relationId: previous.id, detail: 'the record changed meanwhile' };
    }
    if (e instanceof AlreadyMentoredError) {
      return { outcome: 'conflict', companyId, relationId: previous.id, detail: 'the lead already has another active record' };
    }
    throw e;
  }
  await note(ctx, {
    action: 'integration.new_journey',
    orgId,
    targetType: 'MentorshipRelation',
    targetId: newRelationId,
    detail: `${source.slug}: ${event.event_type}: new journey at ${plan.toStage} after ${previous.pipelineStatus} (${previous.id})`,
  });
  await settleHistoricTrial(ctx, newRelationId, stages);
  return { outcome: 'applied', companyId, relationId: newRelationId };
}

/**
 * Historic only: a record a replayed event just put into a trial lands where
 * the trial actually is today (`historicTrialLanding`). A trial that ran out
 * moves to TRIAL_EXPIRED here and now, with a system history row dated at the
 * trial's end — the daily sweep would otherwise move it tomorrow and date the
 * move tomorrow. A decision window that has already closed gets its one claim
 * row (`DECISION_WINDOW_CLAIM`, the same unique the sweep claims with), so the
 * sweep never rings about it. Nothing is mailed and nothing is rung from here.
 */
async function settleHistoricTrial(ctx: Ctx, relationId: string, stages: Stages): Promise<void> {
  if (!ctx.historic || !ctx.at) return;
  const { db } = ctx;
  const hasExpired = stages.some((s) => s.key === TRIAL_EXPIRED_STAGE_KEY);
  const relation = await db.mentorshipRelation.findUnique({
    where: { id: relationId },
    select: { pipelineStatus: true, trialEndsAt: true, startDate: true },
  });
  if (!relation) return;
  // The record entered the trial at its newest history row (the move just
  // written, possibly held after a person's newer move) or at its start.
  const newest = await newestHistory(db, relationId);
  const enteredAt = new Date(
    Math.max(ctx.at.getTime(), relation.startDate.getTime(), newest?.createdAt.getTime() ?? 0),
  );
  const landing = historicTrialLanding({
    pipelineStatus: relation.pipelineStatus,
    trialEndsAt: relation.trialEndsAt,
    enteredAt,
    now: ctx.now,
    decisionWindowDays: await decisionWindowDaysFor(ctx.orgId),
  });

  let status = relation.pipelineStatus;
  if (landing.expire && landing.expiredAt && hasExpired) {
    const expiredAt = landing.expiredAt;
    const moved = await inTransaction(db, async (tx) => {
      // Conditional, like the sweep's own expiry: whoever moved it first wins.
      const claimed = await tx.mentorshipRelation.updateMany({
        where: { id: relationId, pipelineStatus: TRIAL_ACTIVE_STAGE_KEY },
        data: { pipelineStatus: TRIAL_EXPIRED_STAGE_KEY },
      });
      if (claimed.count === 0) return false;
      const row = statusChangeData({
        relationId,
        fromStatus: TRIAL_ACTIVE_STAGE_KEY,
        toStatus: TRIAL_EXPIRED_STAGE_KEY,
        changedById: null,
        createdAt: expiredAt,
      });
      if (row) await tx.statusChange.create({ data: row });
      return true;
    });
    if (moved) {
      status = TRIAL_EXPIRED_STAGE_KEY;
      tally(ctx, 'trial_expired');
    }
  }

  if (landing.preclaimDecisionWindow && status === TRIAL_EXPIRED_STAGE_KEY) {
    // `orgId` explicitly: TrialReminder is tenant data and a feed has no session.
    // `sentAt` is deliberately NOT backdated: the retention prune deletes claim
    // rows by `sentAt` after a year, and a claim dated years back would be
    // pruned on the next run and un-suppress the very bell it exists to stop.
    await db.trialReminder.createMany({
      data: [{ orgId: ctx.orgId, relationId, threshold: DECISION_WINDOW_CLAIM }],
      skipDuplicates: true,
    });
  }
}

// ── The batch (#2966) ────────────────────────────────────────────────────────
//
// docs/integrations/account-events.md § Batch. One request, at most
// ACCOUNT_EVENT_BATCH_MAX events of one source, processed one after another in
// (external_id, occurred_at) order — the order a replay must be applied in,
// whatever order the sender listed them — and ALWAYS in historic mode: a batch
// is a replay of the past by definition. Each event is exactly one
// `ingestAccountEvent` call (its own claim, its own transactions), so a batch
// that dies halfway is retried whole and the events it already handled answer
// `duplicate`. The answers come back in the REQUEST's order.
//
// A DRY RUN is the same loop, through the same call, inside ONE transaction
// that is rolled back at the end (src/lib/dbHandle.ts): every read sees what
// the earlier events of the run wrote, so a `converted` after an
// `account_created` of the same batch is judged exactly as the real run would
// judge it — and nothing is committed. Its limits: the ids the run assigned are
// gone with the rollback, so a dry answer carries no `companyId` /
// `relationId`; the replay's activity line is not written; and while it runs
// it holds the row locks a real run would take, so a live event for the same
// account waits for it (seconds, bounded by DRY_RUN_TIMEOUT_MS). And an event
// whose write fails PARTWAY ends it (#2988): the dry run's writers join its
// transaction without a savepoint (src/lib/dbHandle.ts), so the writes that
// event made before failing would stay visible to the events after it — which
// the real run, where the event's own transaction rolled back, would not see.
// It answers DryRunInconclusiveError (→ 409 `dry_run_inconclusive`) naming the
// event, rather than outcomes the real run would not give.
//
// THREE GUARDS keep a replay from losing events or starving the app:
//   • The org's funnel must have every stage a replay writes into
//     (`missingReplayStages`) — checked BEFORE anything is claimed, and the
//     whole batch is refused (MissingReplayStagesError → 409 `missing_stages`).
//   • An event whose claim was RELEASED (no default lead owner, a missing
//     stage: the org is not ready, the event is not wrong) holds back the later
//     events of the same account in the batch: they are answered with the same
//     outcome, unclaimed, so resending the batch once the org is fixed replays
//     the whole account in order. Handled, a `converted` after an unhandled
//     `account_created` would be a final `unknown_account`, and the resent
//     batch would answer it `duplicate` — lost for good.
//   • At most DRY_RUN_CONCURRENCY dry runs per process: each one holds a
//     database connection for its whole run and its reads of org settings need
//     a second one, so unbounded parallel dry runs could drain the pool every
//     tenant shares (DryRunBusyError → 429 `dry_run_busy`).

export { ACCOUNT_EVENT_BATCH_MAX } from '@/lib/accountEventRule';

/** How long one dry run may hold its transaction. */
export const DRY_RUN_TIMEOUT_MS = 120_000;

/** Dry runs one process runs at a time (see THREE GUARDS above). */
export const DRY_RUN_CONCURRENCY = 1;
let dryRunsInFlight = 0;

/** The org's funnel lacks stages a replay writes into; nothing was claimed. */
export class MissingReplayStagesError extends Error {
  constructor(readonly stages: string[]) {
    super(`the org's funnel has no ${stages.join(', ')} stage(s)`);
  }
}

/** Another dry run is running in this process; nothing was read or written. */
export class DryRunBusyError extends Error {
  constructor() {
    super('another dry run is running');
  }
}

/**
 * A dry run stopped at an event whose write failed partway: what that write
 * left behind cannot be taken back inside the dry run's transaction, so the
 * later events would not be judged as the real run judges them. Nothing was
 * written (the whole dry run rolled back).
 */
export class DryRunInconclusiveError extends Error {
  constructor(readonly item: BatchItemResult) {
    super(`dry run: event ${item.event_id} failed partway`);
  }
}

export interface BatchItemResult extends IngestResult {
  /** The event's position in the request (0-based). */
  index: number;
  event_id: string;
}

class DryRunRollback extends Error {
  constructor(readonly results: BatchItemResult[]) {
    super('dry run: rolled back');
  }
}

export async function ingestAccountEventBatch(
  orgId: string,
  source: EventSource,
  events: readonly AccountEvent[],
  options: { dryRun?: boolean; now?: Date } = {},
): Promise<BatchItemResult[]> {
  const now = options.now ?? new Date();
  const missing = missingReplayStages(await runWithOrg(orgId, () => resolvePipelineStages(orgId)));
  if (missing.length > 0) throw new MissingReplayStagesError(missing);

  const run = async (db: Db, log: ReplayLog): Promise<BatchItemResult[]> => {
    const results: BatchItemResult[] = new Array(events.length);
    // external_id → the outcome of its event whose claim was released.
    const heldBack = new Map<string, IngestOutcome>();
    for (const index of batchOrder(events)) {
      const event = { ...events[index], replay: true };
      const waitingFor = heldBack.get(event.external_id);
      if (waitingFor) {
        results[index] = {
          index,
          event_id: event.event_id,
          outcome: waitingFor,
          detail: `not handled: an earlier event of this account in the batch answered ${waitingFor}; nothing was claimed, resend once that is fixed`,
          historic: true,
        };
        continue;
      }
      const { result, released } = await ingestEvent(orgId, source, event, { now, replayLog: log, db });
      // A refund whose payment is not known (yet) holds back nothing: no later event builds on it.
      if (released && event.event_type !== 'payment_refunded') heldBack.set(event.external_id, result.outcome);
      results[index] = { index, event_id: event.event_id, ...result };
      // Only a dry run hands its own transaction to the writers (the real run
      // passes the root client, where every unit commits or rolls back whole).
      if (unitFailedIn(db)) throw new DryRunInconclusiveError(results[index]);
    }
    return results;
  };

  if (!options.dryRun) {
    const log = newReplayLog();
    try {
      return await run(prisma, log);
    } finally {
      await flushReplayLog(orgId, source, log);
    }
  }

  if (dryRunsInFlight >= DRY_RUN_CONCURRENCY) throw new DryRunBusyError();
  dryRunsInFlight += 1;
  try {
    await prisma.$transaction(
      async (tx) => {
        throw new DryRunRollback(await run(tx, newReplayLog()));
      },
      { timeout: DRY_RUN_TIMEOUT_MS, maxWait: 10_000 },
    );
  } catch (e) {
    if (e instanceof DryRunRollback) {
      // The ids belong to rows the rollback removed: never hand them out.
      return e.results.map((r) => {
        const dry: BatchItemResult = { ...r };
        delete dry.companyId;
        delete dry.relationId;
        return dry;
      });
    }
    throw e;
  } finally {
    dryRunsInFlight -= 1;
  }
  throw new Error('dry run: the transaction was not rolled back');
}
