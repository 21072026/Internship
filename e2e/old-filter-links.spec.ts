import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A bookmark outlives the programme, the company or the day it names.

const PASSWORD = 'OldLinks123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a link that filters by a deleted record shows the list, and the filter says what it is', async ({ page }) => {
  const email = uniqueEmail('old-links');
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Old Links ${stamp}`, slug: `old-links-${stamp}` } });
  try {
    await seedUser(email, PASSWORD, 'ADMIN', 'Old Links Admin', org.id);
    await prisma.company.create({ data: { orgId: org.id, name: 'Acme Sales' } });
    await signInAndSettle(page, email, PASSWORD, '/admin');

    await page.goto('/admin/mentorship?program=gone');
    await expect(page).not.toHaveURL(/program=/);
    await expect(page.getByText('Something went wrong')).toHaveCount(0);

    const audit = page.waitForResponse((r) => r.url().includes('/api/admin/audit?'));
    await page.goto('/admin/audit?from=2026-13-45');
    expect((await audit).status()).toBe(200);

    await page.goto('/admin/offers?companyId=gone');
    await expect(page.locator('select[data-testid="admin-offers-company"]')).toHaveValue('gone');
    await expect(page.locator('select[data-testid="admin-offers-company"] option:checked')).toHaveText('No longer in the list');
  } finally {
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
