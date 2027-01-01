import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// What a list row can do with a company or a role, its own page can do too:
// whoever followed a link there had to go back and find the row again.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a role is edited, and a company edited, archived and deleted, on its own page', async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Page ${stamp}`, slug: `page-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('page-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'Page Admin', org.id);
  const mentee = await seedUser(uniqueEmail('page-mentee'), 'AdminPass123', 'MENTEE', 'Page Mentee', org.id);
  const company = await prisma.company.create({ data: { orgId: org.id, name: 'Page Works' } });
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: 'Data intern', openings: 2, status: 'OPEN', requiredSkills: ['SQL'] } });
  const heading = page.getByTestId('company-detail-name');
  try {
    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');

    await page.goto(`/admin/requisitions/${role.id}`);
    await page.getByTestId('requisition-edit').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Status').selectOption('FILLED');
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toHaveCount(0);
    // Only the status was touched, so only the status changes.
    expect(await prisma.requisition.findUniqueOrThrow({ where: { id: role.id } })).toMatchObject({ status: 'FILLED', title: 'Data intern', openings: 2, requiredSkills: ['SQL'] });

    await page.goto(`/admin/companies/${company.id}`);
    await page.getByTestId(`edit-company-${company.id}`).click();
    await dialog.locator('input[name="name"]').fill('Page Works GmbH');
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toHaveCount(0);
    await expect(heading).toHaveText('Page Works GmbH');

    await page.getByTestId(`company-actions-${company.id}`).click();
    await page.getByTestId(`archive-company-${company.id}`).click();
    await expect(page.getByTestId('company-archived')).toBeVisible();
    await page.getByTestId('company-restore').click();
    await expect(page.getByTestId('company-archived')).toHaveCount(0);

    // A login is made on the list; the company comes along.
    await page.getByTestId(`company-actions-${company.id}`).click();
    await page.getByTestId(`add-company-login-${company.id}`).click();
    await expect(page.getByTestId('company-login-picker')).toHaveValue(company.id);

    await page.goto(`/admin/companies/${company.id}`);
    await page.getByTestId(`company-actions-${company.id}`).click();
    await page.getByTestId(`delete-company-${company.id}`).click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(/\/admin\/companies$/);
    expect(await prisma.company.count({ where: { id: company.id } })).toBe(0);

    // The palette's "add a company" opens the form, and a role starts on its company.
    await page.goto('/admin/companies?new=company');
    await dialog.locator('input[name="name"]').fill('Second Works');
    await expect(page).toHaveURL(/\/admin\/companies$/);
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toHaveCount(0);
    const second = await prisma.company.findFirstOrThrow({ where: { orgId: org.id, name: 'Second Works' } });
    await page.goto(`/admin/companies/${second.id}`);
    await page.getByTestId(`company-actions-${second.id}`).click();
    await page.getByTestId(`add-company-role-${second.id}`).click();
    await dialog.getByLabel('Title').fill('New role');
    await dialog.locator('button[type="submit"]').click();
    await expect(dialog).toHaveCount(0);
    const added = await prisma.requisition.findFirstOrThrow({ where: { orgId: org.id, title: 'New role' } });
    expect(added.companyId).toBe(second.id);
    // And the company's page leads to its roles.
    await prisma.requisition.update({ where: { id: added.id }, data: { status: 'OPEN' } });
    await page.goto(`/admin/companies/${second.id}`);
    await expect(page.getByTestId('company-detail-all-roles')).toHaveAttribute('href', `/admin/requisitions?companyId=${second.id}`);
    await page.locator('#main-content').getByRole('link', { name: 'New role' }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/requisitions/${added.id}$`));

    // A switched-off person's page leads to their row, which is in the archive.
    await prisma.user.update({ where: { id: mentee.id }, data: { isActive: false } });
    await page.goto(`/admin/candidates/${mentee.id}`);
    await page.getByTestId('user-more-actions').click();
    await page.getByTestId('quick-account').click();
    await expect(page.getByTestId(`user-row-${mentee.id}`)).toBeVisible();
  } finally {
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
