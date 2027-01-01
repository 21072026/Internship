import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// A company we no longer work with leaves the list and the pickers for new
// work, and keeps its records. Deleting was the only way to clear the list.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a company is archived: off the list and the pickers, its records stay, and it comes back', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Arch ${stamp}`, slug: `arch-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('carch-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'CArch Admin', org.id);
  const mentor = await seedUser(uniqueEmail('carch-mentor'), 'AdminPass123', 'MENTOR', 'CArch Mentor', org.id);
  const mentee = await seedUser(uniqueEmail('carch-mentee'), 'AdminPass123', 'MENTEE', 'CArch Mentee', org.id);
  const [old, next] = await Promise.all(['Former Works', 'Present Works'].map((name) => prisma.company.create({ data: { orgId: org.id, name } })));
  await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: old.id } });
  const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: old.id, title: 'Open role', openings: 1, status: 'OPEN' } });
  try {
    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');

    // Candidates still apply to its open role, so that is closed first.
    await page.goto('/admin/companies');
    await page.getByTestId(`company-actions-${old.id}`).click();
    await page.getByTestId(`archive-company-${old.id}`).click();
    await expect(page.getByRole('status').filter({ hasText: /open role/i })).toBeVisible();
    expect((await prisma.company.findUniqueOrThrow({ where: { id: old.id } })).archivedAt).toBeNull();
    await prisma.requisition.update({ where: { id: role.id }, data: { status: 'CANCELLED' } });

    await page.getByTestId(`company-actions-${old.id}`).click();
    await page.getByTestId(`archive-company-${old.id}`).click();
    await expect(page.getByTestId(`company-detail-link-${old.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`company-detail-link-${next.id}`)).toBeVisible();
    // One click sent it there, one click brings it back.
    await page.getByTestId('toast-stack').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`company-detail-link-${old.id}`)).toBeVisible();
    await page.getByTestId(`company-actions-${old.id}`).click();
    await page.getByTestId(`archive-company-${old.id}`).click();
    await expect(page.getByTestId(`company-detail-link-${old.id}`)).toHaveCount(0);
    // A search that only the archive answers says so.
    await page.getByTestId('companies-search').fill('Former');
    await expect(page.getByTestId('empty-no-matches')).toBeVisible();
    await expect(page.getByTestId('companies-show-archived')).toContainText('1');

    // The pair keeps its company; a new one is not offered it.
    const names = (await (await page.request.get('/api/companies?all=1&view=names')).json()).companies as { id: string; archivedAt: string | null }[];
    expect(names.find((c) => c.id === old.id)?.archivedAt).toBeTruthy();
    expect(names.find((c) => c.id === next.id)?.archivedAt).toBeNull();
    await page.goto('/admin/mentorship');
    await expect(page.locator('#main-content').getByRole('link', { name: 'Former Works' })).toBeVisible();

    await page.goto(`/admin/companies/${old.id}`);
    await page.getByTestId('company-restore').click();
    await expect(page.getByTestId('company-archived')).toHaveCount(0);
    await page.goto('/admin/companies');
    await expect(page.getByTestId(`company-detail-link-${old.id}`)).toBeVisible();
    await expect(page.getByTestId('companies-show-archived')).toHaveCount(0);

    // Several at once: the one with an open role stays and is counted.
    await prisma.requisition.update({ where: { id: role.id }, data: { status: 'OPEN' } });
    await page.getByTestId('companies-select-all').check();
    await page.getByTestId('companies-bulk-archive').click();
    const toasts = page.getByTestId('toast-stack');
    await expect(toasts).toContainText('Archived: 1. Not archived, a role there is still open: 1.');
    await expect(page.getByTestId(`company-detail-link-${next.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`company-detail-link-${old.id}`)).toBeVisible();
    await toasts.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(`company-detail-link-${next.id}`)).toBeVisible();
    // Another tenant's company is skipped like one that does not exist.
    const foreign = await prisma.company.create({ data: { name: `Foreign ${stamp}`, orgId: (await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } })).id } });
    const res = await page.request.put('/api/companies/archive', { data: { companyIds: [foreign.id], archived: true } });
    expect(await res.json()).toEqual({ changed: [], openRoles: 0 });
    expect((await prisma.company.findUniqueOrThrow({ where: { id: foreign.id } })).archivedAt).toBeNull();
    await prisma.company.delete({ where: { id: foreign.id } });
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentor.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
