import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';

// What an admin set up can be corrected or taken back on the screen (#4814). The
// server could already edit an open interview panel and retire a form; no screen
// offered either, so a wrong panel or a live form stayed as it was.
test.afterAll(async () => {
  await prisma.$disconnect();
});

test('an open interview panel gets a new title and another interviewer', async ({ page }) => {
  const emails = ['cr-admin', 'cr-a', 'cr-b', 'cr-c', 'cr-cand'].map((p) => uniqueEmail(p));
  const stamp = Date.now();
  await seedUser(emails[0], 'AdminPass123!', 'ADMIN', 'Panel Admin');
  const a = await seedUser(emails[1], 'x', 'MENTOR', `Scored Mentor ${stamp}`);
  const b = await seedUser(emails[2], 'x', 'MENTOR', `Wrong Mentor ${stamp}`);
  const c = await seedUser(emails[3], 'x', 'MENTOR', `Right Mentor ${stamp}`);
  const candidate = await seedUser(emails[4], 'x', 'MENTEE', 'Panel Candidate');
  let panelId = '';
  try {
    await signInAsFreshUser(page, emails[0], 'AdminPass123!', '/admin');
    const created = await page.request.post('/api/interview-panels', {
      data: { subjectId: candidate.id, interviewerIds: [a.id, b.id], title: 'Tecnical round' },
    });
    expect(created.status()).toBe(201);
    panelId = (await created.json()).panel.id;
    await prisma.evaluation.create({ data: { panelId, authorId: a.id, subjectId: candidate.id, scores: { technical: 4 }, submittedAt: new Date() } });

    await page.goto(`/interviews/${panelId}`);
    await page.getByTestId('panel-edit').click();
    // Whoever scored is part of the record.
    await expect(page.getByTestId(`panel-edit-member-${a.id}`)).toBeDisabled();
    await page.getByTestId('panel-edit-title').fill('Technical round');
    await page.getByTestId('panel-edit-when').fill('2030-05-06T14:30');
    await page.getByTestId(`panel-edit-member-${b.id}`).uncheck();
    await page.getByTestId(`panel-edit-member-${c.id}`).check();
    await page.getByTestId('panel-edit-save').click();

    await expect(page.getByTestId('panel-edit-form')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Technical round');
    await expect(page.getByTestId('panel-roster')).toContainText(c.fullName);
    await expect(page.getByTestId('panel-roster')).not.toContainText(b.fullName);
    const panel = await prisma.interviewPanel.findUniqueOrThrow({ where: { id: panelId }, include: { members: true } });
    expect(panel.members.map((m) => m.userId).sort()).toEqual([a.id, c.id].sort());
    expect(panel.scheduledAt).not.toBeNull();

    // A panel nobody is left on could never complete.
    await prisma.evaluation.deleteMany({ where: { panelId } });
    const emptied = await page.request.patch(`/api/interview-panels/${panelId}`, { data: { removeInterviewerIds: [a.id, c.id] } });
    expect(emptied.status()).toBe(409);
    expect((await emptied.json()).code).toBe('last_interviewer');
  } finally {
    if (panelId) await prisma.evaluation.deleteMany({ where: { panelId } });
    if (panelId) await prisma.interviewPanel.deleteMany({ where: { id: panelId } });
    for (const e of emails) await cleanupByEmail(e);
  }
});

test('a live form is retired from the list, and deleting a source names its API key', async ({ page }) => {
  const email = uniqueEmail('cr-forms');
  const stamp = Date.now();
  const key = `retire_${stamp}`;
  const admin = await seedUser(email, 'AdminPass123!', 'ADMIN', 'Forms Admin');
  const form = await prisma.formDefinition.create({
    data: { orgId: admin.orgId, key, audience: 'MENTEE', surface: 'PROFILE', version: 1, title: { en: `Retire me ${stamp}` }, publishedAt: new Date() },
  });
  const source = await prisma.source.create({ data: { orgId: admin.orgId, name: `Impact source ${stamp}` } });
  await prisma.apiKey.create({ data: { orgId: admin.orgId, sourceId: source.id, name: 'Feed', hashedKey: `hash-${stamp}` } });
  try {
    await signInAsFreshUser(page, email, 'AdminPass123!', '/admin');
    await page.goto('/admin/forms');
    await page.getByTestId(`form-retire-${key}`).click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId(`form-retired-${key}`)).toBeVisible();
    await expect(page.getByTestId(`form-retire-${key}`)).toHaveCount(0);
    expect((await prisma.formDefinition.findUniqueOrThrow({ where: { id: form.id } })).archivedAt).not.toBeNull();
    // The builder of a retired form no longer calls it live.
    await page.getByTestId(`form-open-${key}`).click();
    await expect(page.getByTestId('form-version-badge')).toContainText('Retired');

    await page.goto('/admin/sources');
    await page.getByTestId(`source-delete-${source.id}`).click();
    await expect(page.getByTestId('source-delete-cascade')).toContainText('1 API keys');
    await acceptConfirmDialog(page);
    await expect.poll(() => prisma.source.count({ where: { id: source.id } })).toBe(0);
  } finally {
    await prisma.formDefinition.deleteMany({ where: { key } });
    await prisma.source.deleteMany({ where: { id: source.id } });
    await cleanupByEmail(email);
  }
});
