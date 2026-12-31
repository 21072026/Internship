import { test, expect } from '@playwright/test';
import { prisma } from './helpers/db';
import { seedTwoTenants, signInAsTenantActor, type TwoTenants } from './helpers/tenants';
import { IMPORTED_NO_LOGIN_PASSWORD } from '../src/lib/menteeAccount';
import { dispatchNewsletter } from '../src/lib/newsletterDispatch';
import { audienceUserIds } from '../src/lib/groupEvents';

/**
 * A broadcast goes to people who signed up. A record somebody typed in or
 * imported (every marketing lead) has no login: no bell to read, no consent.
 */

let tenants: TwoTenants;
const stamp = `${Date.now()}`;
const recordEmail = (key: string) => `record-${key}-${stamp}@example.com`;

test.beforeAll(async () => {
  tenants = await seedTwoTenants({ verticalA: 'MARKETING', verticalB: 'INTERNSHIP' });
  for (const [key, t] of [['a', tenants.orgA], ['b', tenants.orgB]] as const) {
    await prisma.user.create({
      data: { orgId: t.org.id, email: recordEmail(key), password: IMPORTED_NO_LOGIN_PASSWORD, role: 'MENTEE', fullName: `Record ${key} ${stamp}`, skills: [] },
    });
  }
});

test.afterAll(async () => {
  const orgIds = [tenants?.orgA.org.id, tenants?.orgB.org.id].filter(Boolean) as string[];
  await prisma.announcement.deleteMany({ where: { orgId: { in: orgIds } } });
  await prisma.newsletter.deleteMany({ where: { orgId: { in: orgIds } } });
  await prisma.user.deleteMany({ where: { email: { in: [recordEmail('a'), recordEmail('b')] } } });
  await tenants?.cleanup();
  await prisma.$disconnect();
});

test('an announcement to everyone does not reach a lead without a login', async ({ page }) => {
  await signInAsTenantActor(page, tenants.orgA.admin);
  const active = await prisma.user.count({ where: { orgId: tenants.orgA.org.id, isActive: true } });
  const estimate = await (await page.request.post('/api/admin/announcements/estimate', { data: { audience: null } })).json();
  expect(estimate.recipients).toBe(active - 1);

  const text = `Broadcast ${stamp}`;
  expect((await page.request.post('/api/admin/announcements', { data: { text, email: false } })).ok()).toBe(true);
  const sent = await prisma.announcement.findFirstOrThrow({ where: { orgId: tenants.orgA.org.id, text } });
  expect(sent.recipientCount).toBe(active - 1);
  expect(await prisma.notification.count({ where: { announcementId: sent.id, user: { email: recordEmail('a') } } })).toBe(0);
  expect(await prisma.notification.count({ where: { announcementId: sent.id, userId: tenants.orgA.mentor.id } })).toBe(1);
});

test('a newsletter goes to participants who signed up, not to a typed-in record', async () => {
  const issue = await prisma.newsletter.create({
    data: {
      orgId: tenants.orgB.org.id, createdById: tenants.orgB.admin.id, subject: `Issue ${stamp}`, audience: 'MENTEE', status: 'SCHEDULED', scheduledAt: new Date(Date.now() - 1000),
      content: { en: { subject: `Issue ${stamp}`, intro: 'Intro.', tips: [{ emoji: '💡', title: 'Tip', body: 'One line.' }] } },
    },
  });
  const result = await dispatchNewsletter(issue.id);
  expect(result.noop ?? false).toBe(false);
  expect(result.recipients).toBe(1);
  const sends = await prisma.newsletterSend.findMany({ where: { newsletterId: issue.id }, select: { email: true } });
  expect(sends.map((s) => s.email)).toEqual([tenants.orgB.mentee.email]);
});

test('an import does not count as sign-ups in the funnel', async ({ page }) => {
  await signInAsTenantActor(page, tenants.orgB.admin);
  const { signupFunnel } = await (await page.request.get('/api/admin/analytics')).json();
  const all = await prisma.user.count({ where: { orgId: tenants.orgB.org.id } });
  expect((signupFunnel as { days: number; registered: number }[]).find((w) => w.days === 7)?.registered).toBe(all - 1);
});

test('the notice of a new group event goes to people who can sign up for it', async () => {
  const { org, admin, mentee, mentor } = tenants.orgB;
  const ids = await audienceUserIds({ orgId: org.id, audience: 'ALL', programId: null, hostId: admin.id });
  expect(ids.sort()).toEqual([mentee.id, mentor.id].sort());
});
