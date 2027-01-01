import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { acceptConfirmDialog, cancelConfirmDialog, confirmDialog } from './helpers/confirm';

// A delete that cannot be undone says first what goes with the record and what
// stays (#4810). The programme dialog used to promise "they just lose this tag"
// while its steps and its administrators' access went too, and the company
// dialog could say "nothing else is linked" next to a list of contacts.
test.afterAll(async () => {
  await prisma.$disconnect();
});

test('programme, project and company dialogs name what goes and what stays', async ({ page }) => {
  const emails = ['di-admin', 'di-mentor', 'di-mentee'].map((p) => uniqueEmail(p));
  const stamp = Date.now();
  const admin = await seedUser(emails[0], 'AdminPass123!', 'ADMIN', 'Impact Admin');
  const mentor = await seedUser(emails[1], 'x', 'MENTOR', 'Impact Mentor');
  const mentee = await seedUser(emails[2], 'x', 'MENTEE', 'Impact Mentee');
  const cohort = await prisma.cohort.create({ data: { name: `Impact cohort ${stamp}` } });
  await prisma.programStep.create({ data: { programId: cohort.id, orgId: cohort.orgId, title: 'Kick-off', action: 'TASK' } });
  const project = await prisma.project.create({
    data: {
      name: `Impact project ${stamp}`,
      ownerType: 'ADMIN',
      ownerUserId: admin.id,
      tasks: { create: [{ title: 'One' }, { title: 'Two' }] },
      members: { create: [{ userId: mentor.id, role: 'MENTOR' }] },
    },
  });
  const relation = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, cohortId: cohort.id, projectId: project.id },
  });
  const company = await prisma.company.create({ data: { name: `Impact company ${stamp}` } });
  await prisma.companyContact.create({ data: { companyId: company.id, orgId: company.orgId, name: 'Contact Person' } });

  try {
    await signInAsFreshUser(page, emails[0], 'AdminPass123!', '/admin');

    await page.goto('/admin/companies');
    await page.getByTestId('companies-search').fill(String(stamp));
    await page.getByTestId(`company-actions-${company.id}`).click();
    await page.getByTestId(`delete-company-${company.id}`).click();
    await expect(page.getByTestId('company-delete-cascade')).toContainText('1 contacts');
    await cancelConfirmDialog(page);

    await page.goto('/admin/projects');
    await page.getByTestId(`project-delete-${project.id}`).click();
    await expect(page.getByTestId('project-delete-cascade')).toContainText('2 tasks');
    await expect(page.getByTestId('project-delete-cascade')).toContainText('1 team members');
    await expect(page.getByTestId('project-delete-detach')).toContainText('1 mentorships');
    await acceptConfirmDialog(page);
    await expect.poll(() => prisma.project.count({ where: { id: project.id } })).toBe(0);

    await page.goto('/admin/cohorts');
    await page.getByTestId(`cohort-actions-${cohort.id}`).click();
    await page.getByTestId(`cohort-delete-${cohort.id}`).click();
    await expect(confirmDialog(page)).toContainText(cohort.name);
    await expect(page.getByTestId('cohort-delete-cascade')).toContainText('1 steps');
    await expect(page.getByTestId('cohort-delete-detach')).toContainText('1 mentorships');
    await acceptConfirmDialog(page);
    await expect.poll(() => prisma.cohort.count({ where: { id: cohort.id } })).toBe(0);

    // What the dialogs promised to keep is still there, without its links.
    expect(await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).toMatchObject({ cohortId: null, projectId: null });
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } });
    await prisma.project.deleteMany({ where: { id: project.id } });
    await prisma.cohort.deleteMany({ where: { id: cohort.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
    for (const e of emails) await cleanupByEmail(e);
  }
});
