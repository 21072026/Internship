import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// A table with all its rows loaded sorts by its column headers (docs/lists.md,
// "Columns"); a list page keeps the order in its address.

const PW = 'SortPass123!';

test.afterAll(async () => { await prisma.$disconnect(); });

test('the sources table sorts by a header, and a reload keeps the order', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const admin = uniqueEmail(`sort-admin-${stamp}`);
  await seedUser(admin, PW, 'ADMIN', 'Sort Admin');
  const people: string[] = [];
  const names = ['A', 'B', 'C'].map((n) => `${n} Sort ${stamp}`);
  for (const [i, count] of [1, 3, 0].entries()) {
    const source = await prisma.source.create({ data: { name: names[i] } });
    for (let k = 0; k < count; k++) {
      const email = uniqueEmail(`sort-${i}-${k}-${stamp}`);
      const person = await seedUser(email, 'x', 'MENTEE', `Sort Person ${i}${k}`);
      await prisma.user.update({ where: { id: person.id }, data: { sourceId: source.id } });
      people.push(email);
    }
  }
  try {
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto(`/admin/sources?search=${stamp}`);
    const cells = page.locator('[data-testid^="source-row-"] td:first-child');
    await expect(cells).toHaveCount(3);
    const [a, b, c] = names;
    const header = page.locator('th', { has: page.getByTestId('sort-mentees') });

    await page.getByTestId('sort-mentees').click();
    await expect(cells).toHaveText([b, a, c]);
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await page.waitForURL((u) => u.searchParams.get('sort') === '-mentees');
    await page.reload();
    await expect(cells).toHaveText([b, a, c]);

    await page.getByTestId('sort-mentees').click();
    await expect(cells).toHaveText([c, a, b]);
    await page.getByTestId('sort-mentees').click();
    await expect(header).toHaveAttribute('aria-sort', 'none');
    await page.getByTestId('sort-name').click();
    await expect(cells).toHaveText([a, b, c]);
  } finally {
    for (const email of [admin, ...people]) await cleanupByEmail(email);
    await prisma.source.deleteMany({ where: { name: { contains: stamp } } });
  }
});
