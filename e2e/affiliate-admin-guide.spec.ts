import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';
import { AFFILIATE_ADMIN_GUIDE_SECTIONS } from '../src/lib/affiliateGuide';
import { AFFILIATE_ADMIN_FAQ } from '../src/lib/affiliateFaq';

/**
 * The affiliate admin guide (#4241, /admin/affiliates/help): reachable from the
 * section's own tabs, every section listed in the contents and reachable by its
 * anchor (help tips elsewhere link to those anchors, #4244), each screen section
 * linking to its screen.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org.
 */

const PW = 'AffGuide123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
let orgId = '';
let email = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales Guide ${STAMP}`, slug: `aff-guide-${STAMP}`, vertical: 'MARKETING' } })).id;
  email = uniqueEmail('aff-guide-admin');
  await seedUser(email, PW, 'ADMIN', 'Guide Admin', { orgId });
});

test.afterAll(async () => {
  await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('the guide: a tab of its own, every section in the contents and behind its anchor', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates');

  await page.getByRole('link', { name: 'Guide', exact: true }).click();
  await page.waitForURL('**/admin/affiliates/help');
  await expect(page.getByRole('link', { name: 'Guide', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Affiliate guide' })).toBeVisible();

  const contents = page.getByTestId('affiliate-guide-contents').getByRole('link');
  // Every section plus the FAQ (#4243).
  await expect(contents).toHaveCount(AFFILIATE_ADMIN_GUIDE_SECTIONS.length + 1);
  for (const { id } of AFFILIATE_ADMIN_GUIDE_SECTIONS) await expect(page.locator(`section#${id}`)).toHaveCount(1);

  await page.getByTestId('affiliate-guide-contents').getByRole('link', { name: 'Special terms for a partner' }).click();
  await expect(page).toHaveURL(/#terms$/);
  await expect(page.getByTestId('affiliate-guide-terms')).toBeInViewport();
  await expect(page.getByTestId('affiliate-guide-terms').getByRole('link', { name: /Open this screen/ })).toHaveAttribute('href', '/admin/affiliates/partners');

  // A section without a screen of its own carries no screen link.
  await expect(page.getByTestId('affiliate-guide-limits').getByRole('link', { name: /Open this screen/ })).toHaveCount(0);

  // The FAQ (#4243): every question listed, the search narrows them, an anchor opens one.
  const faq = page.getByTestId('affiliate-guide-faq-list');
  await expect(faq.locator('details')).toHaveCount(AFFILIATE_ADMIN_FAQ.length);
  await page.getByTestId('affiliate-guide-faq-list-search').fill('same file twice');
  await expect(faq.locator('details')).toHaveCount(1);
  await page.getByTestId('affiliate-guide-faq-list-search').fill('nothing matches this');
  await expect(page.getByTestId('affiliate-guide-faq-list-empty')).toHaveText('No question matches your search.');
  await page.getByTestId('affiliate-guide-faq-list-search').fill('');
  await page.goto('/admin/affiliates/help#faq-payPartner');
  await expect(page.locator('details#faq-payPartner')).toHaveAttribute('open', '');
});

test('a help tip on an affiliate screen opens, closes on Escape and links to its guide section (#4244)', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/commissions');

  const button = page.getByTestId('helptip-affiliateCommissions');
  const text = page.getByTestId('helptip-affiliateCommissions-text');
  await expect(button).toHaveAttribute('aria-label', 'What is this?');
  await expect(text).toBeHidden();
  await button.click();
  await expect(text).toBeVisible();
  await expect(text).toContainText('A rejection is final.');
  await page.keyboard.press('Escape');
  await expect(text).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await page.getByTestId('helptip-affiliateCommissions-more').click();
  await page.waitForURL('**/admin/affiliates/help#commissions');
  await expect(page.getByTestId('affiliate-guide-commissions')).toBeInViewport();
});
