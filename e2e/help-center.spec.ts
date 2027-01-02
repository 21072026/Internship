import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';
import { HELP_COMMON_SECTIONS, HELP_GUIDES } from '../src/lib/helpGuides';

/**
 * The in-app help (#4287, /help): reached from the account menu, in the reader's
 * own shell, with the guide of their own role and product.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org and accounts.
 */

const PW = 'HelpCenter123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a sales rep opens the sales guide from the account menu', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: `Acme Sales Help ${STAMP}`, slug: `help-${STAMP}`, vertical: 'MARKETING' } });
  const email = uniqueEmail('help-rep');
  await seedUser(email, PW, 'MENTOR', 'Help Rep', { orgId: org.id });
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, email, PW, '/sales');
    await page.getByTestId('account-menu-button').first().click();
    await page.getByTestId('account-menu-help').first().click();
    await page.waitForURL((u) => u.pathname === '/help' && u.searchParams.get('from') === '/sales');
    await expect(page.getByTestId('help-day')).toContainText('About the page you were on');

    await gotoSettled(page, '/help');
    await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
    // Still the rep's own menu around it.
    await expect(page.getByTestId('sales-nav').first()).toBeVisible();
    // Every section plus the FAQ.
    await expect(page.getByTestId('help-contents').getByRole('link')).toHaveCount(HELP_GUIDES.sales.sections.length + HELP_COMMON_SECTIONS.length + 1);
    await expect(page.getByTestId('help-lead-list').getByRole('link', { name: /Open this page/ })).toHaveAttribute('href', '/sales/leads');

    await page.getByTestId('help-faq-list-search').fill('nobody answered');
    await expect(page.getByTestId('help-faq-list').locator('details')).toHaveCount(1);
  } finally {
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});

test('a mentor switches between the own guide and the mentee guide; a mentee gets one guide', async ({ page }) => {
  const mentor = uniqueEmail('help-mentor');
  const mentee = uniqueEmail('help-mentee');
  await seedUser(mentor, PW, 'MENTOR', 'Help Mentor');
  await seedUser(mentee, PW, 'MENTEE', 'Help Mentee');
  try {
    await signInAndSettle(page, mentor, PW, '/mentor');
    await gotoSettled(page, '/help');
    await expect(page.getByTestId('help-new-mentee')).toBeVisible();
    await page.getByTestId('help-guides').getByRole('link', { name: 'Mentee' }).click();
    await expect(page.getByTestId('help-weekly-report')).toBeVisible();

    // The search looks through every guide the reader has, this one or not.
    await page.getByTestId('help-search-input').fill('weekly report');
    await page.getByTestId('help-search-input').press('Enter');
    await page.waitForURL((u) => u.searchParams.get('q') === 'weekly report');
    await expect(page.getByTestId('help-results')).toContainText('weekly report', { ignoreCase: true });
    await expect(page.getByTestId('help-contents')).toHaveCount(0);
    await page.getByTestId('help-hit-weekly-report').getByRole('link').first().click();
    await page.waitForURL((u) => u.searchParams.get('guide') === 'mentee' && u.hash === '#weekly-report');
    await expect(page.getByTestId('help-weekly-report')).toBeVisible();
    await gotoSettled(page, '/help?q=zzqq');
    await expect(page.getByTestId('help-results')).toContainText('Nothing in the help');

    await signInAndSettle(page, mentee, PW, '/portal');
    await gotoSettled(page, '/help');
    await expect(page.getByTestId('help-weekly-report')).toBeVisible();
    await expect(page.getByTestId('help-guides')).toHaveCount(0);
  } finally {
    await cleanupByEmail(mentor);
    await cleanupByEmail(mentee);
  }
});

test('an administrator starts at the guide of their own product', async ({ page }) => {
  const org = await prisma.organization.create({ data: { name: `Acme Admin Help ${STAMP}`, slug: `help-admin-${STAMP}`, vertical: 'MARKETING' } });
  const programme = uniqueEmail('help-admin');
  const sales = uniqueEmail('help-sales-admin');
  await seedUser(programme, PW, 'ADMIN', 'Help Admin');
  await seedUser(sales, PW, 'ADMIN', 'Help Sales Admin', { orgId: org.id });
  try {
    await signInAndSettle(page, programme, PW, '/admin');
    await gotoSettled(page, '/help');
    await expect(page.getByTestId('help-attention')).toBeVisible();
    await expect(page.getByTestId('help-guides').getByRole('link')).toHaveCount(5);

    await page.context().clearCookies();
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, sales, PW, '/admin');
    await gotoSettled(page, '/help');
    await expect(page.getByTestId('help-outbox')).toBeVisible();
    await expect(page.getByTestId('help-guides').getByRole('link')).toHaveCount(2);
  } finally {
    await cleanupByEmail(programme);
    await cleanupByEmail(sales);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
