// The ONE writer for affiliate payments and commission amounts (docs/affiliate-module.md, #3114).
//
// Manual entry by an ADMIN today and an API import later both call
// recordAffiliatePayment(); a plan or termination change calls
// resyncPartnerCommissions(). Nothing else creates a payment or creates, changes
// the amount of, or removes a commission — except the workbook import
// (src/lib/affiliateDataImport.ts), which writes a previous system's history
// as recorded (source IMPORT), and which this writer then leaves alone. Status changes — approve, reject,
// un-approve (transitionCommissions) and a partner's state (changePartnerState) —
// live here too and take the same partner lock (lockPartner below), so they
// cannot interleave with a reconciliation; a payout takes it as well.
// A refund (src/lib/affiliateRefundWriter.ts, #3475) takes the same lock too: it
// reduces an unpaid commission, or writes what the partner owes for a paid one.
//
// How a write runs:
//   1. Shape checks (pure, src/lib/affiliateCommissionSync.ts) before any lock;
//      references are trimmed (normalizeRef).
//   2. The customer → partner link is read OUTSIDE the transaction, only to choose
//      which partner to lock.
//   3. In one transaction: the partner row is locked FIRST (SELECT … FOR UPDATE).
//      A locking read creates no InnoDB read view, so the first consistent read
//      comes after the lock and sees what the previous holder committed. The
//      customer is read again under the lock, so a customer created by a
//      concurrent payment is found, not re-created.
//   4. The whole payment history goes through the pure engine
//      (src/lib/affiliateCommissionRule.ts) and the pure reconciliation decides the
//      changes. Only PENDING rows of the current plan version move; every guarded
//      write must hit exactly the rows it planned, or the transaction is undone.
//
// Every query names orgId itself, so the writer is right with or without a bound
// tenant context (an import script, a cron). Every write leaves one AuditLog row
// in the same transaction (`affiliate.payment.record`, `affiliate.commissions.resync`).

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { evaluatePartner, MAX_AMOUNT_MINOR, parseCommissionPlan, serviceInstant, type CommissionPlan, type PaymentFact } from '@/lib/affiliateCommissionRule';
import {
  checkPaymentInput,
  MAX_REF_LENGTH,
  normalizeRef,
  planCommissionChanges,
  type CommissionDrift,
  type PaymentInputIssue,
  type StoredCommission,
} from '@/lib/affiliateCommissionSync';
import { loadTermPeriods } from '@/lib/affiliatePartnerTerms';
import { loadManualTier } from '@/lib/affiliateManualTier';
import { priceByList, resolvePaymentBase, wantsListPrice, type PaymentBase, type PaymentBaseIssue } from '@/lib/affiliatePaymentBaseRule';
import { readStoredPriceList } from '@/lib/affiliatePriceListRule';
import { differenceRef, invoiceDifference } from '@/lib/affiliateInvoiceTotalRule';
import { debtSum, openDebts, requestFromEndedPartner, settleDebts } from '@/lib/affiliateDebtLedger';
import { payoutDeduction, refundedOf } from '@/lib/affiliateRefundRule';

export type AffiliateWriteErrorCode =
  | 'invalid_input'
  | 'no_plan' // the organisation has not configured a valid commission plan
  | 'currency_mismatch' // the payment is not in the plan's currency
  | 'partner_not_found' // no such partner in this organisation
  | 'partner_suspended'
  // A new customer for a partner whose termination has taken effect: it would be
  // tied to the ended partnership for good (one partner per customer).
  | 'partner_terminated'
  | 'unknown_customer' // a new customer needs a partner
  | 'customer_of_another_partner'
  | 'duplicate_payment' // the external payment reference is already recorded in this organisation
  | 'invoice_total_decreased' // less is paid on the invoice than already recorded: a refund (#3475), not a payment
  | 'payment_not_found' // no such payment in this organisation
  | 'duplicate_refund' // the refund reference is already recorded for this payment
  | 'refund_exceeds_payment' // more than what is left of the payment after earlier refunds
  | 'refund_before_payment' // the refund's day is before the payment's
  | 'reason_required' // leaving the commission with the partner needs a reason
  | 'no_open_debt' // the partner owes nothing (any more)
  | 'repayment_exceeds_debt' // more than the partner owes
  | 'duplicate_repayment' // the same transfer (day, amount, bank reference) is already recorded
  | 'request_exists' // a repayment is already requested from this partner
  | 'request_not_found' // no open repayment request
  | 'payout_mismatch' // a payout's commissions are not all APPROVED, of this partner, in one currency
  | 'payout_before_accrual' // the transfer day is before a selected commission accrued
  | 'invalid_transition' // a terminated partner is final: no state change leaves TERMINATED
  | 'not_required' // a hand-set tier base for a customer the directly-paid rule does not cover (#4863)
  | 'busy' // the partner is locked by long-running work or a deadlock was resolved; retry
  | 'conflict'; // a guarded commission write found a row in another state than it read — an invariant broke

export class AffiliateWriteError extends Error {
  readonly code: AffiliateWriteErrorCode;
  readonly issues: (PaymentInputIssue | PaymentBaseIssue)[];
  constructor(code: AffiliateWriteErrorCode, issues: (PaymentInputIssue | PaymentBaseIssue)[] = []) {
    super(code);
    this.name = 'AffiliateWriteError';
    this.code = code;
    this.issues = issues;
  }
}

