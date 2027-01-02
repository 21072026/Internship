import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// The mentee e-mail composer lists running pairs unless asked otherwise, an
// admin narrows it to a programme, and one send reaches a re-matched mentee
// once, on the running pair. SYNTHETIC ONLY: a throwaway org.

const PW = 'ComposerList123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const emails = { admin: uniqueEmail('ec-admin'), old: uniqueEmail('ec-old'), now: uniqueEmail('ec-now'), moved: uniqueEmail('ec-moved'), gone: uniqueEmail('ec-gone') };
let orgId = '';
let cohortId = '';
const rel: Record<string, string> = {};

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Composer ${STAMP}`, slug: `composer-${STAMP}` } })).id;
  await seedUser(emails.admin, PW, 'ADMIN', 'EC Admin', orgId);
  const old = await seedUser(emails.old, PW, 'MENTOR', 'EC Old Mentor', orgId);
  const now = await seedUser(emails.now, PW, 'MENTOR', 'EC New Mentor', orgId);
  const moved = await seedUser(emails.moved, PW, 'MENTEE', 'EC Moved Mentee', orgId);
  const gone = await seedUser(emails.gone, PW, 'MENTEE', 'EC Former Mentee', orgId);
  cohortId = (await prisma.cohort.create({ data: { orgId, name: `Spring ${STAMP}` } })).id;
  const pair = async (mentorId: string, menteeId: string, status: 'ACTIVE' | 'COMPLETED', cohort: string | null = null) =>
    (await prisma.mentorshipRelation.create({ data: { orgId, mentorId, menteeId, status, cohortId: cohort } })).id;
  rel.before = await pair(old.id, moved.id, 'COMPLETED');
  rel.running = await pair(now.id, moved.id, 'ACTIVE', cohortId);
  rel.gone = await pair(old.id, gone.id, 'COMPLETED');
});

test.afterAll(async () => {
  if (orgId) await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  if (orgId) await prisma.cohort.deleteMany({ where: { orgId } }).catch(() => {});
  for (const e of Object.values(emails)) await cleanupByEmail(e);
  if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('current mentees first, by programme, and one mail per person', async ({ page }) => {
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/email');
  const list = page.getByTestId('email-recipient-select-all').locator('xpath=ancestor::div[1]');
  await expect(list.getByText('EC Moved Mentee')).toHaveCount(1);
  await expect(list.getByText('EC Former Mentee')).toHaveCount(0);

  await page.getByTestId('email-pairs-filter').selectOption('COMPLETED');
  await expect(list.getByText('EC Former Mentee')).toBeVisible();
  await page.getByTestId('email-program-filter').selectOption(cohortId);
  await expect(list.getByText('EC Former Mentee')).toHaveCount(0);
  await page.getByTestId('email-pairs-filter').selectOption('ALL');
  await expect(list.getByText('EC Moved Mentee')).toHaveCount(1);

  // Both of one person's pairs are named: one mail, logged on the running one.
  const res = await page.request.post('/api/mentor/email', { data: { relationIds: [rel.before, rel.running], subject: 'Hello', body: 'One copy.' } });
  expect(await res.json()).toEqual({ sent: 1 });
  expect(await prisma.interactionLog.count({ where: { relationId: rel.running, type: 'Email' } })).toBe(1);
  expect(await prisma.interactionLog.count({ where: { relationId: rel.before, type: 'Email' } })).toBe(0);
});
