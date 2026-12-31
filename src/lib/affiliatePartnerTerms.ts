// Partner term periods (#4075): the only reader-and-writer of `AffiliatePartnerTerms`.
//
// The rule is pure in src/lib/affiliatePartnerTermsRule.ts (gate) and
// src/lib/affiliateCommissionRule.ts (what a period changes). This file loads
// periods for the engine's callers and adds / removes them for the admin route and
// the migration. A change moves under the partner's row lock (the same lock a
// payment takes, src/lib/affiliatePaymentWriter.ts) so "no payment on or after the
// start" cannot be outrun by a payment written at the same moment. Because a new
// period starts after every payment, no commission changes when one is added or
// removed: nothing is re-evaluated, and that is the guarantee, not an omission.
// RESUME (#4239) also changes how the customers before it count, so for it the
// guarantee is checked, not assumed: `changedPaymentIds()` must find nothing.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseCommissionPlan, termsPlan, type PartnerTermPeriod } from '@/lib/affiliateCommissionRule';
import { parseCalendarDay } from '@/lib/calendarDay';
import { loadManualTier } from '@/lib/affiliateManualTier';
import { canRemovePeriod, changedPaymentIds, checkNewPeriod, parseTermPeriod, type TermsIssue } from '@/lib/affiliatePartnerTermsRule';

type Db = Prisma.TransactionClient | typeof prisma;

const SELECT = { id: true, partnerId: true, effectiveFrom: true, kind: true, percentBps: true, switchAtCustomer: true, windowMonths: true, counter: true } as const;

function toPeriod(row: { effectiveFrom: Date; kind: 'STANDARD' | 'SPECIAL'; percentBps: number | null; switchAtCustomer: number | null; windowMonths: number | null; counter: 'CONTINUE' | 'RESTART' | 'RESUME' }): PartnerTermPeriod {
  return {
    effectiveFrom: row.effectiveFrom,
    kind: row.kind,
    percentBps: row.percentBps,
    switchAtCustomer: row.switchAtCustomer,
    windowMonths: row.windowMonths,
    counter: row.counter,
  };
}

/** The periods of the partners of `orgId` (all, or `partnerIds`), by partner. */
export async function loadTermPeriods(db: Db, orgId: string, partnerIds?: readonly string[]): Promise<Map<string, PartnerTermPeriod[]>> {
  const rows = await db.affiliatePartnerTerms.findMany({
    where: { orgId, ...(partnerIds ? { partnerId: { in: [...partnerIds] } } : {}) },
    select: SELECT,
    orderBy: { effectiveFrom: 'asc' },
  });
  const out = new Map<string, PartnerTermPeriod[]>();
  for (const r of rows) {
    const list = out.get(r.partnerId);
    if (list) list.push(toPeriod(r));
    else out.set(r.partnerId, [toPeriod(r)]);
  }
  return out;
}

export class PartnerTermsError extends Error {
  constructor(
    readonly code: 'partner_not_found' | 'not_found' | 'invalid_input' | 'not_removable' | 'busy',
    readonly issues: TermsIssue[] = [],
  ) {
    super(code);
    this.name = 'PartnerTermsError';
  }
}

async function lockPartner(tx: Prisma.TransactionClient, orgId: string, partnerId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM \`AffiliatePartner\` WHERE id = ${partnerId} AND orgId = ${orgId} FOR UPDATE`;
  if (rows.length === 0) throw new PartnerTermsError('partner_not_found');
}

async function latestPaymentAt(tx: Prisma.TransactionClient, orgId: string, partnerId: string): Promise<Date | null> {
  const last = await tx.affiliatePayment.findFirst({
    where: { orgId, customer: { partnerId } },
    orderBy: { receivedAt: 'desc' },
    select: { receivedAt: true },
  });
  return last?.receivedAt ?? null;
}

async function readPlan(db: Db, orgId: string) {
  const settings = await db.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true } });
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  return parsed && parsed.ok ? parsed.plan : null;
}

/** A period's day as written ("YYYY-MM-DD"): its start is that day's UTC midnight, like a payment's date. */
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const DAY_MS = 24 * 60 * 60 * 1000;

// The partner lock may be held by a payment for up to 20 s (affiliatePaymentWriter TX_OPTIONS).
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;
const isBusy = (e: unknown) => typeof e === 'object' && e !== null && 'code' in e && ['P2028', 'P2034'].includes(String((e as { code: unknown }).code));

export interface PartnerTermsRow {
  id: string;
  /** The start day in the plan's zone, "YYYY-MM-DD". */
  effectiveFrom: string;
  kind: 'STANDARD' | 'SPECIAL';
  percentBps: number | null;
  switchAtCustomer: number | null;
  windowMonths: number | null;
  counter: 'CONTINUE' | 'RESTART' | 'RESUME';
  removable: boolean;
}

