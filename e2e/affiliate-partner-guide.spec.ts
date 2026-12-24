import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';
import { AFFILIATE_PARTNER_GUIDE_SECTIONS } from '../src/lib/affiliatePartnerGuide';
import { AFFILIATE_PARTNER_FAQ } from '../src/lib/affiliateFaq';

/**
 * The partner guide (#4242, /affiliate/help): in the portal menu, open before the
 * current contract is accepted (like the contract page — it is static text), every
 * section listed in the contents and behind its anchor (help tips in the portal
 * link to those anchors, #4245).
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org.
 */

const PW = 'AffPGuide123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
let orgId = '';
let email = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales PGuide ${STAMP}`, slug: `aff-pguide-${STAMP}`, vertical: 'MARKETING' } })).id;
  email = uniqueEmail('aff-pguide-partner');
  const user = await seedUser(email, PW, 'AFFILIATE', 'Guide Partner', { orgId });
  await prisma.affiliatePartner.create({ data: { orgId, userId: user.id, code: `pguide-${STAMP}`, displayName: 'Guide Partner' } });
  // A contract the partner has NOT accepted: every other portal page sends it to /affiliate/contract.
  await prisma.affiliateProgramSettings.create({ data: { orgId, contract: { en: 'Synthetic terms' }, contractVersion: 1 } });
});

test.afterAll(async () => {
  await prisma.affiliatePartner.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.affiliateProgramSettings.deleteMany({ where: { orgId } }).catch(() => {});
  await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('the partner guide: in the menu, open before the contract, every section behind its anchor', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, email, PW, '/affiliate');
  await expect(page.getByRole('link', { name: 'Help', exact: true }).first()).toHaveAttribute('href', '/affiliate/help');

  await gotoSettled(page, '/affiliate/help');
  await expect(page).toHaveURL(/\/affiliate\/help$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();

  const contents = page.getByTestId('partner-guide-contents').getByRole('link');
  // Every section plus the FAQ (#4243).
  await expect(contents).toHaveCount(AFFILIATE_PARTNER_GUIDE_SECTIONS.length + 1);
  for (const { id } of AFFILIATE_PARTNER_GUIDE_SECTIONS) await expect(page.locator(`section#${id}`)).toHaveCount(1);

  await page.getByTestId('partner-guide-contents').getByRole('link', { name: 'How your commission is calculated' }).click();
  await expect(page).toHaveURL(/#commission$/);
  await expect(page.getByTestId('partner-guide-commission')).toBeInViewport();
  await expect(page.getByTestId('partner-guide-payoutDetails').getByRole('link', { name: /Open this page/ })).toHaveAttribute('href', '/affiliate/payout-details');

  // The FAQ (#4243): every question listed, the search narrows them, an anchor opens one.
  const faq = page.getByTestId('partner-guide-faq-list');
  await expect(faq.locator('details')).toHaveCount(AFFILIATE_PARTNER_FAQ.length);
  await page.getByTestId('partner-guide-faq-list-search').fill('bank details');
  await expect(faq.locator('details')).toHaveCount(1);
  await page.goto('/affiliate/help#faq-whenPaid');
  await expect(page.locator('details#faq-whenPaid')).toHaveAttribute('open', '');

  // The guide does not lift the contract gate: the home page still sends the partner to the contract.
  await gotoSettled(page, '/affiliate');
  await expect(page).toHaveURL(/\/affiliate\/contract$/);
});
