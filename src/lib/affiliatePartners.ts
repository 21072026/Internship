// Partners of the affiliate programme, as the admin manages them
// (docs/affiliate-module.md, #3116). Creating a partner and listing the programme
// live here; a partner's status and termination date move through
// changePartnerState() in src/lib/affiliatePaymentWriter.ts (they decide what
// accrues, so they take the partner lock), and payout details through
// src/lib/affiliatePayoutDetails.ts.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { maskedIbanFromCipher } from '@/lib/affiliatePayoutDetails';
import { filterPartnerRows, sortPartnerRows, type ListQuery } from '@/lib/affiliateListQueryRule';

/** A referral code: what follows `?ref=`. Numbers and slugs both (a migrated code is kept verbatim). */
// The code's shape is one rule for every path (#3550).
export { PARTNER_CODE_RE } from '@/lib/affiliateCodeRule';
import { PARTNER_CODE_RE } from '@/lib/affiliateCodeRule';
import { searchWhere } from '@/lib/searchText';
import { isUniqueViolation } from '@/lib/prismaErrors';

export type PartnerInputIssue = 'code' | 'displayName' | 'contactEmail';

export interface PartnerInput {
  code: string;
  displayName: string;
  contactEmail: string | null;
}

/** Pure shape check of an admin's "new partner" form. */
export function parsePartnerInput(input: unknown): { ok: true; value: PartnerInput } | { ok: false; issues: PartnerInputIssue[] } {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const issues: PartnerInputIssue[] = [];
  const code = typeof o.code === 'string' ? o.code.trim() : '';
  if (!PARTNER_CODE_RE.test(code)) issues.push('code');
  const displayName = typeof o.displayName === 'string' ? o.displayName.trim().replace(/\s+/g, ' ') : '';
  if (displayName.length === 0 || displayName.length > 160) issues.push('displayName');
  const rawEmail = typeof o.contactEmail === 'string' ? o.contactEmail.trim().toLowerCase() : '';
  const contactEmail = rawEmail === '' ? null : rawEmail;
  if (contactEmail !== null && (contactEmail.length > 191 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) issues.push('contactEmail');
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: { code, displayName, contactEmail } };
}

export class PartnerCodeTakenError extends Error {
  constructor() {
    super('code_taken');
    this.name = 'PartnerCodeTakenError';
  }
}

/**
 * The organisation-row lock that the workbook import (src/lib/affiliateDataImport.ts)
 * and createPartner() share: a partner added by hand must not slip in between the
 * import's check and its write.
 */
export async function lockOrganization(tx: Prisma.TransactionClient, orgId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM \`Organization\` WHERE id = ${orgId} FOR UPDATE`;
}

/**
 * The partner row and its audit line, inside a transaction that already holds
 * lockOrganization(). Shared by createPartner() and the approval of an
 * application (src/lib/affiliateApplicationReview.ts, #3362), so both leave the
 * same trail. A taken code surfaces as Prisma's P2002 for the caller to map.
 */
export async function createPartnerLocked(tx: Prisma.TransactionClient, orgId: string, input: PartnerInput, actorId: string): Promise<{ id: string }> {
  const partner = await tx.affiliatePartner.create({
    data: { orgId, code: input.code, displayName: input.displayName, contactEmail: input.contactEmail },
    select: { id: true },
  });
  await tx.auditLog.create({
    data: { orgId, actorId, action: 'affiliate.partner.create', targetId: partner.id, detail: JSON.stringify({ code: input.code }) },
  });
  return partner;
}

export async function createPartner(orgId: string, input: PartnerInput, actorId: string): Promise<{ id: string }> {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockOrganization(tx, orgId);
      return createPartnerLocked(tx, orgId, input, actorId);
    });
  } catch (e) {
    // The code is unique per organisation; case-insensitively, like every reference (collation).
    if (isUniqueViolation(e)) throw new PartnerCodeTakenError();
    throw e;
  }
}

