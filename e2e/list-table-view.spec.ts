import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, asHost, MARKETING_HOST } from './helpers/auth';

// The cards/table switch of the candidates and companies lists (#4961): cards by
// default, the choice kept per list, cards again on a phone.

test.afterAll(async () => {
  await prisma.$disconnect();
});

for (const vertical of ['INTERNSHIP', 'MARKETING'] as const) {
  test(`both lists switch to a table and back (${vertical})`, async ({ page }) => {
    const stamp = `${Date.now()}-${Math.round(performance.now())}`;
    const org = await prisma.organization.create({ data: { name: `Tbl ${stamp}`, slug: `tbl-${stamp}`, vertical } });
    const emails = [uniqueEmail('tbl-admin'), uniqueEmail('tbl-rep'), uniqueEmail('tbl-lead')];
    await seedUser(emails[0], 'TableView123', 'ADMIN', 'Table Admin', org.id);
    const rep = await seedUser(emails[1], 'TableView123', 'MENTOR', 'Table Rep', org.id);
    const lead = await seedUser(emails[2], 'TableView123', 'MENTEE', 'Table Person', org.id);
    const company = await prisma.company.create({ data: { orgId: org.id, name: `Table Co ${stamp}`, industry: 'Tools' } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: rep.id, menteeId: lead.id, companyId: company.id } });

    const noSidewaysScroll = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    try {
      if (vertical === 'MARKETING') await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
      await signInAndSettle(page, emails[0], 'TableView123', '/admin');

      await page.goto('/admin/candidates');
      await expect(page.getByTestId(`candidate-card-${lead.id}`)).toBeVisible();
      await page.getByTestId('list-view-table').click();
      const row = page.getByTestId(`candidate-row-${lead.id}`);
      await expect(row).toContainText('Table Person');
      await expect(row).toContainText('Table Rep');
      await expect(row).toContainText(company.name);
      await expect(page.getByTestId('candidates-desktop-list')).toHaveCount(0);
      await row.getByRole('checkbox').check();
      await expect(page.getByTestId('bulk-assign-owner')).toBeVisible();

      // Kept over a reload, and for this list only.
      await page.reload();
      await expect(row).toBeVisible();
      await page.goto('/admin/companies');
      await expect(page.getByTestId('companies-list')).toBeVisible();
      await page.getByTestId('list-view-table').click();
      const account = page.getByTestId(`company-row-${company.id}`);
      await expect(account).toContainText('Tools');
      // The menu of the last row opens whole, not cut off by the table.
      await page.getByTestId(`company-actions-${company.id}`).click();
      await page.getByTestId(`delete-company-${company.id}`).click({ trial: true });
      await page.keyboard.press('Escape');

      await page.setViewportSize({ width: 800, height: 900 });
      await expect(account).toBeVisible();
      await noSidewaysScroll();
      await page.goto('/admin/candidates');
      await expect(row).toBeVisible();
      await noSidewaysScroll();

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId(`candidate-mobile-card-${lead.id}`)).toBeVisible();
      await expect(row).toHaveCount(0);
      await expect(page.getByTestId('list-view-table')).toBeHidden();
    } finally {
      await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
      await prisma.company.deleteMany({ where: { orgId: org.id } }).catch(() => {});
      for (const e of emails) await cleanupByEmail(e);
      await prisma.setting.deleteMany({ where: { orgId: org.id } }).catch(() => {});
      await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
    }
  });
}
