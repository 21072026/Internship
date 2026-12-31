import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { mergeCompanies } from '@/lib/mergeCompanies';

// A scheduled announcement names tags, cohorts, companies and stages in JSON
// (#4847). Deleting one of them left it to reach nobody; a merge lost it.

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('delete dialogs count the scheduled announcement, and a merge takes it along', async ({ page }) => {
  const stamp = Date.now();
  const email = uniqueEmail('sau-admin');
  const org = await prisma.organization.create({ data: { name: `SAU ${stamp}`, slug: `sau-${stamp}` } });
  const orgId = org.id;
  try {
    const admin = await seedUser(email, PW, 'ADMIN', 'Audience Admin', orgId);
    const [tag, keep] = await Promise.all(['gone', 'keep'].map((n) => prisma.tag.create({ data: { orgId, name: `${n} ${stamp}` } })));
    const cohort = await prisma.cohort.create({ data: { orgId, name: `Cohort ${stamp}` } });
    const [company, other] = await Promise.all(['Alpha', 'Beta'].map((n) => prisma.company.create({ data: { orgId, name: `${n} ${stamp}` } })));
    const make = (status: 'SCHEDULED' | 'SENT') => prisma.announcement.create({
      data: {
        orgId, text: 'Hello', recipientCount: 0, status, sentById: admin.id, targeted: true, scheduledAt: new Date(Date.now() + 864e5),
        audience: { tagIds: [tag.id], cohortIds: [cohort.id], companyIds: [company.id], stages: ['HIRED_660'] },
      },
    });
    const waiting = await make('SCHEDULED');
    const sent = await make('SENT');
    await prisma.programStep.create({ data: { orgId, programId: cohort.id, anchor: 'STAGE_ENTRY', action: 'NUDGE', title: 'Step', payload: { stageKey: 'HIRED_660' }, publishedAt: new Date() } });

    await signInAsFreshUser(page, email, PW, '/admin');
    for (const url of [`/api/tags/${tag.id}/delete-impact`, `/api/cohorts/${cohort.id}/delete-impact`, `/api/companies/${company.id}/delete-impact`]) {
      expect((await (await page.request.get(url)).json()).impact.detach, url).toMatchObject({ scheduledAnnouncements: 1 });
    }
    const stages = await (await page.request.get(`/api/admin/organizations/${orgId}/pipeline-stages`)).json();
    expect(stages.references.HIRED_660).toMatchObject({ scheduledAnnouncements: 1, journeySteps: 1 });

    expect((await page.request.post(`/api/tags/${tag.id}/merge`, { data: { into: keep.id } })).ok()).toBe(true);
    await mergeCompanies({ primaryId: other.id, duplicateId: company.id });
    expect((await prisma.announcement.findUniqueOrThrow({ where: { id: waiting.id } })).audience).toEqual({
      tagIds: [keep.id], cohortIds: [cohort.id], companyIds: [other.id], stages: ['HIRED_660'],
    });
    // What went out stays as it was sent.
    expect((await prisma.announcement.findUniqueOrThrow({ where: { id: sent.id } })).audience).toMatchObject({ tagIds: [tag.id] });
  } finally {
    await prisma.announcement.deleteMany({ where: { orgId } });
    await prisma.company.deleteMany({ where: { orgId } });
    await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  }
});
