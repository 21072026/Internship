import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, setOrgFeature, uniqueEmail } from './helpers/db';

// The requisition and the offer list as files: every row the filters show, over all
// pages, nothing of another organization, and no pay the list does not show.

const PASSWORD = 'HiringExport123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('requisitions and offers download as the filters show them; without the plan the page says why', async ({ page }) => {
  const [adminEmail, mentorEmail, menteeEmail] = ['hexp-admin', 'hexp-mentor', 'hexp-mentee'].map((tag) => uniqueEmail(tag));
  const stamp = Date.now();
  const [org, other] = await Promise.all(['a', 'b'].map((k) => prisma.organization.create({ data: { name: `Hiring Export ${k} ${stamp}`, slug: `hexp-${k}-${stamp}` } })));
  const orgIds = [org.id, other.id];
  try {
    const admin = await seedUser(adminEmail, PASSWORD, 'ADMIN', 'Export Admin', org.id);
    const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Export Mentor', org.id);
    const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Export Mentee', org.id);
    const company = await prisma.company.create({ data: { orgId: org.id, name: 'Acme Export' } });
    const foreign = await prisma.company.create({ data: { orgId: other.id, name: 'Foreign Export' } });
    // More than one page of the list (100 rows at most per request).
    await prisma.requisition.createMany({
      data: Array.from({ length: 103 }, (_, i) => ({ orgId: org.id, companyId: company.id, title: `Role ${i + 1}`, status: i < 101 ? 'OPEN' : 'DRAFT', openings: 1, requiredSkills: ['SQL', 'Python'] })),
    });
    await prisma.requisition.create({ data: { orgId: other.id, companyId: foreign.id, title: 'Foreign role', status: 'OPEN', openings: 1, requiredSkills: [] } });
    const relation = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: company.id } });
    await prisma.offer.create({ data: { orgId: org.id, relationId: relation.id, companyId: company.id, createdById: admin.id, position: 'Data Analyst', status: 'DECLINED', baseAmountMinor: 987654, currency: 'EUR' } });
    await prisma.offer.create({ data: { orgId: org.id, relationId: relation.id, companyId: company.id, createdById: admin.id, position: 'Tester', status: 'SENT' } });

    await signInAndSettle(page, adminEmail, PASSWORD, '/admin');
    await setOrgFeature(org.id, 'REPORT_EXPORT', false);
    await page.goto('/admin/offers');
    await expect(page.getByTestId('export-locked-note')).toBeVisible();
    await expect(page.getByTestId('offers-export')).toHaveCount(0);
    expect((await page.request.get('/api/admin/export/offers')).status()).toBe(403);

    await setOrgFeature(org.id, 'REPORT_EXPORT', true);
    await page.goto('/admin/requisitions?status=OPEN');
    const link = page.getByTestId('requisitions-export');
    await expect(link).toHaveAttribute('href', '/api/admin/export/requisitions?status=OPEN');
    const lines = (await (await page.request.get((await link.getAttribute('href'))!)).text()).trim().split(/\r?\n/);
    expect(lines).toHaveLength(102);
    expect(lines[0]).toContain('Title');
    expect(lines.join('\n')).toContain('SQL, Python');
    expect(lines.join('\n')).not.toContain('Foreign role');

    await page.goto('/admin/offers?status=DECLINED');
    const file = await (await page.request.get((await page.getByTestId('offers-export').getAttribute('href'))!)).text();
    expect(file).toContain('Export Mentee');
    expect(file).toContain('Data Analyst');
    expect(file).not.toContain('Tester');
    expect(file).not.toContain('9876');
  } finally {
    await prisma.offer.deleteMany({ where: { orgId: org.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.requisition.deleteMany({ where: { orgId: { in: orgIds } } });
    await prisma.company.deleteMany({ where: { orgId: { in: orgIds } } });
    for (const email of [adminEmail, mentorEmail, menteeEmail]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  }
});
