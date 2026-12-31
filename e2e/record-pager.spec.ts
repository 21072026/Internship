import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// A record opened from a list steps to the rows beside it and goes back to the
// list with its filter (docs/lists.md, "Walk").

const PW = 'PagerPass123!';

test.afterAll(async () => { await prisma.$disconnect(); });

test('companies opened from a filtered list can be walked through', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const admin = uniqueEmail(`pager-admin-${stamp}`);
  await seedUser(admin, PW, 'ADMIN', 'Pager Admin');
  for (const n of ['A', 'B', 'C']) await prisma.company.create({ data: { name: `${n} Pager ${stamp}` } });
  const heading = (name: string) => page.getByRole('heading', { level: 1, name });
  try {
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto(`/admin/companies?search=${stamp}`);
    const cards = page.getByTestId('companies-list').getByRole('link', { name: `Pager ${stamp}` });
    await expect(cards).toHaveCount(3);
    const names = await cards.allTextContents();

    await cards.nth(1).click();
    await expect(heading(names[1])).toBeVisible();
    const pager = page.getByTestId('record-pager');
    await expect(pager).toContainText('2 / 3');
    await page.getByTestId('record-next').click();
    await expect(heading(names[2])).toBeVisible();
    await expect(pager).toContainText('3 / 3');
    await expect(page.getByTestId('record-next')).toHaveCount(0);
    await page.getByTestId('record-prev').click();
    await expect(heading(names[1])).toBeVisible();

    await page.getByTestId('record-back').click();
    await page.waitForURL((u) => u.pathname === '/admin/companies' && u.searchParams.get('search') === stamp);
    await expect(cards).toHaveCount(3);

    // The arrows replace the address: the browser's Back leads to the list, too.
    await cards.first().click();
    await expect(pager).toContainText('1 / 3');
    await page.getByTestId('record-next').click();
    await expect(heading(names[1])).toBeVisible();
    await page.goBack();
    await page.waitForURL((u) => u.pathname === '/admin/companies');

    // A record that was not in the list has the plain link.
    const other = await prisma.company.create({ data: { name: `Elsewhere ${stamp}x` } });
    await page.goto(`/admin/companies/${other.id}`);
    await expect(heading(other.name)).toBeVisible();
    await expect(pager).toHaveCount(0);
    await expect(page.getByTestId('record-back')).toHaveAttribute('href', '/admin/companies');
  } finally {
    await cleanupByEmail(admin);
    await prisma.company.deleteMany({ where: { name: { contains: stamp } } });
  }
});

test('a long list names its rows, jumps to a page and starts from the top', async ({ page }) => {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const admin = uniqueEmail(`pager-long-${stamp}`);
  await seedUser(admin, PW, 'ADMIN', 'Pager Admin');
  await prisma.company.createMany({ data: Array.from({ length: 50 }, (_, i) => ({ name: `Long ${String(i).padStart(2, '0')} ${stamp}` })) });
  try {
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto(`/admin/companies?search=${stamp}`);
    const range = page.getByTestId('list-pager-range');
    await expect(range).toHaveText('1–24 / 50');
    await page.getByTestId('list-pager-jump').selectOption('3');
    await expect(range).toHaveText('49–50 / 50');
    await expect(page.getByTestId('companies-list').getByRole('link', { name: stamp })).toHaveCount(2);
    await page.getByTestId('list-pager').getByRole('button', { name: 'Previous' }).click();
    await expect(range).toHaveText('25–48 / 50');
    await expect(page.getByTestId('companies-list')).toBeInViewport();
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
  } finally {
    await cleanupByEmail(admin);
    await prisma.company.deleteMany({ where: { name: { contains: stamp } } });
  }
});
