// Reading the programme's payments for the admin screen (docs/affiliate-module.md,
// #3116). Writing one is recordAffiliatePayment() in src/lib/affiliatePaymentWriter.ts
// — never here.

import { customerLabel } from '@/lib/affiliateCustomerNameRule';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { listDateRange, paymentOrderBy, type ListQuery } from '@/lib/affiliateListQueryRule';
import { searchWhere } from '@/lib/searchText';
import { formatServicePeriod } from '@/lib/affiliateServicePeriod';
import type { RefundEffect } from '@/lib/affiliateRefundRule';

export const PAYMENTS_PER_PAGE = 50;

export interface PaymentRow {
  id: string;
  receivedAt: string;
  /** The month billed (#4864), `YYYY-MM`; null when not given (the month of `receivedAt`). */
  servicePeriod: string | null;
  amountMinor: number;
  listAmountMinor: number | null;
  currency: string;
  externalPaymentRef: string;
  /** The invoice this later payment belongs to (#4238); null on every other payment. */
  invoiceRef: string | null;
  source: 'MANUAL' | 'API' | 'IMPORT' | 'INVOICE';
  customerId: string;
  customerRef: string;
  /** The admin-written label the partner sees (#3352); null when none. */
  customerLabel: string | null;
  /** Invoiced without VAT (#3843); read by the price list. */
  customerReverseCharge: boolean;
  partner: { id: string; code: string; displayName: string };
  commission: { kind: 'TIER' | 'PERCENT' | 'IMPORTED'; amountMinor: number; grossAmountMinor: number | null; status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED'; planVersion: number } | null;
  /** What the customer got back (#3475), oldest first. */
  refunds: { amountMinor: number; refundedAt: string; effect: RefundEffect; commissionMinor: number; reason: string | null }[];
}

/**
 * Newest received first by default; one page, plus the total for the pager.
 * `q` finds a customer number, the customer's label or the payment reference
 * (#3539); `from` / `to` are received days, both inclusive.
 */
export async function listPayments(
  orgId: string,
  opts: { partnerId?: string | null; page?: number; q?: string | null; from?: string | null; to?: string | null; sort?: ListQuery['sort']; dir?: ListQuery['dir']; perPage?: number } = {},
): Promise<{ rows: PaymentRow[]; total: number; page: number; perPage: number }> {
  // Bounded: a huge or non-finite page would overflow Prisma's `skip`.
  const raw = Math.floor(opts.page ?? 1);
  const page = Number.isFinite(raw) ? Math.min(10_000, Math.max(1, raw)) : 1;
  const perPage = opts.perPage ?? PAYMENTS_PER_PAGE; // more only for the file export
  const receivedAt = listDateRange({ from: opts.from ?? null, to: opts.to ?? null });
  const where = {
    orgId,
    ...(opts.partnerId ? { customer: { partnerId: opts.partnerId } } : {}),
    ...(receivedAt ? { receivedAt } : {}),
    ...searchWhere<Prisma.AffiliatePaymentWhereInput>(opts.q ?? '', (text) => [
      { externalPaymentRef: text },
      { customer: { externalRef: text } },
      { customer: { partnerLabel: text } },
      { customer: { sourceName: text } },
    ]),
  };
  const [rows, total] = await Promise.all([
    prisma.affiliatePayment.findMany({
      where,
      // Built from the rule's constant table; the cast only names Prisma's type.
      orderBy: paymentOrderBy({ sort: opts.sort ?? 'date', dir: opts.dir ?? 'desc' }) as Prisma.AffiliatePaymentOrderByWithRelationInput[],
      skip: (page - 1) * perPage,
      take: perPage,
      select: {
        id: true,
        receivedAt: true,
        servicePeriod: true,
        amountMinor: true,
        transactionCount: true,
        freeTransactionCount: true,
        unitPriceMinor: true,
        listAmountMinor: true,
        currency: true,
        externalPaymentRef: true,
        invoiceRef: true,
        source: true,
        customer: { select: { id: true, externalRef: true, partnerLabel: true, sourceName: true, reverseCharge: true, partner: { select: { id: true, code: true, displayName: true } } } },
        commission: { select: { kind: true, amountMinor: true, grossAmountMinor: true, status: true, planVersion: true } },
        refunds: { orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }], select: { amountMinor: true, refundedAt: true, effect: true, commissionMinor: true, reason: true } },
      },
    }),
    prisma.affiliatePayment.count({ where }),
  ]);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      receivedAt: r.receivedAt.toISOString(),
      servicePeriod: r.servicePeriod ? formatServicePeriod(r.servicePeriod) : null,
      amountMinor: r.amountMinor,
      // The breakdown of the commission base when it was entered as one (#3554); both or neither.
      transactionCount: r.transactionCount,
      // Of those, the free ones of a partial month (#4738); null when not given.
      freeTransactionCount: r.freeTransactionCount,
      unitPriceMinor: r.unitPriceMinor,
      // The month's list price beside a paid invoice amount (#3845/#3846); null when none.
      listAmountMinor: r.listAmountMinor,
      currency: r.currency,
      externalPaymentRef: r.externalPaymentRef,
      invoiceRef: r.invoiceRef,
      source: r.source,
      customerId: r.customer.id,
      customerRef: r.customer.externalRef,
      customerLabel: customerLabel(r.customer),
      // The admin's own label alone, for the edit dialog (the source's name is not copied into it).
      customerOwnLabel: r.customer.partnerLabel,
      customerReverseCharge: r.customer.reverseCharge,
      partner: r.customer.partner,
      commission: r.commission,
      refunds: r.refunds.map((f) => ({ ...f, refundedAt: f.refundedAt.toISOString() })),
    })),
    total,
    page,
    perPage,
  };
}
