import { prisma } from '@/lib/prisma';
import { WAITING_FOR_REVIEW } from '@/lib/accountOpened';
import { notifyEvent } from '@/lib/notifications/router';
import { tenantAdminIds } from '@/lib/tenantAdmins';

// The `inquiries.waiting` job: whoever came in through a public form and still
// waits for the team two days later is told to the organization's admins once
// more. The first notice is easily missed, and somebody nobody answers is a
// customer, a mentor or an employer lost. Four queues:
//   • a request that is still NEW,
//   • a mentor application nobody has opened a review for,
//   • a company that signed itself up and waits to be verified,
//   • a confirmed sign-up that waits to be let in.
//
// It writes to STAFF only, in both products; the person who waits hears
// nothing. One notice per organization, queue and day, about the newest arrival
// at the two-day mark; the ledger's key makes a rerun of the day harmless.

const DAY_MS = 24 * 60 * 60 * 1000;

interface Waiting {
  orgId: string | null;
  name: string;
  createdAt: Date;
}

export async function runInquiryWaiting(opts: { orgIds?: string[]; now?: Date } = {}): Promise<{ orgs: number; told: number }> {
  const now = opts.now ?? new Date();
  const waits = {
    createdAt: { lte: new Date(now.getTime() - 2 * DAY_MS) },
    orgId: opts.orgIds ? { in: opts.orgIds } : { not: null },
    org: { archivedAt: null },
  };
  const orderBy = { createdAt: 'desc' } as const;
  const [inquiries, mentors, companies, signups] = await Promise.all([
    prisma.companyInquiry.findMany({ where: { status: 'NEW', ...waits }, orderBy, select: { orgId: true, companyName: true, createdAt: true } }),
    prisma.mentorApplication.findMany({ where: { status: 'PENDING', ...waits }, orderBy, select: { orgId: true, fullName: true, createdAt: true } }),
    prisma.company.findMany({ where: { verificationStatus: 'PENDING', ...waits }, orderBy, select: { orgId: true, name: true, createdAt: true } }),
    prisma.user.findMany({ where: { ...WAITING_FOR_REVIEW, emailVerified: true, ...waits }, orderBy, select: { orgId: true, fullName: true, createdAt: true } }),
  ]);

  const result = { orgs: 0, told: 0 };
  const tell = async (
    key: string,
    rows: Waiting[],
    notice: (admins: string[], newest: string, count: number, meta: { orgId: string; dedupeKey: string }) => Promise<unknown>,
  ) => {
    const byOrg = new Map<string, Waiting[]>();
    for (const row of rows) byOrg.set(row.orgId!, [...(byOrg.get(row.orgId!) ?? []), row]);
    const threeDaysAgo = new Date(now.getTime() - 3 * DAY_MS);
    for (const [orgId, queue] of byOrg) {
      // Only on the day one of them reaches the mark: an old pile is on the
      // dashboard already, and a daily nag about it is a mail nobody reads.
      if (queue[0].createdAt <= threeDaysAgo) continue;
      const admins = await tenantAdminIds(orgId);
      if (admins.length === 0) continue;
      await notice(admins, queue[0].name, queue.length, { orgId, dedupeKey: `${key}:${orgId}:${now.toISOString().slice(0, 10)}` });
      result.orgs += 1;
      result.told += admins.length;
    }
  };

  await tell('inquiry-waiting', inquiries.map((r) => ({ ...r, name: r.companyName })), (admins, companyName, count, meta) =>
    notifyEvent(admins, 'inquiry.waiting', { companyName, count }, meta));
  await tell('mentor-application-waiting', mentors.map((r) => ({ ...r, name: r.fullName })), (admins, name, count, meta) =>
    notifyEvent(admins, 'mentor_application.waiting', { name, count }, meta));
  await tell('company-waiting', companies, (admins, companyName, count, meta) =>
    notifyEvent(admins, 'signup.companyWaiting', { companyName, count }, meta));
  await tell('signup-waiting', signups.map((r) => ({ ...r, name: r.fullName })), (admins, name, count, meta) =>
    notifyEvent(admins, 'signup.approvalWaiting', { name, count }, meta));
  return result;
}
