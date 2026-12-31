import { test, expect, type Page } from '@playwright/test';
import { openNewItem } from './helpers/newItem';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'OneClick123!';

/** Counts the POSTs to `path` and answers slowly, so a second click lands while the first runs. */
async function slowPosts(page: Page, path: string) {
  const seen: string[] = [];
  await page.route((url) => url.pathname === path, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    seen.push(route.request().url());
    await new Promise((resolve) => setTimeout(resolve, 600));
    return route.fallback();
  });
  return seen;
}

// #4554: a double click used to make two API keys, and the first one's secret
// was replaced on screen before anyone could read it.
test.describe('One request per click', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('one-click');
  const name = `One click ${Date.now()}`;

  // Its own organization: API keys need a plan that includes them, and the
  // default organization of an empty database does not have one.
  const slug = `one-click-${Date.now()}`;

  test.beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: 'One Click Org', slug, plan: 'ENTERPRISE' } });
    await seedUser(admin, PASSWORD, 'ADMIN', 'One Click Admin', org.id);
  });
  test.afterAll(async () => {
    await prisma.apiKey.deleteMany({ where: { name } });
    await prisma.savedView.deleteMany({ where: { name } });
    await cleanupByEmail(admin);
    await prisma.organization.deleteMany({ where: { slug } });
  });

  test('a double click makes one API key and one saved view', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');

    const keys = await slowPosts(page, '/api/admin/api-keys');
    await page.goto('/admin/integrations?tab=api');
    await openNewItem(page, 'new-api-key');
    const form = page.getByTestId('api-key-form');
    await page.getByTestId('api-key-name').fill(name);
    const button = form.locator('button[type="submit"]');
    await button.dblclick();
    // Enter in the field while the request runs does nothing either.
    await page.getByTestId('api-key-name').press('Enter');
    await expect(page.getByTestId('api-key-name')).toHaveValue('');
    expect(keys).toHaveLength(1);
    expect(await prisma.apiKey.count({ where: { name } })).toBe(1);

    const views = await slowPosts(page, '/api/admin/saved-views');
    await page.goto('/admin/candidates?search=one');
    await page.getByTestId('saved-views-save').click();
    await page.getByTestId('saved-views-name').fill(name);
    await page.getByTestId('saved-views-confirm').dblclick();
    await expect(page.getByTestId('saved-views-dialog')).toHaveCount(0);
    expect(views).toHaveLength(1);
  });
});
