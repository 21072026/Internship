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

test('the mentees ticked in the list are the recipients of the form', async ({ page }) => {
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/candidates');
  await page.getByRole('checkbox', { name: 'Select all' }).check();
  await page.getByTestId('bulk-email').click();
  await page.waitForURL((u) => u.pathname === '/admin/email');
  // Two ticked, one of them without a running pair.
  await expect(page.getByTestId('email-not-paired')).toContainText('1');
  await expect(page.getByText('Recipients (1/1)')).toBeVisible();
  await expect(page.getByLabel('EC Moved Mentee').first()).toBeChecked();
});

test('the organization\'s own template fills the form, and its placeholders are filled per person', async ({ page }) => {
  const tpl = await prisma.messageTemplate.create({
    data: { orgId, channel: 'email', title: 'How is it going, {name}?', translations: { en: 'How is it going, {name}? Greetings, {sender}.' }, subjects: { en: 'A short check' } },
  });
  try {
    await signInAndSettle(page, emails.admin, PW, '/admin');
    await gotoSettled(page, `/admin/email?relation=${rel.running}`);
    await expect(page.getByText('Recipients (1/1)')).toBeVisible();
    await page.getByTestId('email-template-select').selectOption(`own:${tpl.id}`);
    await expect(page.getByLabel('Subject')).toHaveValue('A short check');
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/Greetings, \{sender\}\./);
    await page.getByTestId('email-preview').locator('summary').click();
    await expect(page.getByTestId('email-preview')).toContainText('How is it going, EC Moved Mentee? Greetings, EC Admin.');
    await page.route('**/api/mentor/email', (route) => route.fulfill({ status: 500, json: { error: 'x' } }), { times: 1 });
    await page.getByRole('button', { name: 'Send email' }).click();
    await expect(page.getByTestId('email-result')).toHaveAttribute('role', 'alert');

    await page.request.post('/api/mentor/email', { data: { relationIds: [rel.running], subject: 'A short check', body: 'How is it going, {name}? Greetings, {sender}.' } });
    const logged = await prisma.interactionLog.findFirstOrThrow({ where: { relationId: rel.running, notes: { startsWith: 'A short check' } } });
    expect(logged.notes).toBe('A short check — How is it going, EC Moved Mentee? Greetings, EC Admin.');
  } finally {
    await prisma.messageTemplate.deleteMany({ where: { id: tpl.id } });
  }
});
