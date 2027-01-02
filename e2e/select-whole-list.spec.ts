import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// "Select all" ticks the page; the offer beside it ticks what the filter found
// on the other pages too, so a bulk action reaches the whole list.

const PASSWORD = 'WholeList123';
const DAY = 86_400_000;
const COUNT = 26;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a bulk action can take the whole filtered list, not only the page', async ({ page }) => {
  test.slow();
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Whole List ${stamp}`, slug: `whole-${stamp}` } });
  const admin = uniqueEmail('whole-admin');
  const mentorMail = uniqueEmail('whole-mentor');
  try {
    await seedUser(admin, PASSWORD, 'ADMIN', 'Whole Admin', org.id);
    const mentor = await seedUser(mentorMail, PASSWORD, 'MENTOR', 'Whole Mentor', org.id);
    const numbers = Array.from({ length: COUNT }, (_, i) => i);
    await prisma.user.createMany({
      data: numbers.map((i) => ({ orgId: org.id, email: `whole-${i}-${stamp}@example.com`, password: 'x', role: 'MENTEE' as const, fullName: `Whole Person ${i}`, skills: [] })),
    });
    const people = await prisma.user.findMany({ where: { orgId: org.id, role: 'MENTEE' }, select: { id: true } });
    await prisma.mentorshipRelation.createMany({
      data: people.map((p, i) => ({ orgId: org.id, mentorId: mentor.id, menteeId: p.id, startDate: new Date(Date.now() - 90 * DAY), expectedEndDate: new Date(Date.now() + (i === 0 ? 400 : 3) * DAY) })),
    });
    await prisma.company.createMany({ data: numbers.map((i) => ({ orgId: org.id, name: `Whole Company ${i} ${stamp}` })) });

    await signInAndSettle(page, admin, PASSWORD, '/admin');
    const offer = page.getByTestId('select-matching');

    // Companies: every one of them goes to the archive in one step.
    await page.goto('/admin/companies');
    await expect(offer).toHaveCount(0);
    await page.getByTestId('companies-select-all').check();
    await expect(offer).toHaveText(`Select the whole list: ${COUNT}`);
    await offer.click();
    await expect(page.getByTestId('companies-owner-bar')).toContainText(`${COUNT} selected`);
    await expect(offer).toHaveCount(0);

    // Candidates: the filter's own set, here the people with one name in common.
    await page.goto('/admin/candidates?search=Whole+Person');
    await page.getByLabel('Select all', { exact: true }).check();
    await offer.click();
    await expect(page.getByTestId('candidates-bulk-bar')).toContainText(`${COUNT} selected`);

    // Mentorships about to end: the one that runs on is not among them.
    await page.goto('/admin/mentorship?attention=ending');
    await page.getByTestId('extend-select-all').check();
    await expect(offer).toHaveText(`Select the whole list: ${COUNT - 1}`);
    await offer.click();
    await expect(page.getByTestId('extend-bar')).toContainText(String(COUNT - 1));
    // Another filter starts without the ticks of this one.
    await page.getByTestId('mentorship-attention-filter').selectOption('follow-up-late');
    await page.getByTestId('mentorship-attention-filter').selectOption('ending');
    await expect(page.getByTestId('extend-select-all')).not.toBeChecked();
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.company.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { orgId: org.id, role: 'MENTEE' } }).catch(() => {});
    for (const e of [admin, mentorMail]) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