export interface RecordPaymentInput {
  orgId: string;
  /** Required when the customer is new; checked against the stored link otherwise. */
  partnerId?: string | null;
  customerExternalRef: string;
  /**
   * The commission base (gross, VAT included; what was paid — #3845), or leave it out and
   * give the breakdown below; both may come together only when they agree.
   * resolvePaymentBase() (src/lib/affiliatePaymentBaseRule.ts) decides (#3552).
   */
  amountMinor?: number | null;
  /**
   * Transactions in the period; with `unitPriceMinor`, the base is their product.
   * Alone (no unit price, no amount), the programme's price list prices it (#3844).
   */
  transactionCount?: number | null;
  /**
   * The list price of the month's transactions, when the sender knows it apart
   * from what was paid (an invoice import, #3846). Set by the writer itself when
   * it prices a count by the list. The one-off commission is chosen by it (#3845).
   */
  listAmountMinor?: number | null;
  /**
   * Of `transactionCount`, how many were free (#4738, a partial month). Stored as a
   * note beside the count; the count already includes them. Dropped with the count.
   */
  freeTransactionCount?: number | null;
  /** Undiscounted gross price per transaction, minor units. */
  unitPriceMinor?: number | null;
  currency: string;
  receivedAt: Date;
  /**
   * The billing (service) month the payment is for (#4864), its 1st at UTC
   * midnight (src/lib/affiliateServicePeriod.ts). Where the commission engine
   * places it — a month paid late counts as that month. Null/absent: the month of
   * `receivedAt`. A later payment of a recorded invoice inherits the invoice's.
   */
  servicePeriod?: Date | null;
  externalPaymentRef: string;
  /**
   * The amount is the TOTAL paid so far on the invoice named by `externalPaymentRef`
   * (#4238). When that invoice is recorded with less, the difference is written as
   * one more payment instead of refusing the reference as a duplicate.
   */
  invoiceTotal?: boolean;
  /** INVOICE: a paid invoice from the monthly CSV (#3846). */
  source: 'MANUAL' | 'API' | 'INVOICE';
  enteredById?: string | null;
  /** Injected for tests; defaults to the wall clock. */
  now?: Date;
}

export interface SyncResult {
  created: number;
  updated: number;
  removed: number;
  drift: CommissionDrift[];
}

export interface RecordPaymentResult extends SyncResult {
  paymentId: string;
  customerId: string;
  partnerId: string;
  /** What was written: the input's base, or the difference to the invoice's recorded total. */
  amountMinor: number;
  /** True when it is a later payment of an invoice already recorded (#4238). */
  difference: boolean;
}

type Tx = Prisma.TransactionClient;

// The default 5 s also counts the wait for the partner lock; a burst of writes for
// one partner (an import) queues behind it. Generous, but bounded.
export const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

interface LockedPartner {
  id: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
  noticeEffectiveAt: Date | null;
}

export async function lockPartner(tx: Tx, orgId: string, partnerId: string): Promise<LockedPartner> {
  const rows = await tx.$queryRaw<LockedPartner[]>`
    SELECT id, status, noticeEffectiveAt FROM \`AffiliatePartner\`
    WHERE id = ${partnerId} AND orgId = ${orgId}
    FOR UPDATE`;
  if (rows.length === 0) throw new AffiliateWriteError('partner_not_found');
  return rows[0];
}

interface LoadedPlan {
  plan: CommissionPlan;
  planVersion: number;
  planEffectiveAt: Date | null;
}

async function loadPlan(tx: Tx, orgId: string): Promise<LoadedPlan> {
  const settings = await tx.affiliateProgramSettings.findUnique({
    where: { orgId },
    select: { plan: true, planVersion: true, planEffectiveAt: true },
  });
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  if (!settings || !parsed || !parsed.ok) throw new AffiliateWriteError('no_plan');
  return { plan: parsed.plan, planVersion: settings.planVersion, planEffectiveAt: settings.planEffectiveAt };
}

/** Refunds that took their share off an unpaid commission (#3475); the others leave the engine's amount alone. */
const REDUCING_REFUNDS = { where: { effect: 'REDUCED' as const }, select: { amountMinor: true } } as const;

const reducedByPayment = (payments: { id: string; refunds: { amountMinor: number }[] }[]): Map<string, number> =>
  new Map(payments.filter((p) => p.refunds.length > 0).map((p) => [p.id, refundedOf(p)]));

