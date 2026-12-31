import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'NoMatches123!';

// #4530: a filter that matches nothing says so and offers to drop it; it never
// claims that the list is empty and never invites the reader to add a first row.
test.describe('Admin lists when the filters match nothing', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('no-match-admin');
  const mentee = uniqueEmail('no-match-mentee');
  const company = `No Match Co ${Date.now()}`;

  test.beforeAll(async () => {
    // In an organization: /api/admin/placements answers 400 to an account without one,
    // so its retry could never succeed.
    const org = await prisma.organization.upsert({
      where: { slug: 'default' }, update: {}, create: { slug: 'default', name: 'Default Organization' },
    });
    await seedUser(admin, PASSWORD, 'ADMIN', 'No Match Admin', org.id);
    await seedUser(mentee, PASSWORD, 'MENTEE', 'No Match Mentee');
    await prisma.company.create({ data: { name: company } });
  });
  test.afterAll(async () => {
    await prisma.company.deleteMany({ where: { name: company } });
    await cleanupByEmail(admin);
    await cleanupByEmail(mentee);
  });

  const LISTS = [
    { url: '/admin/companies?search=zzqqxx', first: 'empty-admin-companies' },
    { url: '/admin/candidates?search=zzqqxx', first: 'empty-admin-candidates' },
    { url: '/admin/mentorship?search=zzqqxx', first: 'empty-admin-mentorship' },
    { url: '/admin/users?search=zzqqxx', first: null },
    { url: '/admin/sla?q=zzqqxx', first: 'sla-empty' },
    { url: '/admin/offers?q=zzqqxx', first: 'empty-admin-offers' },
    { url: '/admin/support/reports?q=zzqqxx', first: 'empty-reports-empty' },
    { url: '/admin/health?cohortId=zzqqxx', first: 'health-empty' },
  ];

  test('every list offers to clear the filters', async ({ page }) => {
    test.setTimeout(120_000);
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    for (const { url, first } of LISTS) {
      await test.step(url, async () => {
        await page.goto(url);
        const none = page.locator('main').getByTestId('empty-no-matches');
        await expect(none).toBeVisible();
        if (first) await expect(page.getByTestId(first)).toHaveCount(0);
        await none.getByRole('button').click();
        await expect(none).toHaveCount(0);
        await expect(page).not.toHaveURL(/zzqqxx/);
      });
    }
  });

  test('clearing brings the rows back; a list that cannot load offers a retry', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/companies?search=zzqqxx');
    await page.getByTestId('empty-no-matches').getByRole('button').click();
    await expect(page.getByTestId('companies-list')).toBeVisible();
    await expect(page.getByTestId('companies-search')).toHaveValue('');

    // With rows on screen the filters are dropped where they were set.
    await page.goto('/admin/audit?from=2020-01-01');
    await page.getByTestId('filters-clear').click();
    await expect(page).not.toHaveURL(/from=/);
    await expect(page.getByTestId('filters-clear')).toHaveCount(0);

    for (const { url, api } of [
      { url: '/admin/candidates', api: '**/api/candidates?*' },
      { url: '/admin/offers', api: '**/api/offers?*' },
      { url: '/admin/placements', api: '**/api/admin/placements?*' },
    ]) {
      await test.step(url, async () => {
        let down = true;
        await page.route(api, (route) => (down ? route.abort('connectionfailed') : route.fallback()));
        await page.goto(url);
        const failed = page.locator('main').getByTestId('load-error');
        await expect(failed).toBeVisible();
        down = false;
        // The error card also leaves while the retry is loading, so wait for the answer itself.
        const [answer] = await Promise.all([
          page.waitForResponse(api),
          failed.getByTestId('load-error-retry').click(),
        ]);
        expect(answer.status()).toBe(200);
        await expect(failed).toHaveCount(0);
        await page.unroute(api);
      });
    }
  });

  test('a new organization reads "nothing here yet", never "no match", where no filter is set', async ({ page }) => {
    const org = await prisma.organization.create({ data: { name: 'Empty Lists Org', slug: `empty-lists-${Date.now()}` } });
    const owner = uniqueEmail('empty-lists');
    await seedUser(owner, PASSWORD, 'ADMIN', 'Empty Lists Admin', org.id);
    try {
      await signInAndSettle(page, owner, PASSWORD, '/admin');
      // One place to start on top; the list of settings comes after it.
      const starters = page.locator('[data-testid="first-run-panel"], [data-testid="onboarding-checklist"]');
      await expect(starters).toHaveCount(2);
      await expect(starters.first()).toHaveAttribute('data-testid', 'first-run-panel');

      for (const [url, testId] of [
        ['/admin/invitations', 'invitations-empty'],
        ['/admin/offers', 'empty-admin-offers'],
        ['/admin/placements', 'empty-placements-empty'],
        ['/admin/health', 'health-empty'],
        ['/admin/support', 'empty-support-empty'],
        ['/admin/support/reports', 'empty-reports-empty'],
      ]) {
        await test.step(url, async () => {
          await page.goto(url);
          await expect(page.getByTestId(testId)).toBeVisible();
          await expect(page.getByTestId(testId)).not.toContainText(/filter/i);
          await expect(page.getByTestId('empty-no-matches')).toHaveCount(0);
        });
      }

      // The support queue keeps its filter in the address.
      await page.goto('/admin/support');
      await page.getByTestId('support-filters').getByRole('button').last().click();
      await expect(page).toHaveURL(/status=CLOSED/);
      await page.reload();
      await page.getByTestId('empty-no-matches').getByRole('button').click();
      await expect(page.getByTestId('empty-support-empty')).toBeVisible();
      await expect(page).not.toHaveURL(/status=/);
    } finally {
      await cleanupByEmail(owner);
      await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
    }
  });
});
