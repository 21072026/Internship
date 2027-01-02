import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';

// A marketing lead is a record without a login (`leadRecord` in GET /api/users/[id]).
// Its page offers nothing that needs an account behind it; a person who can sign in
// keeps those actions, on the same page.

const PW = 'LeadRecordPage123';
const emails: string[] = [];
let orgId = '';

test.afterAll(async () => {
  for (const email of emails) await cleanupByEmail(email);
  if (orgId) await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('a lead without a login has no message, view-as or make-a-rep button', async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  orgId = (await prisma.organization.create({
    data: { name: `Lead Record ${stamp}`, slug: `lead-record-${stamp}`, vertical: 'MARKETING' },
    select: { id: true },
  })).id;
  const adminEmail = uniqueEmail('leadrec-admin');
  const leadEmail = uniqueEmail('leadrec-lead');
  const accountEmail = uniqueEmail('leadrec-account');
  emails.push(leadEmail, accountEmail, adminEmail);
  await seedUser(adminEmail, PW, 'ADMIN', 'Record Admin', orgId);
  const lead = await seedUser(leadEmail, PW, 'MENTEE', 'Lea Record', orgId);
  const account = await seedUser(accountEmail, PW, 'MENTEE', 'Ada Account', orgId);
  // What an import or a hand-typed lead carries instead of a password hash.
  await prisma.user.update({ where: { id: lead.id }, data: { password: '!imported-no-login' } });

  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, adminEmail, PW, '/admin');

  await gotoSettled(page, `/admin/candidates/${account.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Ada Account' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('quick-message')).toBeVisible();
  await page.getByTestId('user-more-actions').click();
  await expect(page.getByTestId('quick-login-as')).toBeVisible();

  await gotoSettled(page, `/admin/candidates/${lead.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Lea Record' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('candidate-email')).toHaveText(leadEmail);
  // A lead is written to from the rep's page, which logs it.
  await expect(page.getByTestId('candidate-email').getByRole('link')).toHaveCount(0);
  await expect(page.getByTestId('user-quick-actions')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Make rep' })).toHaveCount(0);
});
