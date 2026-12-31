import { prisma } from '@/lib/prisma';
import { notifyEvent } from '@/lib/notifications/router';
import { tenantAdminIds } from '@/lib/tenantAdmins';

// The `inquiry-waiting` job: a request from the public forms that is still NEW
// two days later is told to the organization's admins once more. The first mail
// is easily missed, and a request nobody answers is a customer lost.
//
// It writes to STAFF only, in both products; the person who sent the request
// hears nothing. One notice per organization and day, about the newest arrival
// at the two-day mark; the ledger's key makes a rerun of the day harmless.

const DAY_MS = 24 * 60 * 60 * 1000;

export async function runInquiryWaiting(opts: { orgIds?: string[]; now?: Date } = {}): Promise<{ orgs: number; told: number }> {
  const now = opts.now ?? new Date();
  const twoDaysAgo = new Date(now.getTime() - 2 * DAY_MS);
  const waiting = await prisma.companyInquiry.findMany({
    where: {
      status: 'NEW',
      createdAt: { lte: twoDaysAgo },
      orgId: opts.orgIds ? { in: opts.orgIds } : { not: null },
      org: { archivedAt: null },
    },
    orderBy: { createdAt: 'desc' },
    select: { orgId: true, companyName: true, createdAt: true },
  });
  const byOrg = new Map<string, typeof waiting>();
  for (const row of waiting) byOrg.set(row.orgId!, [...(byOrg.get(row.orgId!) ?? []), row]);

  const result = { orgs: 0, told: 0 };
  const threeDaysAgo = new Date(now.getTime() - 3 * DAY_MS);
  for (const [orgId, rows] of byOrg) {
    // Only on the day one of them reaches the mark: an old pile is on the
    // dashboard already, and a daily nag about it is a mail nobody reads.
    if (rows[0].createdAt <= threeDaysAgo) continue;
    const admins = await tenantAdminIds(orgId);
    if (admins.length === 0) continue;
    await notifyEvent(admins, 'inquiry.waiting', { companyName: rows[0].companyName, count: rows.length }, {
      orgId,
      dedupeKey: `inquiry-waiting:${orgId}:${now.toISOString().slice(0, 10)}`,
    });
    result.orgs += 1;
    result.told += admins.length;
  }
  return result;
}
