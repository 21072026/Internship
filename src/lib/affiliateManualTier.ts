// Directly-paid customers whose one-off commission is set by hand (#4863) — the
// Prisma-aware half. The rule is pure in src/lib/affiliateManualTierRule.ts; this
// file reads the customers it judges and hands the commission engine its
// `manualTier` map (src/lib/affiliateCommissionRule.ts). The writer of the base is
// `setManualTierBase()` in src/lib/affiliatePaymentWriter.ts (under the partner
// lock, with the re-evaluation). Admin-only: no partner-facing reader calls this.

import type { Prisma } from '@prisma/client';
import type { prisma } from '@/lib/prisma';
import { manualTierRequired } from '@/lib/affiliateManualTierRule';

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Per partner, the customers that need a hand-set base and the base entered (null
 * = not yet). A partner none of whose customers needs one is absent. One query for
 * the settings, one for the customers — never one per partner.
 */
export async function loadManualTier(db: Db, orgId: string, partnerIds?: readonly string[]): Promise<Map<string, Map<string, number | null>>> {
  const [settings, customers] = await Promise.all([
    db.affiliateProgramSettings.findUnique({ where: { orgId }, select: { freeMonths: true } }),
    db.affiliateCustomer.findMany({
      where: { orgId, ...(partnerIds ? { partnerId: { in: [...partnerIds] } } : {}) },
      select: { id: true, partnerId: true, createdAt: true, freeUntil: true, manualTierBaseMinor: true },
    }),
  ]);
  const freeMonths = settings?.freeMonths ?? 0;
  const out = new Map<string, Map<string, number | null>>();
  for (const c of customers) {
    if (!manualTierRequired({ registeredAt: c.createdAt, freeUntil: c.freeUntil }, freeMonths)) continue;
    const map = out.get(c.partnerId) ?? new Map<string, number | null>();
    map.set(c.id, c.manualTierBaseMinor);
    out.set(c.partnerId, map);
  }
  return out;
}