/** Runs the engine over the partner's whole history and applies the changes. Caller holds the lock. */
async function syncLocked(tx: Tx, orgId: string, partner: LockedPartner, loaded: LoadedPlan): Promise<SyncResult> {
  const { plan, planVersion, planEffectiveAt } = loaded;
  const paymentRows = await tx.affiliatePayment.findMany({
    where: { orgId, customer: { partnerId: partner.id } },
    select: { id: true, customerId: true, amountMinor: true, listAmountMinor: true, currency: true, receivedAt: true, servicePeriod: true, createdAt: true, source: true, refunds: REDUCING_REFUNDS },
  });
  const payments: PaymentFact[] = paymentRows;
  const recordedBeforePlan = new Set(
    planEffectiveAt === null ? [] : paymentRows.filter((p) => p.createdAt.getTime() < planEffectiveAt.getTime()).map((p) => p.id),
  );
  const imported = new Set(paymentRows.filter((p) => p.source === 'IMPORT').map((p) => p.id));
  const stored: StoredCommission[] = await tx.affiliateCommission.findMany({
    where: { orgId, partnerId: partner.id },
    select: {
      id: true,
      paymentId: true,
      kind: true,
      amountMinor: true,
      grossAmountMinor: true,
      currency: true,
      dueAt: true,
      windowEndsAt: true,
      planVersion: true,
      status: true,
    },
  });

  const termPeriods = (await loadTermPeriods(tx, orgId, [partner.id])).get(partner.id) ?? [];
  // Directly-paid customers whose one-off commission waits for a hand-set base (#4863).
  const manualTier = (await loadManualTier(tx, orgId, [partner.id])).get(partner.id);
  const evaluation = evaluatePartner(plan, { noticeEffectiveAt: partner.noticeEffectiveAt, termPeriods, manualTier }, payments);
  const changes = planCommissionChanges({ evaluation, payments, stored, planVersion, recordedBeforePlan, imported, refunded: reducedByPayment(paymentRows) });

  if (changes.create.length > 0) {
    await tx.affiliateCommission.createMany({
      data: changes.create.map((c) => ({ ...c, orgId, partnerId: partner.id, status: 'PENDING' as const })),
    });
  }
  for (const u of changes.update) {
    // Guarded: only a still-PENDING row moves (which ones are live is the pure
    // reconciliation's decision; we hold the partner lock).
    const { count } = await tx.affiliateCommission.updateMany({
      where: { id: u.id, orgId, status: 'PENDING' },
      data: u.data,
    });
    if (count !== 1) throw new AffiliateWriteError('conflict');
  }
  if (changes.remove.length > 0) {
    const { count } = await tx.affiliateCommission.deleteMany({
      where: { id: { in: changes.remove }, orgId, status: 'PENDING' },
    });
    if (count !== changes.remove.length) throw new AffiliateWriteError('conflict');
  }
  return {
    created: changes.create.length,
    updated: changes.update.length,
    removed: changes.remove.length,
    drift: changes.drift,
  };
}

/** The audit row's detail: counts and ids only — drift is summarised, never a person's data. */
function auditDetail(fields: Record<string, unknown> & { drift?: CommissionDrift[] }): string {
  const { drift, ...rest } = fields;
  return JSON.stringify({ ...rest, ...(drift ? { drift: drift.length } : {}) });
}

/** Prisma errors a caller can act on, mapped to our codes; anything else is rethrown as is. */
export function mapPrismaError(e: unknown): unknown {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return e;
  if (e.code === 'P2002') {
    // On MySQL the target is the index name, e.g. AffiliatePayment_orgId_externalPaymentRef_key.
    const target = String(e.meta?.target ?? '');
    if (target.includes('externalPaymentRef')) return new AffiliateWriteError('duplicate_payment');
    if (target.includes('externalRef')) return new AffiliateWriteError('customer_of_another_partner');
    return e;
  }
  // P2028: the transaction ran out of time (waiting for the lock counts); P2034: deadlock / write conflict.
  if (e.code === 'P2028' || e.code === 'P2034') return new AffiliateWriteError('busy');
  return e;
}

/**
 * Shape (c) of the base (#3844): the transaction count priced by the programme's
 * price list, with the customer's reverse-charge flag (a new customer has none).
 * Read before the partner lock: the price list prices an entry when it is made,
 * and a stored payment is never repriced.
 */
async function listPricedBase(raw: RecordPaymentInput, tx?: Tx): Promise<PaymentBase> {
  const db = tx ?? prisma;
  const [settings, customer] = await Promise.all([
    db.affiliateProgramSettings.findUnique({ where: { orgId: raw.orgId }, select: { priceList: true } }),
    db.affiliateCustomer.findUnique({
      where: { orgId_externalRef: { orgId: raw.orgId, externalRef: normalizeRef(raw.customerExternalRef) } },
      select: { reverseCharge: true },
    }),
  ]);
  return priceByList(readStoredPriceList(settings?.priceList), raw.transactionCount as number, customer?.reverseCharge ?? false);
}

/**
 * Records one customer payment and brings the partner's commissions in line.
 *
 * `tx` (#3355): a caller that already holds a transaction — the account-event
 * ingest's dry run, which rolls everything back — passes it, and the write runs
 * inside it instead of opening its own. Same checks, same lock, same rows.
 */
