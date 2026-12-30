import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

/**
 * A mailed record link that this account cannot open: the record is gone, or the
 * reader is signed in with the other of their accounts. It used to be a bare
 * "not found", an endless "try again", or a blank page.
 */

const PASSWORD = 'MissingRecord123!';
const emails: string[] = [];

test.afterAll(async () => {
  for (const email of emails) await cleanupByEmail(email);
  await prisma.$disconnect();
});

async function person(role: 'MENTOR' | 'MENTEE' | 'COMPANY', name: string) {
  const email = uniqueEmail('missing-record');
  emails.push(email);
  return seedUser(email, PASSWORD, role, name);
}

test('another mentor\'s mentee: the page names the account in use, and the right one comes back to it', async ({ page }) => {
  test.slow();
  const owner = await person('MENTOR', 'Record Owner');
  const other = await person('MENTOR', 'Other Mentor');
  const mentee = await person('MENTEE', 'Record Mentee');
  const relation = await prisma.mentorshipRelation.create({ data: { mentorId: owner.id, menteeId: mentee.id } });
  const path = `/mentor/mentees/${relation.id}`;
  try {
    await signInAndSettle(page, other.email, PASSWORD, '/mentor');
    await gotoSettled(page, path);
    const box = page.getByTestId('missing-record');
    await expect(box).toContainText(other.email);
    await expect(box.getByRole('link')).toHaveAttribute('href', '/mentor/mentees');

    await page.getByTestId('missing-record-switch').click();
    await page.waitForURL((u) => u.pathname === '/auth/signin' && u.searchParams.get('callbackUrl') === path, { timeout: 30_000 });
    // By hand: the helper opens the sign-in page again, without the address to come back to.
    await page.locator('input[name="email"]').fill(owner.email);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.locator('form', { has: page.locator('input[name="password"]') }).locator('button[type="submit"]').click();
    await page.waitForURL((u) => u.pathname === path, { timeout: 30_000 });
    await expect(page.getByText('Record Mentee').first()).toBeVisible();
    await expect(page.getByTestId('missing-record')).toHaveCount(0);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } });
  }
});

test('an unknown panel or conversation is neither blank nor a dead end', async ({ page }) => {
  const mentor = await person('MENTOR', 'Panel Mentor');
  await signInAndSettle(page, mentor.email, PASSWORD, '/mentor');
  for (const [path, back] of [['/interviews/nope', '/interviews'], ['/messages/c/nope', '/messages']]) {
    await gotoSettled(page, path);
    await expect(page.getByTestId('missing-record').getByRole('link')).toHaveAttribute('href', back);
  }
});

test('a company\'s role and candidate that are gone lead back; a failed load offers a retry', async ({ page }) => {
  const email = (await person('COMPANY', 'Company Reader')).email;
  const company = await prisma.company.create({ data: { name: `Missing Record Co ${Date.now()}` } });
  await prisma.user.updateMany({ where: { email }, data: { companyId: company.id } });
  try {
    await signInAndSettle(page, email, PASSWORD, '/company');
    for (const [path, back] of [['/company/requisitions/nope', '/company/requisitions'], ['/company/candidates/nope', '/company']]) {
      await gotoSettled(page, path);
      await expect(page.getByTestId('missing-record').getByRole('link')).toHaveAttribute('href', back);
    }
    await page.route('**/api/company/requisitions/nope/applications**', (route) => route.fulfill({ status: 500, json: {} }));
    await gotoSettled(page, '/company/requisitions/nope');
    await expect(page.getByTestId('requisition-load-error-retry')).toBeVisible();
    await page.unroute('**/api/company/requisitions/nope/applications**');
    await page.getByTestId('requisition-load-error-retry').click();
    await expect(page.getByTestId('missing-record')).toBeVisible();
  } finally {
    await prisma.user.updateMany({ where: { companyId: company.id }, data: { companyId: null } });
    await prisma.company.delete({ where: { id: company.id } });
  }
});
