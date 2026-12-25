import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';
import { COOKIE_CONSENT_KEY, COOKIE_CONSENT_VERSION } from '../src/lib/cookieConsent';

/**
 * The partner portal's first-run tour and help tips (#4245):
 *
 *   * not offered while the current contract is not accepted;
 *   * offered once afterwards, skipping it is recorded on the server, and it is
 *     not offered again — the "Show me around" button on the help page starts it;
 *   * a help tip on a portal page links to its section of the partner guide.
 *
 * Like e2e/guidance-tour.spec.ts this starts from a browser that has only
 * accepted cookies: the suite's storage state turns the automatic offer off.
 *
 * SYNTHETIC ONLY: a throwaway MARKETING org.
 */

const PW = 'AffPTour123!';
const ORIGIN = process.env.BASE_URL || 'http://localhost:3000';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
let orgId = '';
let partnerId = '';
let userId = '';
let email = '';

test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: ORIGIN,
        localStorage: [
          {
            name: COOKIE_CONSENT_KEY,
            value: JSON.stringify({ version: COOKIE_CONSENT_VERSION, necessary: true, analytics: false, marketing: false, ts: '2026-01-01T00:00:00.000Z' }),
          },
        ],
      },
    ],
  },
});

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales PTour ${STAMP}`, slug: `aff-ptour-${STAMP}`, vertical: 'MARKETING' } })).id;
  email = uniqueEmail('aff-ptour-partner');
  userId = (await seedUser(email, PW, 'AFFILIATE', 'Tour Partner', { orgId })).id;
  partnerId = (await prisma.affiliatePartner.create({ data: { orgId, userId, code: `ptour-${STAMP}`, displayName: 'Tour Partner' } })).id;
  await prisma.affiliateProgramSettings.create({ data: { orgId, contract: { en: 'Synthetic terms' }, contractVersion: 1 } });
});

test.afterAll(async () => {
  await prisma.userGuidanceState.deleteMany({ where: { userId } }).catch(() => {});
  await prisma.affiliateContractAcceptance.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.affiliatePartner.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.affiliateProgramSettings.deleteMany({ where: { orgId } }).catch(() => {});
  await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

const tourRow = () => prisma.userGuidanceState.findUnique({ where: { userId_key: { userId, key: 'tour:affiliate-first-run' } } });

test('a new partner gets the tour once, after the contract; skipping is remembered; tips link to the guide', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, email, PW, '/affiliate');

  // The contract is not accepted yet: the portal sends the partner there, and no tour covers it.
  await expect(page).toHaveURL(/\/affiliate\/contract$/);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('tour-coachmark')).toHaveCount(0);

  await prisma.affiliateContractAcceptance.create({ data: { orgId, partnerId, version: 1 } });
  await gotoSettled(page, '/affiliate');
  const coachmark = page.getByTestId('tour-coachmark');
  await expect(coachmark).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('tour-progress')).toHaveText('Step 1 of 6');
  await expect(coachmark.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(coachmark).toHaveCount(0);
  await expect.poll(async () => (await tourRow())?.dismissedAt ?? null).not.toBeNull();

  // Not offered again.
  await gotoSettled(page, '/affiliate');
  await page.waitForTimeout(1500);
  await expect(coachmark).toHaveCount(0);

  // A tip on a portal page, linked to its guide section.
  await gotoSettled(page, '/affiliate/commissions');
  await page.getByTestId('helptip-partnerCommissions').click();
  await expect(page.getByTestId('helptip-partnerCommissions-text')).toContainText('Pending: calculated');
  await page.getByTestId('helptip-partnerCommissions-more').click();
  await page.waitForURL('**/affiliate/help#statuses');

  // ...where the partner can start the tour again.
  await page.getByTestId('partner-guide-tour').click();
  await expect(coachmark).toBeVisible();
  await expect(page.getByTestId('tour-progress')).toHaveText('Step 1 of 6');
});