export async function recordAffiliatePayment(raw: RecordPaymentInput, tx?: Tx): Promise<RecordPaymentResult> {
  const now = raw.now ?? new Date();
  // What was paid AND the month's count, no unit price (an invoice sent by API, #4081):
  // the count's list price picks the one-off band, as for a monthly invoice import
  // (#3846); the base stays what was paid. Without a price list, or within the free
  // limit, there is no list price and the count is dropped — the paid amount decides.
  const given = (v: number | null | undefined) => v !== null && v !== undefined;
  if (given(raw.amountMinor) && given(raw.transactionCount) && !given(raw.unitPriceMinor) && !given(raw.listAmountMinor)) {
    const list = await listPricedBase(raw, tx);
    raw = list.ok ? { ...raw, listAmountMinor: list.amountMinor } : { ...raw, transactionCount: null };
  }
  const listPriced = wantsListPrice(raw);
  // A paid amount with its list price beside it (an invoice, #3846) may carry the
  // month's count as a note: the base is the paid amount, never count × price.
  const paidWithList = !listPriced && raw.listAmountMinor != null;
  const base = listPriced
    ? await listPricedBase(raw, tx)
    : paidWithList
      ? resolvePaymentBase({ amountMinor: raw.amountMinor })
      : resolvePaymentBase(raw);
  if (!base.ok) throw new AffiliateWriteError('invalid_input', [base.issue]);
  // A list-priced count IS the list price; a list amount given beside a paid one must be a payment-sized integer.
  const listAmountMinor = listPriced ? base.amountMinor : (raw.listAmountMinor ?? null);
  if (listAmountMinor !== null && (!Number.isSafeInteger(listAmountMinor) || listAmountMinor < 1 || listAmountMinor > MAX_AMOUNT_MINOR)) {
    throw new AffiliateWriteError('invalid_input', ['amount_range']);
  }
  const issues = checkPaymentInput({ ...raw, amountMinor: base.amountMinor }, now);
  if (issues.length > 0) throw new AffiliateWriteError('invalid_input', issues);
  const input: ResolvedPaymentInput = {
    ...raw,
    amountMinor: base.amountMinor,
    transactionCount: paidWithList ? (raw.transactionCount ?? null) : base.transactionCount,
    unitPriceMinor: base.unitPriceMinor,
    listAmountMinor,
    customerExternalRef: normalizeRef(raw.customerExternalRef),
    externalPaymentRef: normalizeRef(raw.externalPaymentRef),
  };

  // Only to choose which partner to lock; the link is read again under the lock.
  const known = await (tx ?? prisma).affiliateCustomer.findUnique({
    where: { orgId_externalRef: { orgId: input.orgId, externalRef: input.customerExternalRef } },
    select: { partnerId: true },
  });
  if (known && input.partnerId && known.partnerId !== input.partnerId) throw new AffiliateWriteError('customer_of_another_partner');
  const partnerId = known?.partnerId ?? input.partnerId;
  if (!partnerId) throw new AffiliateWriteError('unknown_customer');

  try {
    if (tx) return await writePayment(tx, input, partnerId);
    return await prisma.$transaction((t) => writePayment(t, input, partnerId), TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

/** The input once the base is resolved: `amountMinor` is always the base. */
type ResolvedPaymentInput = RecordPaymentInput & { amountMinor: number; transactionCount: number | null; unitPriceMinor: number | null; listAmountMinor: number | null };

/**
 * A free reference for a later payment of `invoiceRef`, `recorded` payments of it
 * being stored already. The caller holds the partner lock; a twin taken by another
 * partner's write in between fails on the unique key like any duplicate.
 */
export async function nextDifferenceRef(tx: Tx, orgId: string, invoiceRef: string, recorded: number): Promise<string> {
  for (let n = recorded + 1; ; n += 1) {
    const externalPaymentRef = differenceRef(invoiceRef, n, MAX_REF_LENGTH);
    const taken = await tx.affiliatePayment.findUnique({ where: { orgId_externalPaymentRef: { orgId, externalPaymentRef } }, select: { id: true } });
    if (!taken) return externalPaymentRef;
  }
}

/**
 * The reference is already recorded: the payment as it is to be written when the
 * input is an invoice total that has grown (#4238), else the refusal.
 *
 * The difference carries no transaction count and no list price: those described
 * the invoice, and its first payment already chose the one-off commission by them.
 * It never counts for a day before the payments recorded so far, so it cannot
 * become the customer's first payment when the file only knows the invoice date.
 */
async function laterPayment(tx: Tx, input: ResolvedPaymentInput): Promise<(ResolvedPaymentInput & { invoiceRef: string }) | null> {
  const parts = await tx.affiliatePayment.findMany({
    where: { orgId: input.orgId, OR: [{ externalPaymentRef: input.externalPaymentRef }, { invoiceRef: input.externalPaymentRef }] },
    select: { externalPaymentRef: true, invoiceRef: true, amountMinor: true, source: true, transactionCount: true, receivedAt: true, servicePeriod: true, refunds: { select: { amountMinor: true } }, customer: { select: { externalRef: true } } },
  });
  if (parts.length === 0) return null;
  if (!input.invoiceTotal) throw new AffiliateWriteError('duplicate_payment');
  const difference = invoiceDifference(
    parts.map((p) => ({ ...p, customerKey: p.customer.externalRef.toLowerCase(), refundedMinor: refundedOf(p) })),
    { customerKey: input.customerExternalRef.toLowerCase(), paidMinor: input.amountMinor },
  );
  if (difference.kind === 'DECREASED') throw new AffiliateWriteError('invoice_total_decreased');
  if (difference.kind !== 'DIFFERENCE') throw new AffiliateWriteError('duplicate_payment');
  const first = parts.find((p) => p.invoiceRef === null);
  const invoiceRef = first?.externalPaymentRef ?? input.externalPaymentRef;
  const latest = Math.max(...parts.map((p) => p.receivedAt.getTime()));
  return {
    ...input,
    amountMinor: difference.amountMinor,
    transactionCount: null,
    unitPriceMinor: null,
    listAmountMinor: null,
    receivedAt: new Date(Math.max(latest, input.receivedAt.getTime())),
    // The same invoice, the same month billed (#4864): the recorded one when known.
    servicePeriod: first?.servicePeriod ?? input.servicePeriod ?? null,
    externalPaymentRef: await nextDifferenceRef(tx, input.orgId, invoiceRef, parts.length),
    invoiceRef,
  };
}

/** The payment write itself, under the partner lock, inside `tx`. */
async function writePayment(tx: Tx, given: ResolvedPaymentInput, partnerId: string): Promise<RecordPaymentResult> {
  const partner = await lockPartner(tx, given.orgId, partnerId);
  if (partner.status === 'SUSPENDED') throw new AffiliateWriteError('partner_suspended');
  const loaded = await loadPlan(tx, given.orgId);
  if (given.currency !== loaded.plan.currency) throw new AffiliateWriteError('currency_mismatch');

  const later = await laterPayment(tx, given);
  const input = later ?? given;

  const current = await tx.affiliateCustomer.findUnique({
    where: { orgId_externalRef: { orgId: input.orgId, externalRef: input.customerExternalRef } },
    select: { id: true, partnerId: true },
  });
  if (current && current.partnerId !== partner.id) throw new AffiliateWriteError('customer_of_another_partner');
  // After a termination takes effect the partner brings no NEW customer: the
  // link would be permanent (a returning partner gets a new record and code,
  // and a customer cannot move to it). Known customers still pay in (RUN_OUT).
  if (
    !current &&
    partner.status === 'TERMINATED' &&
    partner.noticeEffectiveAt !== null &&
    serviceInstant(input).getTime() >= partner.noticeEffectiveAt.getTime()
  ) {
    throw new AffiliateWriteError('partner_terminated');
  }
  let customerId = current?.id;
  if (!customerId) {
    // INSERT IGNORE, then read back: the account-event ingest (#3354) links
    // customers without this partner lock, so it can land between the read
    // above and this insert. A unique-key throw would be misreported as
    // `customer_of_another_partner`; reading the row decides honestly.
    await tx.affiliateCustomer.createMany({
      data: [{ orgId: input.orgId, partnerId: partner.id, externalRef: input.customerExternalRef }],
      skipDuplicates: true,
    });
    const row = await tx.affiliateCustomer.findUniqueOrThrow({
      where: { orgId_externalRef: { orgId: input.orgId, externalRef: input.customerExternalRef } },
      select: { id: true, partnerId: true },
    });
    if (row.partnerId !== partner.id) throw new AffiliateWriteError('customer_of_another_partner');
    customerId = row.id;
  }

  const payment = await tx.affiliatePayment.create({
    data: {
      orgId: input.orgId,
      customerId,
      amountMinor: input.amountMinor,
      transactionCount: input.transactionCount,
      freeTransactionCount: input.transactionCount !== null ? (input.freeTransactionCount ?? null) : null,
      unitPriceMinor: input.unitPriceMinor,
      listAmountMinor: input.listAmountMinor,
      currency: input.currency,
      receivedAt: input.receivedAt,
      servicePeriod: input.servicePeriod ?? null,
      source: input.source,
      externalPaymentRef: input.externalPaymentRef,
      invoiceRef: later?.invoiceRef ?? null,
      enteredById: input.enteredById ?? null,
    },
    select: { id: true },
  });

  const sync = await syncLocked(tx, input.orgId, partner, loaded);
  await tx.auditLog.create({
    data: {
      orgId: input.orgId,
      actorId: input.enteredById ?? 'system',
      action: 'affiliate.payment.record',
      targetId: payment.id,
      detail: auditDetail({
        partnerId: partner.id,
        customerId,
        amountMinor: input.amountMinor,
        transactionCount: input.transactionCount,
        unitPriceMinor: input.unitPriceMinor,
        currency: input.currency,
        source: input.source,
        ...(later ? { invoiceRef: later.invoiceRef } : {}),
        ...sync,
      }),
    },
  });
  return { paymentId: payment.id, customerId, partnerId: partner.id, amountMinor: input.amountMinor, difference: later !== null, ...sync };
}

/** Re-evaluates a partner after a plan or termination change. */
export async function resyncPartnerCommissions(orgId: string, partnerId: string, actorId: string = 'system'): Promise<SyncResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      const partner = await lockPartner(tx, orgId, partnerId);
      const sync = await syncLocked(tx, orgId, partner, await loadPlan(tx, orgId));
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.commissions.resync', targetId: partner.id, detail: auditDetail({ partnerId: partner.id, ...sync }) },
      });
      return sync;
    }, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

