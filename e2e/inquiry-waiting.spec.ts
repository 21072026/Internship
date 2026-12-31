import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { runInquiryWaiting } from '../src/lib/jobs/inquiryWaiting';

const HOUR = 60 * 60 * 1000;

test('a request nobody answered for two days is told to the admins once, and never to its sender', async () => {
  const stamp = `${Date.now()}`;
  const now = new Date();
  const org = await prisma.organization.create({ data: { name: `Waiting ${stamp}`, slug: `waiting-${stamp}`, vertical: 'MARKETING' } });
  const adminEmail = uniqueEmail('waiting-admin');
  await seedUser(adminEmail, 'Waiting123!', 'ADMIN', 'Wanda Waiting');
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

test('a mentor application nobody opened, a company nobody verified and a sign-up nobody let in are told the same way', async () => {
  const stamp = `${Date.now()}`;
  const now = new Date();
  const created = (hours: number) => new Date(now.getTime() - hours * HOUR);
  const org = await prisma.organization.create({ data: { name: `Waiting two ${stamp}`, slug: `waiting-two-${stamp}`, vertical: 'INTERNSHIP' } });
  const adminEmail = uniqueEmail('waiting-two-admin');
  await seedUser(adminEmail, 'Waiting123!', 'ADMIN', 'Wanda Waiting');
  const { id: adminId } = await prisma.user.findFirstOrThrow({ where: { email: adminEmail }, select: { id: true } });
  await prisma.user.update({ where: { id: adminId }, data: { orgId: org.id } });
  const newcomerEmail = uniqueEmail('waiting-newcomer');
  const applicant = `waiting-mentor-${stamp}@e2e.local`;
  try {
    const apply = (fullName: string, hours: number, status: 'PENDING' | 'UNDER_REVIEW') =>
      prisma.mentorApplication.create({ data: { orgId: org.id, fullName, email: applicant, status, createdAt: created(hours) } });
    await apply('Fresh Mentor', 5, 'PENDING');
    await apply('Looked At', 50, 'UNDER_REVIEW');
    await prisma.company.create({ data: { orgId: org.id, name: `Verified ${stamp}`, createdAt: created(50) } });
    expect(await runInquiryWaiting({ orgIds: [org.id], now })).toEqual({ orgs: 0, told: 0 });

    await apply('Two Days Mentor', 50, 'PENDING');
    await prisma.company.create({ data: { orgId: org.id, name: `Unverified ${stamp}`, verificationStatus: 'PENDING', createdAt: created(50) } });
    const newcomer = await seedUser(newcomerEmail, 'Waiting123!', 'MENTEE', 'Nora Newcomer');
    await prisma.user.update({ where: { id: newcomer.id }, data: { orgId: org.id, isActive: false, pendingApproval: true, createdAt: created(50) } });
    await runInquiryWaiting({ orgIds: [org.id], now });
    await runInquiryWaiting({ orgIds: [org.id], now });
    const told = await prisma.notification.findMany({ where: { userId: adminId }, orderBy: { type: 'asc' }, select: { type: true, params: true, link: true } });
    expect(told).toEqual([
      { type: 'mentor_application.waiting', params: { name: 'Two Days Mentor', count: 1 }, link: '/admin/mentor-applications' },
      { type: 'signup.approvalWaiting', params: { name: 'Nora Newcomer', count: 1 }, link: '/admin/users?view=WAITING' },
      { type: 'signup.companyWaiting', params: { companyName: `Unverified ${stamp}`, count: 1 }, link: '/admin/companies?verification=PENDING' },
    ]);
    expect(await prisma.emailLog.count({ where: { to: applicant } })).toBe(0);
  } finally {
    await prisma.mentorApplication.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(newcomerEmail);
    await cleanupByEmail(adminEmail);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
