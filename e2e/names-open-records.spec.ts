import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// A person or a company named on an admin screen opens its record (#4829).
test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

/** The name is a trigger: its card links the record of the id it was given. */
async function opensPerson(page: Page, personId: string, href: string) {
  const trigger = page.getByTestId(`person-trigger-${personId}`).first();
  // A scroll closes the card, and focusing a name below the fold scrolls: open it again then.
  await expect(async () => {
    await trigger.blur();
    await trigger.focus();
    await expect(page.getByTestId('person-card').locator(`a[href="${href}"]`)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.press('Escape');
}

test('names on the admin screens open the person or the company', async ({ page }) => {
  const stamp = Date.now();
  const emails = { admin: uniqueEmail('nor-admin'), mentor: uniqueEmail('nor-mentor'), mentee: uniqueEmail('nor-mentee') };
  const org = await prisma.organization.create({ data: { name: `NOR ${stamp}`, slug: `nor-${stamp}` } });
  try {
    await seedUser(emails.admin, PW, 'ADMIN', 'Names Admin', org.id);
    const mentor = await seedUser(emails.mentor, PW, 'MENTOR', 'Named Mentor', org.id);
    const mentee = await seedUser(emails.mentee, PW, 'MENTEE', 'Named Mentee', org.id);
    await prisma.user.update({ where: { id: mentee.id }, data: { reEngageAt: new Date(Date.now() + 86_400_000) } });
    const company = await prisma.company.create({ data: { orgId: org.id, name: `Named Co ${stamp}` } });
    const relation = await prisma.mentorshipRelation.create({
      data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, companyId: company.id, pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450', startDate: new Date(Date.now() - 30 * 86_400_000) },
    });
    const requisition = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: 'Named role', status: 'OPEN', openings: 1 } });
    const rule = await prisma.automationRule.create({ data: { orgId: org.id, name: 'Named rule', trigger: 'STAGE_ENTRY', stageKey: 'HIRED_660', conditions: [], actions: [], enabled: false } });
    await prisma.automationRun.create({
      data: { orgId: org.id, ruleId: rule.id, eventId: `nor-${stamp}`, relationId: relation.id, fromStage: 'HIREABLE_600', toStage: 'HIRED_660', status: 'DONE', results: [] },
    });
    await signInAsFreshUser(page, emails.admin, PW, '/admin');
    const menteePage = `/admin/candidates/${mentee.id}`;
    const mentorPage = `/admin/mentors/${mentor.id}`;
    const companyLink = page.locator(`main a[href="/admin/companies/${company.id}"]`).first();

    await page.goto('/admin/agreements');
    await opensPerson(page, mentee.id, menteePage);
    await opensPerson(page, mentor.id, mentorPage);

    await page.goto('/admin/re-engagement');
    await opensPerson(page, mentee.id, menteePage);

    await page.goto('/admin/automations?tab=runs');
    await opensPerson(page, mentee.id, menteePage);

    await page.goto('/admin/weekly-reports');
    await opensPerson(page, mentor.id, mentorPage);
    await expect(companyLink).toBeVisible();

    await page.goto(`/admin/requisitions/${requisition.id}`);
    await companyLink.click();
    await page.waitForURL(`**/admin/companies/${company.id}`);

    await page.goto('/admin/mentorship');
    await expect(companyLink).toBeVisible();
  } finally {
    await prisma.automationRule.deleteMany({ where: { orgId: org.id } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    for (const email of Object.values(emails)) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});