/**
 * Enters (or corrects) the base a directly-paid customer's one-off commission is
 * chosen by (#4863, src/lib/affiliateManualTierRule.ts): the list price of its
 * first 30 days, gross, minor units. Under the partner lock, with the partner's
 * re-evaluation and an AuditLog row in the same transaction, so the commission
 * appears (or moves, while still PENDING) with the base. Refused for a customer the
 * rule does not cover (`not_required`) — the base must never override the ordinary
 * rule for anyone else. An approved or paid commission is frozen and shows up as
 * drift instead, like any other.
 */
export async function setManualTierBase(orgId: string, customerId: string, baseMinor: number, actorId: string): Promise<SyncResult & { partnerId: string }> {
  if (!Number.isSafeInteger(baseMinor) || baseMinor < 1 || baseMinor > MAX_AMOUNT_MINOR) throw new AffiliateWriteError('invalid_input', ['amount_range']);
  const customer = await prisma.affiliateCustomer.findFirst({ where: { id: customerId, orgId }, select: { id: true, partnerId: true } });
  if (!customer) throw new AffiliateWriteError('unknown_customer');
  try {
    return await prisma.$transaction(async (tx) => {
      const partner = await lockPartner(tx, orgId, customer.partnerId);
      const required = (await loadManualTier(tx, orgId, [partner.id])).get(partner.id)?.has(customer.id) ?? false;
      if (!required) throw new AffiliateWriteError('not_required');
      const before = await tx.affiliateCustomer.findFirst({ where: { id: customer.id, orgId }, select: { manualTierBaseMinor: true } });
      await tx.affiliateCustomer.updateMany({
        where: { id: customer.id, orgId },
        data: { manualTierBaseMinor: baseMinor, manualTierSetAt: new Date(), manualTierSetById: actorId === 'system' ? null : actorId },
      });
      const sync = await syncLocked(tx, orgId, partner, await loadPlan(tx, orgId));
      await tx.auditLog.create({
        data: {
          orgId,
          actorId,
          action: 'affiliate.customer.manual_tier',
          targetId: customer.id,
          detail: auditDetail({ partnerId: partner.id, customerId: customer.id, from: before?.manualTierBaseMinor ?? null, to: baseMinor, ...sync }),
        },
      });
      return { partnerId: partner.id, ...sync };
    }, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

export interface PartnerStatePatch {
  status: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
  /** Required for TERMINATED (when the termination takes effect); cleared otherwise. */
  noticeEffectiveAt?: Date | null;
}

/**
 * Changes a partner's status and termination date — they decide what accrues,
 * so they move under the same partner lock as a payment, and the partner's
 * commissions are re-evaluated in the same transaction (when a plan exists).
 *
 * ACTIVE ↔ SUSPENDED freely; either → TERMINATED with its effective date.
 * TERMINATED is FINAL (decided, docs/affiliate-module.md): no change leaves it,
 * because clearing the date would pay the termination period's payments
 * retroactively. A partner who comes back gets a new partner record.
 */
export async function changePartnerState(orgId: string, partnerId: string, patch: PartnerStatePatch, actorId: string): Promise<SyncResult | null> {
  if (patch.status === 'TERMINATED' && !(patch.noticeEffectiveAt instanceof Date && !Number.isNaN(patch.noticeEffectiveAt.getTime()))) {
    throw new AffiliateWriteError('invalid_input');
  }
  const noticeEffectiveAt = patch.status === 'TERMINATED' ? patch.noticeEffectiveAt! : null;
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await lockPartner(tx, orgId, partnerId);
      if (before.status === 'TERMINATED') throw new AffiliateWriteError('invalid_transition');
      await tx.affiliatePartner.updateMany({ where: { id: partnerId, orgId }, data: { status: patch.status, noticeEffectiveAt } });
      // A partner that is no longer ACTIVE has no live invitation (#3117): a link
      // mailed before a suspension must not open the account after a reactivation.
      const { count: invitationsWithdrawn } =
        patch.status === 'ACTIVE'
          ? { count: 0 }
          : await tx.invitationToken.updateMany({
              where: { orgId, partnerId, used: false, revokedAt: null },
              data: { revokedAt: new Date() },
            });
      const settings = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true } });
      const sync = settings?.plan ? await syncLocked(tx, orgId, { ...before, status: patch.status, noticeEffectiveAt }, await loadPlan(tx, orgId)) : null;
      // No later payout may come to deduct what an ended partner owes (#3475).
      if (patch.status === 'TERMINATED') await requestFromEndedPartner(tx, orgId, partnerId, actorId);
      await tx.auditLog.create({
        data: {
          orgId,
          actorId,
          action: 'affiliate.partner.state',
          targetId: partnerId,
          detail: auditDetail({
            from: before.status,
            to: patch.status,
            noticeEffectiveAt: noticeEffectiveAt?.toISOString() ?? null,
            ...(invitationsWithdrawn > 0 ? { invitationsWithdrawn } : {}),
            ...(sync ?? {}),
          }),
        },
      });
      return sync;
    }, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

