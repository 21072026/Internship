import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, setOrgFeature, uniqueEmail } from './helpers/db';

// Admin lists as files (#4980): what the filters show, over all pages, nothing of
// another organization.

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

    // Who accepted the mentoring agreement: the running pairs only.
    await page.goto('/admin/agreements');
    const agreements = await file('agreements-export');
    expect(agreements.split(/\r?\n/)).toHaveLength(2);
    expect(agreements).toContain('Open Mentee');

    // Projects: what the filter shows, with who is on them.
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Running Project', technologies: ['React'], status: 'ACTIVE', ownerType: 'MENTOR', ownerUserId: mentor.id, members: { create: { userId: open.id, role: 'MENTEE' } } } });
    await prisma.projectTask.createMany({ data: [{ projectId: project.id, title: 'One', done: true }, { projectId: project.id, title: 'Two' }] });
    await prisma.project.create({ data: { orgId: org.id, name: 'Old Project', technologies: [], status: 'COMPLETED', ownerType: 'MENTOR', ownerUserId: mentor.id } });
    await prisma.project.create({ data: { orgId: other.id, name: 'Foreign Project', technologies: [], status: 'ACTIVE', ownerType: 'ADMIN' } });
    await page.goto('/admin/projects');
    const projects = await file('projects-export');
    expect(projects).toContain('Old Project');
    expect(projects).not.toContain('Foreign Project');
    await page.goto('/admin/projects?status=ACTIVE&search=react');
    const running = (await file('projects-export')).split(/\r?\n/);
    expect(running).toHaveLength(2);
    expect(running[1]).toContain('Open Mentee');
    expect(running[1]).toMatch(/,"2","1","0",/);

    await page.goto('/admin/company-inquiries');
    const enquiries = await file('company-inquiries-export');
    expect(enquiries.split(/\r?\n/)).toHaveLength(503);
    expect(enquiries).toContain("'=1+1");
    expect(enquiries).not.toContain('Foreign Co');
  } finally {
    await prisma.project.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.interactionLog.deleteMany({ where: { relation: { orgId: { in: orgIds } } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.companyInquiry.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.cohort.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.setting.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  }
});

test('mentors and users download as the filters show them', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const [org, other] = await Promise.all(['a', 'b'].map((k) => prisma.organization.create({ data: { name: `People Export ${k} ${stamp}`, slug: `pexp-${k}-${stamp}` } })));
  const orgIds = [org.id, other.id];
  const emails = ['admin', 'react', 'sales', 'left', 'mentee', 'foreign'].map((n) => uniqueEmail(`pexp-${n}`));
  try {
    await seedUser(emails[0], PASSWORD, 'ADMIN', 'People Admin', org.id);
    const react = await seedUser(emails[1], PASSWORD, 'MENTOR', 'React Mentor', org.id);
    const sales = await seedUser(emails[2], PASSWORD, 'MENTOR', 'Sales Mentor', org.id);
    const left = await seedUser(emails[3], PASSWORD, 'MENTOR', 'Left Mentor', org.id);
    const mentee = await seedUser(emails[4], PASSWORD, 'MENTEE', 'Some Mentee', org.id);
    await seedUser(emails[5], PASSWORD, 'MENTOR', 'Foreign Mentor', other.id);
    await prisma.user.update({ where: { id: react.id }, data: { skills: ['React', 'Node'], mentorCapacity: 1, lastLoginAt: new Date('2026-05-06T07:08:00Z') } });
    await prisma.user.update({ where: { id: sales.id }, data: { skills: ['Selling'] } });
    await prisma.user.update({ where: { id: left.id }, data: { isActive: false } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: react.id, menteeId: mentee.id } });
    // More than one page of the directory, and of the file's own reading.
    await prisma.user.createMany({
      data: Array.from({ length: 120 }, (_, i) => ({ orgId: org.id, email: `bulk${i}-${stamp}@acme.example`, fullName: `Bulk ${i}`, password: 'x', role: 'COMPANY' as const })),
    });
    await setOrgFeature(org.id, 'REPORT_EXPORT', true);

    await signInAndSettle(page, emails[0], PASSWORD, '/admin');
    const file = async (testId: string) => (await (await page.request.get((await page.getByTestId(testId).getAttribute('href'))!)).text()).trim();

    await page.goto('/admin/mentors');
    const mentors = await file('mentors-export');
    expect(mentors).toContain('React Mentor');
    expect(mentors).toContain('Sales Mentor');
    expect(mentors).not.toContain('Left Mentor');
    expect(mentors).not.toContain('Foreign Mentor');
    // By a skill, which only the screen's own rule searches.
    await page.goto('/admin/mentors?search=selling');
    const found = await file('mentors-export');
    expect(found).toContain('Sales Mentor');
    expect(found).not.toContain('React Mentor');
    await page.goto('/admin/mentors?show=at_capacity');
    const full = (await file('mentors-export')).split(/\r?\n/);
    expect(full).toHaveLength(2);
    expect(full[1]).toContain('Full');
    await page.goto('/admin/mentors?view=ARCHIVED');
    expect(await file('mentors-export')).toContain('Left Mentor');

    await page.goto('/admin/users');
    const users = await file('users-export');
    expect(users.split(/\r?\n/)).toHaveLength(125);
    expect(users).toContain('2026-05-06');
    expect(users).not.toContain('Left Mentor');
    expect(users).not.toContain('Foreign Mentor');
    await page.goto('/admin/users?role=MENTOR');
    expect((await file('users-export')).split(/\r?\n/)).toHaveLength(3);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.user.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.setting.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  }
});
