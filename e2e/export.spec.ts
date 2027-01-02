import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { setOrgFeatureFor } from './helpers/entitlements';

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function adminLogin(page: import('@playwright/test').Page, email: string, pw: string) {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"]', pw);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
}

test('candidates can be exported to Excel (.xlsx)', async ({ page }) => {
  const adminEmail = uniqueEmail('xls-admin');
  const mentorEmail = uniqueEmail('xls-mentor');
  const menteeEmail = uniqueEmail('xls-mentee');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Xls Admin');
  const mentor = await seedUser(mentorEmail, 'x', 'MENTOR', 'Xls Mentor');
  const mentee = await seedUser(menteeEmail, 'x', 'MENTEE', 'Xls Candidate');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });

  try {
    await adminLogin(page, adminEmail, 'AdminPass123');
    // Exports need REPORT_EXPORT (#1740). The default org has it in every
    // real deployment (grandfathered on the deploy that added the gate), so it
    // is granted, and left granted: revoking it here would race the other
    // export specs running in parallel against the same org.
    await setOrgFeatureFor(page, 'REPORT_EXPORT', true);
    await page.goto('/admin/candidates');
    // /admin/candidates renders every candidate twice — once in the md:hidden
    // mobile list, once in the desktop grid — so an unscoped name locator is a
    // strict-mode violation. Scope to the list this viewport actually shows.
    await expect(
      page.getByTestId('candidates-desktop-list').getByText('Xls Candidate'),
    ).toBeVisible({ timeout: 10_000 });

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export Excel' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('analytics page offers print and Excel export', async ({ page }) => {
  const adminEmail = uniqueEmail('xls-an-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Xls An Admin');
  try {
    await adminLogin(page, adminEmail, 'AdminPass123');
    await setOrgFeatureFor(page, 'REPORT_EXPORT', true);
    await page.goto('/admin/analytics');
    await expect(page.getByRole('button', { name: 'Print / PDF' })).toBeVisible({ timeout: 10_000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export Excel' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  } finally {
    await cleanupByEmail(adminEmail);
  }
});

test('the company list exports what the filters match', async ({ page }) => {
  const adminEmail = uniqueEmail('xls-co-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Xls Co Admin');
  const tag = `XlsCo${Date.now()}`;
  // The admin of these specs has no org of its own; its rows live in the default one.
  const org = await prisma.organization.findFirst({ where: { slug: 'default' }, select: { id: true } });
  const ids: string[] = [];
  for (const [name, industry] of [[`${tag} B`, 'Handel'], [`${tag} A`, 'IT'], [`Other ${Date.now()}`, 'IT']]) {
    ids.push((await prisma.company.create({ data: { name, industry, orgId: org?.id ?? null, contactName: 'Ada' } })).id);
  }
  try {
    await adminLogin(page, adminEmail, 'AdminPass123');
    await setOrgFeatureFor(page, 'REPORT_EXPORT', true);
    await page.goto('/admin/companies');
    await page.getByTestId('companies-search').fill(tag);
    await expect(page.getByText(`${tag} A`)).toBeVisible();
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/export/companies')),
      page.waitForEvent('download'),
      page.getByTestId('companies-export').click(),
    ]);
    const { sheets } = await response.json();
    expect(sheets[0].columns.slice(0, 3)).toEqual(['Company', 'Industry', 'Size']);
    expect(sheets[0].columns).toEqual(expect.arrayContaining(['Last contact (UTC)', 'Tags']));
    expect(sheets[0].rows.map((r: string[]) => r.slice(0, 2)).sort()).toEqual([[`${tag} A`, 'IT'], [`${tag} B`, 'Handel']]);
  } finally {
    await prisma.company.deleteMany({ where: { id: { in: ids } } });
    await cleanupByEmail(adminEmail);
  }
});