export type CommissionTransition = 'APPROVE' | 'REJECT' | 'UNAPPROVE';

const TRANSITION: Record<CommissionTransition, { from: 'PENDING' | 'APPROVED'; to: 'PENDING' | 'APPROVED' | 'REJECTED' }> = {
  APPROVE: { from: 'PENDING', to: 'APPROVED' },
  REJECT: { from: 'PENDING', to: 'REJECTED' },
  // Back to PENDING before a payout: a row of the current plan version becomes a
  // projection again; an older version's stays as it is.
  UNAPPROVE: { from: 'APPROVED', to: 'PENDING' },
};

export const MAX_COMMISSIONS_PER_ACTION = 200;

/**
 * Approves, rejects or un-approves commissions. Each partner's rows move under
 * that partner's lock (so a reconciliation cannot interleave), by one guarded
 * update with the expected status in the WHERE: a row in any other state — PAID
 * above all — is never touched, and is reported as skipped. One audit row per
 * partner touched.
 */
export async function transitionCommissions(
  orgId: string,
  ids: string[],
  transition: CommissionTransition,
  actorId: string,
): Promise<{ moved: number; skipped: string[]; failedPartners: number }> {
  const unique = [...new Set(ids)].slice(0, MAX_COMMISSIONS_PER_ACTION);
  const { from, to } = TRANSITION[transition];
  const rows = await prisma.affiliateCommission.findMany({ where: { orgId, id: { in: unique } }, select: { id: true, partnerId: true } });
  const byPartner = new Map<string, string[]>();
  for (const r of rows) byPartner.set(r.partnerId, [...(byPartner.get(r.partnerId) ?? []), r.id]);

  // One transaction per partner: a partner that fails (its lock busy, a guard
  // that found another state) does not undo the others. The counts are taken
  // from what COMMITTED, and the failed partners are reported, never hidden.
  let moved = 0;
  let failedPartners = 0;
  const movedIds = new Set<string>();
  for (const [partnerId, partnerIds] of byPartner) {
    try {
      const done = await prisma.$transaction(async (tx) => {
        await lockPartner(tx, orgId, partnerId);
        const eligible = await tx.affiliateCommission.findMany({
          where: { orgId, partnerId, id: { in: partnerIds }, status: from },
          select: { id: true },
        });
        if (eligible.length === 0) return [] as string[];
        const { count } = await tx.affiliateCommission.updateMany({
          where: { orgId, partnerId, id: { in: eligible.map((e) => e.id) }, status: from },
          data: { status: to },
        });
        if (count !== eligible.length) throw new AffiliateWriteError('conflict');
        await tx.auditLog.create({
          data: {
            orgId,
            actorId,
            action: `affiliate.commission.${transition.toLowerCase()}`,
            targetId: partnerId,
            detail: JSON.stringify({ partnerId, count, commissionIds: eligible.map((e) => e.id) }),
          },
        });
        return eligible.map((e) => e.id);
      }, TX_OPTIONS);
      moved += done.length;
      for (const id of done) movedIds.add(id);
    } catch (e) {
      const mapped = mapPrismaError(e);
      if (!(mapped instanceof AffiliateWriteError)) throw mapped;
      failedPartners += 1;
    }
  }
  return { moved, skipped: unique.filter((id) => !movedIds.has(id)), failedPartners };
}

