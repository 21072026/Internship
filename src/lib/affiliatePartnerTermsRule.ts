// Partner term periods (#4075): dated commission terms of ONE partner on top of
// the organisation's plan (docs/affiliate-module.md, "Partner term periods").
//
// PURE and dependency-free. A period starts at `effectiveFrom` and lasts until the
// next period starts; before the first period the organisation's plan applies, as
// it does for every partner without periods (their result is unchanged).
//
// The load-bearing rule: a CUSTOMER takes the terms of the period in which it
// first paid, and keeps them for good — a later period never changes what an
// earlier customer earns, which is why a new period may only start after the
// partner's latest payment (see `checkNewPeriod`). Three values can differ per period:
// `percentBps`, `switchAtCustomer` and `windowMonths`; everything else (currency,
// tiers, payout days, notice behaviour, month alignment) stays the plan's.
//
// `counter` decides how the "Nth paying customer" is counted from the period on:
// CONTINUE keeps counting the customers before it (a partner already in the
// percent phase stays there), RESTART counts from zero again, so the partner
// first earns one-off commissions until it reaches the period's threshold.
// RESUME (#4239, STANDARD periods only) carries on the count of the nearest
// STANDARD period before it and leaves the customers of the periods in between —
// a special campaign — out of it: they keep their own terms, but they never count
// towards the standard threshold.

import type { PartnerTermPeriod, TermsCounter, TermsKind } from './affiliateCommissionRule';
import { evaluatePartner, type CommissionPlan, type PartnerFacts, type PaymentFact } from './affiliateCommissionRule';

// The period type and the helpers the engine reads (termsPlan, periodIndexAt,
// segmentOf) live in affiliateCommissionRule.ts: the engine imports nothing at run
// time, so its unit tests load it alone. This file is the write-time gate.
export type { PartnerTermPeriod, TermsCounter, TermsKind };

export const TERMS_KINDS: readonly TermsKind[] = ['STANDARD', 'SPECIAL'];
export const TERMS_COUNTERS: readonly TermsCounter[] = ['CONTINUE', 'RESTART', 'RESUME'];
export const MAX_TERM_PERIODS = 50;

// ── The write-time gate ─────────────────────────────────────────────────────

export type TermsIssueCode = 'required' | 'type' | 'range' | 'combination' | 'past' | 'duplicate' | 'too_many' | 'changes_past';
export interface TermsIssue {
  field: string;
  code: TermsIssueCode;
}

export type TermsParseResult = { ok: true; period: PartnerTermPeriod } | { ok: false; issues: TermsIssue[] };

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

function optionalInt(issues: TermsIssue[], field: string, v: unknown, min: number, max: number): number | null {
  if (v === undefined || v === null || v === '') return null;
  if (!isInt(v)) {
    issues.push({ field, code: 'type' });
    return null;
  }
  if (v < min || v > max) issues.push({ field, code: 'range' });
  return v;
}

/**
 * The shape of a new period as an admin (or the migration) sends it.
 * `effectiveFrom` is an instant the caller already resolved (a date at the start
 * of the day in the plan's zone). Values a STANDARD period cannot carry are refused,
 * not ignored, so a form never saves something other than what it showed.
 */
