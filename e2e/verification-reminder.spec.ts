import { test, expect } from '@playwright/test';
import { prisma, seedUser } from './helpers/db';
import { runVerificationReminders } from '../src/lib/jobs/verificationReminders';

const HOUR = 60 * 60 * 1000;

test('a sign-up whose link died unused gets one fresh link, and a sales organization sends none', async () => {
  const stamp = `${Date.now()}`;
  const now = new Date();
  const org = await prisma.organization.create({ data: { name: `Verify ${stamp}`, slug: `verify-${stamp}` } });
  const sales = await prisma.organization.create({ data: { name: `Verify sales ${stamp}`, slug: `verify-sales-${stamp}`, vertical: 'MARKETING' } });
  const orgIds = [org.id, sales.id];
  const signUp = async (key: string, { hours = 30, links = 1, orgId = org.id, verified = false } = {}) => {
    const email = `verify-${key}-${stamp}@e2e.local`;
    await seedUser({ email, password: 'Verify123!', role: 'MENTEE', fullName: `Verify ${key}` });
    const createdAt = new Date(now.getTime() - hours * HOUR);
    const { id } = await prisma.user.findFirstOrThrow({ where: { email }, select: { id: true } });
    await prisma.user.update({ where: { id }, data: { orgId, createdAt, emailVerified: verified, isActive: verified, preferredLanguage: 'de' } });
    for (let i = 0; i < links; i += 1) {
      await prisma.emailVerificationToken.create({ data: { token: `verify-${key}-${i}-${stamp}`, userId: id, createdAt, expiresAt: new Date(createdAt.getTime() + 24 * HOUR) } });
    }
    return { id, email };
  };
  try {
    const due = await signUp('due');
    await signUp('today', { hours: 3 });
    await signUp('old', { hours: 24 * 10 });
    await signUp('asked', { links: 2 });
    await signUp('done', { verified: true });
    await signUp('lead', { orgId: sales.id });

    expect(await runVerificationReminders({ orgIds, now })).toEqual({ due: 1, sent: 1, skipped: 0, failed: 0 });
    const mails = await prisma.emailLog.findMany({ where: { category: 'verification-reminder', to: { contains: stamp } }, select: { to: true, subject: true } });
    expect(mails.map((m) => m.to)).toEqual([due.email]);
    expect(mails[0].subject).toMatch(/^Erinnerung: /);
    // The first link is void and one fresh link is open.
    const open = await prisma.emailVerificationToken.findMany({ where: { userId: due.id, used: false } });
    expect(open).toHaveLength(1);
    expect(open[0].expiresAt.getTime()).toBeGreaterThan(now.getTime());
    expect((await runVerificationReminders({ orgIds, now })).due).toBe(0);
  } finally {
    await prisma.emailLog.deleteMany({ where: { to: { contains: stamp } } });
    await prisma.user.deleteMany({ where: { email: { contains: stamp } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  }
});
