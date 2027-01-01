import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, setOrgFeature, uniqueEmail } from './helpers/db';

// The mentorship list and the enquiry list as files (#4980): what the filters show,
// over all pages, nothing of another organization.

const PASSWORD = 'ListExport123';
const DAY = 86_400_000;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('mentorships and enquiries download as the filters show them', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const [org, other] = await Promise.all(['a', 'b'].map((k) => prisma.organization.create({ data: { name: `List Export ${k} ${stamp}`, slug: `lexp-${k}-${stamp}` } })));
  const orgIds = [org.id, other.id];
  const emails = ['admin', 'mentor', 'open', 'done', 'foreign'].map((n) => uniqueEmail(`lexp-${n}`));
  try {
    await seedUser(emails[0], PASSWORD, 'ADMIN', 'List Admin', org.id);
    const mentor = await seedUser(emails[1], PASSWORD, 'MENTOR', 'List Mentor', org.id);
    const open = await seedUser(emails[2], PASSWORD, 'MENTEE', 'Open Mentee', org.id);
    const done = await seedUser(emails[3], PASSWORD, 'MENTEE', 'Done Mentee', org.id);
    const foreign = await seedUser(emails[4], PASSWORD, 'MENTEE', 'Foreign Mentee', other.id);
    const cohort = await prisma.cohort.create({ data: { orgId: org.id, name: 'Spring Programme' } });
    const pair = await prisma.mentorshipRelation.create({
      data: { orgId: org.id, mentorId: mentor.id, menteeId: open.id, cohortId: cohort.id, pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450', nextActionAt: new Date('2031-05-12T00:00:00Z') },
    });
    await prisma.interactionLog.create({ data: { relationId: pair.id, type: 'Meeting', notes: 'Spoke', date: new Date(Date.now() - 2 * DAY) } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: done.id, status: 'COMPLETED', lifecycleState: 'COMPLETED', completedAt: new Date('2026-03-04T10:00:00Z') } });
    await prisma.mentorshipRelation.create({ data: { orgId: other.id, mentorId: mentor.id, menteeId: foreign.id } });
    // More than the list shows at once (500 at most).
    await prisma.companyInquiry.createMany({
      data: Array.from({ length: 503 }, (_, i) => ({ orgId: org.id, companyName: `Acme ${i}`, contactName: 'Kim Contact', email: `kim${i}@acme.example`, message: i === 0 ? '=1+1' : 'Hello', status: i < 502 ? ('NEW' as const) : ('CLOSED' as const) })),
    });
    await prisma.companyInquiry.create({ data: { orgId: other.id, companyName: 'Foreign Co', contactName: 'X', email: 'x@foreign.example' } });
    await setOrgFeature(org.id, 'REPORT_EXPORT', true);

    await signInAndSettle(page, emails[0], PASSWORD, '/admin');
    await page.goto('/admin/mentorship?status=ACTIVE');
    const file = async (testId: string) => (await (await page.request.get((await page.getByTestId(testId).getAttribute('href'))!)).text()).trim();
    const pairs = await file('mentorships-export');
    expect(pairs).toContain('Open Mentee');
    expect(pairs).toContain('Spring Programme');
    expect(pairs).toContain('2031-05-12');
    expect(pairs).toContain(new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10));
    expect(pairs).not.toContain('Done Mentee');
    const all = await (await page.request.get('/api/admin/export/mentorships')).text();
    expect(all).toContain('Done Mentee');
    expect(all).toContain('2026-03-04');
    expect(all).not.toContain('Foreign Mentee');

    await page.goto('/admin/company-inquiries');
    const enquiries = await file('company-inquiries-export');
    expect(enquiries.split(/\r?\n/)).toHaveLength(503);
    expect(enquiries).toContain("'=1+1");
    expect(enquiries).not.toContain('Foreign Co');
  } finally {
    await prisma.interactionLog.deleteMany({ where: { relation: { orgId: { in: orgIds } } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.companyInquiry.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.cohort.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.setting.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  }
});