export function parseTermPeriod(input: unknown, effectiveFrom: Date | null): TermsParseResult {
  const issues: TermsIssue[] = [];
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (!effectiveFrom || Number.isNaN(effectiveFrom.getTime())) issues.push({ field: 'effectiveFrom', code: 'required' });

  const kind = TERMS_KINDS.includes(o.kind as TermsKind) ? (o.kind as TermsKind) : null;
  if (!kind) issues.push({ field: 'kind', code: o.kind === undefined ? 'required' : 'type' });
  const counter = TERMS_COUNTERS.includes(o.counter as TermsCounter) ? (o.counter as TermsCounter) : null;
  if (!counter) issues.push({ field: 'counter', code: o.counter === undefined ? 'required' : 'type' });

  // Same bounds as the plan (parseCommissionPlan); a 0 % special rate would end the earning.
  const percentBps = optionalInt(issues, 'percentBps', o.percentBps, 1, 10_000);
  const switchAtCustomer = optionalInt(issues, 'switchAtCustomer', o.switchAtCustomer, 1, 100_000);
  const windowMonths = optionalInt(issues, 'windowMonths', o.windowMonths, 1, 600);

  if (kind === 'STANDARD') {
    for (const [field, v] of [['percentBps', percentBps], ['switchAtCustomer', switchAtCustomer], ['windowMonths', windowMonths]] as const) {
      if (v !== null) issues.push({ field, code: 'combination' });
    }
  }
  // RESUME resumes the standard count: a special period cannot carry it.
  if (kind === 'SPECIAL' && counter === 'RESUME') issues.push({ field: 'counter', code: 'combination' });
  if (kind === 'SPECIAL' && percentBps === null && switchAtCustomer === null && windowMonths === null) {
    issues.push({ field: 'kind', code: 'combination' });
  }

  if (issues.length > 0 || !kind || !counter || !effectiveFrom) return { ok: false, issues };
  return { ok: true, period: { effectiveFrom, kind, percentBps, switchAtCustomer, windowMonths, counter } };
}

/**
 * Whether `period` may be added to a partner that has `existing` periods. It may
 * not start at or before the partner's latest payment: a customer who already paid
 * would otherwise move to other terms after the fact. A start in the past is fine
 * while no payment falls on or after it (the migration sets a partner's periods up
 * before its history is imported).
 */
export function checkNewPeriod(input: {
  period: PartnerTermPeriod;
  existing: readonly PartnerTermPeriod[];
  /** The partner's latest payment (`receivedAt`), any source; null = none. */
  latestPaymentAt: Date | null;
}): TermsIssue[] {
  const issues: TermsIssue[] = [];
  const at = input.period.effectiveFrom.getTime();
  if (input.latestPaymentAt !== null && at <= input.latestPaymentAt.getTime()) issues.push({ field: 'effectiveFrom', code: 'past' });
  if (input.existing.some((p) => p.effectiveFrom.getTime() === at)) issues.push({ field: 'effectiveFrom', code: 'duplicate' });
  if (input.existing.length >= MAX_TERM_PERIODS) issues.push({ field: 'effectiveFrom', code: 'too_many' });
  return issues;
}

/** Whether a stored period may be removed: no payment of the partner falls on or after its start. */
export function canRemovePeriod(period: PartnerTermPeriod, latestPaymentAt: Date | null): boolean {
  return latestPaymentAt === null || period.effectiveFrom.getTime() > latestPaymentAt.getTime();
}

/**
 * The payments whose outcome `added` would change (#4239). A period that starts
 * after every payment changes nothing by construction — except RESUME, which also
 * takes the campaign before it out of the standard count, so the customers counted
 * before it could switch later than they did. The writer refuses such a RESUME
 * period (`changes_past`): what a partner already earned never moves.
 */
export function changedPaymentIds(input: {
  plan: CommissionPlan;
  partner: Omit<PartnerFacts, 'termPeriods' | 'now'>;
  payments: PaymentFact[];
  existing: readonly PartnerTermPeriod[];
  added: PartnerTermPeriod;
}): string[] {
  const key = (o: { kind: string; amountMinor?: number; reason?: string }) => `${o.kind}:${o.amountMinor ?? o.reason ?? ''}`;
  const before = evaluatePartner(input.plan, { ...input.partner, termPeriods: [...input.existing] }, input.payments);
  const after = evaluatePartner(input.plan, { ...input.partner, termPeriods: [...input.existing, input.added] }, input.payments);
  const was = new Map(before.payments.map((e) => [e.paymentId, key(e.outcome as { kind: string; amountMinor?: number; reason?: string })]));
  return after.payments
    .filter((e) => was.get(e.paymentId) !== key(e.outcome as { kind: string; amountMinor?: number; reason?: string }))
    .map((e) => e.paymentId);
}
