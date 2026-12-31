import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { runInquiryWaiting } from '../src/lib/jobs/inquiryWaiting';

const HOUR = 60 * 60 * 1000;

test('a request nobody answered for two days is told to the admins once, and never to its sender', async () => {
  const stamp = `${Date.now()}`;
  const now = new Date();
  const org = await prisma.organization.create({ data: { name: `Waiting ${stamp}`, slug: `waiting-${stamp}`, vertical: 'MARKETING' } });
  const adminEmail = uniqueEmail('waiting-admin');
  await seedUser({ email: adminEmail, password: 'Waiting123!', role: 'ADMIN', fullName: 'Wanda Waiting' });
  const { id: adminId } = await prisma.user.findFirstOrThrow({ where: { email: adminEmail }, select: { id: true } });
  await prisma.user.update({ where: { id: adminId }, data: { orgId: org.id } });
  const sender = `waiting-sender-${stamp}@e2e.local`;
  const ask = (companyName: string, hours: number, status: 'NEW' | 'CONTACTED' = 'NEW') =>
    prisma.companyInquiry.create({ data: { orgId: org.id, companyName, contactName: 'Sam Sender', email: sender, status, createdAt: new Date(now.getTime() - hours * HOUR) } });
  const bells = () => prisma.notification.findMany({ where: { userId: adminId, type: 'inquiry.waiting' }, select: { params: true, link: true } });
  try {
    await ask('Fresh Ltd', 5);
    await ask('Answered Ltd', 50, 'CONTACTED');
    await ask('Old Ltd', 24 * 9);
    // An old pile alone is no news.
    expect(await runInquiryWaiting({ orgIds: [org.id], now })).toEqual({ orgs: 0, told: 0 });

    await ask('Two Days Ltd', 50);
    expect(await runInquiryWaiting({ orgIds: [org.id], now })).toEqual({ orgs: 1, told: 1 });
    await runInquiryWaiting({ orgIds: [org.id], now });
    const told = await bells();
    expect(told).toHaveLength(1);
    expect(told[0].params).toMatchObject({ companyName: 'Two Days Ltd', count: 2 });
    expect(told[0].link).toBe('/admin/company-inquiries');
    expect(await prisma.emailLog.count({ where: { to: sender } })).toBe(0);
  } finally {
    await prisma.companyInquiry.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(adminEmail);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
