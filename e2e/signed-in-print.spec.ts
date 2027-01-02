import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A list printed from the office: no buttons, nothing cut off, and the whole table on the sheet.

const PASSWORD = 'PrintList123';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a printed list leaves the buttons out, keeps every column and writes names out', async ({ page }) => {
  const email = uniqueEmail('print-admin');
  const people = [uniqueEmail('print-mentor'), uniqueEmail('print-mentee')];
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Print ${stamp}`, slug: `print-${stamp}` } });
  try {
    const admin = await seedUser(email, PASSWORD, 'ADMIN', 'Print Admin', org.id);
    const mentor = await seedUser(people[0], PASSWORD, 'MENTOR', 'Print Mentor', org.id);
    const mentee = await seedUser(people[1], PASSWORD, 'MENTEE', 'Print Mentee', org.id);
    const company = await prisma.company.create({ data: { orgId: org.id, name: 'Acme Sales' } });
    const relation = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: company.id } });
    await prisma.offer.create({
      data: { orgId: org.id, relationId: relation.id, companyId: company.id, status: 'SENT', position: 'Backend developer for the warehouse and logistics platform', sentAt: new Date(), createdById: admin.id },
    });
    await signInAndSettle(page, email, PASSWORD, '/admin');
    await page.goto('/admin/offers');
    const table = page.locator('#main-content table').first();
    await expect(table).toContainText('Backend developer');

    // The width of an A4 sheet inside the page margins.
    await page.setViewportSize({ width: 703, height: 1000 });
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#main-content h1')).toBeVisible();
    await expect(page.locator('aside').first()).toBeHidden();
    await expect(page.getByPlaceholder(/Candidate or position/)).toBeHidden();
    await expect(table.locator('th').last()).toBeInViewport();
    const box = (await table.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(704);
  } finally {
    await prisma.offer.deleteMany({ where: { orgId: org.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    for (const address of [...people, email]) await cleanupByEmail(address);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

test('a printed board lists every stage that holds somebody, not the one a phone shows', async ({ page }) => {
  const email = uniqueEmail('print-board');
  const people = [uniqueEmail('print-board-mentor'), uniqueEmail('print-board-a'), uniqueEmail('print-board-b')];
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Board ${stamp}`, slug: `print-board-${stamp}` } });
  try {
    await seedUser(email, PASSWORD, 'ADMIN', 'Print Admin', org.id);
    const mentor = await seedUser(people[0], PASSWORD, 'MENTOR', 'Print Mentor', org.id);
    const first = await seedUser(people[1], PASSWORD, 'MENTEE', 'First Stage', org.id);
    const later = await seedUser(people[2], PASSWORD, 'MENTEE', 'Later Stage', org.id);
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: first.id, pipelineStatus: 'APPLICATION_100' } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: later.id, pipelineStatus: 'HIREABLE_600' } });
    await signInAndSettle(page, email, PASSWORD, '/admin');
    await page.goto('/admin/board');
    await expect(page.getByTestId('board-column-HIREABLE_600')).toContainText('Later Stage');

    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 703, height: 1000 });
    for (const [stage, name] of [['APPLICATION_100', 'First Stage'], ['HIREABLE_600', 'Later Stage']]) {
      const column = page.getByTestId(`board-column-${stage}`);
      await expect(column).toContainText(name);
      const box = (await column.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(704);
    }
    await expect(page.getByTestId('board-column-HIRED_660')).toBeHidden();

    // A filter left on "all" is not printed; the one that narrows the list is.
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/admin/candidates?status=quiet');
    const filters = page.locator('#main-content select[aria-label]');
    await expect(filters.filter({ visible: true }).first()).toBeVisible();
    const all = await filters.filter({ visible: true }).count();
    await page.emulateMedia({ media: 'print' });
    expect(await filters.filter({ visible: true }).count()).toBeLessThan(all);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    for (const address of [...people, email]) await cleanupByEmail(address);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
