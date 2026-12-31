// Directly-paid customers whose one-off commission is set by hand (#4863) — PURE
// and dependency-free (scripts/test/affiliate-manual-tier-rule.test.mjs).
//
// A customer with a free period has its first paid month judged by the
// partial-month rule (free + paid transactions of that month together,
// #3551/#4738). A customer WITHOUT one that starts in the middle of a month has a
// first invoice of a few days only: its tier would be chosen by a fraction of what
// the customer really uses. Decided with the programme: for now such a customer's
// one-off commission is held and an admin enters the base by hand — the list price
// of the customer's first 30 days — once those 30 days are over.
//
// The rule:
//   - "directly paid" = no free period: the free period ends (`freeUntil` + 1 day,
//     else registration + the programme's `freeMonths`) on or before the day after
//     registration — a `freeUntil` on the registration day or before it, or a
//     programme with `freeMonths = 0` and no `freeUntil`;
//   - "mid-month" = registered on a day other than the 1st (UTC calendar day, the
//     convention every stored day of the module follows).
// Both together: the commission engine holds the first payment's TIER commission
// (`MANUAL_TIER_PENDING`) until `manualTierBaseMinor` is entered, then picks the tier
// by it. A percent-phase first payment is not affected. The partner never sees the
// state: only admin screens read it.

import { addMonthsUtc } from './affiliateCommissionRule';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long after registration the base is meant to be taken (the "first 30 days"). */
export const MANUAL_TIER_DAYS = 30;

export interface ManualTierCustomer {
  /** Registration day (`AffiliateCustomer.createdAt`). */
  registeredAt: Date;
  /** The last free day the source system names (#4740); null: the programme's default. */
  freeUntil: Date | null;
}

/** Whether the customer had no free period at all. */
export function isDirectlyPaid(c: ManualTierCustomer, freeMonths: number): boolean {
  const registered = Date.UTC(c.registeredAt.getUTCFullYear(), c.registeredAt.getUTCMonth(), c.registeredAt.getUTCDate());
  const freeEnds = c.freeUntil ? c.freeUntil.getTime() + DAY_MS : addMonthsUtc(new Date(registered), freeMonths).getTime();
  return freeEnds <= registered + DAY_MS;
}

/** Whether the customer's one-off commission waits for a base entered by hand. */
export function manualTierRequired(c: ManualTierCustomer, freeMonths: number): boolean {
  return c.registeredAt.getUTCDate() !== 1 && isDirectlyPaid(c, freeMonths);
}

/** When the first 30 days are over: the day an entered base is final. */
export function manualTierReadyAt(registeredAt: Date): Date {
  const registered = Date.UTC(registeredAt.getUTCFullYear(), registeredAt.getUTCMonth(), registeredAt.getUTCDate());
  return new Date(registered + MANUAL_TIER_DAYS * DAY_MS);
}
