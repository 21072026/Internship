import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';

// The grouped admin sidebar (#3752): daily items on top, collapsible groups
// below (button + aria-expanded, remembered per browser), the active page's
// group always open. Related pages share one row and are tabs on the page
// itself (#4138), each under its own URL.

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'NavGroups123';

async function makeAdmin(vertical: 'INTERNSHIP' | 'MARKETING') {
  const stamp = `${Date.now()}-${Math.round(performance.now())}-${vertical.toLowerCase()}`;
  const org = await prisma.organization.create({
    data: { name: `Nav groups ${vertical} ${stamp}`, slug: `navgroups-${stamp}`, vertical },
  });
  const email = uniqueEmail(`navgroups-${vertical.toLowerCase()}`);
  const user = await seedUser(email, PW, 'ADMIN', `Nav groups ${vertical}`);
  await prisma.user.update({ where: { id: user.id }, data: { orgId: org.id } });
  return { org, email };
}

async function cleanup(org: { id: string }, email: string) {
  await cleanupByEmail(email);
  await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
}

test('a group collapses and opens again, and the choice survives a reload', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    const nav = page.locator('aside nav').first();
    const toggle = nav.getByTestId('nav-group-toggle-settings');
    // Groups start open, like iOS Settings.
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(nav.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0);

    await page.reload();
    await expect(nav.getByTestId('nav-group-toggle-settings')).toHaveAttribute('aria-expanded', 'false');

    // Keyboard: the header is a real button.
    await nav.getByTestId('nav-group-toggle-settings').focus();
    await page.keyboard.press('Enter');
    await expect(nav.getByTestId('nav-group-toggle-settings')).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  } finally {
    await cleanup(org, email);
  }
});

test('the group of the current page is always open, even after it was closed', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    const nav = page.locator('aside nav').first();
    await nav.getByTestId('nav-group-toggle-reports').click();
    await expect(nav.getByTestId('nav-group-toggle-reports')).toHaveAttribute('aria-expanded', 'false');

    await gotoSettled(page, '/admin/analytics');
    const toggle = nav.getByTestId('nav-group-toggle-reports');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'Analytics', exact: true })).toHaveAttribute('aria-current', 'page');
  } finally {
    await cleanup(org, email);
  }
});

test('pages of one row are tabs above the page, and the row stays marked', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    const nav = page.locator('aside nav').first();
    await expect(page.getByTestId('admin-section-tabs')).toHaveCount(0);
    // A page behind a tab is not a row of its own…
    await expect(nav.getByRole('link', { name: 'Offers', exact: true })).toHaveCount(0);
    const row = nav.getByTestId('nav-family-hiring');
    await row.click();
    await page.waitForURL('**/admin/hiring');
    const tabs = page.getByTestId('admin-section-tabs');
    await tabs.getByRole('link', { name: 'Offers', exact: true }).click();
    await page.waitForURL('**/admin/offers');
    await expect(tabs.getByRole('link', { name: 'Offers', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(row).toHaveAttribute('aria-current', 'true');

    // …also on the one member that wears the shared shell instead of /admin's.
    await tabs.getByRole('link', { name: 'Interview panels', exact: true }).click();
    await page.waitForURL('**/interviews');
    await expect(tabs.getByRole('link', { name: 'Interview panels', exact: true })).toHaveAttribute('aria-current', 'page');

    // The sidebar search finds a page by its own name and by its section's.
    const search = page.getByPlaceholder(/Filter menu/i);
    await search.fill('tags');
    await expect(nav.getByRole('link', { name: 'Tags', exact: true })).toBeVisible();
    await search.fill('compliance');
    await expect(nav.getByRole('link', { name: 'Data retention', exact: true })).toBeVisible();

    // An old hub bookmark does not end on a 404.
    await page.goto('/admin/hub/settings');
    await page.waitForURL((u) => u.pathname === '/admin');
  } finally {
    await cleanup(org, email);
  }
});

test('MARKETING: no Mentoring group, no empty group, no internship tab', async ({ page }) => {
  const { org, email } = await makeAdmin('MARKETING');
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST)); // MARKETING account => marketing host (#2590)
    await signInAndSettle(page, email, PW, '/admin');
    const nav = page.locator('aside nav').first();
    await expect(nav.getByTestId('nav-group-mentoring')).toHaveCount(0);
    const groups = nav.locator('[data-testid^="nav-group-toggle-"]');
    const count = await groups.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const id = (await groups.nth(i).getAttribute('data-testid'))!.replace('nav-group-toggle-', '');
      // Every group shown carries at least one link.
      await expect(nav.locator(`#nav-group-items-${id} a`).first()).toBeVisible();
    }
    await gotoSettled(page, '/admin/tags');
    const tabs = page.getByTestId('admin-section-tabs');
    await expect(tabs.getByRole('link', { name: 'Attributes', exact: true })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Skills', exact: true })).toHaveCount(0);
  } finally {
    await cleanup(org, email);
  }
});

test('imports are one row with tabs, meetings and calendar another; settings points to the import page', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    const nav = page.locator('aside nav').first();
    const tabs = page.getByTestId('admin-section-tabs');

    await nav.getByTestId('nav-family-meetings').click();
    await page.waitForURL('**/admin/meetings');
    await tabs.getByRole('link', { name: 'Calendar', exact: true }).click();
    await page.waitForURL('**/admin/calendar');
    await expect(nav.getByTestId('nav-family-meetings')).toHaveAttribute('aria-current', 'true');

    await gotoSettled(page, '/admin/settings?tab=data');
    await page.getByTestId('settings-import-link').click();
    await page.waitForURL('**/admin/import');
    await expect(page.getByTestId('import-csv')).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Roster feeds', exact: true })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Migrate a programme', exact: true })).toBeVisible();
    await expect(page.getByTestId('import-bulk-invite-link')).toHaveAttribute('href', '/admin/invite/bulk');
  } finally {
    await cleanup(org, email);
  }
});

test('a page is pinned to the top of the menu, stays there, and comes off again', async ({ page }) => {
  const { org, email } = await makeAdmin('INTERNSHIP');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    const nav = page.locator('aside nav').first();
    await expect(nav.getByTestId('nav-pinned')).toHaveCount(0);

    // Skills sits behind a tab: the pin is for the page on screen, not for its section.
    await gotoSettled(page, '/admin/skills');
    await nav.getByTestId('nav-pin-skills').click();
    await expect(nav.getByTestId('nav-pinned-skills')).toBeVisible();
    await expect(nav.getByTestId('nav-pin-skills')).toHaveCount(0);

    await gotoSettled(page, '/admin/board');
    await expect(nav.locator('[data-testid^="nav-pin-"]')).toHaveCount(0);
    await nav.getByTestId('nav-pinned-skills').click();
    await page.waitForURL('**/admin/skills');

    await nav.getByTestId('nav-unpin-skills').click();
    await expect(nav.getByTestId('nav-pinned')).toHaveCount(0);
    await page.reload();
    await expect(nav.getByTestId('nav-pin-skills')).toBeVisible();
    await expect(nav.getByTestId('nav-pinned')).toHaveCount(0);
  } finally {
    await cleanup(org, email);
  }
});
