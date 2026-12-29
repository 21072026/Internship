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
    await page.waitForURL('**/help');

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
