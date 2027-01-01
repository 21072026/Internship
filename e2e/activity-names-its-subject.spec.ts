import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { defaultPipelineStages, stageLabel } from '../src/lib/pipeline';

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

    // The record's own page tells the same, for the person, their mentor and the company.
    await prisma.activityLog.create({ data: { orgId, action: 'company.view', targetType: 'company', targetId: company.id } });
    await prisma.activityLog.create({ data: { orgId, action: 'company.update', actorEmail: admin, targetType: 'company', targetId: company.id, detail: 'renamed by hand' } });
    // Written in codes, read in words: the stage's name and the reason.
    const stages = defaultPipelineStages('en');
    const stage = (key: string) => stageLabel(stages, key, 'en');
    await prisma.activityLog.create({ data: { orgId, action: 'pipeline.stage_change', targetType: 'relation', targetId: relation.id, detail: 'APPLICATION_100 → APPROVAL_PENDING_220' } });
    await prisma.activityLog.create({ data: { orgId, action: 'mentorship.mentor_corrected', targetType: 'relation', targetId: relation.id, detail: `mentee ${e.id} · ${m.id} → ${m.id} · reason no_fit · in place · by hand` } });
    const history = page.getByTestId('record-history');
    for (const path of [`/admin/candidates/${e.id}`, `/admin/mentors/${m.id}`]) {
      await page.goto(path);
      await history.locator('summary').first().click();
      await expect(history.getByText('Pairing opened')).toBeVisible();
      await expect(history.getByText('Subject Admin').first()).toBeVisible();
      await expect(history.getByText(`Company: empty → Acme ${stamp}`)).toBeVisible();
      await expect(history.getByText(`${stage('APPLICATION_100')} → ${stage('APPROVAL_PENDING_220')}`)).toBeVisible();
      await expect(history.getByText('Mona Mentor → Mona Mentor · Not a good fit · by hand')).toBeVisible();
    }
    await page.goto(`/admin/companies/${company.id}`);
    await history.locator('summary').first().click();
    await expect(history.getByText('renamed by hand')).toBeVisible();
    // Opening the page is a read, and a read is no change.
    await expect(history.getByRole('listitem')).toHaveCount(1);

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

// A mis-clicked status took the request off the tab for good, and the log said
// "Inquiry status changed" without saying whose.
test('a moved company request goes back with one click, and the log names it and other kinds of record', async ({ page }) => {
  const stamp = Date.now();
  const PW = 'LogSubject123!';
  const [admin, mentee] = ['undo-admin', 'undo-mentee'].map((r) => uniqueEmail(`log-${r}`));
  const org = await prisma.organization.create({ data: { name: `Undo ${stamp}`, slug: `undo-${stamp}`, plan: 'ENTERPRISE' } });
  const other = await prisma.organization.create({ data: { name: `Undo other ${stamp}`, slug: `undo-o-${stamp}` } });
  const orgId = org.id;
  try {
    await seedUser(admin, PW, 'ADMIN', 'Undo Admin', orgId);
    const e = await seedUser(mentee, PW, 'MENTEE', 'Emil Mentee', orgId);
    const inquiry = await prisma.companyInquiry.create({ data: { orgId, companyName: `Acme ${stamp}`, contactName: 'Sam', email: `undo-${stamp}@e2e.local` } });
    const foreign = await prisma.companyInquiry.create({ data: { orgId: other.id, companyName: 'Foreign Ltd', contactName: 'Sam', email: `undo-${stamp}@e2e.local` } });
    const applicant = await prisma.mentorApplication.create({ data: { orgId, fullName: 'Ada Applicant', email: `undo-${stamp}@e2e.local` } });
    const doc = await prisma.document.create({ data: { ownerId: e.id, uploaderId: e.id, title: 'Plan', filename: 'plan.pdf', contentType: 'application/pdf', size: 1, data: Buffer.from('x') } });
    for (const [targetType, targetId] of [['mentor_application', applicant.id], ['document', doc.id], ['company_inquiry', foreign.id]]) {
      await prisma.activityLog.create({ data: { orgId, action: 'document.upload', targetType, targetId } });
    }
    await signInAsFreshUser(page, admin, PW, '/admin');
    await page.goto('/admin/company-inquiries');

    const name = page.getByTestId('company-inquiries-list').getByText(`Acme ${stamp}`);
    await expect(name).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByText(`Acme ${stamp} is now under “Closed”.`)).toBeVisible();
    await expect(name).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(name).toBeVisible();
    expect(await prisma.companyInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).toMatchObject({ status: 'NEW', handledAt: null, handledById: null });

    const feed = await (await page.request.get(`/api/admin/activity?target=${encodeURIComponent(`acme ${stamp}`)}`)).json();
    expect(feed.items.map((i: { detail: string }) => i.detail)).toEqual(['CLOSED -> NEW', 'NEW -> CLOSED']);
    const { names } = await (await page.request.get('/api/admin/activity')).json();
    expect(names[inquiry.id].name).toBe(`Acme ${stamp}`);
    expect(names[applicant.id]).toEqual({ name: 'Ada Applicant', href: `/admin/mentor-applications/${applicant.id}` });
    expect(names[doc.id].name).toBe('Plan · Emil Mentee');
    expect(names[foreign.id]).toBeUndefined();
    const history = await (await page.request.get(`/api/admin/activity?record=${e.id}`)).json();
    expect(history.items.map((i: { targetId: string }) => i.targetId)).toContain(doc.id);
    // What a person changes on their own profile is part of their history too.
    const me = await prisma.user.findFirstOrThrow({ where: { email: admin }, select: { id: true } });
    expect((await page.request.put('/api/profile', { data: { fullName: 'Undo Renamed' } })).ok()).toBe(true);
    const own = await (await page.request.get(`/api/admin/activity?record=${me.id}`)).json();
    expect(own.items.map((i: { action: string }) => i.action)).toContain('profile.update');
  } finally {
    await prisma.activityLog.deleteMany({ where: { orgId } });
    await prisma.companyInquiry.deleteMany({ where: { orgId: { in: [orgId, other.id] } } });
    await prisma.mentorApplication.deleteMany({ where: { orgId } });
    await prisma.document.deleteMany({ where: { title: 'Plan', owner: { orgId } } });
    for (const x of [admin, mentee]) await cleanupByEmail(x);
    await prisma.organization.deleteMany({ where: { id: { in: [orgId, other.id] } } });
  }
});
