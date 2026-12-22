// A prospect on a marketing host has one thing to do: ask for a demo (#4141).
// While an organization claims the host, the public header, /features and the
// invitation-only sign-in pages offer it; the plan reaches the stored request.
// While none does, no page offers a form that is closed.
import { test, expect, type Page } from '@playwright/test';
import { prisma, uniqueEmail } from './helpers/db';
import { gotoSettled, MARKETING_HOST } from './helpers/auth';
import { freshIp } from './helpers/rateLimit';
import { dismissConsentBanner } from './helpers/consent';

test.describe.configure({ mode: 'serial' });

const slug = `demo-cta-${Date.now()}`;
const emails: string[] = [];
let orgId = '';
let previousHolderId: string | null = null;

test.beforeAll(async () => {
  // Borrow the host, and give it back in afterAll (as marketing-demo-form does).
  const holder = await prisma.organization.findUnique({ where: { publicHost: MARKETING_HOST }, select: { id: true } });
  previousHolderId = holder?.id ?? null;
  if (holder) await prisma.organization.update({ where: { id: holder.id }, data: { publicHost: null } });
  orgId = (await prisma.organization.create({ data: { name: 'Acme Sales', slug, vertical: 'MARKETING', publicHost: MARKETING_HOST } })).id;
});

test.afterAll(async () => {
  await prisma.companyInquiry.deleteMany({ where: { email: { in: emails } } });
  await prisma.organization.delete({ where: { id: orgId } });
  if (previousHolderId) await prisma.organization.update({ where: { id: previousHolderId }, data: { publicHost: MARKETING_HOST } });
  await prisma.$disconnect();
});

async function onMarketing(page: Page, path: string, label: string) {
  await page.context().setExtraHTTPHeaders({ ...freshIp(label), 'x-forwarded-host': MARKETING_HOST });
  await gotoSettled(page, path);
}

test('header, features and the invitation-only pages lead to the demo form', async ({ page }) => {
  await onMarketing(page, '/features', 'demo-cta-pages');
  await expect(page.getByTestId('public-nav-demo')).toHaveAttribute('href', '/#demo');
  await expect(page.getByTestId('features-cta').getByRole('link', { name: 'Request a demo' })).toHaveAttribute('href', '/#demo');
  for (const path of ['/auth/signin', '/auth/register']) {
    await gotoSettled(page, path);
    await expect(page.getByTestId('no-invite-demo')).toHaveAttribute('href', '/#demo');
  }
});

test('a phone reaches the form from the menu, and the menu gets out of the way', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await onMarketing(page, '/', 'demo-cta-phone');
  await dismissConsentBanner(page);
  await page.getByTestId('public-nav-toggle').click();
  await page.getByTestId('public-nav-demo-mobile').click();
  await expect(page.getByTestId('public-nav-mobile')).toHaveCount(0);
  await expect(page.getByTestId('company-inquiry-form')).toBeInViewport();
});

test('the plan is shown on the form and stored with the request', async ({ page }) => {
  await onMarketing(page, '/?plan=business#demo', 'demo-cta-plan');
  await expect(page.getByTestId('inquiry-plan')).toContainText('Business');
  const email = uniqueEmail('demo-cta-plan');
  emails.push(email);
  const res = await page.request.post('/api/company-inquiry', {
    headers: { ...freshIp('demo-cta-plan-api'), 'x-forwarded-host': MARKETING_HOST },
    data: { companyName: 'Acme Shop', contactName: 'Ada Example', email, consent: true, plan: 'business' },
  });
  expect(res.ok()).toBeTruthy();
  const row = await prisma.companyInquiry.findFirstOrThrow({ where: { email } });
  expect(row.orgId).toBe(orgId);
  expect(row.message).toBe('[Plan: Business]');
});

test('no page offers a demo while the host takes no requests, and the internship host never does', async ({ page }) => {
  await prisma.organization.update({ where: { id: orgId }, data: { publicHost: null } });
  try {
    await onMarketing(page, '/features', 'demo-cta-closed');
    await expect(page.getByTestId('public-nav-demo')).toHaveCount(0);
    await expect(page.getByTestId('features-cta').getByRole('link', { name: 'Request a demo' })).toHaveCount(0);
    await gotoSettled(page, '/auth/signin');
    await expect(page.getByTestId('no-invite-demo')).toHaveCount(0);
  } finally {
    await prisma.organization.update({ where: { id: orgId }, data: { publicHost: MARKETING_HOST } });
  }
  await page.context().setExtraHTTPHeaders({});
  await gotoSettled(page, '/features');
  await expect(page.getByTestId('public-nav-demo')).toHaveCount(0);
  await expect(page.getByTestId('features-cta').getByRole('link', { name: 'Create a free account' })).toHaveAttribute('href', '/auth/register');
});
