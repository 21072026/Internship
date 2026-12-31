import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// #4917: the log said "an admin did X" and left out to whom; and opening a
// pairing, the most common admin action, was not in it at all.
test('the log names the pairing, links to it, is filtered by it, and knows who opened and moved it', async ({ page }) => {
  test.slow();
  const stamp = Date.now();
  const PW = 'LogSubject123!';
  const [admin, mentor, mentee, foreign] = ['admin', 'mentor', 'mentee', 'foreign'].map((r) => uniqueEmail(`log-subject-${r}`));
  const org = await prisma.organization.create({ data: { name: `Subject ${stamp}`, slug: `subject-${stamp}`, plan: 'ENTERPRISE' } });
  const other = await prisma.organization.create({ data: { name: `Other ${stamp}`, slug: `subject-o-${stamp}` } });
  const orgId = org.id;
  try {
    await seedUser(admin, PW, 'ADMIN', 'Subject Admin', orgId);
    const m = await seedUser(mentor, PW, 'MENTOR', 'Mona Mentor', orgId);
    const e = await seedUser(mentee, PW, 'MENTEE', 'Emil Mentee', orgId);
    const f = await seedUser(foreign, PW, 'MENTEE', 'Foreign Person', other.id);
    const company = await prisma.company.create({ data: { orgId, name: `Acme ${stamp}` } });
    await signInAsFreshUser(page, admin, PW, '/admin');

    const opened = await page.request.post('/api/mentorship', { data: { mentorId: m.id, menteeId: e.id } });
    expect(opened.ok(), await opened.text()).toBe(true);
    const relation = await prisma.mentorshipRelation.findFirstOrThrow({ where: { menteeId: e.id } });
    expect((await page.request.put(`/api/mentorship/${relation.id}`, { data: { companyId: company.id } })).ok()).toBe(true);
    // Saved again unchanged: nothing to record.
    expect((await page.request.put(`/api/mentorship/${relation.id}`, { data: { companyId: company.id } })).ok()).toBe(true);
    // A row that names another organization's person keeps the bare id.
    await prisma.activityLog.create({ data: { orgId, action: 'user.merge', targetType: 'user', targetId: f.id, detail: `kept ${f.id}` } });

    await page.goto('/admin/activity');
    await page.getByTestId('activity-filter-target').fill('emil mentee');
    const labels = page.getByTestId('activity-label');
    await expect(labels.filter({ hasText: 'Pairing changed' })).toHaveCount(1);
    await expect(labels.filter({ hasText: 'Pairing opened' })).toHaveCount(1);
    await expect(labels.filter({ hasText: 'Signed in' })).toHaveCount(0);
    await expect(page.getByTestId('log-detail').locator('summary')).toHaveText(`Company: empty → Acme ${stamp}`);
    await expect(page.getByText('Subject Admin', { exact: false }).last()).toBeVisible();
    await page.getByTestId('log-target').first().click();
    await expect(page).toHaveURL(new RegExp(`/admin/candidates/${e.id}`));

    const feed = await (await page.request.get('/api/admin/activity?action=user.merge')).json();
    expect(feed.items).toHaveLength(1);
    expect(feed.names).toEqual({});
  } finally {
    await prisma.activityLog.deleteMany({ where: { orgId } });
    await prisma.mentorshipRelation.deleteMany({ where: { orgId } });
    await prisma.company.deleteMany({ where: { orgId } });
    for (const x of [admin, mentor, mentee, foreign]) await cleanupByEmail(x);
    await prisma.organization.deleteMany({ where: { id: { in: [orgId, other.id] } } });
  }
});