/**
 * What the engine would say today about every partner's frozen commissions —
 * read only, no lock, nothing written. The admin's "drift" list.
 */
export async function driftReport(orgId: string): Promise<(CommissionDrift & { partnerId: string })[]> {
  const settings = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true, planVersion: true, planEffectiveAt: true } });
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  if (!settings || !parsed?.ok) return [];
  // The whole programme in three queries, grouped by partner here — not two
  // queries per partner (a migrated programme holds thousands of them).
  const [partners, paymentRows, commissionRows, periodsBy, manualBy] = await Promise.all([
    prisma.affiliatePartner.findMany({ where: { orgId }, select: { id: true, noticeEffectiveAt: true } }),
    prisma.affiliatePayment.findMany({
      where: { orgId },
      select: { id: true, customerId: true, amountMinor: true, listAmountMinor: true, currency: true, receivedAt: true, servicePeriod: true, createdAt: true, source: true, refunds: REDUCING_REFUNDS, customer: { select: { partnerId: true } } },
    }),
    prisma.affiliateCommission.findMany({
      where: { orgId },
      select: { id: true, partnerId: true, paymentId: true, kind: true, amountMinor: true, grossAmountMinor: true, currency: true, dueAt: true, windowEndsAt: true, planVersion: true, status: true },
    }),
    loadTermPeriods(prisma, orgId),
    loadManualTier(prisma, orgId),
  ]);
  const paymentsBy = new Map<string, typeof paymentRows>();
  for (const p of paymentRows) {
    const list = paymentsBy.get(p.customer.partnerId);
    if (list) list.push(p);
    else paymentsBy.set(p.customer.partnerId, [p]);
  }
  const storedBy = new Map<string, StoredCommission[]>();
  for (const { partnerId, ...c } of commissionRows) {
    const list = storedBy.get(partnerId);
    if (list) list.push(c);
    else storedBy.set(partnerId, [c]);
  }

  const effective = settings.planEffectiveAt;
  const out: (CommissionDrift & { partnerId: string })[] = [];
  for (const partner of partners) {
    const payments = paymentsBy.get(partner.id) ?? [];
    if (payments.length === 0) continue;
    const recordedBeforePlan = new Set(effective === null ? [] : payments.filter((p) => p.createdAt < effective).map((p) => p.id));
    const imported = new Set(payments.filter((p) => p.source === 'IMPORT').map((p) => p.id));
    const evaluation = evaluatePartner(parsed.plan, { noticeEffectiveAt: partner.noticeEffectiveAt, termPeriods: periodsBy.get(partner.id), manualTier: manualBy.get(partner.id) }, payments);
    const changes = planCommissionChanges({
      evaluation,
      payments,
      stored: storedBy.get(partner.id) ?? [],
      planVersion: settings.planVersion,
      recordedBeforePlan,
      imported,
      refunded: reducedByPayment(payments),
    });
    for (const d of changes.drift) out.push({ ...d, partnerId: partner.id });
  }
  return out;
}

