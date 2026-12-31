// The admin's customer list (docs/affiliate-module.md § Customers, #3538): one
// row per referred customer of the org — its partner, first and last payment,
// how many payments, the end of its commission window and the commission it
// earned. The customer's label is still edited from the payments screen; a row is
// deleted (no money on it) or archived (#4013, src/lib/affiliateCustomerRemoval.ts),
// and archived customers are listed only on request.
//
// Every query carries `orgId` explicitly; a partner id of another org lists
// nothing (the route answers that as 404). A FIXED number of queries per page:
// the page of customers, the count, the payment span, the commission sum, and the
// windows of the page's partners (src/lib/affiliateCustomerWindows.ts — the
// engine's own value, never a second calculation), plus the programme's free
// period and the customers waiting for a hand-set tier base (#4863).

import type { Prisma } from '@prisma/client';
import { customerLabel } from '@/lib/affiliateCustomerNameRule';
import { prisma } from '@/lib/prisma';
import { searchWhere } from '@/lib/searchText';
import { customerWindowsByPartner, windowView, type WindowView } from '@/lib/affiliateCustomerWindows';
import { manualTierReadyAt, manualTierRequired } from '@/lib/affiliateManualTierRule';

export const ADMIN_CUSTOMERS_PER_PAGE = 50;

export interface AdminCustomerRow {
  id: string;
  ref: string;
  label: string | null;
  /** The partner's campaign tag the account came through (#3735); null when none is known. */
  campaign: string | null;
  partner: { id: string; code: string; displayName: string };
  firstPaymentAt: string | null;
  lastPaymentAt: string | null;
  payments: number;
  window: WindowView;
  /** Everything but REJECTED, in minor units of the programme's currency. */
  earnedMinor: number;
  /** No payment and no commission: deleted rather than archived (#4013). */
  deletable: boolean;
  archivedAt: string | null;
  /**
   * A directly-paid customer that started mid-month (#4863): its one-off commission
   * waits for a base an admin enters (`baseMinor` null) or was set by one. Null: the
   * ordinary rule. Admin-only — the partner's lists never carry it.
   */
  manualTier: { baseMinor: number | null; setAt: string | null; readyAt: string } | null;
}

export async function listAdminCustomers(
  orgId: string,
  opts: { partnerId?: string | null; q?: string | null; page?: number; archived?: boolean } = {},
): Promise<{ rows: AdminCustomerRow[]; total: number; page: number; perPage: number; showWindow: boolean; manualTierWaiting: number }> {
  // Bounded: a huge or non-finite page would overflow Prisma's `skip`.
  const raw = Math.floor(opts.page ?? 1);
  const page = Number.isFinite(raw) ? Math.min(10_000, Math.max(1, raw)) : 1;
  // The list shows the customers in use; `archived` shows the archived ones instead (#4013).
  // `q` reads what the row shows: the reference, the admin's label, the source's name.
  const where = {
    orgId,
    ...(opts.partnerId ? { partnerId: opts.partnerId } : {}),
    ...searchWhere<Prisma.AffiliateCustomerWhereInput>(opts.q ?? '', (text) => [{ externalRef: text }, { partnerLabel: text }, { sourceName: text }]),
    archivedAt: opts.archived ? { not: null } : null,
  };
  const [customers, total] = await Promise.all([
    prisma.affiliateCustomer.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * ADMIN_CUSTOMERS_PER_PAGE,
      take: ADMIN_CUSTOMERS_PER_PAGE,
      select: {
        id: true,
        externalRef: true,
        partnerLabel: true,
        sourceName: true,
        campaign: true,
        country: true,
        partner: { select: { id: true, code: true, displayName: true } },
        archivedAt: true,
        createdAt: true,
        freeUntil: true,
        manualTierBaseMinor: true,
        manualTierSetAt: true,
        _count: { select: { payments: true, commissions: true } },
      },
    }),
    prisma.affiliateCustomer.count({ where }),
  ]);
  // The directly-paid rule (#4863) reads the programme's default free period.
  const freeMonths = (await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { freeMonths: true } }))?.freeMonths ?? 0;
  const needsManual = (c: { createdAt: Date; freeUntil: Date | null }) => manualTierRequired({ registeredAt: c.createdAt, freeUntil: c.freeUntil }, freeMonths);
  // How many listed customers with a payment still wait for their base, whatever the
  // page: the notice above the list. Only a customer with a named free period can be
  // directly paid unless the programme has none at all.
  const waitingCandidates = await prisma.affiliateCustomer.findMany({
    where: {
      orgId,
      archivedAt: null,
      manualTierBaseMinor: null,
      payments: { some: {} },
      ...(freeMonths > 0 ? { freeUntil: { not: null } } : {}),
    },
    select: { createdAt: true, freeUntil: true },
  });
  const manualTierWaiting = waitingCandidates.filter(needsManual).length;
  const ids = customers.map((c) => c.id);
  const partnerIds = [...new Set(customers.map((c) => c.partner.id))];
  const [span, earned, windows] = ids.length
    ? await Promise.all([
        prisma.affiliatePayment.groupBy({ by: ['customerId'], where: { orgId, customerId: { in: ids } }, _min: { receivedAt: true }, _max: { receivedAt: true } }),
        prisma.affiliateCommission.groupBy({ by: ['customerId'], where: { orgId, customerId: { in: ids }, status: { not: 'REJECTED' } }, _sum: { amountMinor: true } }),
        customerWindowsByPartner(orgId, partnerIds),
      ])
    : [[], [], null];
  const spanBy = new Map(span.map((s) => [s.customerId, s]));
  const earnedBy = new Map(earned.map((e) => [e.customerId, e._sum.amountMinor ?? 0]));
  return {
    rows: customers.map((c) => {
      const s = spanBy.get(c.id);
      return {
        id: c.id,
        ref: c.externalRef,
        label: customerLabel(c),
        campaign: c.campaign,
        // ISO country from the data import (#4740); null when not given.
        country: c.country,
        partner: c.partner,
        firstPaymentAt: s?._min.receivedAt?.toISOString() ?? null,
        lastPaymentAt: s?._max.receivedAt?.toISOString() ?? null,
        payments: c._count.payments,
        window: windowView(windows?.partners.get(c.partner.id)?.windows.get(c.id)),
        earnedMinor: earnedBy.get(c.id) ?? 0,
        deletable: c._count.payments === 0 && c._count.commissions === 0,
        archivedAt: c.archivedAt?.toISOString() ?? null,
        manualTier: needsManual(c)
          ? { baseMinor: c.manualTierBaseMinor, setAt: c.manualTierSetAt?.toISOString() ?? null, readyAt: manualTierReadyAt(c.createdAt).toISOString() }
          : null,
      };
    }),
    total,
    page,
    perPage: ADMIN_CUSTOMERS_PER_PAGE,
    // Without a percent phase there is no window to show (an empty page shows no table).
    showWindow: windows !== null && windows.plan !== null,
    manualTierWaiting,
  };
}