export interface PartnerRow {
  id: string;
  code: string;
  displayName: string;
  contactEmail: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
  noticeEffectiveAt: string | null;
  hasAccount: boolean;
  /**
   * The partner's newest open invitation (not used, not withdrawn) while it has
   * no account yet (#3962), so the list says "invited · when" instead of offering
   * the first invitation again. `expired` once its link no longer works.
   */
  invitation: { sentAt: string; expired: boolean } | null;
  customers: number;
  /** Minor units per commission status, in the plan currency. */
  totals: { PENDING: number; APPROVED: number; PAID: number };
  /** Owed for refunded commissions (#3475); payouts deduct it. */
  openDebtMinor: number;
  payoutIban: string | null; // masked
  createdAt: string;
}

/**
 * The programme's partners with their counts and totals, summed in SQL (never
 * from a page of rows). Newest first by default. `status` and `q` (name, code or
 * contact e-mail) narrow it, and `sort` orders it after the sums (#3539) — the
 * list is not paged, so every partner that matches is in it.
 */
export async function listPartners(
  orgId: string,
  opts: { status?: PartnerRow['status'] | null; q?: string | null; account?: string | null; payout?: string | null; sort?: ListQuery['sort']; dir?: ListQuery['dir'] } = {},
): Promise<PartnerRow[]> {
  const where = {
    orgId,
    ...(opts.status ? { status: opts.status } : {}),
    ...searchWhere<Prisma.AffiliatePartnerWhereInput>(opts.q ?? '', (text) => [{ displayName: text }, { code: text }, { contactEmail: text }]),
  };
  const [partners, customers, sums, invitations, debts] = await Promise.all([
    prisma.affiliatePartner.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, displayName: true, contactEmail: true, status: true, noticeEffectiveAt: true, userId: true, payoutDetailsCipher: true, createdAt: true },
    }),
    prisma.affiliateCustomer.groupBy({ by: ['partnerId'], where: { orgId }, _count: { _all: true } }),
    prisma.affiliateCommission.groupBy({ by: ['partnerId', 'status'], where: { orgId }, _sum: { amountMinor: true } }),
    // A new invitation withdraws the open one (affiliateInvite.ts), so there is
    // at most one per partner; newest first keeps the first seen if not.
    prisma.invitationToken.findMany({
      where: { orgId, partnerId: { not: null }, used: false, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { partnerId: true, createdAt: true, expiresAt: true },
    }),
    prisma.affiliateClawback.groupBy({ by: ['partnerId'], where: { orgId, openMinor: { gt: 0 } }, _sum: { openMinor: true } }),
  ]);
  const now = Date.now();
  const openInvitation = new Map<string, { sentAt: string; expired: boolean }>();
  for (const i of invitations) {
    if (i.partnerId && !openInvitation.has(i.partnerId)) {
      openInvitation.set(i.partnerId, { sentAt: i.createdAt.toISOString(), expired: i.expiresAt.getTime() <= now });
    }
  }
  const customerCount = new Map(customers.map((c) => [c.partnerId, c._count._all]));
  const sumBy = new Map(sums.map((s) => [`${s.partnerId}:${s.status}`, s._sum.amountMinor ?? 0]));
  const debtBy = new Map(debts.map((d) => [d.partnerId, d._sum.openMinor ?? 0]));
  const rows = partners.map((p) => {
    const total = (status: 'PENDING' | 'APPROVED' | 'PAID') => sumBy.get(`${p.id}:${status}`) ?? 0;
    return {
      id: p.id,
      code: p.code,
      displayName: p.displayName,
      contactEmail: p.contactEmail,
      status: p.status,
      noticeEffectiveAt: p.noticeEffectiveAt?.toISOString() ?? null,
      hasAccount: p.userId !== null,
      invitation: p.userId === null ? openInvitation.get(p.id) ?? null : null,
      customers: customerCount.get(p.id) ?? 0,
      totals: { PENDING: total('PENDING'), APPROVED: total('APPROVED'), PAID: total('PAID') },
      openDebtMinor: debtBy.get(p.id) ?? 0,
      payoutIban: maskedIbanFromCipher(orgId, p.id, p.payoutDetailsCipher),
      createdAt: p.createdAt.toISOString(),
    };
  });
  // The account and payout-account columns (#4020) filter the summed rows; the list is not paged.
  return sortPartnerRows(filterPartnerRows(rows, { account: opts.account ?? null, payout: opts.payout ?? null }), { sort: opts.sort ?? 'created', dir: opts.dir ?? 'desc' });
}