export interface PayoutInput {
  partnerId: string;
  commissionIds: string[];
  /** The day the bank transfer was made (a calendar day; not in the future). */
  paidAt: Date;
  reference?: string | null;
  /**
   * What the admin's screen deducted for the partner's debt from refunds (#3475).
   * Left out: all of it, up to the commissions' sum. A smaller amount is what was
   * really transferred (a refund came in after the transfer) and is taken as given;
   * the rest stays open. More than the open debt or the sum is refused.
   */
  deductedMinor?: number | null;
  /** Injected for tests; defaults to the wall clock (+14 h, a calendar day typed east of UTC). */
  now?: Date;
}

/**
 * Records a manual bank transfer: ALL of the given commissions — APPROVED, of this
 * partner, in one currency — become PAID and point at one new AffiliatePayout
 * whose amount is their sum minus the partner's open debt from refunds (#3475),
 * oldest debt first, never below zero. All or nothing, under the partner's lock: if any id
 * does not qualify, nothing is written (`payout_mismatch`). Audited
 * (`affiliate.payout.create`). The transfer itself happens outside the CRM.
 */
export async function createPayout(orgId: string, input: PayoutInput, actorId: string): Promise<{ payoutId: string; amountMinor: number; deductedMinor: number; currency: string; count: number }> {
  const ids = [...new Set(input.commissionIds)];
  const now = input.now ?? new Date(Date.now() + 14 * 60 * 60 * 1000);
  const reference = input.reference?.trim() || null;
  if (
    ids.length === 0 ||
    ids.length > MAX_COMMISSIONS_PER_ACTION ||
    !(input.paidAt instanceof Date) ||
    Number.isNaN(input.paidAt.getTime()) ||
    input.paidAt.getTime() > now.getTime() ||
    (reference !== null && reference.length > MAX_REF_LENGTH)
  ) {
    throw new AffiliateWriteError('invalid_input');
  }
  try {
    return await prisma.$transaction(async (tx) => {
      await lockPartner(tx, orgId, input.partnerId);
      const rows = await tx.affiliateCommission.findMany({
        where: { orgId, partnerId: input.partnerId, id: { in: ids }, status: 'APPROVED' },
        select: { id: true, amountMinor: true, currency: true, accruedAt: true },
      });
      const currencies = new Set(rows.map((r) => r.currency));
      if (rows.length !== ids.length || currencies.size !== 1) throw new AffiliateWriteError('payout_mismatch');
      // A transfer cannot pay what had not accrued yet (a mistyped year, say).
      // Compared by calendar day: the transfer day is a UTC midnight.
      const lastAccrued = Math.max(...rows.map((r) => Date.UTC(r.accruedAt.getUTCFullYear(), r.accruedAt.getUTCMonth(), r.accruedAt.getUTCDate())));
      if (input.paidAt.getTime() < lastAccrued) throw new AffiliateWriteError('payout_before_accrual');
      const currency = rows[0].currency;
      const sumMinor = rows.reduce((sum, r) => sum + r.amountMinor, 0);
      if (sumMinor > MAX_AMOUNT_MINOR) throw new AffiliateWriteError('payout_mismatch');
      const debts = await openDebts(tx, orgId, input.partnerId, currency);
      const deductedMinor = payoutDeduction(sumMinor, debtSum(debts), input.deductedMinor ?? null);
      if (deductedMinor === null) throw new AffiliateWriteError('payout_mismatch');
      const amountMinor = sumMinor - deductedMinor;

      const payout = await tx.affiliatePayout.create({
        data: { orgId, partnerId: input.partnerId, amountMinor, deductedMinor, currency, paidAt: input.paidAt, paidById: actorId, reference },
        select: { id: true },
      });
      const { count } = await tx.affiliateCommission.updateMany({
        where: { orgId, partnerId: input.partnerId, id: { in: ids }, status: 'APPROVED' },
        data: { status: 'PAID', payoutId: payout.id, paidAt: input.paidAt },
      });
      if (count !== ids.length) throw new AffiliateWriteError('conflict');
      const settled = await settleDebts(tx, { orgId, partnerId: input.partnerId, debts, amountMinor: deductedMinor, kind: 'PAYOUT', payoutId: payout.id, actorId });
      if (!settled) throw new AffiliateWriteError('conflict');
      await tx.auditLog.create({
        data: {
          orgId,
          actorId,
          action: 'affiliate.payout.create',
          targetId: payout.id,
          detail: JSON.stringify({ partnerId: input.partnerId, count, amountMinor, ...(deductedMinor > 0 ? { deductedMinor } : {}), currency }),
        },
      });
      return { payoutId: payout.id, amountMinor, deductedMinor, currency, count };
    }, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}
