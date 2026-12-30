// A public request nobody answered yet is visible on the admin dashboard, and
// the list lets the admin answer it at once (#4147).
import { test, expect } from '@playwright/test';
import { prisma, uniqueEmail } from './helpers/db';
import { gotoSettled } from './helpers/auth';
import { seedTwoTenants, signInAsTenantActor, type TwoTenants } from './helpers/tenants';

let tenants: TwoTenants;
const email = uniqueEmail('waiting-request');

test.beforeAll(async () => {
  tenants = await seedTwoTenants({ verticalA: 'MARKETING', verticalB: 'INTERNSHIP' });
});

test.afterAll(async () => {
  await prisma.companyInquiry.deleteMany({ where: { email } });
  await tenants?.cleanup();
  await prisma.$disconnect();
});

test('a waiting request shows on its own tenant\'s dashboard until it is answered', async ({ page, browser }) => {
  const inquiry = await prisma.companyInquiry.create({
    data: {
      orgId: tenants.orgA.org.id,
      companyName: 'Acme Shop',
      contactName: 'Ada Example',
      email,
      phone: '+49 (30) 123-456',
      locale: 'de',
      message: '[Plan: Team]\n\nWas kostet das?',
      consentAt: new Date(),
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    },
  });

  await signInAsTenantActor(page, tenants.orgA.admin);
  await gotoSettled(page, '/admin');
  const strip = page.getByTestId('dashboard-waiting-requests');
  await expect(strip).toContainText('1 waiting for an answer');
  await strip.click();
  await expect(page).toHaveURL(/\/admin\/company-inquiries/);

  // The draft is in the language of the form (German), not of the admin's screen.
  const reply = page.getByTestId(`inquiry-reply-${inquiry.id}`);
  const href = decodeURIComponent((await reply.getAttribute('href')) ?? '');
  expect(href).toContain(`mailto:${email}?subject=Ihre Anfrage — Acme Shop&body=Guten Tag Ada Example,`);
  expect(href).toContain('> Was kostet das?');
  expect(href).not.toContain('[Plan');
  await expect(page.getByRole('link', { name: /\+49 \(30\) 123-456/ })).toHaveAttribute('href', 'tel:+4930123456');
  await expect(page.getByTestId(`inquiry-language-${inquiry.id}`)).toContainText('German');

  // Another tenant's admin is told nothing.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signInAsTenantActor(otherPage, tenants.orgB.admin);
  await gotoSettled(otherPage, '/admin');
  await expect(otherPage.getByTestId('dashboard-waiting-requests')).toHaveCount(0);
  await other.close();

  // Once the draft was opened, the row asks whether it was sent. The mail program itself is not opened here.
  await reply.evaluate((el) => el.addEventListener('click', (e) => e.preventDefault()));
  await reply.click();
  await page.getByTestId(`inquiry-reply-sent-${inquiry.id}`).getByRole('button', { name: 'Mark as contacted' }).click();
  await expect.poll(async () => (await prisma.companyInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).status).toBe('CONTACTED');
  await gotoSettled(page, '/admin');
  await expect(page.getByTestId('dashboard-waiting-requests')).toHaveCount(0);
});
