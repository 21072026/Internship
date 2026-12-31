import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A choice among many records of the organization is typed, not scrolled (SearchSelect):
// a native list of 200 companies has no search at all on a phone.

const PASSWORD = 'SearchSelect123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('many companies: the filter is typed, a half-typed word changes nothing, few companies stay a plain list', async ({ page }) => {
  const email = uniqueEmail('search-select');
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Search Org ${stamp}`, slug: `search-select-${stamp}` } });
  await seedUser(email, PASSWORD, 'ADMIN', 'Search Admin', org.id);
  await prisma.company.createMany({ data: Array.from({ length: 24 }, (_, i) => ({ orgId: org.id, name: `Acme Branch ${String(i + 1).padStart(2, '0')}` })) });
  try {
    await signInAndSettle(page, email, PASSWORD, '/admin');
    await page.goto('/admin/offers');
    // 24 companies: the list everybody knows.
    await expect(page.locator('select[data-testid="admin-offers-company"] option')).toHaveCount(25);

    const target = await prisma.company.create({ data: { orgId: org.id, name: 'Müller Maschinenbau' } });
    await page.reload();
    const field = page.getByTestId('admin-offers-company-input');
    await field.click();
    await expect(page.getByTestId('admin-offers-company-listbox').getByRole('option')).toHaveCount(25);
    await field.fill('masch mueller');
    await expect(page.getByTestId('admin-offers-company-listbox').getByRole('option')).toHaveCount(1);
    await field.press('ArrowDown');
    await field.press('Enter');
    await expect(page).toHaveURL(new RegExp(`companyId=${target.id}`));
    await expect(field).toHaveValue('Müller Maschinenbau');

    // The address carries the filter, so the name is back after a reload.
    await page.reload();
    await expect(field).toHaveValue('Müller Maschinenbau');

    // Looking for another one and leaving keeps the filter as it was.
    await field.click();
    await field.pressSequentially('zzz');
    await expect(page.getByTestId('admin-offers-company-status')).toHaveText('No results');
    await field.press('Tab');
    await expect(field).toHaveValue('Müller Maschinenbau');
    await expect(page).toHaveURL(new RegExp(`companyId=${target.id}`));

    await page.getByTestId('admin-offers-company-clear').click();
    await expect(page).not.toHaveURL(/companyId=/);
    await expect(field).toHaveValue('');
  } finally {
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
