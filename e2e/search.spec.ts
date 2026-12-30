import { test, expect } from '@playwright/test';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('global search finds a mentee and saved views can be created', async ({ page }) => {
  const adminEmail = uniqueEmail('srchadmin');
  const menteeEmail = uniqueEmail('srchmentee');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Search Admin');
  const mentee = await seedUser(menteeEmail, 'x', 'MENTEE', 'Zephyrine Quanta');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // Global search API returns the mentee.
    const res = await page.request.get('/api/search?q=Zephyrine');
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    expect((data.users ?? []).some((u: { id: string }) => u.id === mentee.id)).toBeTruthy();

    // Saved views: create one on the candidates page.
    await gotoSettled(page, '/admin/candidates');
    // Saving opens an inline name form (not window.prompt) since #1900.
    await page.getByTestId('saved-views-save').click();
    await page.getByTestId('saved-views-name').fill('My View');
    await page.getByTestId('saved-views-confirm').click();
    await expect(page.getByRole('button', { name: 'My View', exact: true })).toBeVisible({ timeout: 10_000 });
  } finally {
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

// The tables' collation reads neither ı as i nor (in a LIKE) ß as ss, and rows
// come back alphabetically: docs/search.md.
test('search finds a name however it is typed, best match first, and Enter opens it', async ({ page }) => {
  // No i in the stamp: with three of them the word mixes ı and i, a spelling searchSpellings() does not try.
  const stamp = Date.now().toString(36).replace(/i/g, 'j');
  const emails = ['srchadm', 'srcha', 'srchb', 'srchc'].map((p) => uniqueEmail(p));
  await seedUser(emails[0], 'AdminPass123', 'ADMIN', 'Search Admin');
  const target = await seedUser(emails[1], 'x', 'MENTEE', `Işık${stamp} Großmüller`);
  await seedUser(emails[2], 'x', 'MENTEE', `Ada Xışık${stamp}`);
  await prisma.user.update({ where: { id: target.id }, data: { phone: `+49 170 ${stamp}` } });
  try {
    await signInAndSettle(page, emails[0], 'AdminPass123', '/admin');
    const ids = async (path: string, key: string) =>
      ((await (await page.request.get(path)).json())[key] as { id: string }[]).map((r) => r.id);

    for (const typed of [`isik${stamp}`, `grossmueller isik${stamp}`, `ISIK${stamp.toUpperCase()} großmuller`, `170 ${stamp}`]) {
      expect((await ids(`/api/search?q=${encodeURIComponent(typed)}`, 'users'))[0], typed).toBe(target.id);
    }
    const typed = encodeURIComponent(`grossmueller isik${stamp}`);
    expect(await ids(`/api/candidates?search=${typed}`, 'candidates')).toEqual([target.id]);
    expect(await ids(`/api/users?view=directory&search=${typed}`, 'users')).toEqual([target.id]);
    expect(await ids('/api/users?view=directory&search=%25%25', 'users')).toEqual([]);

    // Enter right after typing, before the answer is in, still opens the first row.
    const input = page.getByTestId('global-search-input');
    await expect(async () => {
      await input.fill('');
      await input.fill(`isik${stamp}`);
      await input.press('Enter');
      await page.waitForURL((u) => u.pathname === `/admin/candidates/${target.id}`, { timeout: 8_000 });
    }).toPass({ timeout: 40_000 });
  } finally {
    for (const e of emails) await cleanupByEmail(e);
  }
});
