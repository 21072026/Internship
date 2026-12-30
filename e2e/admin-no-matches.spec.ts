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
});
