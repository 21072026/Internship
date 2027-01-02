import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { confirmDialog, acceptConfirmDialog, cancelConfirmDialog } from './helpers/confirm';

// Adding a company that looks like one on file (#4541): the existing one is
// shown first, going back keeps what was typed, and adding it anyway works.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a similar company is shown before a second one is added', async ({ page }) => {
  const adminEmail = uniqueEmail('similar-admin');
  const password = 'SimilarPass123!';
  const admin = await seedUser(adminEmail, password, 'ADMIN', 'Similar Admin');
  const stem = `Nordlicht ${Date.now().toString(36).replace(/\d/g, 'x')} Handel`;
  const existing = await prisma.company.create({ data: { orgId: admin.orgId, name: `${stem} GmbH`, contactEmail: 'info@nordlicht.example' } });
  // Another tenant's company of the same name is nobody's business here.
  const otherOrg = await prisma.organization.create({ data: { name: `Other ${stem}`, slug: `similar-${Date.now()}` } });
  const foreign = await prisma.company.create({ data: { orgId: otherOrg.id, name: `${stem} AG` } });
  const count = () => prisma.company.count({ where: { orgId: admin.orgId, name: { startsWith: stem } } });
  try {
    await signInAndSettle(page, adminEmail, password, '/admin');
    await page.goto('/admin/companies');
    await page.getByRole('button', { name: 'Add company', exact: true }).click();
    const name = page.locator('form input[name="name"]');
    await name.fill(stem.toUpperCase());
    await page.locator('form:has(input[name="name"]) button[type="submit"]').click();

    await expect(confirmDialog(page)).toContainText(existing.name);
    await expect(confirmDialog(page)).not.toContainText(foreign.name);
    await expect(page.getByTestId('similar-companies').getByRole('link', { name: existing.name })).toHaveAttribute('href', `/admin/companies/${existing.id}`);
    await cancelConfirmDialog(page);
    await expect(name).toHaveValue(stem.toUpperCase());
    expect(await count()).toBe(1);

    // Escape answers the question, it does not close the form behind it.
    await page.locator('form:has(input[name="name"]) button[type="submit"]').click();
    await expect(confirmDialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(name).toHaveValue(stem.toUpperCase());

    await page.locator('form:has(input[name="name"]) button[type="submit"]').click();
    await acceptConfirmDialog(page);
    await expect(page.locator('#company-form-title')).toHaveCount(0);
    expect(await count()).toBe(2);
    // The note leads to the new record, wherever its row is in the list.
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/companies\/[a-z0-9]+$/);
    expect(page.url()).not.toContain(existing.id);
  } finally {
    await prisma.company.deleteMany({ where: { OR: [{ id: foreign.id }, { orgId: admin.orgId, name: { startsWith: stem } }] } });
    await prisma.organization.delete({ where: { id: otherOrg.id } });
    await cleanupByEmail(adminEmail);
  }
});
