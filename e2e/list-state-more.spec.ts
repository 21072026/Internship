import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// A list keeps its state in the address and a "see all" shows all of it (#4819).
test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('the requisition list comes back as it was, and an empty search is not a first run', async ({ page }) => {
  const stamp = Date.now();
  const email = uniqueEmail('ls-admin');
  const org = await prisma.organization.create({ data: { name: `LS ${stamp}`, slug: `ls-${stamp}` } });
  try {
    await seedUser(email, PW, 'ADMIN', 'List Admin', org.id);
    const company = await prisma.company.create({ data: { orgId: org.id, name: `LS Co ${stamp}` } });
    // One more than the desk's 20 rows: open roles nobody applied for.
    await prisma.requisition.createMany({
      data: Array.from({ length: 21 }, (_, i) => ({ orgId: org.id, companyId: company.id, title: `Role ${String(i).padStart(2, '0')}`, status: 'OPEN', openings: 1 })),
    });
    const draft = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: 'Quiet draft', status: 'DRAFT', openings: 1 } });
    await signInAsFreshUser(page, email, PW, '/admin');

    await page.goto('/admin/requisitions?status=DRAFT');
    await expect(page.getByTestId(`requisition-details-${draft.id}`)).toBeVisible();
    await expect(page.locator('[data-testid^="requisition-details-"]')).toHaveCount(1);
    await page.getByTestId(`requisition-details-${draft.id}`).click();
    await page.waitForURL(`**/admin/requisitions/${draft.id}`);
    await page.goBack();
    await expect(page).toHaveURL(/status=DRAFT/);
    await expect(page.locator('[data-testid^="requisition-details-"]')).toHaveCount(1);

    await page.goto('/admin/requisitions?search=nothing-is-called-this');
    await expect(page.getByTestId('empty-no-matches')).toBeVisible();
    // A page past the end returns to the last one with rows.
    await page.goto('/admin/requisitions?status=OPEN&page=9');
    await expect(page.locator('[data-testid^="requisition-details-"]')).toHaveCount(1);

    await page.goto('/admin/hiring');
    const rows = page.locator('[data-testid^="hiring-queue-emptyRoles-row-"]');
    await expect(rows).toHaveCount(20);
    await page.getByTestId('hiring-queue-emptyRoles-all').click();
    await expect(rows).toHaveCount(21);
    await expect(page.getByTestId('hiring-queue-emptyRoles-all')).toHaveCount(0);

    // A tab survives a reload.
    await page.goto('/admin/automations');
    await page.getByTestId('automation-tab-runs').click();
    await page.reload();
    await expect(page.getByTestId('automation-tab-runs')).toHaveAttribute('aria-selected', 'true');
  } finally {
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
