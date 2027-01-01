import { test, expect } from '@playwright/test';
import { prisma } from './helpers/db';
import { gotoSettled } from './helpers/auth';
import { seedTwoTenants, signInAsTenantActor, type TwoTenants } from './helpers/tenants';

// The whole book's trials about to end and customers who gave notice, for a
// MARKETING admin: counted on the dashboard, found and dated in the lead list.

const DAY = 86_400_000;
let tenants: TwoTenants;

test.beforeAll(async () => {
  tenants = await seedTwoTenants({ verticalA: 'MARKETING', verticalB: 'INTERNSHIP' });
  // The marketing stages this reads; cleanup() takes them with the tenant.
  await prisma.pipelineStage.createMany({
    data: [
      { orgId: tenants.orgA.org.id, key: 'LEAD_QUALIFIED', label: 'Qualified', order: 90 },
      { orgId: tenants.orgA.org.id, key: 'TRIAL_ACTIVE', label: 'Trial running', order: 91 },
      { orgId: tenants.orgA.org.id, key: 'TRIAL_EXPIRED', label: 'Trial over', order: 92 },
      { orgId: tenants.orgA.org.id, key: 'DEAL_WON', label: 'Won', order: 93, isTerminal: true },
    ],
  });
});
test.afterAll(async () => {
  await tenants?.cleanup();
  await prisma.$disconnect();
});

test('the lead list finds trials about to end and customers who gave notice', async ({ page }) => {
  const { relation, mentee, admin } = tenants.orgA;
  const put = (data: Record<string, unknown>) => prisma.mentorshipRelation.update({ where: { id: relation.id }, data });
  const card = page.getByTestId('candidates-desktop-list').getByTestId(`candidate-card-${mentee.id}`);
  await signInAsTenantActor(page, admin);

  await put({ pipelineStatus: 'TRIAL_ACTIVE', trialEndsAt: new Date(Date.now() + 20 * DAY) });
  expect((await (await page.request.get('/api/candidates?status=trial-ending')).json()).total).toBe(0);

  await put({ trialEndsAt: new Date(Date.now() + 3 * DAY) });
  await gotoSettled(page, '/admin');
  await expect(page.getByTestId('dashboard-notice-given')).toHaveCount(0);
  await page.getByTestId('dashboard-trial-ending').click();
  await page.waitForURL(/status=trial-ending/);
  await expect(card.getByTestId('trial-end-chip')).toBeVisible();

  // Run out and not decided yet: nothing moves it but a person.
  await put({ pipelineStatus: 'TRIAL_EXPIRED', trialEndsAt: new Date(Date.now() - 3 * DAY) });
  await gotoSettled(page, '/admin');
  await expect(page.getByTestId('dashboard-trial-ending')).toHaveCount(0);
  await page.getByTestId('dashboard-trial-expired').click();
  await page.waitForURL(/status=TRIAL_EXPIRED/);
  await expect(card).toBeVisible();

  // An open deal past the day it was expected to close; a won one is not late.
  await prisma.relationValue.create({
    data: { orgId: tenants.orgA.org.id, relationId: relation.id, valueMinor: 10000, currency: 'EUR', source: 'MANUAL', expectedCloseOn: new Date(Date.now() - 5 * DAY) },
  });
  await put({ pipelineStatus: 'LEAD_QUALIFIED', trialEndsAt: null });
  await gotoSettled(page, '/admin');
  await page.getByTestId('dashboard-close-late').click();
  await page.waitForURL(/status=close-late/);
  await expect(card.getByTestId('expected-close')).toContainText('Expected close');

  await put({ pipelineStatus: 'DEAL_WON', contractEndsAt: new Date(Date.now() + 40 * DAY) });
  await gotoSettled(page, '/admin/candidates');
  await page.getByTestId('candidates-stage-filter').selectOption('notice-given');
  await expect(card.getByTestId('contract-end-chip')).toContainText('Contract ends');
  await expect(card.getByTestId('trial-end-chip')).toHaveCount(0);
  await gotoSettled(page, '/admin');
  await expect(page.getByTestId('dashboard-notice-given')).toContainText('1');
  await expect(page.getByTestId('dashboard-close-late')).toHaveCount(0);
  await expect(page.getByTestId('dashboard-trial-ending')).toHaveCount(0);
});