/** A partner's periods as the admin screen lists them, oldest first. */
export async function listPartnerTerms(orgId: string, partnerId: string): Promise<{
  rows: PartnerTermsRow[];
  earliestFrom: string | null;
  /** The plan's own values, which an empty special value inherits; null without a plan. */
  plan: { percentBps: number; switchAtCustomer: number | null; windowMonths: number | null } | null;
}> {
  const partner = await prisma.affiliatePartner.findFirst({ where: { id: partnerId, orgId }, select: { id: true } });
  if (!partner) throw new PartnerTermsError('partner_not_found');
  const [rows, plan, last] = await Promise.all([
    prisma.affiliatePartnerTerms.findMany({ where: { orgId, partnerId }, select: SELECT, orderBy: { effectiveFrom: 'asc' } }),
    readPlan(prisma, orgId),
    prisma.affiliatePayment.findFirst({ where: { orgId, customer: { partnerId } }, orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } }),
  ]);
  const latest = last?.receivedAt ?? null;
  return {
    rows: rows.map((r) => ({
      id: r.id,
      effectiveFrom: dayOf(r.effectiveFrom),
      kind: r.kind,
      percentBps: r.percentBps,
      switchAtCustomer: r.switchAtCustomer,
      windowMonths: r.windowMonths,
      counter: r.counter,
      removable: canRemovePeriod(toPeriod(r), latest),
    })),
    // The first day a new period may start: the day after the latest payment's day.
    earliestFrom: latest ? dayOf(new Date(Date.UTC(latest.getUTCFullYear(), latest.getUTCMonth(), latest.getUTCDate()) + DAY_MS)) : null,
    plan: plan ? { percentBps: plan.percentBps, switchAtCustomer: plan.switchAtCustomer, windowMonths: plan.windowMonths } : null,
  };
}

/**
 * Adds a period. `input.effectiveFrom` is a calendar day ("YYYY-MM-DD"); the period
 * starts at its UTC midnight, the convention of every payment date.
 * Pass `tx` to run inside a caller's transaction (the migration); the caller then
 * owns the partner lock and the audit row.
 */
export async function addPartnerTerms(
  orgId: string,
  partnerId: string,
  input: Record<string, unknown>,
  actorId: string,
  tx?: Prisma.TransactionClient,
): Promise<{ id: string }> {
  const run = async (t: Prisma.TransactionClient) => {
    if (!tx) await lockPartner(t, orgId, partnerId);
    const parsed = parseTermPeriod(input, parseCalendarDay(input.effectiveFrom));
    if (!parsed.ok) throw new PartnerTermsError('invalid_input', parsed.issues);
    // The plan's own rule on the merged terms: a threshold into a 0 % phase (a
    // special threshold on a tier-only plan) is refused, as the plan form refuses it.
    const plan = await readPlan(t, orgId);
    if (plan) {
      const merged = termsPlan(plan, parsed.period);
      if (merged.switchAtCustomer !== null && merged.percentBps === 0) throw new PartnerTermsError('invalid_input', [{ field: 'percentBps', code: 'combination' }]);
    }
    const existing = await t.affiliatePartnerTerms.findMany({ where: { orgId, partnerId }, select: SELECT });
    const issues = checkNewPeriod({ period: parsed.period, existing: existing.map(toPeriod), latestPaymentAt: await latestPaymentAt(t, orgId, partnerId) });
    if (issues.length > 0) throw new PartnerTermsError('invalid_input', issues);
    // RESUME takes the campaign before it out of the standard count (#4239): refused
    // when that would move a commission already earned.
    if (parsed.period.counter === 'RESUME' && plan) {
      const [partner, payments] = await Promise.all([
        t.affiliatePartner.findFirst({ where: { id: partnerId, orgId }, select: { noticeEffectiveAt: true } }),
        t.affiliatePayment.findMany({
          where: { orgId, customer: { partnerId } },
          select: { id: true, customerId: true, amountMinor: true, listAmountMinor: true, currency: true, receivedAt: true, servicePeriod: true },
        }),
      ]);
      const manualTier = (await loadManualTier(t, orgId, [partnerId])).get(partnerId);
      const changed = changedPaymentIds({ plan, partner: { noticeEffectiveAt: partner?.noticeEffectiveAt ?? null, manualTier }, payments, existing: existing.map(toPeriod), added: parsed.period });
      if (changed.length > 0) throw new PartnerTermsError('invalid_input', [{ field: 'counter', code: 'changes_past' }]);
    }
    const row = await t.affiliatePartnerTerms.create({ data: { orgId, partnerId, ...parsed.period, createdById: actorId === 'system' ? null : actorId }, select: { id: true } });
    if (!tx) {
      await t.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.partner_terms.add', targetId: partnerId, detail: JSON.stringify({ termsId: row.id, ...parsed.period, effectiveFrom: input.effectiveFrom }) },
      });
    }
    return row;
  };
  if (tx) return run(tx);
  try {
    return await prisma.$transaction(run, TX_OPTIONS);
  } catch (e) {
    if (isBusy(e)) throw new PartnerTermsError('busy');
    throw e;
  }
}

/** Removes a period that no payment falls on or after. */
export async function removePartnerTerms(orgId: string, partnerId: string, termsId: string, actorId: string): Promise<void> {
  try {
    await removeLocked(orgId, partnerId, termsId, actorId);
  } catch (e) {
    if (isBusy(e)) throw new PartnerTermsError('busy');
    throw e;
  }
}

async function removeLocked(orgId: string, partnerId: string, termsId: string, actorId: string): Promise<void> {
  await prisma.$transaction(async (t) => {
    await lockPartner(t, orgId, partnerId);
    const row = await t.affiliatePartnerTerms.findFirst({ where: { id: termsId, orgId, partnerId }, select: SELECT });
    if (!row) throw new PartnerTermsError('not_found');
    if (!canRemovePeriod(toPeriod(row), await latestPaymentAt(t, orgId, partnerId))) throw new PartnerTermsError('not_removable');
    await t.affiliatePartnerTerms.delete({ where: { id: row.id } });
    await t.auditLog.create({
      data: { orgId, actorId, action: 'affiliate.partner_terms.remove', targetId: partnerId, detail: JSON.stringify({ termsId: row.id, ...toPeriod(row) }) },
    });
  }, TX_OPTIONS);
}
